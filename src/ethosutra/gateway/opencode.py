"""OpenCode CLI adapter (``opencode run``, OpenCode Zen *free* models only).

Isolation (verified with opencode 2.3.0, see docs/decisions/0007-cli-intelligence-gateway.md):

* ``XDG_CONFIG_HOME``, ``HOME`` and ``USERPROFILE`` point at a private directory, so the user's global
  configuration, agents, plugins, MCP servers and providers are not loaded; the only configuration is a
  generated ``opencode.json`` whose permission rules deny every action and resource;
* the data directory (sign-in state) stays the real one, so the account's own free-usage limits apply
  unchanged (limits are respected, never circumvented);
* ``--standalone`` (private server, no background service), ``--archived`` sessions, an empty working
  directory outside the repository;
* the reply's event stream is checked: any tool event is an isolation violation and the reply is discarded.

Cost guard: only ``opencode/*-free`` models are accepted (no paid fallback); a reply that reports a non-zero
cost pauses the universe as ``budget_guard``. A ``provider.free-limit`` error (HTTP 429) pauses the universe
as ``quota_exhausted`` with the server's ``retryAfterMs``.

The client's own agent harness prompt is used unchanged (it cannot be replaced from the CLI); it is the
same for every society of the universe.
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import time
from pathlib import Path
from typing import Any

from ethosutra.gateway.base import (
    CLIOutcome,
    CLIProvider,
    ProviderSettings,
    clean_env,
    iter_json_lines,
    render_transcript,
    run_process,
    run_streaming,
    sandbox_dir,
)
from ethosutra.inference.base import GenerationRequest

ISOLATED_CONFIG = {
    "$schema": "https://opencode.ai/config.json",
    "permissions": [{"action": "*", "resource": "*", "effect": "deny"}],
}
TOOL_EVENTS = {"tool_use", "tool", "tool_call", "tool_result", "permission", "permission_request"}
MAX_ARG_CHARS = 28_000  # Windows command lines are limited to 32,767 characters


def is_free_model(model: str) -> bool:
    return model.startswith("opencode/") and model.endswith("-free")


def find_opencode(binary: str | None = None) -> str | None:
    """The platform binary (the npm shim may be a stub when post-install scripts did not run)."""
    if binary and Path(binary).exists():
        return binary
    candidates: list[Path] = []
    appdata = os.environ.get("APPDATA")
    for root in filter(
        None, [os.environ.get("PROGRAMFILES", r"C:\Program Files") + r"\nodejs", appdata and appdata + r"\npm"]
    ):
        candidates.append(
            Path(root) / "node_modules/@opencode/cli/node_modules/@opencode/cli-windows-x64/bin/opencode.exe"
        )
    for c in candidates:
        if c.exists():
            return str(c)
    found = shutil.which("opencode")
    if found and not found.lower().endswith((".ps1", ".cmd")):
        return found
    return None


def parse_run_jsonl(stdout: str) -> CLIOutcome:
    o = CLIOutcome()
    texts: list[str] = []
    violations: list[str] = []
    cost = 0.0
    for ev in iter_json_lines(stdout):
        t = str(ev.get("type", ""))
        part = ev.get("part") or {}
        ptype = str(part.get("type", "")) if isinstance(part, dict) else ""
        if t in TOOL_EVENTS or ptype in TOOL_EVENTS:
            violations.append(t if t in TOOL_EVENTS else ptype)
        elif t == "text" and ptype in ("text", ""):
            txt = part.get("text") if isinstance(part, dict) else None
            if isinstance(txt, str):
                texts.append(txt)
        elif t in ("step_finish", "step-finish") or ptype == "step-finish":
            tok = part.get("tokens") or {}
            cache = tok.get("cache") or {}
            o.tokens_in += int(tok.get("input") or 0)
            o.tokens_out += int(tok.get("output") or 0)
            o.tokens_reasoning += int(tok.get("reasoning") or 0)
            o.tokens_cached += int(cache.get("read") or 0)
            cost += float(part.get("cost") or 0.0)
            if part.get("modelID") or part.get("model"):
                o.model = str(part.get("modelID") or part.get("model"))
        elif t == "error":
            err = ev.get("error") or {}
            etype = str(err.get("type", ""))
            msg = str(err.get("message", err))[:600]
            status = err.get("status")
            if etype == "provider.free-limit" or status == 429 or "limit" in msg.lower():
                o.error_kind, o.error = "quota", f"{etype or 'rate limit'}: {msg}"
                ra = err.get("retryAfterMs")
                if isinstance(ra, int | float) and ra > 0:
                    o.resume_after_unix = time.time() + ra / 1000.0
            elif status in (401, 403) or "auth" in etype or "login" in msg.lower():
                o.error_kind, o.error = "auth", msg
            elif status == 402 or "payment" in msg.lower() or "credit" in msg.lower():
                o.error_kind, o.error = "paid", msg
            else:
                o.error_kind, o.error = "transient", msg
            return o
    o.extra["cost"] = cost
    if violations:
        o.error_kind, o.error = "isolation", f"tool events in a tool-free turn: {sorted(set(violations))}"
        o.extra["isolation_violation"] = sorted(set(violations))
        return o
    if cost > 0:
        o.error_kind, o.error = "paid", f"a reply reported a non-zero cost ({cost}); paid usage is not allowed"
        return o
    if not texts:
        o.error_kind, o.error = "transient", "no text in the event stream"
        return o
    o.ok, o.text = True, "".join(texts)
    return o


def _stop_line(line: str) -> bool:
    s = line.strip()
    if not s.startswith("{"):
        return False
    try:
        ev = json.loads(s)
    except json.JSONDecodeError:
        return False
    return isinstance(ev, dict) and ev.get("type") == "error"


class OpenCodeProvider(CLIProvider):
    name = "opencode"

    def __init__(self, settings: ProviderSettings, *, activity: Any = None) -> None:
        super().__init__(settings, activity=activity)
        self.binary = find_opencode(settings.binary)
        self.box = sandbox_dir(settings.sandbox_root, "opencode")
        self.workdir = self.box / "work"
        cfg_dir = self.box / "config" / "opencode"
        cfg_dir.mkdir(parents=True, exist_ok=True)
        cfg = cfg_dir / "opencode.json"
        body = json.dumps(ISOLATED_CONFIG, indent=2) + "\n"
        if not cfg.exists() or cfg.read_text(encoding="utf-8") != body:
            cfg.write_text(body, encoding="utf-8")
        home = self.box / "home"
        home.mkdir(parents=True, exist_ok=True)
        real_home = Path.home()
        self.env = clean_env(
            {
                "XDG_CONFIG_HOME": str(self.box / "config"),
                "XDG_DATA_HOME": os.environ.get("XDG_DATA_HOME", str(real_home / ".local" / "share")),
                "XDG_STATE_HOME": os.environ.get("XDG_STATE_HOME", str(real_home / ".local" / "state")),
                "XDG_CACHE_HOME": os.environ.get("XDG_CACHE_HOME", str(real_home / ".cache")),
                "HOME": str(home),
                "USERPROFILE": str(home),
            }
        )
        for k in ("OPENCODE_CONFIG", "OPENCODE_CONFIG_DIR", "OPENCODE_CONFIG_CONTENT"):
            self.env.pop(k, None)
        self._prompts = self.box / "prompts"
        self._prompts.mkdir(exist_ok=True)

    def command(self, req: GenerationRequest) -> tuple[list[str], Path | None]:
        if not self.binary:
            raise FileNotFoundError("opencode CLI not found")
        if not is_free_model(self.settings.model):
            raise PermissionError(
                f"{self.settings.model} is not an OpenCode Zen free model (paid usage is not allowed)"
            )
        model = self.settings.model
        if self.settings.reasoning_effort:
            model = f"{model}#{self.settings.reasoning_effort}"
        argv = [self.binary, "run", "--standalone", "--archived", "--format", "json", "--model", model]
        text = render_transcript(req.messages)
        attached: Path | None = None
        if len(text) > MAX_ARG_CHARS:
            attached = self._prompts / f"{hashlib.sha256(req.request_id.encode()).hexdigest()[:16]}.md"
            attached.write_text(text, encoding="utf-8")
            argv += ["--file", str(attached), "Follow the instructions in the attached file exactly."]
        else:
            argv.append(text)
        return argv, attached

    def _invoke(self, req: GenerationRequest) -> CLIOutcome:
        try:
            argv, attached = self.command(req)
        except FileNotFoundError as exc:
            return CLIOutcome(error_kind="unavailable", error=str(exc))
        except PermissionError as exc:
            return CLIOutcome(error_kind="paid", error=str(exc))
        try:
            res = run_streaming(
                argv,
                cwd=self.workdir,
                env=self.env,
                timeout_s=self.settings.timeout_s,
                stop_on=_stop_line,
                registry=self._procs,
                lock=self._lock,
            )
        finally:
            if attached is not None:
                attached.unlink(missing_ok=True)
        if res.timed_out:
            return CLIOutcome(error_kind="timeout", error=f"no reply within {self.settings.timeout_s}s")
        o = parse_run_jsonl(res.stdout)
        o.model = o.model or self.settings.model
        o.extra["seconds"] = round(res.seconds, 2)
        return o

    def list_models(self) -> list[dict[str, Any]]:
        if not self.binary:
            return []
        res = run_process([self.binary, "models"], stdin_text=None, cwd=self.workdir, env=self.env, timeout_s=90)
        out = []
        for line in res.stdout.splitlines():
            s = line.strip()
            if "/" in s and " " not in s:
                out.append({"id": s, "free": is_free_model(s)})
        return out

    def version(self) -> str | None:
        if not self.binary:
            return None
        res = run_process([self.binary, "--version"], stdin_text=None, cwd=self.workdir, env=self.env, timeout_s=60)
        return res.stdout.strip() or None

    def info(self) -> dict[str, Any]:
        return {
            "provider": self.name,
            "client": "opencode run",
            "model": self.settings.model,
            "reasoning_effort": self.settings.reasoning_effort,
            "free_model": is_free_model(self.settings.model),
            "model_identity": "requested id; the reported model id is recorded when the stream includes it",
            "structured_output": False,
            "isolation": {
                "config": "private XDG_CONFIG_HOME with deny-all permissions",
                "home": "private",
                "server": "standalone",
                "workdir": str(self.workdir),
                "harness_prompt": "client default (identical for every society)",
            },
            "sampling": "temperature/top_p/max tokens are not exposed by the client (not applied)",
        }
