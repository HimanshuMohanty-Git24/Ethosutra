"""Ethosutra Kaggle GPU smoke test (stage B/C of the Kaggle execution plan).

Collects the *actual* runtime environment of a Kaggle kernel so that backend,
model and batch-size choices are based on measurements rather than assumptions.

Writes /kaggle/working/smoke_report.json. Never prints or reads credentials.
"""

from __future__ import annotations

import importlib
import json
import os
import platform
import shutil
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

REPORT: dict = {"schema": "ethosutra.smoke_report/1", "started_unix": time.time()}
OUT = Path("/kaggle/working") if Path("/kaggle/working").exists() else Path.cwd()


def run(cmd: list[str], timeout: int = 60) -> str:
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, check=False).stdout.strip()
    except Exception as exc:
        return f"ERROR: {exc!r}"


def pkg_version(name: str) -> str | None:
    try:
        mod = importlib.import_module(name)
        return str(getattr(mod, "__version__", "present"))
    except Exception as exc:
        return None if isinstance(exc, ModuleNotFoundError) else f"import error: {exc!r}"[:200]


def probe_url(url: str) -> dict:
    t0 = time.time()
    try:
        req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": "ethosutra-smoke"})
        with urllib.request.urlopen(req, timeout=8) as resp:
            return {"ok": True, "status": resp.status, "seconds": round(time.time() - t0, 3)}
    except Exception as exc:
        return {"ok": False, "error": repr(exc)[:200], "seconds": round(time.time() - t0, 3)}


REPORT["python"] = sys.version
REPORT["platform"] = platform.platform()
REPORT["cpu_count"] = os.cpu_count()
REPORT["nvidia_smi"] = run(["nvidia-smi", "--query-gpu=name,memory.total,driver_version,compute_cap", "--format=csv"])
REPORT["nvcc"] = run(["nvcc", "--version"])[-200:]
try:
    with open("/proc/meminfo") as fh:
        REPORT["meminfo_head"] = fh.read().splitlines()[:3]
except OSError:
    REPORT["meminfo_head"] = None
REPORT["disk_working"] = shutil.disk_usage(str(OUT))._asdict()
REPORT["packages"] = {
    name: pkg_version(name)
    for name in [
        "numpy",
        "pydantic",
        "yaml",
        "typer",
        "polars",
        "pyarrow",
        "duckdb",
        "networkx",
        "torch",
        "transformers",
        "accelerate",
        "bitsandbytes",
        "vllm",
        "llama_cpp",
        "xformers",
        "flash_attn",
        "sentence_transformers",
        "outlines",
        "xgrammar",
        "triton",
        "safetensors",
        "tokenizers",
        "auto_gptq",
        "awq",
        "optimum",
    ]
}
REPORT["internet"] = {
    "pypi": probe_url("https://pypi.org/simple/"),
    "huggingface": probe_url("https://huggingface.co/api/models/Qwen/Qwen3-4B"),
    "github": probe_url("https://github.com"),
}
try:
    socket.gethostbyname("pypi.org")
    REPORT["dns_ok"] = True
except OSError:
    REPORT["dns_ok"] = False

# List attached inputs (models/datasets) without reading file contents.
inputs = []
kin = Path("/kaggle/input")
if kin.exists():
    for p in sorted(kin.rglob("*")):
        if p.is_file() and len(inputs) < 200:
            inputs.append({"path": str(p), "bytes": p.stat().st_size})
REPORT["kaggle_input_files"] = inputs

# CUDA functional test + tiny generation with an attached model, if present.
cuda: dict = {}
try:
    import torch

    cuda["available"] = torch.cuda.is_available()
    cuda["device_count"] = torch.cuda.device_count()
    cuda["devices"] = []
    for i in range(torch.cuda.device_count()):
        props = torch.cuda.get_device_properties(i)
        cuda["devices"].append(
            {
                "name": props.name,
                "total_mem_gb": round(props.total_memory / 1e9, 2),
                "capability": f"{props.major}.{props.minor}",
            }
        )
    if torch.cuda.is_available():
        t0 = time.time()
        a = torch.randn(4096, 4096, device="cuda", dtype=torch.float16)
        for _ in range(10):
            b = a @ a
        torch.cuda.synchronize()
        dt = time.time() - t0
        cuda["fp16_matmul_10x4096_seconds"] = round(dt, 3)
        cuda["approx_tflops"] = round(10 * 2 * 4096**3 / dt / 1e12, 2)
        cuda["bf16_supported"] = bool(torch.cuda.is_bf16_supported())
        del a, b
except Exception as exc:
    cuda["error"] = repr(exc)[:500]
REPORT["cuda"] = cuda

gen: dict = {}
try:
    cfgs = [p for p in kin.rglob("config.json")] if kin.exists() else []
    if cfgs and cuda.get("available"):
        import torch
        from transformers import AutoModelForCausalLM, AutoTokenizer

        model_dir = cfgs[0].parent
        gen["model_dir"] = str(model_dir)
        t0 = time.time()
        tok = AutoTokenizer.from_pretrained(model_dir)
        model = AutoModelForCausalLM.from_pretrained(model_dir, torch_dtype=torch.float16, device_map="cuda:0")
        gen["load_seconds"] = round(time.time() - t0, 2)
        msgs = [{"role": "user", "content": 'Reply with JSON only: {"ok": true, "word": "<any word>"}'}]
        try:
            prompt = tok.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True, enable_thinking=False)
        except TypeError:
            prompt = tok.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True)
        batch = [prompt] * 8
        tok.padding_side = "left"
        enc = tok(batch, return_tensors="pt", padding=True).to("cuda:0")
        t0 = time.time()
        out = model.generate(**enc, max_new_tokens=48, do_sample=False)
        torch.cuda.synchronize()
        dt = time.time() - t0
        new_tokens = int((out[:, enc["input_ids"].shape[1] :] != tok.pad_token_id).sum())
        gen["batch8_seconds"] = round(dt, 3)
        gen["batch8_new_tokens"] = new_tokens
        gen["batch8_tok_per_s"] = round(new_tokens / dt, 1)
        gen["sample_output"] = tok.decode(out[0, enc["input_ids"].shape[1] :], skip_special_tokens=True)[:300]
        gen["peak_vram_gb"] = round(torch.cuda.max_memory_allocated() / 1e9, 2)
    else:
        gen["skipped"] = "no attached model or no CUDA"
except Exception as exc:
    gen["error"] = repr(exc)[:800]
REPORT["generation_test"] = gen

REPORT["finished_unix"] = time.time()
REPORT["elapsed_seconds"] = round(REPORT["finished_unix"] - REPORT["started_unix"], 2)
(OUT / "smoke_report.json").write_text(json.dumps(REPORT, indent=2, default=str))
print(json.dumps(REPORT, indent=2, default=str)[:20000])
