"""Local dry run of the generated Kaggle entry script (bundle -> simulate -> resume).

The script is executed in a subprocess with the Kaggle directories redirected to a
temporary tree, exercising bundle hash verification, extraction, run creation, the
wall-clock chunk stop, resumption from an "attached" previous output, and replay
verification — everything except the GPU.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

from ethosutra.remote.kaggle import build_bundle, render_entry
from tests.conftest import SMALL_WORLD

ROOT = Path(__file__).resolve().parents[2]


def _job(bundle_sha: str, *, resume: bool, horizon: int, max_calls: int | None = None) -> dict:
    cfg = {
        "id": "entry-dry-run",
        "seed": 99,
        "societies": [{"treatment": "control"}, {"treatment": "control", "label": "control-b"}],
        "founders_per_society": 4,
        "horizon_days": horizon,
        "world": SMALL_WORLD.model_dump(mode="json"),
        "cognition": {"policy": "mock", "education": {"enabled": False}},
        "engineering_test_data": True,
        "budget": {"max_inference_calls": max_calls},
    }
    return {
        "job": "dry",
        "kind": "simulate",
        "bundle_sha256": bundle_sha,
        "git_commit": None,
        "wall_seconds": 3600,
        "payload": {"config": cfg, "resume": resume, "margin_seconds": 0},
    }


def _run_entry(tmp: Path, job: dict, inputs: Path, working: Path, extra_env: dict | None = None) -> dict:
    script = tmp / "entry.py"
    script.write_text(render_entry(job, ROOT), "utf-8")
    env = {
        **os.environ,
        "ETHOSUTRA_KAGGLE_INPUT": str(inputs),
        "ETHOSUTRA_KAGGLE_WORKING": str(working),
        "ETHOSUTRA_CODE_DIR": str(tmp / "code"),
        "PYTHONIOENCODING": "utf-8",
        **(extra_env or {}),
    }
    proc = subprocess.run(
        [sys.executable, str(script)], env=env, capture_output=True, text=True, timeout=600, check=False
    )
    assert proc.returncode == 0, proc.stdout + proc.stderr
    return json.loads((working / "job_report.json").read_text("utf-8"))


def test_entry_simulate_then_resume(tmp_path: Path) -> None:
    bundle = build_bundle(ROOT, out_dir=tmp_path / "bundle")
    inputs = tmp_path / "input"
    (inputs / "ethosutra-bundle").mkdir(parents=True)
    shutil.copy(bundle.path, inputs / "ethosutra-bundle" / bundle.path.name)
    # the dataset holds several content-addressed bundles; the entry must pick this job's by hash
    (inputs / "ethosutra-bundle" / "ethosutra-bundle-000000000000.ezip").write_bytes(b"decoy")
    (inputs / "ethosutra-bundle" / "ethosutra-bundle.ezip").write_bytes(b"legacy decoy")

    # chunk 1 stops on its call budget (a resumable stop)
    work1, j1 = tmp_path / "work1", tmp_path / "j1"
    work1.mkdir()
    j1.mkdir()
    rep1 = _run_entry(j1, _job(bundle.sha256, resume=False, horizon=3, max_calls=60), inputs, work1)
    assert rep1["status"] == "ok", rep1.get("traceback")
    assert rep1["result"]["status"] == "budget_exhausted" and rep1["result"]["days"] < 3
    assert set(rep1["replay_verification"]) == {"society-1", "society-2"}

    # chunk 2: the previous kernel's output is attached as an input; no call budget this time
    shutil.copytree(work1 / "run", inputs / "prev-kernel" / "run")
    work2, j2 = tmp_path / "work2", tmp_path / "j2"
    work2.mkdir()
    j2.mkdir()
    rep2 = _run_entry(j2, _job(bundle.sha256, resume=True, horizon=3), inputs, work2)
    assert rep2["status"] == "ok", rep2.get("traceback")
    assert rep2["result"]["status"] == "completed" and rep2["result"]["days"] == 3
    manifest = json.loads((work2 / "run" / "manifest.json").read_text("utf-8"))
    assert manifest["sessions"] == 2
    assert manifest["usage_total"]["decisions"] > manifest["usage"]["decisions"]

    # a completed run is terminal: resuming it again is refused and reported
    shutil.rmtree(inputs / "prev-kernel")
    shutil.copytree(work2 / "run", inputs / "prev-kernel" / "run")
    work3, j3 = tmp_path / "work3", tmp_path / "j3"
    work3.mkdir()
    j3.mkdir()
    rep3 = _run_entry(j3, _job(bundle.sha256, resume=True, horizon=3), inputs, work3)
    assert rep3["status"] == "error" and "refusing to resume" in rep3["error"]


def test_entry_rejects_wrong_bundle(tmp_path: Path) -> None:
    bundle = build_bundle(ROOT, out_dir=tmp_path / "bundle")
    inputs = tmp_path / "input"
    (inputs / "b").mkdir(parents=True)
    shutil.copy(bundle.path, inputs / "b" / bundle.path.name)
    work = tmp_path / "w"
    work.mkdir()
    (tmp_path / "j").mkdir()
    rep = _run_entry(tmp_path / "j", _job("0" * 64, resume=False, horizon=1), inputs, work)
    assert rep["status"] == "error" and "hash mismatch" in rep["error"]


STUB_HUB = """
import os, shutil
from pathlib import Path

def snapshot_download(repo_id, revision, local_dir, allow_patterns):
    src = Path(os.environ["STUB_HUB_SRC"])
    for name in allow_patterns:
        Path(local_dir).mkdir(parents=True, exist_ok=True)
        shutil.copy(src / name, Path(local_dir) / name)
"""


def test_entry_fetches_and_verifies_models_before_running(tmp_path: Path) -> None:
    import hashlib

    bundle = build_bundle(ROOT, out_dir=tmp_path / "bundle")
    inputs = tmp_path / "input"
    (inputs / "b").mkdir(parents=True)
    shutil.copy(bundle.path, inputs / "b" / bundle.path.name)
    stub = tmp_path / "stub" / "huggingface_hub"
    stub.mkdir(parents=True)
    (stub / "__init__.py").write_text(STUB_HUB, "utf-8")
    src = tmp_path / "hub"
    src.mkdir()
    (src / "config.json").write_text("{}", "utf-8")
    (src / "model.safetensors").write_bytes(b"weights")
    files = [
        {"path": "model.safetensors", "size": 7, "sha256": hashlib.sha256(b"weights").hexdigest()},
        {"path": "config.json", "size": 2, "git_sha1": hashlib.sha1(b"blob 2\0{}").hexdigest()},
    ]
    fetch = {"repo": "org/tiny", "revision": "a" * 40, "name": "tiny", "files": files}
    env = {
        "PYTHONPATH": str(tmp_path / "stub"),
        "STUB_HUB_SRC": str(src),
        "ETHOSUTRA_FETCH_DIR": str(tmp_path / "fetched"),
    }

    job = _job(bundle.sha256, resume=False, horizon=1)
    job["payload"]["fetch"] = [fetch]
    (tmp_path / "j1").mkdir()
    (tmp_path / "w1").mkdir()
    rep = _run_entry(tmp_path / "j1", job, inputs, tmp_path / "w1", env)
    assert rep["status"] == "ok", rep.get("traceback")
    assert rep["fetched_models"]["tiny"]["verified"] is True
    assert (tmp_path / "fetched" / "tiny" / "model.safetensors").exists()
    assert not (tmp_path / "w1" / "models").exists()  # weights never land in the kernel output

    files[0]["sha256"] = "0" * 64  # tampered: the job stops before running and deletes the weights
    (tmp_path / "j2").mkdir()
    (tmp_path / "w2").mkdir()
    env["ETHOSUTRA_FETCH_DIR"] = str(tmp_path / "fetched2")
    rep = _run_entry(tmp_path / "j2", job, inputs, tmp_path / "w2", env)
    assert rep["status"] == "error" and "verification failed" in rep["error"]
    assert "result" not in rep
    assert [p.name for p in (tmp_path / "fetched2" / "tiny").iterdir()] == ["ethosutra_model_manifest.json"]
