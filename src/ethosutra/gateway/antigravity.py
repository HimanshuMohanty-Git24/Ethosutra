"""Google Antigravity CLI adapter (``agy``): readiness only — inference is prohibited.

The Antigravity Additional Terms (item 6) prohibit "(b) modifying or bypassing the Antigravity runtime, or
repurposing the Antigravity harness to act as a raw model proxy for an external agent loop or inference
backend". Driving simulated individuals through ``agy -p`` is exactly that use, so the adapter reports the
installation (binary, version, models) for ``ethosutra providers check`` and refuses every generation with a
``prohibited`` pause. It never sends a prompt. See docs/decisions/0007-cli-intelligence-gateway.md.
"""

from __future__ import annotations

import os
import shutil
from pathlib import Path
from typing import Any

from ethosutra.gateway.base import CLIOutcome, CLIProvider, ProviderSettings, clean_env, run_process, sandbox_dir
from ethosutra.inference.base import GenerationRequest

PROHIBITION = (
    "Antigravity Additional Terms item 6(b) prohibit repurposing the Antigravity harness as an inference "
    "backend for an external agent loop; the provider is disabled for simulated agents"
)


def find_agy(binary: str | None = None) -> str | None:
    if binary and Path(binary).exists():
        return binary
    for c in (Path.home() / ".gemini" / "bin" / "agy.exe", Path.home() / ".gemini" / "bin" / "agy"):
        if c.exists():
            return str(c)
    return shutil.which("agy") or shutil.which("antigravity")


class AntigravityProvider(CLIProvider):
    name = "antigravity"

    def __init__(self, settings: ProviderSettings, *, activity: Any = None) -> None:
        super().__init__(settings, activity=activity)
        self.binary = find_agy(settings.binary)
        self.box = sandbox_dir(settings.sandbox_root, "antigravity")
        self.workdir = self.box / "work"
        self.env = clean_env()

    def _invoke(self, req: GenerationRequest) -> CLIOutcome:
        return CLIOutcome(error_kind="prohibited", error=PROHIBITION)

    def version(self) -> str | None:
        if not self.binary:
            return None
        res = run_process([self.binary, "--version"], stdin_text=None, cwd=self.workdir, env=self.env, timeout_s=60)
        return (res.stdout or res.stderr).strip()[:200] or None

    def list_models(self) -> list[dict[str, Any]]:
        if not self.binary:
            return []
        res = run_process([self.binary, "models"], stdin_text=None, cwd=self.workdir, env=self.env, timeout_s=90)
        return [{"id": s.strip()} for s in res.stdout.splitlines() if s.strip() and " " not in s.strip()]

    def info(self) -> dict[str, Any]:
        return {
            "provider": self.name,
            "client": "agy (headless)",
            "binary_found": bool(self.binary),
            "inference": "prohibited",
            "reason": PROHIBITION,
            "home": os.fspath(Path.home() / ".gemini") if self.binary else None,
        }
