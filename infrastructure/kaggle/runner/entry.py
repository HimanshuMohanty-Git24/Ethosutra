"""Ethosutra Kaggle job entry point (generated per job; stdlib only until the bundle is loaded).

The JOB_JSON literal below is filled in by ``ethosutra.remote.kaggle.prepare_job``. The
script locates the private code bundle among the attached datasets, verifies its SHA-256,
extracts it outside /kaggle/working, and runs the requested job:

* ``benchmark`` — model benchmark on the real prompt workload;
* ``simulate``  — create (or resume from an attached earlier kernel's output) an experiment
  run in /kaggle/working/run, stopping at a wall-clock chunk boundary with a checkpoint;
* ``probe`` — (CPU) list the mounted inputs and resolve the payload's model directories, so a GPU
  job's attachments can be checked without spending GPU time;
* ``fetch_model`` — (CPU, internet) download a pinned Hugging Face snapshot into
  /kaggle/working/models/<name>, verify every file against the hashes published by the
  hub (SHA-256 for LFS files, git blob SHA-1 otherwise) and keep it as kernel output so
  GPU jobs can attach it offline.

``benchmark`` and ``simulate`` jobs may carry ``payload.fetch``: the same pinned, verified
download, made by the job itself into local disk (``FETCH_DIR``) before any model loads. It needs
internet and costs about a minute, whereas reading 8 GB from an attached kernel output took 27
minutes in bench-001. Fetched weights are never written to /kaggle/working.

A job report (status, timings, errors) is always written to /kaggle/working/job_report.json.
"""

from __future__ import annotations

import contextlib
import hashlib
import json
import os
import shutil
import sys
import time
import traceback
import zipfile
from pathlib import Path

JOB_JSON = r"""{}"""

# Overridable for local dry runs of a job (never needed on Kaggle).
INPUT = Path(os.environ.get("ETHOSUTRA_KAGGLE_INPUT", "/kaggle/input"))
WORKING = Path(os.environ.get("ETHOSUTRA_KAGGLE_WORKING", "/kaggle/working"))
CODE_DIR = Path(os.environ.get("ETHOSUTRA_CODE_DIR", "/tmp/ethosutra-code"))
FETCH_DIR = Path(os.environ.get("ETHOSUTRA_FETCH_DIR", "/tmp/ethosutra-models"))  # factory.FETCHED_MODELS
REPORT = WORKING / "job_report.json"
T0 = time.time()


def say(msg: str, **fields: object) -> None:
    extra = " ".join(f"{k}={v}" for k, v in fields.items())
    print(f"[ethosutra +{time.time() - T0:7.1f}s] {msg} {extra}", flush=True)


def write_report(report: dict) -> None:
    report["elapsed_seconds"] = round(time.time() - T0, 1)
    REPORT.write_text(json.dumps(report, indent=2, default=str), encoding="utf-8")


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def load_bundle(expected_sha: str) -> Path:
    # the dataset keeps several content-addressed bundles; use the one whose hash is this job's
    zips = sorted(INPUT.rglob("ethosutra-bundle*.ezip"))
    if not zips:
        raise RuntimeError(f"bundle not found under {INPUT}: {[str(p) for p in INPUT.rglob('*')][:40]}")
    found = {}
    for cand in zips:
        found[cand.name] = sha256_file(cand)
        if found[cand.name] == expected_sha:
            z, actual = cand, found[cand.name]
            break
    else:
        seen = {k: v[:16] for k, v in found.items()}
        raise RuntimeError(f"bundle hash mismatch: expected {expected_sha[:16]}, found {seen}")
    if CODE_DIR.exists():
        shutil.rmtree(CODE_DIR)
    with zipfile.ZipFile(z) as zf:
        zf.extractall(CODE_DIR)
    sys.path.insert(0, str(CODE_DIR / "src"))
    os.environ["ETHOSUTRA_ROOT"] = str(CODE_DIR)
    say("bundle loaded", path=z, sha=actual[:12])
    return CODE_DIR


def gpu_info() -> dict:
    try:
        import torch

        return {
            "cuda": torch.cuda.is_available(),
            "devices": [torch.cuda.get_device_name(i) for i in range(torch.cuda.device_count())],
            "torch": torch.__version__,
        }
    except Exception as exc:
        return {"error": str(exc)}


def run_benchmark(job: dict, report: dict) -> None:
    import gc

    import torch

    from ethosutra.experiments.config import ModelConfig
    from ethosutra.experiments.factory import build_provider
    from ethosutra.inference.benchmark import build_prompt_set
    from ethosutra.inference.benchmark import run_benchmark as bench

    payload = job["payload"]
    prompt_set = build_prompt_set(CODE_DIR, **payload.get("prompt_set", {}))
    report["prompt_set_sizes"] = {k: len(v) for k, v in prompt_set.items()}
    report["models"] = {}
    # leave time to write the report and for Kaggle to save the outputs
    deadline = T0 + job["wall_seconds"] - payload.get("margin_seconds", 300)
    for m in payload["models"]:
        name = m["model_id"]
        if time.time() > deadline - m.get("reserve_seconds", 600):
            report["models"][name] = {"skipped": "wall-clock budget"}
            continue
        say("benchmarking", model=name)
        t = time.time()
        model_deadline = min(deadline, t + m.get("max_seconds", 10**9))
        # filled in place phase by phase: an error keeps what was already measured (bench-002 lost it all)
        res: dict = {}
        report["models"][name] = res

        def phase_done(phase: str, name: str = name, t: float = t) -> None:
            say("phase done", model=name, phase=phase, seconds=round(time.time() - t, 1))
            write_report(report)

        provider = None
        try:
            provider = build_provider(ModelConfig(provider="transformers", **m["model"]))
            say("model loaded", model=name, seconds=round(time.time() - t, 1))
            bench(
                provider,
                prompt_set,
                batch_sizes=tuple(m.get("batch_sizes", (8, 16, 32))),
                max_new_tokens=payload.get("max_new_tokens", 350),
                temperature=payload.get("temperature", 0.7),
                top_p=payload.get("top_p", 0.9),
                deadline=model_deadline,
                attention=m.get("attention"),
                report=res,
                on_phase=phase_done,
            )
        except Exception as exc:
            res["error"] = f"{type(exc).__name__}: {exc}"
            res["traceback"] = traceback.format_exc()
            if provider is not None:
                with contextlib.suppress(Exception):  # the device may be unusable after the error
                    res["provider_after"] = provider.info()
        finally:
            # Release this model before the next one loads. bench-002: after a failure the old provider
            # was still bound here, so the next 4B model ran out of memory while loading.
            if provider is not None:
                provider.close()
            provider = None
        res["wall_seconds"] = round(time.time() - t, 1)
        gc.collect()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
            res["vram_after_release_gb"] = [
                round(torch.cuda.memory_allocated(d) / 1e9, 2) for d in range(torch.cuda.device_count())
            ]
        write_report(report)
        say("model done", model=name, seconds=round(time.time() - t, 1))


def git_blob_sha1(p: Path) -> str:
    h = hashlib.sha1()
    h.update(b"blob %d\0" % p.stat().st_size)
    with p.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def fetch_model(job: dict, report: dict) -> None:
    """Download ``repo`` at the pinned ``revision`` into the kernel output and verify every file."""
    manifest = fetch_verified(job["payload"], WORKING / "models" / job["payload"]["name"])
    report["model"] = {k: v for k, v in manifest.items() if k != "files"}
    report["download_seconds"] = manifest["download_seconds"]


def prefetch(job: dict, report: dict) -> None:
    """Fetch the job's pinned model snapshots (``payload.fetch``) into FETCH_DIR before any model loads."""
    fetched = {}
    for payload in job["payload"].get("fetch", []):
        manifest = fetch_verified(payload, FETCH_DIR / payload["name"])
        fetched[payload["name"]] = {k: v for k, v in manifest.items() if k not in ("files", "verification")}
        report["fetched_models"] = fetched
        write_report(report)


def fetch_verified(payload: dict, dest: Path) -> dict:
    """Download ``repo`` at the pinned ``revision`` into ``dest``; raise unless every file verifies."""
    from huggingface_hub import snapshot_download

    files = payload["files"]  # [{path, size, sha256 | git_sha1}]
    t = time.time()
    snapshot_download(
        repo_id=payload["repo"],
        revision=payload["revision"],
        local_dir=str(dest),
        allow_patterns=[f["path"] for f in files],
    )
    say("downloaded", repo=payload["repo"], seconds=round(time.time() - t, 1))
    shutil.rmtree(dest / ".cache", ignore_errors=True)
    checks = []
    for f in files:
        p = dest / f["path"]
        entry = {"path": f["path"], "exists": p.exists()}
        if p.exists():
            entry["size_ok"] = p.stat().st_size == f["size"]
            if f.get("sha256"):
                entry["hash_ok"] = sha256_file(p) == f["sha256"]
            else:
                entry["hash_ok"] = git_blob_sha1(p) == f["git_sha1"]
        checks.append(entry)
    bad = [c for c in checks if not (c["exists"] and c.get("size_ok") and c.get("hash_ok"))]
    manifest = {
        "repo": payload["repo"],
        "revision": payload["revision"],
        "license": payload.get("license"),
        "files": files,
        "verification": checks,
        "verified": not bad,
        "download_seconds": round(time.time() - t, 1),
    }
    (dest / "ethosutra_model_manifest.json").write_text(json.dumps(manifest, indent=2), "utf-8")
    if bad:
        # never leave unverified weights behind as an attachable output
        for child in dest.iterdir():
            if child.is_dir():
                shutil.rmtree(child)
            elif child.name != "ethosutra_model_manifest.json":
                child.unlink()
        raise RuntimeError(f"verification failed for {[c['path'] for c in bad]}")
    say("verified", name=payload["name"], files=len(checks))
    return manifest


def probe(job: dict, report: dict) -> None:
    from ethosutra.experiments.config import ModelConfig
    from ethosutra.experiments.factory import find_model_dir

    tree = []
    for p in sorted(INPUT.rglob("*")):
        rel = p.relative_to(INPUT)
        if len(rel.parts) <= 6:
            tree.append(f"{rel.as_posix()}{'/' if p.is_dir() else ''} {p.stat().st_size if p.is_file() else ''}")
    report["input_tree"] = tree[:400]
    resolved = {}
    for m in job["payload"].get("models", []):
        try:
            resolved[m["model_id"]] = str(find_model_dir(ModelConfig(provider="transformers", **m)))
        except Exception as exc:
            resolved[m["model_id"]] = f"ERROR {type(exc).__name__}: {exc}"
    report["resolved_models"] = resolved
    say("probe done", entries=len(tree), resolved=resolved)


def find_previous_run(run_id: str) -> Path | None:
    for man in INPUT.rglob("manifest.json"):
        try:
            data = json.loads(man.read_text("utf-8"))
        except Exception:
            continue
        if data.get("run_id") == run_id and (man.parent / "events.sqlite").exists():
            return man.parent
    return None


def run_simulation(job: dict, report: dict) -> None:
    from ethosutra.experiments.config import ExperimentConfig
    from ethosutra.experiments.factory import run_experiment
    from ethosutra.persistence.snapshot import replay_society
    from ethosutra.persistence.store import SQLiteEventStore
    from ethosutra.simulation.rules import Rules

    payload = job["payload"]
    data = dict(payload["config"])
    run_dir = WORKING / "run"
    resume = bool(payload.get("resume"))
    if resume:
        prev = find_previous_run(data["id"])
        if prev is None:
            raise RuntimeError(f"resume requested but no previous output for run {data['id']} is attached")
        shutil.copytree(prev, run_dir, dirs_exist_ok=True)
        say("previous run copied", source=prev)
    # the wall-clock chunk limit leaves time for the final checkpoint, verification and upload
    margin = payload.get("margin_seconds", 900)
    budget = dict(data.get("budget", {}))
    budget["max_wall_seconds"] = max(300, int(job["wall_seconds"] - (time.time() - T0) - margin))
    data["budget"] = budget
    cfg = ExperimentConfig.model_validate(data)
    if resume:
        # the stored config must match exactly, except for the per-chunk wall budget
        stored = ExperimentConfig.from_yaml(run_dir / "config.yaml")
        cfg = stored.model_copy(update={"budget": cfg.budget})
    result, runner = run_experiment(cfg, run_dir, resume=resume, echo=True)
    report["result"] = {
        "status": result.status,
        "ticks": result.ticks,
        "days": result.days,
        "wall_seconds": round(result.wall_seconds, 1),
    }
    report["usage"] = runner.policy.usage()
    provider = getattr(runner.policy, "provider", None)
    if provider is not None:
        report["provider"] = provider.info()
    store = SQLiteEventStore(run_dir / "events.sqlite")
    rules = Rules(cfg.world.physics)
    verified = {}
    for sid in store.societies():
        st = replay_society(store, sid, rules, verify_hashes=True)
        verified[sid] = {"tick": st.tick, "state_hash": st.state_hash()}
    store.close()
    report["replay_verification"] = verified
    try:
        from ethosutra.analytics.validation import render_markdown, validation_report

        vrep = validation_report(run_dir)
        (WORKING / "validation_report.json").write_text(json.dumps(vrep, indent=2, ensure_ascii=False), "utf-8")
        (WORKING / "experiment_report.md").write_text(render_markdown(vrep), "utf-8")
        if sum(1 for r in vrep["societies"].values() if r.get("treatment") == "control") >= 2:
            from ethosutra.analytics.compare import compare, render_comparison

            cmp = compare(vrep)
            (WORKING / "comparison.json").write_text(json.dumps(cmp, indent=2), "utf-8")
            (WORKING / "comparison.md").write_text(render_comparison(cmp), "utf-8")
    except Exception as exc:  # the report is a convenience; the run itself is already saved
        report["validation_report_error"] = f"{type(exc).__name__}: {exc}"
    say("simulation chunk done", **report["result"])


def main() -> int:
    job = json.loads(JOB_JSON)
    report: dict = {"job": job.get("job"), "kind": job.get("kind"), "status": "running", "started_unix": T0}
    write_report(report)
    try:
        load_bundle(job["bundle_sha256"])
        report["gpu"] = gpu_info()
        say("gpu", **report["gpu"])
        if job["kind"] in ("benchmark", "simulate"):
            prefetch(job, report)
        if job["kind"] == "benchmark":
            run_benchmark(job, report)
        elif job["kind"] == "simulate":
            run_simulation(job, report)
        elif job["kind"] == "fetch_model":
            fetch_model(job, report)
        elif job["kind"] == "probe":
            probe(job, report)
        else:
            raise RuntimeError(f"unknown job kind {job['kind']!r}")
        report["status"] = "ok"
    except Exception as exc:
        report["status"] = "error"
        report["error"] = f"{type(exc).__name__}: {exc}"
        report["traceback"] = traceback.format_exc()
        say("job failed", error=report["error"])
    write_report(report)
    say("job finished", status=report["status"])
    return 0  # never fail the kernel: outputs (and the report) must be saved


if __name__ == "__main__":
    sys.exit(main())
