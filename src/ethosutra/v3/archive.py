"""ITIHASA: the V3 run archive (one SQLite file per run).

* ``events``: the append-only history. Every row carries ``h = sha256(previous h + canonical(event))``, so any
  later edit of a stored event breaks the chain (``verify_chain``).
* ``decisions``: every routed cognitive decision (external deliberation with prompt hash and raw output, Laya
  results, local fallbacks). Replays and resumes read these instead of calling models again.
* ``checkpoints``: the complete canonical world state (zlib) at the start of a day (day 1, every
  ``checkpoint_every_years``, and when a run pauses, stops, ends or goes extinct), with its hash and per-region
  hashes; ``hashes``: the yearly state and region hashes.
* ``frames``: monthly observatory frames (zlib JSON) for DRISHTI. Frames are derived views, never history.
"""

from __future__ import annotations

import hashlib
import json
import sqlite3
import zlib
from collections.abc import Iterator
from pathlib import Path
from typing import Any

from ethosutra.core.canonical import canonical_dumps, loose_dumps

SCHEMA = """
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS events (
  seq INTEGER PRIMARY KEY, t INTEGER NOT NULL, type TEXT NOT NULL, v INTEGER NOT NULL, region INTEGER NOT NULL,
  actors TEXT NOT NULL, cause TEXT, payload TEXT NOT NULL, h TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS events_t ON events(t);
CREATE INDEX IF NOT EXISTS events_type ON events(type, t);
CREATE INDEX IF NOT EXISTS events_region ON events(region, t);
CREATE TABLE IF NOT EXISTS decisions (id TEXT PRIMARY KEY, kind TEXT NOT NULL, t INTEGER NOT NULL,
  region INTEGER NOT NULL, data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS decisions_t ON decisions(t);
CREATE TABLE IF NOT EXISTS checkpoints (t INTEGER PRIMARY KEY, state BLOB NOT NULL, state_hash TEXT NOT NULL,
  region_hashes TEXT NOT NULL, event_seq INTEGER NOT NULL, chain TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS hashes (t INTEGER PRIMARY KEY, state_hash TEXT NOT NULL, region_hashes TEXT NOT NULL,
  event_seq INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS frames (t INTEGER PRIMARY KEY, data BLOB NOT NULL);
"""
GENESIS = "0" * 64


def event_hash(prev: str, ev: dict[str, Any]) -> str:
    body = canonical_dumps({k: ev[k] for k in ("t", "type", "v", "region", "actors", "cause", "payload")})
    return hashlib.sha256((prev + body).encode("utf-8")).hexdigest()


class Archive:
    def __init__(self, path: Path | str, *, readonly: bool = False) -> None:
        self.path = Path(path)
        if readonly:
            self.db = sqlite3.connect(f"file:{self.path.as_posix()}?mode=ro", uri=True, check_same_thread=False)
        else:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            self.db = sqlite3.connect(self.path, check_same_thread=False)
            self.db.execute("PRAGMA journal_mode=WAL")
            self.db.execute("PRAGMA synchronous=NORMAL")
            self.db.executescript(SCHEMA)
        self.readonly = readonly

    # -- meta ---------------------------------------------------------------------------------------
    def set_meta(self, key: str, value: Any) -> None:
        self.db.execute("INSERT OR REPLACE INTO meta(key, value) VALUES (?, ?)", (key, loose_dumps(value)))
        self.db.commit()

    def get_meta(self, key: str, default: Any = None) -> Any:
        row = self.db.execute("SELECT value FROM meta WHERE key=?", (key,)).fetchone()
        return json.loads(row[0]) if row else default

    # -- events -------------------------------------------------------------------------------------
    def last_event(self) -> tuple[int, str]:
        row = self.db.execute("SELECT seq, h FROM events ORDER BY seq DESC LIMIT 1").fetchone()
        return (int(row[0]), str(row[1])) if row else (0, GENESIS)

    def append_events(self, events: list[dict[str, Any]]) -> tuple[int, str]:
        seq, h = self.last_event()
        rows = []
        for ev in events:
            seq += 1
            h = event_hash(h, ev)
            rows.append(
                (
                    seq,
                    ev["t"],
                    ev["type"],
                    ev["v"],
                    ev["region"],
                    canonical_dumps(ev["actors"]),
                    ev["cause"],
                    canonical_dumps(ev["payload"]),
                    h,
                )
            )
        self.db.executemany("INSERT INTO events VALUES (?,?,?,?,?,?,?,?,?)", rows)
        self.db.commit()
        return seq, h

    def truncate_events_after(self, seq: int) -> None:
        """Drop events recorded after a checkpoint (used when resuming: they are re-generated identically)."""
        self.db.execute("DELETE FROM events WHERE seq > ?", (seq,))
        self.db.commit()

    def events(
        self,
        *,
        t0: int | None = None,
        t1: int | None = None,
        types: list[str] | None = None,
        exclude_types: list[str] | None = None,
        region: int | None = None,
        actor: str | None = None,
        limit: int = 1000,
        offset: int = 0,
        descending: bool = False,
    ) -> list[dict[str, Any]]:
        q = "SELECT seq, t, type, v, region, actors, cause, payload FROM events WHERE 1=1"
        args: list[Any] = []
        if t0 is not None:
            q += " AND t >= ?"
            args.append(t0)
        if t1 is not None:
            q += " AND t < ?"
            args.append(t1)
        if types:
            q += f" AND type IN ({','.join('?' * len(types))})"
            args += types
        if exclude_types:
            q += f" AND type NOT IN ({','.join('?' * len(exclude_types))})"
            args += exclude_types
        if region is not None:
            q += " AND region = ?"
            args.append(region)
        if actor is not None:
            q += " AND actors LIKE ?"
            args.append(f'%"{actor}"%')
        q += f" ORDER BY seq {'DESC' if descending else 'ASC'} LIMIT ? OFFSET ?"
        args += [limit, offset]
        return [
            {
                "seq": r[0],
                "t": r[1],
                "type": r[2],
                "v": r[3],
                "region": r[4],
                "actors": json.loads(r[5]),
                "cause": r[6],
                "payload": json.loads(r[7]),
            }
            for r in self.db.execute(q, args)
        ]

    def iter_events(self, batch: int = 5000) -> Iterator[dict[str, Any]]:
        last = 0
        while True:
            rows = self.db.execute(
                "SELECT seq, t, type, v, region, actors, cause, payload, h FROM events WHERE seq > ? "
                "ORDER BY seq LIMIT ?",
                (last, batch),
            ).fetchall()
            if not rows:
                return
            for r in rows:
                last = r[0]
                yield {
                    "seq": r[0],
                    "t": r[1],
                    "type": r[2],
                    "v": r[3],
                    "region": r[4],
                    "actors": json.loads(r[5]),
                    "cause": r[6],
                    "payload": json.loads(r[7]),
                    "h": r[8],
                }

    def verify_chain(self) -> tuple[bool, int]:
        prev = GENESIS
        n = 0
        for ev in self.iter_events():
            if event_hash(prev, ev) != ev["h"]:
                return False, int(ev["seq"])
            prev = ev["h"]
            n += 1
        return True, n

    def count_events(self) -> dict[str, int]:
        return {r[0]: r[1] for r in self.db.execute("SELECT type, COUNT(*) FROM events GROUP BY type ORDER BY type")}

    # -- decisions ----------------------------------------------------------------------------------
    def put_decision(self, d: dict[str, Any]) -> None:
        self.db.execute(
            "INSERT OR REPLACE INTO decisions(id, kind, t, region, data) VALUES (?,?,?,?,?)",
            (d["id"], d.get("kind", "situation"), int(d.get("t", 0)), int(d.get("region", -1)), loose_dumps(d)),
        )
        self.db.commit()

    def decisions(self, kind: str | None = None) -> dict[str, dict[str, Any]]:
        q = "SELECT id, data FROM decisions" + (" WHERE kind=?" if kind else "")
        rows = self.db.execute(q, (kind,) if kind else ()).fetchall()
        return {r[0]: json.loads(r[1]) for r in rows}

    def decision_list(self, *, t0: int = 0, t1: int | None = None, limit: int = 500) -> list[dict[str, Any]]:
        q = (
            "SELECT data FROM decisions WHERE t >= ?"
            + (" AND t < ?" if t1 is not None else "")
            + " ORDER BY t, id LIMIT ?"
        )
        args: tuple[Any, ...] = (t0, t1, limit) if t1 is not None else (t0, limit)
        return [json.loads(r[0]) for r in self.db.execute(q, args)]

    # -- checkpoints and hashes ---------------------------------------------------------------------
    def put_checkpoint(self, t: int, state: dict[str, Any], state_hash: str, region_hashes: list[str]) -> None:
        seq, chain = self.last_event()
        blob = zlib.compress(canonical_dumps(state).encode("utf-8"), 6)
        self.db.execute(
            "INSERT OR REPLACE INTO checkpoints VALUES (?,?,?,?,?,?)",
            (t, blob, state_hash, json.dumps(region_hashes), seq, chain),
        )
        self.db.commit()

    def checkpoint(self, t: int | None = None) -> tuple[int, dict[str, Any], str, int] | None:
        q = "SELECT t, state, state_hash, event_seq FROM checkpoints"
        row = (
            self.db.execute(q + " WHERE t=?", (t,)).fetchone()
            if t is not None
            else self.db.execute(q + " ORDER BY t DESC LIMIT 1").fetchone()
        )
        if not row:
            return None
        return int(row[0]), json.loads(zlib.decompress(row[1]).decode("utf-8")), str(row[2]), int(row[3])

    def checkpoint_times(self) -> list[int]:
        return [int(r[0]) for r in self.db.execute("SELECT t FROM checkpoints ORDER BY t")]

    def put_hash(self, t: int, state_hash: str, region_hashes: list[str]) -> None:
        seq, _ = self.last_event()
        self.db.execute(
            "INSERT OR REPLACE INTO hashes VALUES (?,?,?,?)", (t, state_hash, json.dumps(region_hashes), seq)
        )
        self.db.commit()

    def hashes(self) -> list[dict[str, Any]]:
        return [
            {"t": r[0], "state_hash": r[1], "region_hashes": json.loads(r[2]), "event_seq": r[3]}
            for r in self.db.execute("SELECT t, state_hash, region_hashes, event_seq FROM hashes ORDER BY t")
        ]

    # -- frames -------------------------------------------------------------------------------------
    def put_frame(self, t: int, frame: dict[str, Any]) -> None:
        self.db.execute(
            "INSERT OR REPLACE INTO frames VALUES (?, ?)", (t, zlib.compress(loose_dumps(frame).encode(), 6))
        )

    def commit(self) -> None:
        self.db.commit()

    def frame(self, t: int) -> dict[str, Any] | None:
        row = self.db.execute("SELECT t, data FROM frames WHERE t <= ? ORDER BY t DESC LIMIT 1", (t,)).fetchone()
        if not row:
            return None
        out: dict[str, Any] = json.loads(zlib.decompress(row[1]).decode())
        out["t"] = int(row[0])
        return out

    def frame_times(self) -> list[int]:
        return [int(r[0]) for r in self.db.execute("SELECT t FROM frames ORDER BY t")]

    def delete_after(self, t: int) -> None:
        for table in ("frames", "hashes", "checkpoints"):
            self.db.execute(f"DELETE FROM {table} WHERE t > ?", (t,))
        self.db.commit()

    def close(self) -> None:
        self.db.close()
