"""Cognitive policy interface shared by mock and LLM cognition.

The orchestrator gathers decision requests from *all* societies at a tick
and hands them to ``decide`` in one call, so that an LLM backend can batch
them on the GPU. Policies must treat every society identically: the same
prompts, budgets, retries and retrieval limits (MasterPrompt §26).
"""

from __future__ import annotations

from typing import Any, Protocol

from ethosutra.cognition.mock_policy import POLICY_NAME, mock_decide
from ethosutra.simulation.engine import Decision, DecisionRequest, SocietySimulation


class CognitivePolicy(Protocol):
    name: str

    def educate(self, sims: dict[str, SocietySimulation], curricula: dict[str, Any]) -> None:
        """Founder education. ``curricula`` maps society id -> curriculum source (or None)."""

    def decide(self, sims: dict[str, SocietySimulation], requests: list[DecisionRequest]) -> list[Decision]: ...

    def reflect(self, sims: dict[str, SocietySimulation], targets: list[tuple[str, str]]) -> None: ...

    def usage(self) -> dict[str, Any]: ...

    def drain_logs(self) -> list[dict[str, Any]]:
        """Return (and forget) inference records accumulated since the last call."""


class MockCognition:
    """Deterministic heuristic cognition — engineering test data only."""

    name = POLICY_NAME

    def __init__(self) -> None:
        self.calls = 0

    def educate(self, sims: dict[str, SocietySimulation], curricula: dict[str, Any]) -> None:
        return None

    def decide(self, sims: dict[str, SocietySimulation], requests: list[DecisionRequest]) -> list[Decision]:
        out: list[Decision] = []
        by_soc: dict[str, list[DecisionRequest]] = {}
        for r in requests:
            by_soc.setdefault(r.society, []).append(r)
        for soc in sorted(by_soc):
            out.extend(mock_decide(sims[soc], by_soc[soc]))
        self.calls += len(requests)
        return out

    def reflect(self, sims: dict[str, SocietySimulation], targets: list[tuple[str, str]]) -> None:
        return None

    def usage(self) -> dict[str, Any]:
        return {"policy": self.name, "decisions": self.calls, "tokens_in": 0, "tokens_out": 0}

    def drain_logs(self) -> list[dict[str, Any]]:
        return []
