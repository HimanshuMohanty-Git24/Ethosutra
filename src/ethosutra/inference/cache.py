"""Durable record of model replies, keyed by request id and exact prompt.

When a universe pauses mid-tick (quota, provider loss, operator pause) the uncommitted events of that tick
are discarded and the tick is re-run on resume. Because the engine is deterministic, the re-run issues the
same requests with the same prompts; their replies are served from this file instead of being requested
again, so nothing is paid twice and the resumed run is identical to an uninterrupted one.

The file is append-only JSON lines (flushed and fsynced per batch), independent of the event store's
transactions. Only replies that arrived are recorded; failed invocations are not.
"""

from __future__ import annotations

import hashlib
import json
import os
import threading
from pathlib import Path
from typing import Any

from ethosutra.inference.base import GenerationRequest, GenerationResult


def request_key(req: GenerationRequest) -> str:
    body = json.dumps([req.request_id, list(req.messages)], sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(body.encode("utf-8")).hexdigest()


class ResponseCache:
    def __init__(self, path: Path) -> None:
        self.path = Path(path)
        self._data: dict[str, dict[str, Any]] = {}
        self._lock = threading.Lock()
        self.hits = 0
        if self.path.exists():
            with self.path.open(encoding="utf-8") as fh:
                for line in fh:
                    try:
                        rec = json.loads(line)
                    except json.JSONDecodeError:
                        continue  # a torn final line after a crash
                    if isinstance(rec, dict) and "key" in rec:
                        self._data[rec["key"]] = rec

    def __len__(self) -> int:
        return len(self._data)

    def get(self, req: GenerationRequest) -> GenerationResult | None:
        rec = self._data.get(request_key(req))
        if rec is None:
            return None
        self.hits += 1
        return GenerationResult(
            req.request_id,
            rec["text"],
            int(rec.get("prompt_tokens", 0)),
            int(rec.get("completion_tokens", 0)),
            float(rec.get("latency_ms", 0.0)),
            str(rec.get("finish_reason", "stop")),
            str(rec.get("model", "")),
            extra={**(rec.get("extra") or {}), "served_from_cache": True},
        )

    def put(self, req: GenerationRequest, res: GenerationResult) -> None:
        """Record one reply as soon as it arrives (called from provider worker threads)."""
        self.put_many([(req, res)])

    def put_many(self, pairs: list[tuple[GenerationRequest, GenerationResult]]) -> None:
        with self._lock:
            self._put_locked(pairs)

    def _put_locked(self, pairs: list[tuple[GenerationRequest, GenerationResult]]) -> None:
        lines = []
        for req, res in pairs:
            if res.finish_reason == "error":
                continue
            key = request_key(req)
            if key in self._data:
                continue
            rec = {
                "key": key,
                "request_id": req.request_id,
                "text": res.text,
                "prompt_tokens": res.prompt_tokens,
                "completion_tokens": res.completion_tokens,
                "latency_ms": round(res.latency_ms, 1),
                "finish_reason": res.finish_reason,
                "model": res.model,
                "extra": {k: v for k, v in (res.extra or {}).items() if k != "served_from_cache"},
            }
            self._data[key] = rec
            lines.append(json.dumps(rec, ensure_ascii=False, default=str))
        if not lines:
            return
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.path.open("a", encoding="utf-8") as fh:
            fh.write("\n".join(lines) + "\n")
            fh.flush()
            os.fsync(fh.fileno())
