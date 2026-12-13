"""Unattended execution of one universe: run, wait out allowance pauses, resume, until a terminal state.

The supervisor never changes provider, model or configuration and never retries around a limit. It
reacts to the runner's status:

* ``completed`` / ``failed`` / ``invalidated`` — stop;
* ``quota_exhausted`` — wait until the provider's reported reset time (or a growing cool-down when none
  was reported), re-read the allowance where the provider supports it, then resume;
* ``paused`` for provider unavailability — wait a growing cool-down (15 min, doubling, at most 2 h), then
  resume; at most ``max_resumes`` automatic resumptions in total;
* ``paused`` by the operator, for a budget guard, a sign-in problem, an eligibility block or a degraded day
  (too many fallbacks) — stop: these need a person;
* ``checkpointed`` (planned wall-clock chunk) — continue immediately;
* ``budget_exhausted`` (the researcher's own cap) — stop.

State for the dashboard is written to ``live/supervisor.json``. An operator pause or stop written while
the supervisor is waiting ends the wait.
"""

from __future__ import annotations

import json
import os
import time
from pathlib import Path
from typing import Any

from ethosutra.core.canonical import loose_dumps
from ethosutra.experiments.config import ExperimentConfig
from ethosutra.experiments.runner import read_control

AUTO_RESUME_KINDS = {"quota_exhausted", "provider_unavailable"}
STOP_KINDS = {"budget_guard", "auth_required", "prohibited", "cancelled"}
MIN_WAIT_S = 120.0
UNAVAILABLE_WAIT_S = (900.0, 1800.0, 3600.0, 7200.0)
NO_RESET_WAIT_S = (900.0, 1800.0, 3600.0, 7200.0)


def _write_state(run_dir: Path, **state: Any) -> None:
    p = run_dir / "live" / "supervisor.json"
    p.parent.mkdir(parents=True, exist_ok=True)
    body = {"pid": os.getpid(), "updated_unix": time.time(), **state}
    tmp = p.with_suffix(".tmp")
    tmp.write_text(loose_dumps(body), encoding="utf-8")
    tmp.replace(p)


def _manifest(run_dir: Path) -> dict[str, Any]:
    p = run_dir / "manifest.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}


def decide_next(manifest: dict[str, Any], waits_so_far: int, now: float) -> tuple[str, float, str]:
    """(action, wake_unix, why) with action in {"stop", "continue", "wait"}."""
    status = manifest.get("status")
    reason = str(manifest.get("status_reason", ""))
    if status in ("completed", "failed", "invalidated", "budget_exhausted"):
        return "stop", now, f"status {status}"
    if status == "checkpointed":
        return "continue", now, "planned chunk boundary"
    if status == "interrupted" or reason.startswith(("paused by operator", "stopped by operator")):
        return "stop", now, reason or "interrupted"
    if reason.startswith("degraded:"):
        return "stop", now, reason
    pauses = manifest.get("pauses") or []
    last = pauses[-1] if pauses else {}
    kind = str(last.get("kind", ""))
    if kind in STOP_KINDS:
        return "stop", now, f"{kind}: {last.get('message', '')}"
    if status in ("quota_exhausted", "paused") and kind in AUTO_RESUME_KINDS:
        k = min(waits_so_far, len(NO_RESET_WAIT_S) - 1)
        resume_after = last.get("resume_after_unix") or manifest.get("resume_after_unix")
        if kind == "quota_exhausted" and resume_after:
            wake = max(float(resume_after) + 60.0, now + MIN_WAIT_S)
        elif kind == "quota_exhausted":
            wake = now + NO_RESET_WAIT_S[k]
        else:
            wake = now + UNAVAILABLE_WAIT_S[k]
        return "wait", wake, f"{kind}: {last.get('message', '')}"
    return "stop", now, f"status {status}: {reason}"


def startup_action(manifest: dict[str, Any], now: float) -> tuple[str, str]:
    """What an unattended start (``experiment ensure``) may do with an existing, inactive universe:
    ("resume", why) after an unclean exit or an allowance pause; ("none", why) when a person decided or
    must decide (operator pause or stop, degraded day, budget, sign-in, eligibility) or the run is over."""
    status = manifest.get("status")
    reason = str(manifest.get("status_reason", ""))
    if status in ("completed", "failed", "invalidated"):
        return "none", f"status {status}"
    if status == "running":
        return "resume", "the previous process ended without recording a status (resuming from the last tick)"
    if status == "interrupted" and not reason.startswith("stopped by operator"):
        return "resume", reason or "interrupted"
    action, _, why = decide_next(manifest, 0, now)
    if action in ("wait", "continue"):
        return "resume", why
    return "none", why


def _limits_ok(cfg: ExperimentConfig) -> tuple[bool, float | None, str]:
    """Re-read the allowance before resuming (Codex only); (ok, reset_unix, why)."""
    if cfg.cognition.model.provider != "codex":
        return True, None, "no allowance snapshot for this provider"
    from ethosutra.experiments.factory import providers_config_path  # noqa: PLC0415
    from ethosutra.gateway.codex import CodexProvider, guard_verdict  # noqa: PLC0415
    from ethosutra.gateway.registry import load_operational, settings_for  # noqa: PLC0415

    op = load_operational(providers_config_path())
    p = CodexProvider(settings_for("codex", cfg.cognition.model.model_id, None, operational=op))
    snap = p.read_limits()
    if not snap or "error" in snap:
        return False, None, f"allowance unreadable: {(snap or {}).get('error')}"
    verdict = guard_verdict(snap, op["codex"]["guard"])
    if verdict is None:
        return True, None, "allowance below ceilings"
    kind, why, reset = verdict
    return False, (float(reset) if reset else None), f"{kind}: {why}"


def active_supervisor(run_dir: Path) -> int | None:
    """Pid of another live supervisor of this universe (running or waiting), else None."""
    from ethosutra.experiments.runner import pid_alive  # noqa: PLC0415

    try:
        st = json.loads((Path(run_dir) / "live" / "supervisor.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    pid = int(st.get("pid") or 0)
    if st.get("state") in ("running", "waiting") and pid != os.getpid() and pid_alive(pid):
        return pid
    return None


def _wait(
    run_dir: Path,
    cfg: ExperimentConfig,
    wake: float,
    why: str,
    *,
    status: Any,
    resumes: int,
    history: list[dict[str, Any]],
    sleep: Any,
) -> dict[str, Any] | None:
    """Wait until ``wake``, honouring operator commands, then confirm the allowance (waiting again while it
    is above the ceilings). None when the universe may resume; the supervisor's result when it must stop."""
    while True:
        _write_state(run_dir, state="waiting", until_unix=wake, why=why, resumes=resumes, history=history[-20:])
        while time.time() < wake:
            ctl = read_control(run_dir)
            if ctl is not None:
                (run_dir / "control.json").replace(run_dir / "control.honoured.json")
                msg = f"{ctl['command']} by operator while waiting"
                _write_state(run_dir, state="stopped", status=status, why=msg, resumes=resumes, history=history)
                return {"status": status, "why": msg, "resumes": resumes}
            sleep(min(30.0, max(1.0, wake - time.time())))
        ok, reset, lwhy = _limits_ok(cfg)
        if ok:
            return None
        why = lwhy
        wake = max((reset or 0.0) + 60.0, time.time() + MIN_WAIT_S)


def supervise(
    run_dir: Path,
    *,
    config_path: Path | None = None,
    max_resumes: int = 40,
    echo: bool = False,
    sleep: Any = time.sleep,
) -> dict[str, Any]:
    from ethosutra.experiments.factory import run_experiment  # noqa: PLC0415

    run_dir = Path(run_dir)
    created = (run_dir / "events.sqlite").exists()
    cfg_file = run_dir / "config.yaml" if created else config_path
    if cfg_file is None:
        raise ValueError("a new run needs a configuration file")
    cfg = ExperimentConfig.from_yaml(cfg_file)
    other = active_supervisor(run_dir)
    if other is not None:
        return {"status": None, "why": f"another supervisor (pid {other}) is already running this universe"}
    resumes = 0
    waits = 0
    history: list[dict[str, Any]] = []
    if created:  # a universe waiting out an allowance pause is not resumed before its reset
        m = _manifest(run_dir)
        action, wake, why = decide_next(m, 0, time.time())
        if action == "wait" and wake > time.time():
            stopped = _wait(run_dir, cfg, wake, why, status=m.get("status"), resumes=0, history=history, sleep=sleep)
            if stopped is not None:
                return stopped
    while True:
        _write_state(run_dir, state="running", resumes=resumes, history=history[-20:])
        result, _ = run_experiment(cfg, run_dir, resume=created, echo=echo)
        created = True
        m = _manifest(run_dir)
        now = time.time()
        action, wake, why = decide_next(m, waits, now)
        history.append({"unix": now, "status": result.status, "action": action, "why": why[:300]})
        if action == "stop":
            _write_state(run_dir, state="stopped", status=result.status, why=why, resumes=resumes, history=history)
            return {"status": result.status, "why": why, "resumes": resumes}
        if action == "continue":
            waits = 0
            continue
        if resumes >= max_resumes:
            _write_state(
                run_dir,
                state="stopped",
                status=result.status,
                why="automatic resume limit reached",
                resumes=resumes,
                history=history,
            )
            return {"status": result.status, "why": "automatic resume limit reached", "resumes": resumes}
        stopped = _wait(run_dir, cfg, wake, why, status=m.get("status"), resumes=resumes, history=history, sleep=sleep)
        if stopped is not None:
            return stopped
        waits += 1
        resumes += 1
