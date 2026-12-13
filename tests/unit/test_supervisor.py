"""Supervisor decisions: when an unattended universe waits, resumes or stops, and that it never runs twice."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

import pytest
import yaml

from ethosutra.experiments.config import ExperimentConfig
from ethosutra.experiments.runner import write_control
from ethosutra.experiments.supervisor import active_supervisor, decide_next, startup_action, supervise
from tests.conftest import SMALL_WORLD

NOW = 1_800_000_000.0


def _m(status: str, reason: str = "", kind: str | None = None, resume_after: float | None = None) -> dict[str, Any]:
    pauses = [{"kind": kind, "message": "m", "resume_after_unix": resume_after}] if kind else []
    return {"status": status, "status_reason": reason, "pauses": pauses}


@pytest.mark.parametrize(
    ("manifest", "action"),
    [
        (_m("completed"), "stop"),
        (_m("failed"), "stop"),
        (_m("budget_exhausted"), "stop"),
        (_m("checkpointed"), "continue"),
        (_m("paused", "paused by operator: x"), "stop"),
        (_m("interrupted", "stopped by operator: x"), "stop"),
        (_m("paused", "degraded: too many fallbacks"), "stop"),
        (_m("paused", "auth", kind="auth_required"), "stop"),
        (_m("paused", "guard", kind="budget_guard"), "stop"),
        (_m("quota_exhausted", "q", kind="quota_exhausted", resume_after=NOW + 3600), "wait"),
        (_m("quota_exhausted", "q", kind="quota_exhausted"), "wait"),
        (_m("paused", "down", kind="provider_unavailable"), "wait"),
    ],
)
def test_decide_next(manifest: dict[str, Any], action: str) -> None:
    assert decide_next(manifest, 0, NOW)[0] == action


def test_quota_wait_follows_the_reported_reset() -> None:
    _, wake, _ = decide_next(_m("quota_exhausted", "q", kind="quota_exhausted", resume_after=NOW + 3600), 0, NOW)
    assert wake == NOW + 3600 + 60
    _, wake, _ = decide_next(_m("quota_exhausted", "q", kind="quota_exhausted", resume_after=NOW - 10), 0, NOW)
    assert wake >= NOW + 120  # never immediately


@pytest.mark.parametrize(
    ("manifest", "what"),
    [
        (_m("running"), "resume"),  # unclean exit
        (_m("interrupted", "KeyboardInterrupt"), "resume"),
        (_m("quota_exhausted", "q", kind="quota_exhausted", resume_after=NOW + 60), "resume"),
        (_m("checkpointed"), "resume"),
        (_m("completed"), "none"),
        (_m("paused", "paused by operator: x"), "none"),
        (_m("interrupted", "stopped by operator: x"), "none"),
        (_m("paused", "degraded: x"), "none"),
        (_m("budget_exhausted"), "none"),
    ],
)
def test_startup_action(manifest: dict[str, Any], what: str) -> None:
    assert startup_action(manifest, NOW)[0] == what


def _write_supervisor(run_dir: Path, pid: int, state: str) -> None:
    (run_dir / "live").mkdir(parents=True, exist_ok=True)
    (run_dir / "live" / "supervisor.json").write_text(json.dumps({"pid": pid, "state": state}), encoding="utf-8")


def test_active_supervisor(tmp_path: Path) -> None:
    assert active_supervisor(tmp_path) is None
    _write_supervisor(tmp_path, os.getpid(), "waiting")
    assert active_supervisor(tmp_path) is None  # this process itself is not "another" supervisor
    child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"])
    try:
        _write_supervisor(tmp_path, child.pid, "waiting")
        assert active_supervisor(tmp_path) == child.pid
        _write_supervisor(tmp_path, child.pid, "stopped")
        assert active_supervisor(tmp_path) is None
    finally:
        child.kill()
        child.wait()
    _write_supervisor(tmp_path, child.pid, "running")
    assert active_supervisor(tmp_path) is None  # the process has gone


def _paused_run(tmp_path: Path, resume_after: float) -> Path:
    cfg = ExperimentConfig.model_validate(
        {
            "id": "sup",
            "seed": 1,
            "societies": [{"treatment": "control"}],
            "founders_per_society": 1,
            "horizon_days": 1,
            "world": SMALL_WORLD.model_dump(mode="json"),
            "engineering_test_data": True,
        }
    )
    rd = tmp_path / "sup"
    rd.mkdir()
    (rd / "config.yaml").write_text(yaml.safe_dump(cfg.model_dump(mode="json")), encoding="utf-8")
    (rd / "events.sqlite").write_bytes(b"")
    m = _m("quota_exhausted", "allowance", kind="quota_exhausted", resume_after=resume_after)
    (rd / "manifest.json").write_text(json.dumps(m), encoding="utf-8")
    return rd


def test_supervisor_waits_for_the_reset_before_resuming(tmp_path: Path) -> None:
    rd = _paused_run(tmp_path, time.time() + 3600)
    write_control(rd, "stop", "test")  # honoured during the wait: nothing is resumed
    slept: list[float] = []
    out = supervise(rd, sleep=slept.append)
    assert out["why"] == "stop by operator while waiting"
    assert not slept and not (rd / "control.json").exists()
    st = json.loads((rd / "live" / "supervisor.json").read_text(encoding="utf-8"))
    assert st["state"] == "stopped"


def test_supervisor_refuses_a_second_instance(tmp_path: Path) -> None:
    rd = _paused_run(tmp_path, time.time() + 3600)
    child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"])
    try:
        _write_supervisor(rd, child.pid, "waiting")
        out = supervise(rd, sleep=lambda s: None)
        assert "already running" in out["why"]
        assert json.loads((rd / "live" / "supervisor.json").read_text())["pid"] == child.pid  # untouched
    finally:
        child.kill()
        child.wait()
