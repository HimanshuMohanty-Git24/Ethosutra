"""Shared machinery for CLI-backed providers.

* ``run_process`` runs one client invocation with a hard timeout that kills the whole process tree.
* ``CLIProvider`` implements the ``InferenceProvider`` protocol: bounded concurrency, bounded retries of
  *transient* failures only, usage accounting, activity reporting and pause semantics.

Failure policy (protocol v2, research/protocols/v2-cli-cognition.md):

* quota / rate limit, authentication, eligibility and budget-guard failures raise ``ProviderPaused``
  immediately (never retried, never replaced by invented behaviour): the universe pauses and can resume
  later with the same configuration;
* transient failures (timeouts, crashes, network errors) are retried ``transient_retries`` times; if they
  persist, the provider pauses as ``provider_unavailable``;
* short-term throttling (a rate-limit reply while the plan's allowance is not exhausted, as confirmed by
  ``quota_is_throttle``) is respected, not worked around: every worker stops starting requests for a
  growing cool-down and the request rate is halved; after ``throttle_retries`` consecutive cool-downs the
  universe pauses as ``quota_exhausted``;
* a reply that arrives but is unusable (no JSON, wrong shape) is returned as text: the cognition layer
  retries once with feedback and then applies its documented, labelled, treatment-neutral fallback;
* a reply whose event stream shows tool use is an isolation violation: it is discarded and counted.
"""

from __future__ import annotations

import json
import os
import queue
import subprocess
import sys
import threading
import time
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from ethosutra.inference.base import GenerationRequest, GenerationResult, ProviderPaused

# Variables that could silently switch a client from the user's subscription/free allowance to metered,
# paid API billing. They are removed from every client environment (no paid fallback, ever).
PAID_KEY_VARIABLES = (
    "OPENAI_API_KEY",
    "CODEX_API_KEY",
    "AZURE_OPENAI_API_KEY",
    "ANTHROPIC_API_KEY",
    "OPENROUTER_API_KEY",
    "GEMINI_API_KEY",
    "GOOGLE_API_KEY",
    "GOOGLE_GENAI_API_KEY",
    "DEEPSEEK_API_KEY",
    "GROQ_API_KEY",
    "MISTRAL_API_KEY",
    "XAI_API_KEY",
    "TOGETHER_API_KEY",
    "FIREWORKS_API_KEY",
)


@dataclass
class ProcResult:
    returncode: int | None
    stdout: str
    stderr: str
    seconds: float
    timed_out: bool


@dataclass
class CLIOutcome:
    """A client invocation, classified."""

    text: str = ""
    ok: bool = False
    tokens_in: int = 0
    tokens_out: int = 0
    tokens_cached: int = 0
    tokens_reasoning: int = 0
    model: str | None = None
    # None | quota | auth | unavailable | transient | timeout | isolation | prohibited | paid
    error_kind: str | None = None
    error: str | None = None
    resume_after_unix: float | None = None
    extra: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class ProviderSettings:
    provider: str
    model: str
    reasoning_effort: str | None = None
    timeout_s: int = 180
    concurrency: int = 2
    transient_retries: int = 1
    max_requests: int | None = None  # hard cap per process session (second guard besides quotas)
    binary: str | None = None
    sandbox_root: Path | None = None
    guard: dict[str, Any] = field(default_factory=dict)
    use_output_schema: bool = True
    # pacing: minimum seconds between request starts (all workers share one schedule)
    min_interval_s: float = 2.0
    # short-term throttling (HTTP 429 while the allowance is not exhausted): every worker waits
    # throttle_cooldown_s * 3**k, at most throttle_retries times in a row, then the universe pauses
    throttle_retries: int = 3
    throttle_cooldown_s: float = 60.0


def clean_env(extra: dict[str, str] | None = None) -> dict[str, str]:
    env = {k: v for k, v in os.environ.items() if k.upper() not in PAID_KEY_VARIABLES}
    env.pop("ETHOSUTRA_ROOT", None)
    if extra:
        env.update(extra)
    return env


def kill_tree(proc: subprocess.Popen[bytes]) -> None:
    if proc.poll() is not None:
        return
    if sys.platform == "win32":
        subprocess.run(
            ["taskkill", "/PID", str(proc.pid), "/T", "/F"],
            capture_output=True,
            check=False,
            timeout=30,
        )
    else:
        proc.kill()


def run_process(
    argv: list[str],
    *,
    stdin_text: str | None,
    cwd: Path,
    env: dict[str, str],
    timeout_s: float,
    registry: set[subprocess.Popen[bytes]] | None = None,
    lock: threading.Lock | None = None,
) -> ProcResult:
    flags = 0
    if sys.platform == "win32":
        flags = subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP
    t0 = time.time()
    proc = subprocess.Popen(
        argv,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        cwd=str(cwd),
        env=env,
        creationflags=flags,
    )
    if registry is not None and lock is not None:
        with lock:
            registry.add(proc)
    timed_out = False
    try:
        try:
            out, err = proc.communicate(stdin_text.encode("utf-8") if stdin_text is not None else None, timeout_s)
        except subprocess.TimeoutExpired:
            timed_out = True
            kill_tree(proc)
            try:
                out, err = proc.communicate(timeout=30)
            except subprocess.TimeoutExpired:
                out, err = b"", b""
    finally:
        if registry is not None and lock is not None:
            with lock:
                registry.discard(proc)
    return ProcResult(
        proc.returncode,
        out.decode("utf-8", errors="replace"),
        err.decode("utf-8", errors="replace"),
        time.time() - t0,
        timed_out,
    )


def run_streaming(
    argv: list[str],
    *,
    cwd: Path,
    env: dict[str, str],
    timeout_s: float,
    stop_on: Any = None,
    registry: set[subprocess.Popen[bytes]] | None = None,
    lock: threading.Lock | None = None,
) -> ProcResult:
    """Run a client that emits JSON lines; stop early once ``stop_on(line)`` is true.

    Some clients keep running after reporting a terminal error (OpenCode after a free-limit error); the
    process tree is killed as soon as that line arrives instead of waiting for the timeout.
    """
    flags = 0
    if sys.platform == "win32":
        flags = subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP
    t0 = time.time()
    proc = subprocess.Popen(
        argv,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        cwd=str(cwd),
        env=env,
        creationflags=flags,
    )
    if registry is not None and lock is not None:
        with lock:
            registry.add(proc)
    lines: queue.Queue[bytes | None] = queue.Queue()
    err_tail: deque[bytes] = deque(maxlen=200)

    def read_out() -> None:
        assert proc.stdout is not None
        for raw in iter(proc.stdout.readline, b""):
            lines.put(raw)
        lines.put(None)

    def read_err() -> None:
        assert proc.stderr is not None
        for raw in iter(proc.stderr.readline, b""):
            err_tail.append(raw)

    threads = [threading.Thread(target=read_out, daemon=True), threading.Thread(target=read_err, daemon=True)]
    for t in threads:
        t.start()
    out: list[str] = []
    timed_out = False
    deadline = t0 + timeout_s
    try:
        while True:
            remaining = deadline - time.time()
            if remaining <= 0:
                timed_out = True
                kill_tree(proc)
                break
            try:
                raw = lines.get(timeout=min(remaining, 1.0))
            except queue.Empty:
                continue
            if raw is None:
                break
            s = raw.decode("utf-8", errors="replace")
            out.append(s)
            if stop_on is not None and stop_on(s):
                kill_tree(proc)
                break
        try:
            proc.wait(timeout=30)
        except subprocess.TimeoutExpired:
            kill_tree(proc)
        for t in threads:
            t.join(timeout=5)
    finally:
        if registry is not None and lock is not None:
            with lock:
                registry.discard(proc)
    return ProcResult(
        proc.returncode,
        "".join(out),
        b"".join(err_tail).decode("utf-8", errors="replace"),
        time.time() - t0,
        timed_out,
    )


def iter_json_lines(text: str) -> list[dict[str, Any]]:
    out = []
    for raw in text.splitlines():
        line = raw.strip()
        if not line.startswith("{"):
            continue
        try:
            obj = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(obj, dict):
            out.append(obj)
    return out


def render_transcript(messages: tuple[dict[str, str], ...] | list[dict[str, str]]) -> str:
    """One prompt from a chat transcript; identical for every provider and every society.

    CLI clients accept a single prompt, so the (in-world) system text, the user turn and any retry
    feedback are rendered as clearly delimited sections.
    """
    parts: list[str] = []
    for m in messages:
        role, content = m.get("role", "user"), m.get("content", "")
        if role == "system":
            parts.append(content.strip())
        elif role == "assistant":
            parts.append("YOUR PREVIOUS REPLY (it could not be used):\n" + content.strip())
        else:
            parts.append(content.strip())
    return "\n\n---\n\n".join(parts) + "\n"


# --------------------------------------------------------------------------------------------- activity
class ActivityLog:
    """In-flight and recent provider requests, for the live dashboard (no prompts, no secrets)."""

    def __init__(self, path: Path | None = None, recent: int = 300) -> None:
        self.path = path
        self._lock = threading.Lock()
        self._inflight: dict[str, dict[str, Any]] = {}
        self._recent: deque[dict[str, Any]] = deque(maxlen=recent)
        self._last_flush = 0.0
        self.state: dict[str, Any] = {}

    def started(self, req: GenerationRequest, provider: str, model: str) -> None:
        md = req.metadata
        with self._lock:
            self._inflight[req.request_id] = {
                "request_id": req.request_id,
                "provider": provider,
                "model": model,
                "society": md.get("society"),
                "agent": md.get("agent"),
                "purpose": md.get("purpose"),
                "tick": md.get("tick"),
                "started_unix": time.time(),
                "sent_unix": None,  # set when the request leaves the pacer; until then it is queued
            }
        self.flush()

    def sending(self, req: GenerationRequest) -> None:
        """The request left the pacer and its client process is starting (once per attempt)."""
        with self._lock:
            rec = self._inflight.get(req.request_id)
            if rec is not None:
                rec["sent_unix"] = time.time()
        self.flush(force=True)  # once per paced request

    def finished(self, req: GenerationRequest, res: GenerationResult, outcome: CLIOutcome | None) -> None:
        with self._lock:
            rec = self._inflight.pop(req.request_id, {"request_id": req.request_id})
            rec.update(
                {
                    "finished_unix": time.time(),
                    "latency_ms": round(res.latency_ms, 1),
                    "ok": res.finish_reason != "error",
                    "error_kind": outcome.error_kind if outcome else None,
                    "error": (res.error or "")[:200] or None,
                    "tokens_in": res.prompt_tokens,
                    "tokens_out": res.completion_tokens,
                }
            )
            self._recent.append(rec)
        self.flush()

    def note(self, **state: Any) -> None:
        with self._lock:
            self.state.update(state)
        self.flush(force=True)

    def snapshot(self) -> dict[str, Any]:
        with self._lock:
            return {
                "updated_unix": time.time(),
                "inflight": sorted(self._inflight.values(), key=lambda r: r["started_unix"]),
                "recent": list(self._recent)[-120:],
                "state": dict(self.state),
            }

    def flush(self, force: bool = False) -> None:
        if self.path is None:
            return
        now = time.time()
        if not force and now - self._last_flush < 0.5:
            return
        self._last_flush = now
        snap = self.snapshot()
        tmp = self.path.with_suffix(".tmp")
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp.write_text(json.dumps(snap, default=str), encoding="utf-8")
            os.replace(tmp, self.path)
        except OSError:
            pass  # the dashboard view is best-effort; the event store is authoritative


# --------------------------------------------------------------------------------------------- provider
class CLIProvider:
    """Base class; subclasses implement ``_invoke`` (one request → one classified outcome)."""

    name = "cli"

    def __init__(self, settings: ProviderSettings, *, activity: ActivityLog | None = None) -> None:
        self.settings = settings
        self.model_name = f"{self.name}/{settings.model}"
        self.activity = activity
        self._lock = threading.Lock()
        self._procs: set[subprocess.Popen[bytes]] = set()
        self._cancelled = False
        self._interval = max(0.0, settings.min_interval_s)
        self._next_start = 0.0
        self._cooldown_until = 0.0
        self._throttle_streak = 0
        self._ok_streak = 0
        self._guard_lock = threading.Lock()
        # optional callback(request, result) for every reply as it arrives (inference.cache)
        self.on_result: Any = None
        self._usage: dict[str, Any] = {
            "provider": self.name,
            "model": settings.model,
            "requests": 0,
            "ok": 0,
            "failed": 0,
            "retried_transient": 0,
            "throttled": 0,
            "throttle_wait_s": 0.0,
            "isolation_violations": 0,
            "errors_by_kind": {},
            "tokens_in": 0,
            "tokens_out": 0,
            "tokens_cached": 0,
            "tokens_reasoning": 0,
            "latency_ms_total": 0.0,
            "latency_ms_max": 0.0,
            "pauses": [],
        }

    # -- hooks ------------------------------------------------------------------------------------
    def _invoke(self, req: GenerationRequest) -> CLIOutcome:  # pragma: no cover - abstract
        raise NotImplementedError

    def before_batch(self, n: int) -> None:
        """Eligibility / budget checks before a batch (raise ``ProviderPaused`` to stop)."""

    def quota_is_throttle(self, outcome: CLIOutcome) -> bool:
        """True if a rate-limit reply is short-term throttling rather than an exhausted allowance."""
        return False

    def _wait_turn(self) -> None:
        """Block until this worker may start a request (pacing and throttle cool-downs)."""
        while True:
            if self._cancelled:
                raise self._pause("cancelled", "batch cancelled", None, count=False)
            with self._lock:
                now = time.time()
                start = max(self._next_start, self._cooldown_until)
                if start <= now:
                    self._next_start = now + self._interval
                    return
            time.sleep(min(1.0, start - now))

    def _throttle(self, outcome: CLIOutcome) -> bool:
        """Register a throttling reply; False when the cool-down budget is spent (the universe pauses)."""
        with self._lock:
            if self._throttle_streak >= self.settings.throttle_retries:
                return False
            wait = self.settings.throttle_cooldown_s * (3**self._throttle_streak)
            self._throttle_streak += 1
            self._ok_streak = 0
            self._cooldown_until = max(self._cooldown_until, time.time() + wait)
            self._interval = min(30.0, max(2.0, self._interval * 2))
            self._usage["throttled"] += 1
            self._usage["throttle_wait_s"] = round(self._usage["throttle_wait_s"] + wait, 1)
        if self.activity:
            self.activity.note(throttled_until_unix=self._cooldown_until, request_interval_s=self._interval)
        return True

    def info(self) -> dict[str, Any]:
        return {"provider": self.name, "model": self.settings.model, "reasoning_effort": self.settings.reasoning_effort}

    # -- protocol ---------------------------------------------------------------------------------
    def generate(self, requests: list[GenerationRequest]) -> list[GenerationResult]:
        if not requests:
            return []
        cap = self.settings.max_requests
        if cap is not None and self._usage["requests"] + len(requests) > cap:
            raise self._pause(
                "budget_guard", f"session request cap of {cap} reached ({self._usage['requests']} sent)", None
            )
        self._cancelled = False
        self.before_batch(len(requests))
        results: list[GenerationResult | None] = [None] * len(requests)
        pause: ProviderPaused | None = None
        workers = max(1, min(self.settings.concurrency, len(requests)))
        with ThreadPoolExecutor(max_workers=workers, thread_name_prefix=f"{self.name}-req") as ex:
            futures = [ex.submit(self._one, r) for r in requests]
            for i, fut in enumerate(futures):
                try:
                    results[i] = fut.result()
                except ProviderPaused as exc:
                    if pause is None:
                        pause = exc
                        self.cancel()
        if pause is not None:
            # replies that did arrive are handed back so the caller can keep them (inference.cache)
            pause.partial = [(requests[i], r) for i, r in enumerate(results) if r is not None]
            raise pause
        return [r for r in results if r is not None]

    def cancel(self) -> None:
        """Stop issuing requests and kill in-flight client processes."""
        self._cancelled = True
        with self._lock:
            procs = list(self._procs)
        for p in procs:
            kill_tree(p)

    def reset_cancel(self) -> None:
        self._cancelled = False

    def guard(self) -> None:
        """Allowance check during long batches (one worker at a time; ``before_batch`` rate-limits itself)."""
        with self._guard_lock:
            self.before_batch(0)

    def _one(self, req: GenerationRequest) -> GenerationResult:
        if self._cancelled:
            raise self._pause("cancelled", "batch cancelled", None, count=False)
        self.guard()
        attempts = self.settings.transient_retries + 1
        outcome = CLIOutcome()
        t0 = time.time()
        if self.activity:
            self.activity.started(req, self.name, self.settings.model)
        res: GenerationResult | None = None
        try:
            attempt = 0
            while attempt < attempts:
                self._wait_turn()
                if self.activity:
                    self.activity.sending(req)
                t0 = time.time()
                outcome = self._invoke(req)
                self._account(outcome, time.time() - t0)
                if outcome.error_kind == "quota" and not self._cancelled and self.quota_is_throttle(outcome):
                    if self._throttle(outcome):
                        continue  # wait out the cool-down, then send the same request again
                    n = self.settings.throttle_retries
                    outcome.error = f"still throttled after {n} cool-downs: {outcome.error}"
                if outcome.ok:
                    with self._lock:
                        self._throttle_streak = 0
                        self._ok_streak += 1
                        if self._ok_streak >= 10 and self._interval > self.settings.min_interval_s:
                            self._interval = max(self.settings.min_interval_s, self._interval * 0.8)
                            self._ok_streak = 0
                if outcome.error_kind in ("quota", "auth", "prohibited", "paid"):
                    kind = {
                        "quota": "quota_exhausted",
                        "auth": "auth_required",
                        "prohibited": "prohibited",
                        "paid": "budget_guard",
                    }[outcome.error_kind]
                    raise self._pause(kind, outcome.error or kind, outcome.resume_after_unix)
                if outcome.error_kind in ("transient", "timeout", "unavailable"):
                    attempt += 1
                    if attempt < attempts and not self._cancelled:
                        with self._lock:
                            self._usage["retried_transient"] += 1
                        time.sleep(min(30.0, 5.0 * attempt))
                        continue
                    raise self._pause("provider_unavailable", outcome.error or outcome.error_kind, None)
                break
            latency = (time.time() - t0) * 1000
            if outcome.ok:
                res = GenerationResult(
                    req.request_id,
                    outcome.text,
                    outcome.tokens_in,
                    outcome.tokens_out,
                    latency,
                    "stop",
                    outcome.model or self.model_name,
                    extra={
                        "tokens_cached": outcome.tokens_cached,
                        "tokens_reasoning": outcome.tokens_reasoning,
                        **outcome.extra,
                    },
                )
            else:  # isolation violation or other unusable invocation: no text reaches the agent
                res = GenerationResult(
                    req.request_id,
                    "",
                    outcome.tokens_in,
                    outcome.tokens_out,
                    latency,
                    "error",
                    outcome.model or self.model_name,
                    error=f"{outcome.error_kind}: {outcome.error}",
                    extra=dict(outcome.extra),
                )
            if self.on_result is not None and res.finish_reason != "error":
                self.on_result(req, res)
            return res
        finally:
            if self.activity:
                done = res or GenerationResult(
                    req.request_id, "", 0, 0, (time.time() - t0) * 1000, "error", self.model_name, error="paused"
                )
                # the dashboard's counters and pacing, also before the first tick and after interval recovery
                self.activity.note(usage=self.usage(), request_interval_s=self._interval)
                self.activity.finished(req, done, outcome)

    def _pause(self, kind: str, message: str, resume_after: float | None, *, count: bool = True) -> ProviderPaused:
        exc = ProviderPaused(kind, message, provider=self.name, resume_after_unix=resume_after)
        if count:
            with self._lock:
                self._usage["pauses"].append({**exc.to_dict(), "unix": time.time()})
        return exc

    def _account(self, o: CLIOutcome, seconds: float) -> None:
        with self._lock:
            u = self._usage
            u["requests"] += 1
            if o.ok:
                u["ok"] += 1
            else:
                u["failed"] += 1
                k = o.error_kind or "unknown"
                u["errors_by_kind"][k] = u["errors_by_kind"].get(k, 0) + 1
                if k == "isolation":
                    u["isolation_violations"] += 1
            u["tokens_in"] += o.tokens_in
            u["tokens_out"] += o.tokens_out
            u["tokens_cached"] += o.tokens_cached
            u["tokens_reasoning"] += o.tokens_reasoning
            ms = seconds * 1000
            u["latency_ms_total"] += ms
            u["latency_ms_max"] = max(u["latency_ms_max"], ms)

    def usage(self) -> dict[str, Any]:
        with self._lock:
            u: dict[str, Any] = json.loads(json.dumps(self._usage))
        u["latency_ms_mean"] = round(u["latency_ms_total"] / u["requests"], 1) if u["requests"] else None
        u["latency_ms_total"] = round(u["latency_ms_total"], 1)
        u["latency_ms_max"] = round(u["latency_ms_max"], 1)
        return u

    def close(self) -> None:
        self.cancel()


def sandbox_dir(root: Path | None, provider: str) -> Path:
    """An empty working directory outside the repository for one provider's agent invocations."""
    base = root or Path(os.environ.get("LOCALAPPDATA") or Path.home() / ".cache") / "ethosutra" / "sandbox"
    d = Path(base) / provider
    (d / "work").mkdir(parents=True, exist_ok=True)
    return d
