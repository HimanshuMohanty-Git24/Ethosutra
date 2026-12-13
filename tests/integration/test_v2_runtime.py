"""V2 runtime: provider pauses, resumption, operator control, run lock, routines (engineering test data).

The central guarantee: a universe that pauses (quota, provider loss, operator) and later resumes ends in
exactly the state of an uninterrupted run, and no reply that already arrived is requested again.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

import pytest

from ethosutra.cognition.prompts import EDUCATION_SYSTEM, REFLECTION_SYSTEM
from ethosutra.experiments import runner
from ethosutra.experiments.config import ExperimentConfig
from ethosutra.experiments.factory import run_experiment
from ethosutra.experiments.runner import RunError, RunLock, write_control
from ethosutra.inference.base import GenerationRequest, GenerationResult, ProviderPaused
from ethosutra.inference.scripted import ScriptedProvider
from ethosutra.persistence.snapshot import replay_society
from ethosutra.persistence.store import SQLiteEventStore
from ethosutra.simulation.rules import Rules
from tests.conftest import SMALL_WORLD
from tests.integration.test_llm_cognition import scripted

ROOT = Path(__file__).resolve().parents[2]


def _cfg(**over: Any) -> ExperimentConfig:
    data: dict[str, Any] = {
        "id": "v2-runtime",
        "seed": 777,
        "universe": "T",
        "societies": [{"treatment": "stoic"}, {"treatment": "control"}],
        "founders_per_society": 3,
        "horizon_days": 2,
        "world": SMALL_WORLD.model_dump(mode="json"),
        "cognition": {
            "policy": "llm",
            "model": {"provider": "scripted", "model_id": "scripted"},
            "education": {"enabled": True, "passages_per_founder": 2},
        },
        "engineering_test_data": True,
    }
    data.update(over)
    return ExperimentConfig.model_validate(data)


class PausingProvider(ScriptedProvider):
    """Answers like ``scripted`` but pauses once, mid-batch, after ``after`` answered requests."""

    def __init__(self, after: int | None, kind: str = "quota_exhausted") -> None:
        super().__init__(scripted)
        self.after = after
        self.kind = kind
        self.answered: list[str] = []

    def generate(self, requests: list[GenerationRequest]) -> list[GenerationResult]:
        out: list[GenerationResult] = []
        for r in requests:
            if self.after is not None and len(self.answered) >= self.after:
                exc = ProviderPaused(self.kind, "test pause", provider="scripted", resume_after_unix=1.0)
                exc.partial = list(zip(requests[: len(out)], out, strict=True))
                self.after = None
                raise exc
            out.extend(super().generate([r]))
            self.answered.append(r.request_id)
        return out


def _final_hashes(run_dir: Path) -> dict[str, str]:
    return {k: v[-1][2] for k, v in json.loads((run_dir / "state_hashes.json").read_text()).items()}


def _manifest(run_dir: Path) -> dict[str, Any]:
    return json.loads((run_dir / "manifest.json").read_text())


@pytest.mark.parametrize("pause_after", [5, 40, 140])  # during education, early decisions, later
def test_pause_and_resume_equals_uninterrupted_run(tmp_path: Path, pause_after: int) -> None:
    cfg = _cfg()
    ref = PausingProvider(None)
    run_experiment(cfg, tmp_path / "ref", provider=ref, root=ROOT, echo=False)
    assert _manifest(tmp_path / "ref")["status"] == "completed"

    first = PausingProvider(pause_after)
    res, _ = run_experiment(cfg, tmp_path / "p", provider=first, root=ROOT, echo=False)
    m = _manifest(tmp_path / "p")
    assert res.status == "quota_exhausted" and m["resumable"] and m["pauses"][0]["kind"] == "quota_exhausted"

    second = PausingProvider(None)
    res2, _ = run_experiment(cfg, tmp_path / "p", provider=second, root=ROOT, echo=False, resume=True)
    assert res2.status == "completed"
    assert _final_hashes(tmp_path / "p") == _final_hashes(tmp_path / "ref")
    # nothing that had arrived was requested again
    assert len(first.answered) + len(second.answered) == len(ref.answered)
    assert not set(first.answered) & set(second.answered)

    store = SQLiteEventStore(tmp_path / "p" / "events.sqlite")
    rules = Rules(cfg.world.physics)
    for sid in store.societies():
        replay_society(store, sid, rules, verify_hashes=True)
    store.close()


def test_operator_pause_then_resume(tmp_path: Path) -> None:
    cfg = _cfg(horizon_days=1)
    run_dir = tmp_path / "op"
    run_dir.mkdir()
    write_control(run_dir, "pause", "test")
    res, _ = run_experiment(cfg, run_dir, provider=ScriptedProvider(scripted), root=ROOT, echo=False)
    assert res.status == "paused" and "operator" in _manifest(run_dir)["status_reason"]
    assert not (run_dir / "control.json").exists()
    res2, _ = run_experiment(cfg, run_dir, provider=ScriptedProvider(scripted), root=ROOT, echo=False, resume=True)
    assert res2.status == "completed"
    progress = json.loads((run_dir / "live" / "progress.json").read_text())
    assert progress["status"] == "completed" and progress["universe"] == "T"


def test_manifest_keeps_the_commit_of_each_session(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """The commit is recorded when a session starts, never rewritten by a later manifest write."""
    cfg = _cfg(horizon_days=1)
    run_dir = tmp_path / "commits"
    run_dir.mkdir()
    write_control(run_dir, "pause", "test")
    monkeypatch.setattr(runner, "git_commit", lambda repo=None: "created-on")
    run_experiment(cfg, run_dir, provider=ScriptedProvider(scripted), root=ROOT, echo=False)
    assert _manifest(run_dir)["git_commit"] == "created-on" and "git_commits" not in _manifest(run_dir)
    monkeypatch.setattr(runner, "git_commit", lambda repo=None: "resumed-on")
    res, _ = run_experiment(cfg, run_dir, provider=ScriptedProvider(scripted), root=ROOT, echo=False, resume=True)
    m = _manifest(run_dir)
    assert res.status == "completed"
    assert m["git_commit"] == "created-on" and m["git_commits"] == ["resumed-on"]


def test_run_lock_refuses_a_second_live_process(tmp_path: Path) -> None:
    lock = RunLock(tmp_path)
    (tmp_path / "run.lock").write_text(json.dumps({"pid": os.getppid() or 1}))
    if lock.holder() is None:
        pytest.skip("parent pid not visible on this platform")
    with pytest.raises(RunError):
        lock.acquire()
    (tmp_path / "run.lock").write_text(json.dumps({"pid": 2**31 - 7}))  # no such process: stale
    lock.acquire()
    assert json.loads((tmp_path / "run.lock").read_text())["pid"] == os.getpid()
    lock.release()
    assert not (tmp_path / "run.lock").exists()


def routine_script(req: GenerationRequest) -> str:
    system = req.messages[0]["content"]
    if system in (EDUCATION_SYSTEM, REFLECTION_SYSTEM):
        return scripted(req)
    return json.dumps(
        {
            "thought": "settle into work",
            "goal": "gather",
            "continue_current": False,
            "plan": [],
            "routine": {
                "name": "gather and rest",
                "steps": [{"type": "gather", "resource": "food", "hours": 2}, {"type": "rest", "hours": 1}],
                "repeat": 3,
                "max_hours": 12,
                "stop_when": [{"if": "carrying_at_least", "item": "food", "value": 30}],
                "interrupt_when": [{"if": "thirst_above", "value": 650}, {"if": "health_below", "value": 300}],
            },
        }
    )


def test_routines_reduce_requests_and_replay_exactly(tmp_path: Path) -> None:
    on = _cfg(
        cognition={
            "policy": "llm",
            "model": {"provider": "scripted", "model_id": "scripted"},
            "routines": {"enabled": True},
            "education": {"enabled": False},
        },
        horizon_days=1,
    )
    off = _cfg(
        cognition={
            "policy": "llm",
            "model": {"provider": "scripted", "model_id": "scripted"},
            "routines": {"enabled": False},
            "education": {"enabled": False},
        },
        horizon_days=1,
    )
    p_on, p_off = ScriptedProvider(routine_script), ScriptedProvider(routine_script)
    run_experiment(on, tmp_path / "on", provider=p_on, root=ROOT, echo=False)
    run_experiment(off, tmp_path / "off", provider=p_off, root=ROOT, echo=False)
    assert p_on.calls < p_off.calls

    store = SQLiteEventStore(tmp_path / "on" / "events.sqlite")
    types = [e.type for e in store.iter_events()]
    assert "routine_adopted" in types and "routine_cycle_started" in types and "routine_ended" in types
    rules = Rules(on.world.physics)
    for sid in store.societies():
        replay_society(store, sid, rules, verify_hashes=True)
    ended = [e.payload["reason"] for e in store.iter_events() if e.type == "routine_ended"]
    assert set(ended) <= {
        "replaced",
        "ended_by_decision",
        "completed",
        "interrupted",
        "finished",
        "expired",
        "step_failed",
    }
    store.close()
    # routine proposals are ignored entirely when the feature is off (identical for every society)
    store_off = SQLiteEventStore(tmp_path / "off" / "events.sqlite")
    assert not [e for e in store_off.iter_events() if e.type.startswith("routine_")]
    store_off.close()
