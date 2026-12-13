"""OpenAI Codex CLI adapter (``codex exec``, signed in with the user's ChatGPT plan).

Invocation (all flags verified against codex-cli 0.152.1 with ``--strict-config``, which rejects unknown
keys; see docs/decisions/0007-cli-intelligence-gateway.md):

* ``--ignore-user-config --ignore-rules``: the user's config.toml (full-access sandbox, plugins, Slack,
  priority tier, MCP servers) is never loaded for a simulated individual;
* ``--ephemeral``: no session files; ``-s read-only`` and an empty working directory outside the repository;
* ``model_instructions_file``: a short, neutral, treatment-independent instruction replaces the coding-agent
  harness prompt (identical for every society); the in-world prompt travels on stdin;
* every tool feature is disabled (shell, unified exec, code mode host, apps, plugins, browser, computer use,
  image tools, multi-agent, hooks, skills, web search), and ``fast_mode`` is disabled (standard tier);
* explicit ``-m`` and ``model_reasoning_effort``; ``--output-schema`` for structured replies; ``--json``.

Each reply's event stream is checked: any item other than an agent message, reasoning or a client warning
(command execution, file change, MCP call, web search, ...) is an isolation violation and the reply is
discarded.

Allowance guard: before batches the adapter reads the plan's rate-limit snapshot through the official
local app-server (``account/rateLimits/read``; no model call) and pauses the universe before the 5-hour or
weekly window reaches its configured ceiling, or if purchased credits appear (which Codex may otherwise
spend automatically once the included allowance is exhausted). It never calls the method that consumes a
rate-limit reset credit.
"""

from __future__ import annotations

import json
import shutil
import subprocess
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
    sandbox_dir,
)
from ethosutra.gateway.schemas import schema_for, write_schema
from ethosutra.inference.base import GenerationRequest, ProviderPaused

NEUTRAL_INSTRUCTIONS = (
    "Follow the instructions in the user message. Reply with exactly the JSON object it asks for and "
    "nothing else. Do not use tools; none are needed.\n"
)

DISABLED_FEATURES = (
    "shell_tool",
    "unified_exec",
    "code_mode_host",
    "apps",
    "plugins",
    "remote_plugin",
    "fast_mode",
    "multi_agent",
    "view_image",
    "image_generation",
    "browser_use",
    "browser_use_external",
    "in_app_browser",
    "computer_use",
    "goals",
    "hooks",
    "skill_search",
    "tool_suggest",
    "sleep_tool",
    "collaboration_modes",
    "shell_snapshot",
    "personality",
    "guardian_approval",
    "auth_elicitation",
    "tool_call_mcp_elicitation",
    "workspace_dependencies",
    "skill_mcp_dependency_install",
    "mentions_v2",
    "unbounded_connection_retries",
)
# Harness sections that describe a coding environment the simulated individual does not have.
DISABLED_INSTRUCTIONS = (
    "include_permissions_instructions",
    "include_environment_context",
    "include_apps_instructions",
    "include_collaboration_mode_instructions",
)

# Event-stream items that are expected in a tool-free turn. Anything else means a tool ran.
BENIGN_ITEMS = {"agent_message", "reasoning", "error"}

QUOTA_MARKERS = ("usage limit", "rate limit", "rate_limit", "429", "quota", "too many requests", "credits")
AUTH_MARKERS = ("not logged in", "login", "unauthorized", "401", "authentication", "token expired", "sign in")
TRANSIENT_MARKERS = (
    "stream disconnected",
    "network",
    "timed out",
    "timeout",
    "connection",
    "500",
    "502",
    "503",
    "504",
    "overloaded",
    "temporarily",
)


def classify_error(message: str) -> str:
    m = message.lower()
    if any(k in m for k in QUOTA_MARKERS):
        return "quota"
    if any(k in m for k in AUTH_MARKERS):
        return "auth"
    if any(k in m for k in TRANSIENT_MARKERS):
        return "transient"
    return "transient"


def find_codex(binary: str | None = None) -> str | None:
    if binary and Path(binary).exists():
        return binary
    return shutil.which("codex")


def parse_exec_jsonl(stdout: str) -> CLIOutcome:
    """Classify one ``codex exec --json`` event stream."""
    o = CLIOutcome()
    text: str | None = None
    errors: list[str] = []
    warnings: list[str] = []
    violations: list[str] = []
    completed = False
    for ev in iter_json_lines(stdout):
        t = ev.get("type")
        if t == "thread.started":
            o.extra["thread_id"] = ev.get("thread_id")
        elif t in ("item.started", "item.updated", "item.completed"):
            item = ev.get("item") or {}
            it = item.get("type")
            if it not in BENIGN_ITEMS:
                violations.append(str(it))
            elif it == "agent_message" and t == "item.completed":
                text = str(item.get("text", ""))
            elif it == "error" and t == "item.completed":
                warnings.append(str(item.get("message", ""))[:300])
        elif t == "turn.completed":
            completed = True
            u = ev.get("usage") or {}
            o.tokens_in = int(u.get("input_tokens") or 0)
            o.tokens_cached = int(u.get("cached_input_tokens") or 0)
            o.tokens_out = int(u.get("output_tokens") or 0)
            o.tokens_reasoning = int(u.get("reasoning_output_tokens") or 0)
        elif t == "turn.failed":
            err = ev.get("error") or {}
            errors.append(str(err.get("message", err)))
        elif t == "error":
            errors.append(str(ev.get("message", ev)))
    if warnings:
        o.extra["client_warnings"] = sorted(set(warnings))
    if violations:
        o.error_kind, o.error = "isolation", f"tool items in a tool-free turn: {sorted(set(violations))}"
        o.extra["isolation_violation"] = sorted(set(violations))
        return o
    if errors and not completed:
        msg = " | ".join(errors)[:600]
        o.error_kind, o.error = classify_error(msg), msg
        return o
    if text is None:
        o.error_kind, o.error = "transient", "no agent message in the event stream"
        return o
    o.ok, o.text = True, text
    return o


class CodexRateLimits:
    """Read the plan's allowance snapshot through ``codex app-server`` (no model call)."""

    def __init__(self, codex: str, env: dict[str, str], cwd: Path) -> None:
        self.codex, self.env, self.cwd = codex, env, cwd

    def read(self, timeout_s: float = 45.0) -> dict[str, Any]:
        argv = [self.codex, "app-server", "--strict-config", "-c", "features.fast_mode=false"]
        proc = subprocess.Popen(
            argv,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            cwd=str(self.cwd),
            env=self.env,
            text=True,
            encoding="utf-8",
        )
        try:
            assert proc.stdin is not None and proc.stdout is not None

            def send(obj: dict[str, Any]) -> None:
                assert proc.stdin is not None
                proc.stdin.write(json.dumps(obj) + "\n")
                proc.stdin.flush()

            def wait_for(rid: int) -> dict[str, Any]:
                assert proc.stdout is not None
                deadline = time.time() + timeout_s
                while time.time() < deadline:
                    line = proc.stdout.readline()
                    if not line:
                        break
                    try:
                        msg = json.loads(line)
                    except json.JSONDecodeError:
                        continue
                    if msg.get("id") == rid:
                        if "error" in msg:
                            raise RuntimeError(f"app-server error: {msg['error']}")
                        return dict(msg.get("result") or {})
                raise RuntimeError("app-server did not answer")

            send(
                {
                    "jsonrpc": "2.0",
                    "id": 1,
                    "method": "initialize",
                    "params": {"clientInfo": {"name": "ethosutra", "version": "0.2.0"}},
                }
            )
            wait_for(1)
            send({"jsonrpc": "2.0", "method": "initialized"})
            send({"jsonrpc": "2.0", "id": 2, "method": "account/rateLimits/read", "params": None})
            res = wait_for(2)
        finally:
            try:
                if proc.stdin:
                    proc.stdin.close()
            except OSError:
                pass
            proc.terminate()
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                proc.kill()
        snap = res.get("rateLimits") or {}
        return {
            "plan_type": snap.get("planType"),
            "primary": snap.get("primary"),
            "secondary": snap.get("secondary"),
            "credits": snap.get("credits"),
            "rate_limit_reached": snap.get("rateLimitReachedType"),
            "spend_control_reached": snap.get("spendControlReached"),
            "read_unix": time.time(),
        }


def guard_verdict(snapshot: dict[str, Any], guard: dict[str, Any]) -> tuple[str, str, float | None] | None:
    """(kind, reason, resume_after) if the universe must pause before spending more allowance."""
    p, s = snapshot.get("primary") or {}, snapshot.get("secondary") or {}
    credits = snapshot.get("credits") or {}
    if snapshot.get("rate_limit_reached"):
        resume = max(float(p.get("resetsAt") or 0), float(s.get("resetsAt") or 0)) or None
        return ("quota_exhausted", f"plan reports {snapshot['rate_limit_reached']}", resume)
    if guard.get("pause_if_credits_present", True) and (credits.get("hasCredits") or credits.get("unlimited")):
        return (
            "budget_guard",
            "purchased credits are present; Codex may spend them automatically after the allowance — "
            "the simulation pauses (set pause_if_credits_present: false only after removing that risk)",
            None,
        )
    pmax = int(guard.get("max_primary_used_percent", 80))
    smax = int(guard.get("max_secondary_used_percent", 60))
    if p and int(p.get("usedPercent", 0)) >= pmax:
        return ("quota_exhausted", f"5-hour window at {p.get('usedPercent')}% (ceiling {pmax}%)", p.get("resetsAt"))
    if s and int(s.get("usedPercent", 0)) >= smax:
        return ("quota_exhausted", f"weekly window at {s.get('usedPercent')}% (ceiling {smax}%)", s.get("resetsAt"))
    return None


class CodexProvider(CLIProvider):
    name = "codex"

    def __init__(self, settings: ProviderSettings, *, activity: Any = None, routines: bool = False) -> None:
        super().__init__(settings, activity=activity)
        self.binary = find_codex(settings.binary)
        self.routines = routines
        self.box = sandbox_dir(settings.sandbox_root, "codex")
        self.workdir = self.box / "work"
        self.instructions = self.box / "neutral_instructions.md"
        if not self.instructions.exists() or self.instructions.read_text(encoding="utf-8") != NEUTRAL_INSTRUCTIONS:
            self.instructions.write_text(NEUTRAL_INSTRUCTIONS, encoding="utf-8")
        self.env = clean_env()
        self.limits_last: dict[str, Any] | None = None
        self._last_check = 0.0
        self._since_check = 0

    # -- command ------------------------------------------------------------------------------------
    def command(self, req: GenerationRequest) -> list[str]:
        if not self.binary:
            raise FileNotFoundError("codex CLI not found on PATH")
        instr = str(self.instructions)
        if "'" in instr:
            raise ValueError("sandbox path must not contain a single quote")
        argv = [
            self.binary,
            "exec",
            "--strict-config",
            "--ignore-user-config",
            "--ignore-rules",
            "--ephemeral",
            "--skip-git-repo-check",
            "-s",
            "read-only",
            "-C",
            str(self.workdir),
            "-m",
            self.settings.model,
            "-c",
            'web_search="disabled"',
            "-c",
            f"model_instructions_file='{instr}'",
        ]
        if self.settings.reasoning_effort:
            argv += ["-c", f'model_reasoning_effort="{self.settings.reasoning_effort}"']
        for feat in DISABLED_FEATURES:
            argv += ["--disable", feat]
        for key in DISABLED_INSTRUCTIONS:
            argv += ["-c", f"{key}=false"]
        # V3 requests carry their own strict schema; V2 purposes are looked up exactly as before.
        override = req.metadata.get("schema")
        schema = (
            override
            if isinstance(override, dict)
            else schema_for(str(req.metadata.get("purpose", "")), routines=self.routines)
        )
        if schema is not None and self.settings.use_output_schema:
            argv += ["--output-schema", str(write_schema(self.box / "schemas", schema))]
        argv += ["--json", "-"]
        return argv

    def _invoke(self, req: GenerationRequest) -> CLIOutcome:
        try:
            argv = self.command(req)
        except FileNotFoundError as exc:
            return CLIOutcome(error_kind="unavailable", error=str(exc))
        res = run_process(
            argv,
            stdin_text=render_transcript(req.messages),
            cwd=self.workdir,
            env=self.env,
            timeout_s=self.settings.timeout_s,
            registry=self._procs,
            lock=self._lock,
        )
        if res.timed_out:
            return CLIOutcome(error_kind="timeout", error=f"no reply within {self.settings.timeout_s}s")
        o = parse_exec_jsonl(res.stdout)
        if not o.ok and o.error_kind == "transient" and res.returncode not in (0, None) and res.stderr.strip():
            msg = res.stderr.strip()[-600:]
            o.error_kind, o.error = classify_error(msg), msg
        o.model = self.settings.model
        o.extra["seconds"] = round(res.seconds, 2)
        with self._lock:
            self._since_check += 1
        return o

    # -- allowance guard ----------------------------------------------------------------------------
    def read_limits(self) -> dict[str, Any] | None:
        if not self.binary:
            return None
        try:
            snap = CodexRateLimits(self.binary, self.env, self.workdir).read()
        except Exception as exc:
            return {"error": f"{type(exc).__name__}: {exc}"[:300], "read_unix": time.time()}
        self.limits_last = snap
        return snap

    def before_batch(self, n: int) -> None:
        g = self.settings.guard
        interval = float(g.get("check_interval_s", 120))
        every = int(g.get("check_every_requests", 30))
        now = time.time()
        if self.limits_last is not None and now - self._last_check < interval and self._since_check < every:
            return
        snap = self.read_limits()
        self._last_check, self._since_check = now, 0
        if snap is None or "error" in snap:
            if g.get("require_limits", True):
                raise ProviderPaused(
                    "budget_guard",
                    f"could not read the plan's usage limits ({(snap or {}).get('error', 'codex missing')}); "
                    "pausing rather than spending allowance blind",
                    provider=self.name,
                )
            return
        if self.activity:
            self.activity.note(provider_limits=snap)
        verdict = guard_verdict(snap, g)
        if verdict is not None:
            kind, reason, resume = verdict
            exc = ProviderPaused(kind, reason, provider=self.name, resume_after_unix=resume, details=snap)
            with self._lock:
                self._usage["pauses"].append({**exc.to_dict(), "unix": time.time()})
            raise exc

    def quota_is_throttle(self, outcome: CLIOutcome) -> bool:
        """A 429 while the plan's windows are below their ceilings is request-rate throttling."""
        with self._lock:
            fresh = self.limits_last is not None and time.time() - float(self.limits_last.get("read_unix", 0)) < 30
            snap = self.limits_last if fresh else None
        if snap is None:
            snap = self.read_limits()
        if not snap or "error" in snap:
            return False
        if self.activity:
            self.activity.note(provider_limits=snap)
        return guard_verdict(snap, self.settings.guard) is None

    # -- discovery ----------------------------------------------------------------------------------
    def list_models(self) -> list[dict[str, Any]]:
        if not self.binary:
            return []
        res = run_process(
            [self.binary, "debug", "models"], stdin_text=None, cwd=self.workdir, env=self.env, timeout_s=60
        )
        try:
            data = json.loads(res.stdout)
        except json.JSONDecodeError:
            return []
        return [
            {
                "id": m.get("slug"),
                "visibility": m.get("visibility"),
                "reasoning_levels": [x.get("effort") for x in m.get("supported_reasoning_levels", [])],
                "default_reasoning": m.get("default_reasoning_level"),
                "context_window": m.get("context_window"),
            }
            for m in data.get("models", [])
        ]

    def catalog_provenance(self) -> dict[str, Any]:
        cache = Path.home() / ".codex" / "models_cache.json"
        if not cache.exists():
            return {}
        try:
            d = json.loads(cache.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return {}
        entry = next((m for m in d.get("models", []) if m.get("slug") == self.settings.model), None)
        return {
            "catalog_fetched_at": d.get("fetched_at"),
            "catalog_etag": d.get("etag"),
            "client_version": d.get("client_version"),
            "catalog_entry_present": entry is not None,
        }

    def version(self) -> str | None:
        if not self.binary:
            return None
        res = run_process([self.binary, "--version"], stdin_text=None, cwd=self.workdir, env=self.env, timeout_s=30)
        return res.stdout.strip() or None

    def login_status(self) -> str:
        if not self.binary:
            return "codex CLI not found"
        res = run_process(
            [self.binary, "login", "status"], stdin_text=None, cwd=self.workdir, env=self.env, timeout_s=30
        )
        return (res.stdout + res.stderr).strip()[:200]

    def info(self) -> dict[str, Any]:
        return {
            "provider": self.name,
            "client": "codex exec",
            "model": self.settings.model,
            "reasoning_effort": self.settings.reasoning_effort,
            "model_identity": "requested slug; the event stream does not echo the serving model",
            "structured_output": self.settings.use_output_schema,
            "isolation": {
                "user_config": "ignored",
                "rules": "ignored",
                "sandbox": "read-only",
                "workdir": str(self.workdir),
                "session_files": "ephemeral",
                "disabled_features": list(DISABLED_FEATURES),
                "disabled_instructions": list(DISABLED_INSTRUCTIONS),
                "web_search": "disabled",
                "instructions": "neutral replacement (model_instructions_file)",
            },
            "sampling": "temperature/top_p/max tokens are not exposed by the client (not applied)",
            "catalog": self.catalog_provenance(),
            "limits_last": self.limits_last,
        }
