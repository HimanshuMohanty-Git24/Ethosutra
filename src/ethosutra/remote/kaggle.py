"""Kaggle execution: code bundle, private dataset, kernel jobs, ledger (MasterPrompt §31-§32).

Workflow::

    bundle = build_bundle()                       # deterministic zip of code + corpus
    push_bundle(bundle)                           # private dataset <user>/ethosutra-bundle
    job = prepare_job("bench-001", kind="benchmark", payload={...})
    submit(job)                                   # kaggle kernels push (private kernel)
    status(job) / fetch(job)                      # poll; download outputs into artifacts/remote/<job>/output

Safety: datasets and kernels are always private (no ``--public``); credentials are
never read or printed — the Kaggle CLI handles authentication. Every submission is
appended to ``artifacts/remote/jobs.jsonl`` *before* it is pushed, so a crashed
session still knows what is running. The compute cap is enforced by
:func:`check_quota` against the ledger before pushing.
"""

from __future__ import annotations

import hashlib
import json
import re
import shutil
import subprocess
import time
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from ethosutra.experiments.factory import project_root

BUNDLE_DATASET = "ethosutra-bundle"
# Bundles are content-addressed ("ethosutra-bundle-<sha12>.ezip"; not ".zip": Kaggle may auto-extract
# archives) and the private dataset keeps every recent bundle, so a job that is still queued when a
# newer bundle is pushed still finds its own file. The entry script picks the file whose SHA-256
# matches the job. "ethosutra-bundle.ezip" is the single-file name used before content addressing.
BUNDLE_PREFIX = "ethosutra-bundle"
BUNDLE_LEGACY = "ethosutra-bundle.ezip"
BUNDLES_KEPT = 40
ENTRY_TEMPLATE = Path("infrastructure/kaggle/runner/entry.py")
BUNDLE_INCLUDE = (
    "src/ethosutra",
    "corpora/processed",
    "corpora/manifests/corpus.json",
    "corpora/anonymization.yaml",
    "configs",
    "pyproject.toml",
)
ZIP_TIME = (2026, 1, 1, 0, 0, 0)


class RemoteError(RuntimeError):
    pass


def _run(args: list[str], *, cwd: Path | None = None, timeout: int = 600) -> str:
    proc = subprocess.run(
        args,
        capture_output=True,
        text=True,
        encoding="utf-8",  # the CLI emits UTF-8; the Windows default codepage cannot decode it
        errors="replace",
        timeout=timeout,
        cwd=cwd,
        check=False,
    )
    out = (proc.stdout or "") + (proc.stderr or "")
    if proc.returncode != 0:
        raise RemoteError(f"{' '.join(args[:3])} failed ({proc.returncode}): {out.strip()[:800]}")
    return out


def username() -> str:
    out = _run(["kaggle", "config", "view"], timeout=60)
    m = re.search(r"username:\s*(\S+)", out)
    if not m or m.group(1) in ("None", ""):
        raise RemoteError("Kaggle username not configured (run `kaggle config view`)")
    return m.group(1)


def remote_dir(root: Path | None = None) -> Path:
    d = (root or project_root()) / "artifacts" / "remote"
    d.mkdir(parents=True, exist_ok=True)
    return d


# ----------------------------------------------------------------------------- bundle
@dataclass(frozen=True)
class Bundle:
    path: Path
    sha256: str
    files: int
    git_commit: str | None


def build_bundle(root: Path | None = None, out_dir: Path | None = None) -> Bundle:
    """Deterministic zip (sorted entries, fixed timestamps) of everything a remote run needs."""
    from ethosutra.experiments.runner import git_commit  # noqa: PLC0415

    root = root or project_root()
    out_dir = out_dir or remote_dir(root) / "bundle"
    if out_dir.exists():
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True)
    paths: list[Path] = []
    for inc in BUNDLE_INCLUDE:
        p = root / inc
        if p.is_file():
            paths.append(p)
        elif p.is_dir():
            paths.extend(f for f in p.rglob("*") if f.is_file() and "__pycache__" not in f.parts)
    paths = sorted(set(paths), key=lambda f: f.relative_to(root).as_posix())
    zpath = out_dir / f"{BUNDLE_PREFIX}-building.ezip"
    with zipfile.ZipFile(zpath, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for f in paths:
            info = zipfile.ZipInfo(f.relative_to(root).as_posix(), date_time=ZIP_TIME)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            zf.writestr(info, f.read_bytes())
    digest = hashlib.sha256(zpath.read_bytes()).hexdigest()
    final = zpath.with_name(f"{BUNDLE_PREFIX}-{digest[:12]}.ezip")
    zpath.replace(final)
    commit = git_commit(root)
    (out_dir / "bundle_manifest.json").write_text(
        json.dumps({"bundle": final.name, "sha256": digest, "files": len(paths), "git_commit": commit}, indent=2),
        "utf-8",
    )
    return Bundle(final, digest, len(paths), commit)


def remote_bundle_files(ref: str) -> set[str]:
    """Names of the bundle archives in the live version of the dataset."""
    out = _run(["kaggle", "datasets", "files", ref, "--csv", "--page-size", "200"], timeout=120)
    return {
        line.split(",", 1)[0]
        for line in out.splitlines()
        if line.startswith(BUNDLE_PREFIX) and line.split(",", 1)[0].endswith(".ezip")
    }


def push_bundle(bundle: Bundle, *, wait: bool = True) -> str:
    """Create or version the private bundle dataset; returns its ref."""
    user = username()
    ref = f"{user}/{BUNDLE_DATASET}"
    # The dataset directory accumulates bundles across pushes. Each push uploads a complete new version,
    # and queued kernels mount the latest one, so a file missing locally is deleted for every job still
    # waiting to run. BUNDLE_LEGACY (jobs pushed before content addressing) lives here permanently and is
    # never pruned: the prune glob below does not match it.
    ds = remote_dir() / "bundle-dataset"
    ds.mkdir(parents=True, exist_ok=True)
    shutil.copy2(bundle.path, ds / bundle.path.name)
    kept = sorted(ds.glob(f"{BUNDLE_PREFIX}-*.ezip"), key=lambda p: p.stat().st_mtime, reverse=True)
    pruned = {p.name for p in kept[BUNDLES_KEPT:]}
    exists = True
    try:
        _run(["kaggle", "datasets", "status", ref], timeout=120)
    except RemoteError:
        exists = False
    if exists:
        remote = remote_bundle_files(ref)
        lost = sorted(remote - {p.name for p in ds.glob("*.ezip")} - pruned)
        if lost:
            raise RemoteError(
                f"refusing to version {ref}: {lost} are in the live dataset but missing from {ds}; "
                "restore them first (`kaggle datasets download`), or queued jobs lose their code"
            )
    for name in pruned:
        (ds / name).unlink()
    meta = {"title": BUNDLE_DATASET, "id": ref, "licenses": [{"name": "other"}]}
    (ds / "dataset-metadata.json").write_text(json.dumps(meta, indent=2), "utf-8")
    if exists:
        _run(["kaggle", "datasets", "version", "-p", str(ds), "-m", f"bundle {bundle.sha256[:12]}"])
    else:
        _run(["kaggle", "datasets", "create", "-p", str(ds)])  # private by default
    if wait:
        for _ in range(60):
            st = _run(["kaggle", "datasets", "status", ref], timeout=120).strip().lower()
            if "ready" in st:
                break
            time.sleep(10)
        else:
            raise RemoteError(f"dataset {ref} did not become ready")
    return ref


def resolve_payload(job_spec: dict[str, Any], root: Path | None = None) -> dict[str, Any]:
    """Expand a job spec's payload: embed the validated experiment config and pinned fetch payloads.

    ``config_file`` (simulate) becomes ``config`` + ``config_hash``. ``fetch_specs`` (benchmark,
    simulate) lists fetch_model job specs whose pinned, hash-listed payloads the job downloads itself
    before loading models; that needs ``internet: true``.
    """
    import yaml  # noqa: PLC0415

    root = root or project_root()
    payload = dict(job_spec["payload"])
    if "config_file" in payload:
        from ethosutra.experiments.config import ExperimentConfig  # noqa: PLC0415

        exp = ExperimentConfig.from_yaml(root / payload.pop("config_file"))
        payload["config"] = exp.model_dump(mode="json")
        payload["config_hash"] = exp.config_hash()
    specs = payload.pop("fetch_specs", [])
    if specs:
        if not job_spec.get("internet"):
            raise RemoteError("fetch_specs need `internet: true` in the job spec")
        fetch = []
        for rel in specs:
            fs = yaml.safe_load((root / rel).read_text("utf-8"))
            if fs.get("kind") != "fetch_model" or not fs["payload"].get("files"):
                raise RemoteError(f"{rel} is not a fetch_model spec with pinned files")
            if not all(f.get("sha256") or f.get("git_sha1") for f in fs["payload"]["files"]):
                raise RemoteError(f"{rel} lists a file without a hash")
            fetch.append(fs["payload"])
        payload["fetch"] = fetch
    return payload


# ----------------------------------------------------------------------------- models
HF_API = "https://huggingface.co/api/models"
HF_USER_AGENT = "ethosutra-research-client/0.1"
HF_SKIP = (".gitattributes",)


def _hf_get(url: str) -> Any:
    import urllib.request  # noqa: PLC0415

    req = urllib.request.Request(url, headers={"User-Agent": HF_USER_AGENT})
    with urllib.request.urlopen(req, timeout=60) as resp:
        return json.loads(resp.read().decode("utf-8"))


def hf_fetch_payload(repo: str, *, name: str, revision: str = "main") -> dict[str, Any]:
    """Pin ``revision`` to a commit and record the hub's hash for every file (fetch_model payload)."""
    info = _hf_get(f"{HF_API}/{repo}/revision/{revision}")
    if info.get("gated") not in (False, None):
        raise RemoteError(f"{repo} is gated: accepting its licence requires the user's explicit approval")
    sha = info["sha"]
    tree = _hf_get(f"{HF_API}/{repo}/tree/{sha}")
    files = []
    for f in sorted(tree, key=lambda x: x["path"]):
        if f.get("type") != "file" or f["path"] in HF_SKIP:
            continue
        lfs = f.get("lfs") or {}
        entry: dict[str, Any] = {"path": f["path"], "size": int(f["size"])}
        if lfs.get("oid"):
            entry["sha256"] = lfs["oid"]
        else:
            entry["git_sha1"] = f["oid"]
        files.append(entry)
    card = info.get("cardData") or {}
    return {
        "repo": repo,
        "revision": sha,
        "name": name,
        "license": card.get("license"),
        "files": files,
        "total_bytes": sum(f["size"] for f in files),
    }


# ----------------------------------------------------------------------------- jobs
def ledger_path(root: Path | None = None) -> Path:
    return remote_dir(root) / "jobs.jsonl"


def read_ledger(root: Path | None = None) -> list[dict[str, Any]]:
    p = ledger_path(root)
    if not p.exists():
        return []
    return [json.loads(line) for line in p.read_text("utf-8").splitlines() if line.strip()]


def append_ledger(entry: dict[str, Any], root: Path | None = None) -> None:
    with ledger_path(root).open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(entry, sort_keys=True) + "\n")


def quota() -> dict[str, float]:
    out = _run(["kaggle", "quota"], timeout=120)
    m = re.search(r"GPU\s+([\d.]+)h\s+([\d.]+)h\s+([\d.]+)h", out)
    if not m:
        raise RemoteError(f"could not parse `kaggle quota` output: {out[:300]}")
    return {"used": float(m.group(1)), "remaining": float(m.group(2)), "total": float(m.group(3))}


def check_quota(planned_hours: float, *, campaign_cap_hours: float, campaign_used_hours: float) -> dict[str, Any]:
    """Refuse a submission that could exceed the campaign cap or 50 % of the remaining quota."""
    q = quota()
    cap = min(campaign_cap_hours, campaign_used_hours + 0.5 * q["remaining"])
    if campaign_used_hours + planned_hours > cap:
        raise RemoteError(
            f"planned {planned_hours:.2f} h would exceed the campaign cap ({campaign_used_hours:.2f} h used of "
            f"{cap:.2f} h); user approval is required"
        )
    return {"quota": q, "cap_hours": cap, "campaign_used_hours": campaign_used_hours, "planned_hours": planned_hours}


def render_entry(job: dict[str, Any], root: Path | None = None) -> str:
    """The entry script with the job description embedded (no other per-job code)."""
    template = ((root or project_root()) / ENTRY_TEMPLATE).read_text("utf-8")
    marker = 'JOB_JSON = r"""{}"""'
    if marker not in template:
        raise RemoteError("entry template lacks the JOB_JSON marker")
    text = json.dumps(job, sort_keys=True)
    if '"""' in text:
        raise RemoteError("job description may not contain triple quotes")
    return template.replace(marker, 'JOB_JSON = r"""' + text + '"""')


@dataclass(frozen=True)
class Job:
    name: str
    kernel_ref: str
    dir: Path
    gpu: bool = True
    wall_seconds: int | None = None


def prepare_job(
    name: str,
    *,
    kind: str,
    payload: dict[str, Any],
    bundle: Bundle,
    model_sources: list[str],
    kernel_sources: list[str] | None = None,
    wall_seconds: int,
    gpu: bool = True,
    internet: bool = False,
    root: Path | None = None,
) -> Job:
    """Write kernel-metadata.json and the generated entry script for a job.

    Internet stays off unless a job must download something (``fetch_model``); GPU
    jobs run offline against attached datasets, models and earlier kernel outputs.
    """
    root = root or project_root()
    if not re.fullmatch(r"[a-z0-9][a-z0-9\-]{2,40}", name):
        raise RemoteError("job names must be lowercase letters, digits and hyphens")
    user = username()
    slug = f"ethosutra-{name}"
    job_dir = remote_dir(root) / name
    job_dir.mkdir(parents=True, exist_ok=True)
    job = {
        "job": name,
        "kind": kind,
        "bundle_sha256": bundle.sha256,
        "git_commit": bundle.git_commit,
        "wall_seconds": wall_seconds,
        "payload": payload,
    }
    (job_dir / "entry.py").write_text(render_entry(job, root), "utf-8")
    ref = f"{user}/{slug}"
    meta = {
        "id": ref,
        "title": slug,
        "code_file": "entry.py",
        "language": "python",
        "kernel_type": "script",
        "is_private": True,
        "enable_gpu": gpu,
        "enable_tpu": False,
        "enable_internet": internet,
        "dataset_sources": [f"{user}/{BUNDLE_DATASET}"],
        "competition_sources": [],
        # specs say "{user}/ethosutra-<job>" so committed files never carry the account name
        "kernel_sources": [s.replace("{user}", user) for s in (kernel_sources or [])],
        "model_sources": model_sources,
    }
    (job_dir / "kernel-metadata.json").write_text(json.dumps(meta, indent=2), "utf-8")
    (job_dir / "job.json").write_text(json.dumps(job, indent=2, sort_keys=True), "utf-8")
    return Job(name, ref, job_dir, gpu, wall_seconds)


# Kaggle stops the session server-side after this many seconds beyond the job's own wall
# budget: a hard guard against a hung job silently draining the GPU quota.
TIMEOUT_GRACE_SECONDS = 600
ACCELERATOR = "NvidiaTeslaT4"  # "GPU T4 x2"


def submit(job: Job, *, purpose: str, planned_hours: float, root: Path | None = None) -> str:
    args = ["kaggle", "kernels", "push", "-p", str(job.dir)]
    if job.wall_seconds:
        args += ["-t", str(int(job.wall_seconds) + TIMEOUT_GRACE_SECONDS)]
    if job.gpu:
        args += ["--accelerator", ACCELERATOR]
    entry = {
        "job": job.name,
        "kernel": job.kernel_ref,
        "purpose": purpose,
        "accelerator": ACCELERATOR if job.gpu else "none",
        "planned_hours": planned_hours if job.gpu else 0.0,
        "submitted_unix": int(time.time()),
        "submitted": time.strftime("%Y-%m-%d %H:%M:%S"),
        "status": "submitting",
    }
    append_ledger(entry, root)
    out = _run(args, timeout=600)
    m = re.search(r"version\s+(\d+)", out, re.I)
    append_ledger(
        {**entry, "status": "submitted", "version": int(m.group(1)) if m else None, "push_output": out.strip()[:300]},
        root,
    )
    return out


def status(job: Job) -> str:
    out = _run(["kaggle", "kernels", "status", job.kernel_ref], timeout=120)
    m = re.search(r'status\s+"?([A-Za-z_.]+)"?', out)
    return (m.group(1) if m else out.strip()).split(".")[-1].lower()


def fetch(job: Job, pattern: str | None = None) -> Path:
    """Download a job's outputs; ``pattern`` (regex on file names) limits what is fetched."""
    dest = job.dir / "output"
    dest.mkdir(parents=True, exist_ok=True)
    args = ["kaggle", "kernels", "output", job.kernel_ref, "-p", str(dest), "-o"]
    if pattern:
        args += ["--file-pattern", pattern]
    _run(args, timeout=3600)
    return dest


# Kaggle bills the whole session (start-up, output saving), not just the script's runtime.
SESSION_OVERHEAD_SECONDS = 300


def record_result(job: Job, report: dict[str, Any] | None, root: Path | None = None) -> dict[str, Any]:
    """Append the finished job's outcome and its booked GPU hours to the ledger."""
    elapsed = float((report or {}).get("elapsed_seconds") or 0.0)
    entry = {
        "job": job.name,
        "kernel": job.kernel_ref,
        "status": "complete" if (report or {}).get("status") == "ok" else "failed",
        "job_status": (report or {}).get("status"),
        "error": (report or {}).get("error"),
        "runtime_seconds_reported": elapsed,
        "gpu_hours_measured": round((elapsed + SESSION_OVERHEAD_SECONDS) / 3600, 4) if job.gpu else 0.0,
        "recorded_unix": int(time.time()),
    }
    append_ledger(entry, root)
    return entry


def load_job(name: str, root: Path | None = None) -> Job:
    d = remote_dir(root) / name
    meta = json.loads((d / "kernel-metadata.json").read_text("utf-8"))
    job = json.loads((d / "job.json").read_text("utf-8")) if (d / "job.json").exists() else {}
    return Job(name, meta["id"], d, bool(meta.get("enable_gpu", True)), job.get("wall_seconds"))
