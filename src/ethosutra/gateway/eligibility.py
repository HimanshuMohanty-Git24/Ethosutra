"""Recorded eligibility decisions for each candidate provider (MasterPromptV2: "CLI support alone does
not constitute permission").

Each entry records what the terms and plan pages say, the conditions under which use is allowed, and the
residual uncertainty. ``status`` is one of:

* ``permitted_bounded`` — usable for simulated individuals under the listed conditions, all enforced in code;
* ``prohibited`` — never used for inference (readiness checks only);
* ``unverified`` — not used until a decision is recorded here.

The decisions were made on 2026-12-08 from the pages cited (docs/decisions/0007-cli-intelligence-gateway.md
has the quotations). They are a reading of the published text, not legal advice; a change of terms requires
updating this record before further use.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class Eligibility:
    provider: str
    status: str
    basis: tuple[str, ...]
    conditions: tuple[str, ...]
    uncertainty: str
    decided: str = "2026-12-08"

    @property
    def inference_allowed(self) -> bool:
        return self.status == "permitted_bounded"

    def to_dict(self) -> dict[str, Any]:
        return {
            "provider": self.provider,
            "status": self.status,
            "inference_allowed": self.inference_allowed,
            "basis": list(self.basis),
            "conditions": list(self.conditions),
            "uncertainty": self.uncertainty,
            "decided": self.decided,
        }


ELIGIBILITY: dict[str, Eligibility] = {
    "codex": Eligibility(
        provider="codex",
        status="permitted_bounded",
        basis=(
            "codex exec is OpenAI's documented non-interactive mode of the official Codex CLI, intended for "
            "scripts and automation, signed in with the user's own ChatGPT plan",
            "Codex usage is included in the plan within 5-hour and weekly limits that the service enforces",
            "OpenAI Terms of Use (effective 2026-01-01): no circumvention of rate limits or restrictions; "
            "no account sharing; the user owns Input and Output",
        ),
        conditions=(
            "the user's own account and the plan's included allowance only; no API key (paid-key variables "
            "are stripped from the client environment)",
            "standard service tier: the fast_mode feature is disabled",
            "pause before the 5-hour window reaches 80% or the weekly window 60% (configurable lower), and "
            "pause whenever purchased credits are present, because the client may spend them automatically",
            "never call the method that consumes a rate-limit reset credit; never retry around a limit",
            "bounded volume: a session request cap and fair batching; one universe at a time",
            "tool-free, isolated agent contexts (no shell, files, network tools or MCP)",
        ),
        uncertainty=(
            "the Terms forbid 'automatically or programmatically extract data or Output' without defining it; "
            "this is read as scraping/extraction outside the supported clients, not as use of the official "
            "CLI's documented non-interactive mode. Plan pages describe Codex as dedicated to software "
            "development and technical work (descriptive, not a stated restriction)."
        ),
    ),
    "opencode": Eligibility(
        provider="opencode",
        status="permitted_bounded",
        basis=(
            "opencode run is the official OpenCode CLI's non-interactive command (documented flags include "
            "--archived 'useful for scripted or CI runs')",
            "OpenCode Zen lists free models; the service enforces a free-usage limit (provider.free-limit, "
            "HTTP 429 with retryAfterMs)",
            "OpenCode Terms of Use (effective 2026-11-25): no bulk or multiple accounts to circumvent usage "
            "limits; no unreasonable load",
        ),
        conditions=(
            "free models only (opencode/*-free); any reply that reports a non-zero cost pauses the universe",
            "no connected paid provider, no subscription, no auto-recharge; one account",
            "pause on the free-usage limit until the server's retry-after time; never retry around it",
            "low concurrency (1-2) and a session request cap",
            "tool-free: deny-all permission rules in an isolated configuration",
        ),
        uncertainty=(
            "the Terms forbid 'automatically or programmatically extracts data or Output' and storing a "
            "'significant portion of the Content'; read as scraping of the service, not use of the official "
            "CLI. Free-model prompts may be used by the model providers to improve their models; Ethosutra "
            "prompts contain no personal or confidential data."
        ),
    ),
    "antigravity": Eligibility(
        provider="antigravity",
        status="prohibited",
        basis=(
            "Antigravity Additional Terms item 6 prohibit '(b) modifying or bypassing the Antigravity runtime, "
            "or repurposing the Antigravity harness to act as a raw model proxy for an external agent loop or "
            "inference backend'",
            "item 6 permits headless use of the unmodified CLI 'as a tool or subagent from another harness'",
        ),
        conditions=("readiness checks only (binary, version, model list); no prompt is ever sent",),
        uncertainty=(
            "the line between a permitted subagent and a prohibited inference backend is not drawn in the "
            "terms; generating every decision of simulated individuals is treated as the prohibited use"
        ),
    ),
}


def eligibility(provider: str) -> Eligibility:
    return ELIGIBILITY.get(
        provider,
        Eligibility(provider, "unverified", (), (), "no eligibility decision recorded"),
    )
