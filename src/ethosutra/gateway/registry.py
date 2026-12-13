"""Provider registry: operational settings, construction and readiness checks.

Operational settings (concurrency, timeouts, request caps, allowance ceilings) live in
``configs/providers.yaml``: they decide how fast and how far a universe runs, not what its agents
experience, so they are excluded from the experiment's config hash (like ``budget``). The provider and
model of a universe are part of the experiment configuration and therefore of the hash.
"""

from __future__ import annotations

import time
from pathlib import Path
from typing import Any

import yaml

from ethosutra.gateway.antigravity import AntigravityProvider
from ethosutra.gateway.base import ActivityLog, CLIProvider, ProviderSettings
from ethosutra.gateway.codex import CodexProvider
from ethosutra.gateway.eligibility import eligibility
from ethosutra.gateway.opencode import OpenCodeProvider, is_free_model
from ethosutra.inference.base import ProviderPaused

DEFAULTS: dict[str, dict[str, Any]] = {
    "codex": {
        "timeout_s": 180,
        "concurrency": 2,
        "transient_retries": 1,
        "max_requests": 2500,
        "min_interval_s": 3.0,
        "throttle_retries": 3,
        "throttle_cooldown_s": 60.0,
        "guard": {
            "max_primary_used_percent": 80,
            "max_secondary_used_percent": 60,
            "pause_if_credits_present": True,
            "require_limits": True,
            "check_interval_s": 120,
            "check_every_requests": 30,
        },
    },
    "opencode": {"timeout_s": 180, "concurrency": 1, "transient_retries": 1, "max_requests": 1500, "guard": {}},
    "antigravity": {"timeout_s": 60, "concurrency": 1, "transient_retries": 0, "max_requests": 0, "guard": {}},
}
CLASSES: dict[str, type[CLIProvider]] = {
    "codex": CodexProvider,
    "opencode": OpenCodeProvider,
    "antigravity": AntigravityProvider,
}


def load_operational(path: Path | None) -> dict[str, dict[str, Any]]:
    data: dict[str, Any] = {}
    if path is not None and path.exists():
        data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    out: dict[str, dict[str, Any]] = {}
    for name, base in DEFAULTS.items():
        cfg = {**base, **(data.get("providers", {}).get(name) or {})}
        cfg["guard"] = {**base.get("guard", {}), **((data.get("providers", {}).get(name) or {}).get("guard") or {})}
        out[name] = cfg
    return out


def settings_for(
    provider: str,
    model: str,
    reasoning_effort: str | None,
    *,
    operational: dict[str, dict[str, Any]],
    sandbox_root: Path | None = None,
) -> ProviderSettings:
    op = operational.get(provider, {})
    return ProviderSettings(
        provider=provider,
        model=model,
        reasoning_effort=reasoning_effort,
        timeout_s=int(op.get("timeout_s", 180)),
        concurrency=int(op.get("concurrency", 1)),
        transient_retries=int(op.get("transient_retries", 1)),
        max_requests=op.get("max_requests"),
        binary=op.get("binary"),
        sandbox_root=sandbox_root,
        guard=dict(op.get("guard") or {}),
        use_output_schema=bool(op.get("use_output_schema", True)),
        min_interval_s=float(op.get("min_interval_s", 2.0)),
        throttle_retries=int(op.get("throttle_retries", 3)),
        throttle_cooldown_s=float(op.get("throttle_cooldown_s", 60.0)),
    )


def build(
    provider: str,
    model: str,
    reasoning_effort: str | None = None,
    *,
    operational: dict[str, dict[str, Any]] | None = None,
    activity: ActivityLog | None = None,
    routines: bool = False,
    sandbox_root: Path | None = None,
    check_eligibility: bool = True,
) -> CLIProvider:
    if provider not in CLASSES:
        raise ValueError(f"unknown CLI provider {provider!r}")
    el = eligibility(provider)
    if check_eligibility and not el.inference_allowed:
        raise ProviderPaused("prohibited", f"{el.status}: {el.uncertainty or el.basis}", provider=provider)
    if provider == "opencode" and not is_free_model(model):
        raise ProviderPaused("budget_guard", f"{model} is not a free OpenCode Zen model", provider=provider)
    st = settings_for(
        provider, model, reasoning_effort, operational=operational or load_operational(None), sandbox_root=sandbox_root
    )
    if provider == "codex":
        return CodexProvider(st, activity=activity, routines=routines)
    return CLASSES[provider](st, activity=activity)


def check(
    provider: str,
    model: str | None = None,
    *,
    operational: dict[str, dict[str, Any]] | None = None,
    sandbox_root: Path | None = None,
    limits: bool = True,
) -> dict[str, Any]:
    """Readiness without inference: binary, version, sign-in, models, eligibility, allowance snapshot."""
    op = operational or load_operational(None)
    el = eligibility(provider)
    default_model = {
        "codex": "gpt-5.6-luna",
        "opencode": "opencode/deepseek-v4.1-flash-free",
        "antigravity": "gemini-4-hydrogen-low",
    }[provider]
    st = settings_for(provider, model or default_model, None, operational=op, sandbox_root=sandbox_root)
    p = CLASSES[provider](st)
    out: dict[str, Any] = {
        "provider": provider,
        "checked_unix": time.time(),
        "binary": getattr(p, "binary", None),
        "installed": bool(getattr(p, "binary", None)),
        "eligibility": el.to_dict(),
    }
    if not out["installed"]:
        out["ready"] = False
        out["reason"] = "client not installed"
        return out
    try:
        out["version"] = p.version()  # type: ignore[attr-defined]
    except Exception as exc:
        out["version_error"] = str(exc)[:200]
    try:
        out["models"] = p.list_models()  # type: ignore[attr-defined]
    except Exception as exc:
        out["models_error"] = str(exc)[:200]
    if isinstance(p, CodexProvider):
        out["login"] = p.login_status()
        if limits:
            out["limits"] = p.read_limits()
    out["ready"] = el.inference_allowed and out["installed"]
    if not el.inference_allowed:
        out["reason"] = f"eligibility: {el.status}"
    return out
