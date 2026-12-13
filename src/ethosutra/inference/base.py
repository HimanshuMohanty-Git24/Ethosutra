"""Inference provider interface.

Providers turn batches of chat requests into text. They know nothing about
the world, societies or treatments; the same provider instance serves every
agent in every society of one universe, each request with an independent
context (MasterPrompt §16, V2 §11). Providers must be replaceable without
changing any world rule. Default providers are the CLI clients in
``ethosutra.gateway``; ``transformers_provider`` is the legacy Kaggle/GPU path.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Protocol


@dataclass(frozen=True)
class GenerationRequest:
    request_id: str
    messages: tuple[dict[str, str], ...]  # [{"role": "system"|"user"|"assistant", "content": ...}]
    max_new_tokens: int = 350
    temperature: float = 0.7
    top_p: float = 0.9
    seed: int = 0
    metadata: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class GenerationResult:
    request_id: str
    text: str
    prompt_tokens: int
    completion_tokens: int
    latency_ms: float
    finish_reason: str  # "stop" | "length" | "error"
    model: str
    error: str | None = None
    extra: dict[str, Any] = field(default_factory=dict)  # provider metadata (cached/reasoning tokens, ids)


class InferenceProvider(Protocol):
    model_name: str

    def generate(self, requests: list[GenerationRequest]) -> list[GenerationResult]: ...

    def info(self) -> dict[str, Any]: ...

    def close(self) -> None: ...


PAUSE_KINDS = ("quota_exhausted", "auth_required", "provider_unavailable", "prohibited", "budget_guard", "cancelled")


class ProviderPaused(RuntimeError):
    """The provider cannot (or must not) serve requests now; the universe must pause, not improvise."""

    def __init__(
        self,
        kind: str,
        message: str,
        *,
        provider: str,
        resume_after_unix: float | None = None,
        details: dict[str, Any] | None = None,
    ) -> None:
        assert kind in PAUSE_KINDS, kind
        super().__init__(f"{provider}: {kind}: {message}")
        self.kind = kind
        self.message = message
        self.provider = provider
        self.resume_after_unix = resume_after_unix
        self.details = details or {}
        # replies that arrived before the pause, as (request, result) pairs (see inference.cache)
        self.partial: list[tuple[GenerationRequest, GenerationResult]] = []

    def to_dict(self) -> dict[str, Any]:
        return {
            "kind": self.kind,
            "provider": self.provider,
            "message": self.message[:500],
            "resume_after_unix": self.resume_after_unix,
            "details": self.details,
        }
