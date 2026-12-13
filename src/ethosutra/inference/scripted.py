"""Scripted and recorded providers.

* ``ScriptedProvider`` returns text from a user-supplied function — used to
  test the cognition pipeline (prompting, parsing, retries) without a model.
  Its outputs are engineering test data.
* ``RecordedProvider`` replays previously recorded raw outputs keyed by
  request id ("reproduction using recorded model decisions", MasterPrompt §25).
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from ethosutra.inference.base import GenerationRequest, GenerationResult


class ScriptedProvider:
    def __init__(self, fn: Callable[[GenerationRequest], str], model_name: str = "scripted") -> None:
        self.fn = fn
        self.model_name = model_name
        self.calls = 0

    def generate(self, requests: list[GenerationRequest]) -> list[GenerationResult]:
        out = []
        for r in requests:
            self.calls += 1
            text = self.fn(r)
            prompt_chars = sum(len(m["content"]) for m in r.messages)
            out.append(
                GenerationResult(r.request_id, text, prompt_chars // 4, len(text) // 4, 0.0, "stop", self.model_name)
            )
        return out

    def info(self) -> dict[str, Any]:
        return {"provider": "scripted", "model": self.model_name, "engineering_test_data": True}

    def close(self) -> None:
        return None


class RecordedProvider:
    def __init__(self, records: dict[str, str], model_name: str = "recorded") -> None:
        self.records = records
        self.model_name = model_name
        self.misses: list[str] = []

    def generate(self, requests: list[GenerationRequest]) -> list[GenerationResult]:
        out = []
        for r in requests:
            text = self.records.get(r.request_id)
            if text is None:
                self.misses.append(r.request_id)
                out.append(
                    GenerationResult(
                        r.request_id, "", 0, 0, 0.0, "error", self.model_name, error="no recorded output for request"
                    )
                )
            else:
                out.append(GenerationResult(r.request_id, text, 0, 0, 0.0, "stop", self.model_name))
        return out

    def info(self) -> dict[str, Any]:
        return {"provider": "recorded", "records": len(self.records)}

    def close(self) -> None:
        return None
