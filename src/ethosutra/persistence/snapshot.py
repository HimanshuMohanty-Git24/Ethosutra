"""State snapshots (checkpoints) and replay.

A snapshot is the canonical JSON of a full SocietyState (memories included),
gzip-compressed and written atomically (temp file + fsync + rename). Its
SHA-256 and the state hash are recorded in the event store. Restoration
verifies both before the state is trusted (MasterPrompt §35).

Replay modes (MasterPrompt §25):
1. ``replay_society`` — deterministic reconstruction from recorded events
   (no RNG, no model): verifies recorded state hashes along the way.
2. Decision replay — re-running the engine with recorded decisions
   (``ethosutra.inference.recorded``) to verify engine determinism.
3. Fresh inference replication — a new run; not expected to be identical.
"""

from __future__ import annotations

import gzip
import hashlib
import json
import os
from pathlib import Path
from typing import Any

from ethosutra.core.canonical import canonical_bytes
from ethosutra.events.reducers import apply_event
from ethosutra.persistence.store import SQLiteEventStore
from ethosutra.simulation.rules import Rules
from ethosutra.simulation.state import SocietyState


class SnapshotError(RuntimeError):
    pass


class ReplayMismatch(RuntimeError):
    pass


def write_snapshot(state: SocietyState, path: str | Path, *, sseq: int) -> dict[str, Any]:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    body = {
        "format": "ethosutra.snapshot/1",
        "sseq": sseq,
        "state_hash": state.state_hash(),
        "state": state.to_dict(include_memories=True),
    }
    raw = gzip.compress(canonical_bytes(body), compresslevel=6, mtime=0)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with open(tmp, "wb") as fh:
        fh.write(raw)
        fh.flush()
        os.fsync(fh.fileno())
    os.replace(tmp, path)
    return {
        "path": str(path),
        "file_sha256": hashlib.sha256(raw).hexdigest(),
        "state_hash": body["state_hash"],
        "sseq": sseq,
        "tick": state.tick,
    }


def read_snapshot(
    path: str | Path, *, expected_sha256: str | None = None, expected_state_hash: str | None = None
) -> tuple[SocietyState, int]:
    raw = Path(path).read_bytes()
    digest = hashlib.sha256(raw).hexdigest()
    if expected_sha256 is not None and digest != expected_sha256:
        raise SnapshotError(f"snapshot file hash mismatch for {path}")
    body = json.loads(gzip.decompress(raw))
    if body.get("format") != "ethosutra.snapshot/1":
        raise SnapshotError("unknown snapshot format")
    state = SocietyState.from_dict(body["state"])
    actual = state.state_hash()
    if actual != body["state_hash"]:
        raise SnapshotError("snapshot content does not match its embedded state hash")
    if expected_state_hash is not None and actual != expected_state_hash:
        raise SnapshotError("snapshot state hash differs from the recorded checkpoint")
    return state, int(body["sseq"])


def replay_society(
    store: SQLiteEventStore,
    society: str,
    rules: Rules,
    *,
    start: tuple[SocietyState, int] | None = None,
    upto_sseq: int | None = None,
    verify_hashes: bool = True,
) -> SocietyState:
    """Reconstruct a society's state by folding its recorded events."""
    if start is None:
        state, after = SocietyState(society_id=society), 0
    else:
        state, after = start
    checks = {sseq: (tick, h) for tick, sseq, h in store.hashes(society)} if verify_hashes else {}
    last = after
    for ev in store.iter_events(society, after_sseq=after, upto_sseq=upto_sseq):
        apply_event(state, ev, rules)
        last = ev.sseq or last
        if ev.sseq in checks:
            tick, expected = checks[ev.sseq]
            if state.tick == tick and state.state_hash() != expected:
                raise ReplayMismatch(f"{society}: state hash mismatch at tick {tick} (sseq {ev.sseq})")
    _ = last
    return state


def restore_latest(store: SQLiteEventStore, society: str, rules: Rules, base_dir: str | Path) -> SocietyState:
    """Restore from the newest verified checkpoint and replay subsequent events."""
    cps = store.latest_checkpoints()
    cp = cps.get(society)
    start = None
    if cp is not None:
        p = Path(cp["path"])
        if not p.is_absolute():
            p = Path(base_dir) / p
        start = read_snapshot(p, expected_sha256=cp["file_sha256"], expected_state_hash=cp["state_hash"])
    return replay_society(store, society, rules, start=start)
