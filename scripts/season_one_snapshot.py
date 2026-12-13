"""A local, self-contained snapshot of Season One: code, history, run archives, Laya weights and environment.

A Git tag preserves only tracked files. The run archives (``artifacts/``) are ignored by Git, and the pinned Laya
weights live outside the repository, so this script copies them into a dated folder outside the repository and
records a SHA-256 checksum for every file, inside and outside the bundles. Nothing is uploaded anywhere.

    uv run python scripts/season_one_snapshot.py --tag season-one --dest <backup-dir>/season-one

Writes into ``--dest``:

- ``ethosutra-all-refs.bundle``: ``git bundle`` of every branch and tag (the full history, restorable with
  ``git clone``);
- ``source-<tag>.tar.gz``: ``git archive`` of the tagged tree;
- ``artifacts.tar.gz``: ``artifacts/runs`` and ``artifacts/remote`` as they are on disk (SQLite archives with
  their WAL files);
- ``artifacts-files.sha256``: a checksum of every file inside ``artifacts.tar.gz`` before archiving;
- ``laya-<revision>.tar``: the pinned Laya weights (Apache-2.0), checked against their pinned SHA-256;
- ``environment.json``, ``runs.json``: the environment, and every run's state, gates and event chain head;
- ``SHA256SUMS``: a checksum of every file above;
- ``RESTORE.md``: how to restore and check.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import platform
import sqlite3
import subprocess
import sys
import tarfile
import time
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]


def _run(*cmd: str) -> str:
    try:
        return subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True, check=True).stdout.strip()
    except (OSError, subprocess.CalledProcessError) as e:
        return f"unavailable ({type(e).__name__})"


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(8 * 1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def _environment(tag: str) -> dict[str, Any]:
    return {
        "created_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "tag": tag,
        "tag_commit": _run("git", "rev-list", "-n", "1", tag),
        "head_commit": _run("git", "rev-parse", "HEAD"),
        "python": sys.version,
        "platform": platform.platform(),
        "uv": _run("uv", "--version"),
        "node": _run("node", "--version"),
        "codex_cli": _run("codex", "--version"),
        "packages": _run("uv", "pip", "freeze").splitlines(),
        "uv_lock_sha256": _sha256(ROOT / "uv.lock"),
    }


def _runs() -> dict[str, Any]:
    out: dict[str, Any] = {}
    for d in sorted((ROOT / "artifacts" / "runs" / "v3").iterdir()):
        db_path = d / "archive.sqlite"
        if not db_path.exists():
            continue
        db = sqlite3.connect(f"file:{db_path.as_posix()}?mode=ro", uri=True)
        n, last, head = db.execute(
            "SELECT COUNT(*), MAX(seq), (SELECT h FROM events ORDER BY seq DESC LIMIT 1) FROM events"
        ).fetchone()
        check = db.execute("PRAGMA quick_check").fetchone()[0]
        db.close()
        status = json.loads((d / "status.json").read_text(encoding="utf-8")) if (d / "status.json").exists() else {}
        gates_p = d / "evaluation" / "gates.json"
        gates = json.loads(gates_p.read_text(encoding="utf-8")).get("gates", {}) if gates_p.exists() else {}
        out[d.name] = {
            "state": status.get("state"),
            "events": n,
            "last_seq": last,
            "chain_head": head,
            "sqlite_quick_check": check,
            "gates_all_ok": gates.get("all_ok"),
        }
    for d in sorted((ROOT / "artifacts" / "runs").iterdir()):
        if d.is_dir() and d.name != "v3":
            out[d.name] = {"kind": "V2 universe", "files": sum(1 for p in d.rglob("*") if p.is_file())}
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--tag", required=True)
    ap.add_argument("--dest", type=Path, required=True)
    a = ap.parse_args()
    dest: Path = a.dest.resolve()
    if ROOT in dest.parents or dest == ROOT:
        raise SystemExit("the snapshot must be outside the repository")
    if _run("git", "rev-parse", "-q", "--verify", f"refs/tags/{a.tag}").startswith("unavailable"):
        raise SystemExit(f"no tag {a.tag!r}")
    dest.mkdir(parents=True, exist_ok=False)

    print("git bundle and source archive", flush=True)
    subprocess.run(["git", "bundle", "create", str(dest / "ethosutra-all-refs.bundle"), "--all"], cwd=ROOT, check=True)
    subprocess.run(
        [
            "git",
            "archive",
            "--format=tar.gz",
            f"--prefix=ethosutra-{a.tag}/",
            "-o",
            str(dest / f"source-{a.tag}.tar.gz"),
            a.tag,
        ],
        cwd=ROOT,
        check=True,
    )

    print("run archives", flush=True)
    roots = [ROOT / "artifacts" / "runs", ROOT / "artifacts" / "remote"]
    files = sorted(p for r in roots if r.exists() for p in r.rglob("*") if p.is_file())
    with (dest / "artifacts-files.sha256").open("w", encoding="utf-8", newline="\n") as f:
        for p in files:
            f.write(f"{_sha256(p)}  {p.relative_to(ROOT).as_posix()}\n")
    with tarfile.open(dest / "artifacts.tar.gz", "w:gz", compresslevel=6) as tar:
        for p in files:
            tar.add(p, arcname=p.relative_to(ROOT).as_posix())

    print("Laya weights", flush=True)
    sys.path.insert(0, str(ROOT / "src"))
    from ethosutra.v3.laya import LAYA_REVISION, LAYA_SHA256, default_model_dir  # noqa: PLC0415

    model_dir = default_model_dir()
    laya: dict[str, Any] = {"revision": LAYA_REVISION, "pinned_sha256": LAYA_SHA256, "dir": str(model_dir)}
    if model_dir.exists():
        weights = sorted(p for p in model_dir.rglob("*") if p.is_file())
        laya["files"] = {p.relative_to(model_dir).as_posix(): _sha256(p) for p in weights}
        laya["pinned_weights_found"] = LAYA_SHA256 in laya["files"].values()
        with tarfile.open(dest / f"laya-{LAYA_REVISION[:7]}.tar", "w") as tar:
            for p in weights:
                tar.add(p, arcname=f"laya-{LAYA_REVISION[:7]}/{p.relative_to(model_dir).as_posix()}")
    else:
        laya["missing"] = True

    env = _environment(a.tag)
    env["laya"] = laya
    (dest / "environment.json").write_text(json.dumps(env, indent=2) + "\n", encoding="utf-8", newline="\n")
    (dest / "runs.json").write_text(json.dumps(_runs(), indent=2) + "\n", encoding="utf-8", newline="\n")
    (dest / "RESTORE.md").write_text(RESTORE.format(tag=a.tag, rev=LAYA_REVISION[:7]), encoding="utf-8", newline="\n")
    sums = [f"{_sha256(p)}  {p.name}" for p in sorted(dest.iterdir()) if p.is_file() and p.name != "SHA256SUMS"]
    (dest / "SHA256SUMS").write_text("\n".join(sums) + "\n", encoding="utf-8", newline="\n")
    print("\n".join(sums))
    print(f"snapshot written to {dest}")


RESTORE = """# Restoring the Ethosutra Season One snapshot

1. Check the files: `sha256sum -c SHA256SUMS` (Git Bash) in this folder.
2. Code and history: `git clone ethosutra-all-refs.bundle ethosutra`, then `git -C ethosutra checkout {tag}`.
   (`source-{tag}.tar.gz` is the same tree without history.)
3. Environment: in the clone, `uv sync` (Python and packages pinned by `uv.lock`; `environment.json` lists the
   versions used). For the dashboard bundle nothing needs building: it is committed in `src/ethosutra/live/static`.
4. Run archives: extract `artifacts.tar.gz` into the clone's root, so that `artifacts/runs/v3/<run>/` exists.
   Check them: `sha256sum -c artifacts-files.sha256` from the clone's root.
5. Laya weights: extract `laya-{rev}.tar` and point `ETHOSUTRA_LAYA_DIR` at the extracted `laya-{rev}` folder
   (or place it at `%LOCALAPPDATA%/ethosutra/models/laya-{rev}`). The code refuses weights whose SHA-256 differs
   from the pinned one.
6. Explore without inference: `uv run ethosutra replay v3-chronicles-002` (any run id; read-only).
7. Re-check a run: `uv run ethosutra chronicles verify v3-chronicles-002 --years 10` (replays from genesis with the
   recorded model replies; no model call).
"""


if __name__ == "__main__":
    main()
