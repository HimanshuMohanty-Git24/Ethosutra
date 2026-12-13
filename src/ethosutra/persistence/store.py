"""SQLite event store — the transactional source of truth for a run.

Design (docs/decisions/0004-sqlite-event-store.md):

* One database per run (``events.sqlite``) holding every society's events.
* Events are buffered and committed atomically at tick boundaries, so the
  database always ends on a complete tick for every society. A crash loses
  at most the in-flight tick, which is then re-simulated on resume.
* ``seq`` is global and monotonically increasing; ``sseq`` is monotonically
  increasing within a society. Payloads are canonical JSON (float-free).
* Inference records (prompts, raw outputs, parsed decisions, token counts)
  live in the same database for provenance; prompts are zlib-compressed.
* JSONL / Parquet exports are derived from this database, never maintained
  independently.
"""

from __future__ import annotations

import json
import sqlite3
import time
import zlib
from collections.abc import Iterator
from dataclasses import replace
from pathlib import Path
from typing import Any

from ethosutra.core.canonical import canonical_dumps, loose_dumps
from ethosutra.events.model import Event

SCHEMA_VERSION = 1

_DDL = """
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS events (
    seq INTEGER PRIMARY KEY,
    society TEXT NOT NULL,
    sseq INTEGER NOT NULL,
    tick INTEGER NOT NULL,
    type TEXT NOT NULL,
    v INTEGER NOT NULL,
    actor TEXT,
    target TEXT,
    cause INTEGER,
    payload TEXT NOT NULL,
    UNIQUE (society, sseq)
);
CREATE INDEX IF NOT EXISTS events_society_tick ON events (society, tick);
CREATE INDEX IF NOT EXISTS events_type ON events (society, type);
CREATE TABLE IF NOT EXISTS state_hashes (
    society TEXT NOT NULL, tick INTEGER NOT NULL, sseq INTEGER NOT NULL, hash TEXT NOT NULL,
    PRIMARY KEY (society, tick)
);
CREATE TABLE IF NOT EXISTS checkpoints (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tick INTEGER NOT NULL,
    society TEXT NOT NULL,
    sseq INTEGER NOT NULL,
    path TEXT NOT NULL,
    file_sha256 TEXT NOT NULL,
    state_hash TEXT NOT NULL,
    created_unix REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS inference (
    id TEXT PRIMARY KEY,
    society TEXT,
    agent TEXT,
    tick INTEGER,
    purpose TEXT NOT NULL,
    attempt INTEGER NOT NULL,
    model TEXT,
    prompt_version TEXT,
    prompt_hash TEXT,
    prompt_z BLOB,
    raw_output TEXT,
    parsed TEXT,
    valid INTEGER NOT NULL,
    error TEXT,
    tokens_in INTEGER,
    tokens_out INTEGER,
    latency_ms REAL,
    created_unix REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS inference_agent ON inference (society, agent, tick);
CREATE TABLE IF NOT EXISTS daily_stats (
    society TEXT NOT NULL, day INTEGER NOT NULL, stats TEXT NOT NULL, PRIMARY KEY (society, day)
);
"""


class EventStoreError(RuntimeError):
    pass


class SQLiteEventStore:
    def __init__(self, path: str | Path, *, read_only: bool = False) -> None:
        """Open (or create) a run's store. ``read_only`` opens an existing store for observers (the live
        dashboard, evaluation) while the run's own process keeps writing: WAL allows concurrent readers."""
        self.path = Path(path)
        self.read_only = read_only
        if read_only:
            if not self.path.exists():
                raise EventStoreError(f"no event store at {self.path}")
            uri = "file:" + self.path.resolve().as_posix() + "?mode=ro"
            self.conn = sqlite3.connect(uri, uri=True, isolation_level=None, check_same_thread=False)
        else:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            self.conn = sqlite3.connect(str(self.path), isolation_level=None)
            self.conn.execute("PRAGMA journal_mode=WAL")
            self.conn.execute("PRAGMA synchronous=NORMAL")
            self.conn.execute("PRAGMA foreign_keys=ON")
            self.conn.executescript(_DDL)
        row = self.conn.execute("SELECT value FROM meta WHERE key='schema_version'").fetchone()
        if row is None and not read_only:
            self.conn.execute("INSERT INTO meta VALUES ('schema_version', ?)", (str(SCHEMA_VERSION),))
        elif row is not None and int(row[0]) != SCHEMA_VERSION:
            raise EventStoreError(f"event store schema {row[0]} != supported {SCHEMA_VERSION}; run a migration")
        self._seq = self.conn.execute("SELECT COALESCE(MAX(seq), 0) FROM events").fetchone()[0]
        self._sseq: dict[str, int] = dict(
            self.conn.execute("SELECT society, MAX(sseq) FROM events GROUP BY society").fetchall()
        )
        self._buffer: list[tuple[Any, ...]] = []
        self._inference_buffer: list[tuple[Any, ...]] = []

    # -- metadata ---------------------------------------------------------
    def set_meta(self, key: str, value: Any) -> None:
        self.conn.execute("INSERT OR REPLACE INTO meta VALUES (?, ?)", (key, loose_dumps(value)))

    def get_meta(self, key: str, default: Any = None) -> Any:
        row = self.conn.execute("SELECT value FROM meta WHERE key=?", (key,)).fetchone()
        return default if row is None else json.loads(row[0])

    # -- events -----------------------------------------------------------
    def append(self, event: Event) -> Event:
        self._seq += 1
        sseq = self._sseq.get(event.society, 0) + 1
        self._sseq[event.society] = sseq
        stored = replace(event, seq=self._seq, sseq=sseq)
        self._buffer.append(
            (
                self._seq,
                event.society,
                sseq,
                event.tick,
                event.type,
                event.v,
                event.actor,
                event.target,
                event.cause,
                canonical_dumps(event.payload),
            )
        )
        return stored

    def commit(self) -> None:
        """Atomically persist buffered events and inference records."""
        if not self._buffer and not self._inference_buffer:
            return
        try:
            self.conn.execute("BEGIN IMMEDIATE")
            if self._buffer:
                self.conn.executemany("INSERT INTO events VALUES (?,?,?,?,?,?,?,?,?,?)", self._buffer)
            if self._inference_buffer:
                self.conn.executemany(
                    "INSERT OR REPLACE INTO inference VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    self._inference_buffer,
                )
            self.conn.execute("COMMIT")
        except Exception:
            self.conn.execute("ROLLBACK")
            raise
        self._buffer.clear()
        self._inference_buffer.clear()

    def discard_uncommitted(self) -> None:
        """Drop buffered (uncommitted) records and restore counters."""
        self._buffer.clear()
        self._inference_buffer.clear()
        self._seq = self.conn.execute("SELECT COALESCE(MAX(seq), 0) FROM events").fetchone()[0]
        self._sseq = dict(self.conn.execute("SELECT society, MAX(sseq) FROM events GROUP BY society").fetchall())

    def last_sseq(self, society: str) -> int:
        return self._sseq.get(society, 0)

    def societies(self) -> list[str]:
        return [r[0] for r in self.conn.execute("SELECT DISTINCT society FROM events ORDER BY society")]

    def iter_events(
        self, society: str | None = None, *, after_sseq: int = 0, upto_sseq: int | None = None
    ) -> Iterator[Event]:
        q = "SELECT seq, society, sseq, tick, type, v, actor, target, cause, payload FROM events"
        args: list[Any] = []
        conds = []
        if society is not None:
            conds += ["society=?", "sseq>?"]
            args += [society, after_sseq]
            if upto_sseq is not None:
                conds.append("sseq<=?")
                args.append(upto_sseq)
        if conds:
            q += " WHERE " + " AND ".join(conds)
        q += " ORDER BY seq"
        for row in self.conn.execute(q, args):
            seq, soc, sseq, tick, typ, v, actor, target, cause, payload = row
            yield Event(
                type=typ,
                tick=tick,
                payload=json.loads(payload),
                actor=actor,
                target=target,
                cause=cause,
                v=v,
                society=soc,
                seq=seq,
                sseq=sseq,
            )

    def count_events(self, society: str | None = None) -> int:
        if society is None:
            return int(self.conn.execute("SELECT COUNT(*) FROM events").fetchone()[0])
        return int(self.conn.execute("SELECT COUNT(*) FROM events WHERE society=?", (society,)).fetchone()[0])

    def max_tick(self, society: str) -> int | None:
        row = self.conn.execute("SELECT MAX(tick) FROM events WHERE society=?", (society,)).fetchone()
        return None if row[0] is None else int(row[0])

    # -- hashes & checkpoints -------------------------------------------------
    def record_hash(self, society: str, tick: int, state_hash: str) -> None:
        self.conn.execute(
            "INSERT OR REPLACE INTO state_hashes VALUES (?,?,?,?)",
            (society, tick, self.last_sseq(society), state_hash),
        )

    def hashes(self, society: str) -> list[tuple[int, int, str]]:
        return [
            (int(t), int(s), h)
            for t, s, h in self.conn.execute(
                "SELECT tick, sseq, hash FROM state_hashes WHERE society=? ORDER BY tick", (society,)
            )
        ]

    def record_checkpoint(
        self, *, tick: int, society: str, sseq: int, path: str, file_sha256: str, state_hash: str
    ) -> None:
        self.conn.execute(
            "INSERT INTO checkpoints (tick, society, sseq, path, file_sha256, state_hash, created_unix) "
            "VALUES (?,?,?,?,?,?,?)",
            (tick, society, sseq, path, file_sha256, state_hash, time.time()),
        )

    def latest_checkpoints(self) -> dict[str, dict[str, Any]]:
        out: dict[str, dict[str, Any]] = {}
        for tick, society, sseq, path, fsha, shash in self.conn.execute(
            "SELECT tick, society, sseq, path, file_sha256, state_hash FROM checkpoints ORDER BY id"
        ):
            out[society] = {
                "tick": tick,
                "sseq": sseq,
                "path": path,
                "file_sha256": fsha,
                "state_hash": shash,
            }
        return out

    # -- inference provenance ---------------------------------------------------
    def log_inference(self, record: dict[str, Any]) -> None:
        prompt = record.get("prompt")
        prompt_z = zlib.compress(prompt.encode("utf-8"), 6) if prompt else None
        parsed = record.get("parsed")
        self._inference_buffer.append(
            (
                record["id"],
                record.get("society"),
                record.get("agent"),
                record.get("tick"),
                record["purpose"],
                record.get("attempt", 0),
                record.get("model"),
                record.get("prompt_version"),
                record.get("prompt_hash"),
                prompt_z,
                record.get("raw_output"),
                loose_dumps(parsed) if parsed is not None else None,
                1 if record.get("valid") else 0,
                record.get("error"),
                record.get("tokens_in"),
                record.get("tokens_out"),
                record.get("latency_ms"),
                time.time(),
            )
        )

    def iter_inference(self) -> Iterator[dict[str, Any]]:
        cols = [
            "id",
            "society",
            "agent",
            "tick",
            "purpose",
            "attempt",
            "model",
            "prompt_version",
            "prompt_hash",
            "prompt_z",
            "raw_output",
            "parsed",
            "valid",
            "error",
            "tokens_in",
            "tokens_out",
            "latency_ms",
            "created_unix",
        ]
        for row in self.conn.execute(f"SELECT {', '.join(cols)} FROM inference ORDER BY created_unix, id"):
            rec = dict(zip(cols, row, strict=True))
            z = rec.pop("prompt_z")
            rec["prompt"] = zlib.decompress(z).decode("utf-8") if z else None
            rec["parsed"] = json.loads(rec["parsed"]) if rec["parsed"] else None
            yield rec

    # -- analytics side tables --------------------------------------------------
    def record_daily_stats(self, society: str, day: int, stats: dict[str, Any]) -> None:
        self.conn.execute("INSERT OR REPLACE INTO daily_stats VALUES (?,?,?)", (society, day, loose_dumps(stats)))

    def daily_stats(self, society: str | None = None) -> list[dict[str, Any]]:
        q = "SELECT society, day, stats FROM daily_stats"
        args: tuple[Any, ...] = ()
        if society:
            q += " WHERE society=?"
            args = (society,)
        q += " ORDER BY society, day"
        return [{"society": s, "day": d, **json.loads(js)} for s, d, js in self.conn.execute(q, args)]

    def close(self) -> None:
        if self._buffer or self._inference_buffer:
            raise EventStoreError("closing store with uncommitted records; call commit() or discard_uncommitted()")
        if not self.read_only:
            self.conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")
        self.conn.close()
