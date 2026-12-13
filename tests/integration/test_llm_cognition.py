"""LLM cognition pipeline with scripted / recorded providers (engineering test data).

Checks: education forms beliefs through events, reflection works, malformed output is
retried then replaced by the neutral fallback, inference is logged, runs replay exactly
from the event log, and re-running from recorded model outputs reproduces the run.
"""

from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

from ethosutra.cognition.llm_policy import LLMCognition
from ethosutra.cognition.prompts import EDUCATION_SYSTEM, REFLECTION_SYSTEM
from ethosutra.experiments.config import ExperimentConfig
from ethosutra.experiments.runner import ExperimentRunner
from ethosutra.inference.base import GenerationRequest
from ethosutra.inference.scripted import RecordedProvider, ScriptedProvider
from ethosutra.persistence.snapshot import replay_society
from ethosutra.persistence.store import SQLiteEventStore
from ethosutra.philosophy.corpus import Corpus
from ethosutra.simulation.rules import Rules
from tests.conftest import SMALL_WORLD

ROOT = Path(__file__).resolve().parents[2]
DIRECTIONS = ("north", "south", "east", "west")


def scripted(req: GenerationRequest) -> str:
    system, user = req.messages[0]["content"], req.messages[-1]["content"]
    h = int(hashlib.sha256(req.request_id.encode()).hexdigest(), 16)
    if system == EDUCATION_SYSTEM and "what matters most" in user:
        ids = re.findall(r"\[(p\d+:b\d+)\]", user)
        return json.dumps({"outlook": "Care for the people near me.", "based_on": ids[:2]})
    if system == EDUCATION_SYSTEM:
        stance = ("accept", "qualify", "reject")[h % 3]
        return json.dumps(
            {
                "interpretation": "It asks for steadiness.",
                "stance": stance,
                "belief": f"Belief {h % 97}",
                "conviction": 1 + h % 5,
            }
        )
    if system == REFLECTION_SYSTEM:
        mems = re.findall(r"\[(p\d+:m\d+)\]", user)
        beliefs = re.findall(r"\[(p\d+:b\d+)\] \(", user)
        return json.dumps(
            {
                "insights": [{"text": "Water matters most in the mornings.", "importance": 6, "evidence": mems[:2]}],
                "belief_updates": (
                    [{"belief_id": beliefs[0], "status": "qualified", "reason": "experience", "evidence": mems[:1]}]
                    if beliefs
                    else []
                ),
                "new_beliefs": [{"statement": "Working together is easier.", "evidence": mems[:1]}],
            }
        )
    # decisions: some first attempts are malformed to exercise the retry path
    if req.request_id.endswith(":a0") and h % 7 == 0:
        return "I think I should go north for a while."
    energy = re.search(r"energy (\d+)", user)
    if energy and int(energy.group(1)) < 350:
        return '{"thought": "tired", "goal": "rest", "plan": [{"type": "sleep", "hours": 8}]}'
    thirst = re.search(r"thirst (\d+)", user)
    if thirst and int(thirst.group(1)) > 500:
        return '{"thought": "thirsty", "goal": "drink", "plan": [{"type": "drink"}]}'
    return json.dumps(
        {
            "thought": "look around",
            "goal": "explore",
            "continue_current": False,
            "plan": [
                {"type": "explore", "direction": DIRECTIONS[h % 4], "distance": 2},
                {"type": "gather", "resource": "food", "hours": 2},
            ],
        }
    )


def _config(**overrides: object) -> ExperimentConfig:
    return ExperimentConfig.model_validate(
        {
            **overrides,
            "id": "llm-scripted",
            "seed": 4242,
            "societies": [{"treatment": "stoic"}, {"treatment": "control"}],
            "founders_per_society": 4,
            "horizon_days": 2,
            "world": SMALL_WORLD.model_dump(mode="json"),
            "cognition": {
                "policy": "llm",
                "model": {"provider": "scripted", "model_id": "scripted"},
                "education": {"enabled": True, "passages_per_founder": 3},
            },
            "engineering_test_data": True,
        }
    )


def _run(run_dir: Path, provider: object, **overrides: object) -> ExperimentRunner:
    cfg = _config(**overrides)
    corpus = Corpus.load(root=ROOT)
    heritage = {t: corpus.heritage(t, seed=cfg.seed, passages_per_founder=3) for t in ("stoic", "control")}
    policy = LLMCognition(provider, cfg.cognition, seed=cfg.seed)  # type: ignore[arg-type]
    runner = ExperimentRunner(cfg, run_dir, policy, heritage=heritage, echo=False)  # type: ignore[arg-type]
    runner.create()
    runner.run()
    return runner


def test_llm_pipeline_end_to_end_and_replay(tmp_path: Path) -> None:
    run_dir = tmp_path / "run"
    runner = _run(run_dir, ScriptedProvider(scripted))
    manifest = json.loads((run_dir / "manifest.json").read_text())
    assert manifest["status"] == "completed"
    usage = runner.policy.usage()
    assert usage["retries"] > 0 and usage["fallbacks"] == 0
    assert set(usage["by_purpose"]) >= {"education", "synthesis", "decision", "reflection"}

    store = SQLiteEventStore(run_dir / "events.sqlite")
    rules = Rules(_config().world.physics)
    recs = list(store.iter_inference())
    assert {r["purpose"] for r in recs} >= {"education", "synthesis", "decision", "reflection"}
    assert all(r["prompt"] for r in recs)
    for r in recs:  # treatment labels never reach the model
        assert "society-" not in r["prompt"]
        assert not re.search(r"\b(stoic|control) (society|treatment|group)\b", r["prompt"], re.I)

    for sid, sim in runner.sims.items():
        for agent in sim.state.agents.values():
            edu = [b for b in agent.beliefs.values() if b.origin == "education"]
            assert len(edu) == 4  # 3 passages + 1 synthesis
            assert all(b.sources for b in edu)
        reflected = [a for a in sim.state.agents.values() if any(m.kind == "reflection" for m in a.memories)]
        n_valid = sum(1 for r in recs if r["purpose"] == "reflection" and r["society"] == sid and r["valid"])
        assert reflected and len(reflected) == n_valid  # one reflection per successful call
        assert all(any(b.origin == "reflection" for b in a.beliefs.values()) for a in reflected)
        replayed = replay_society(store, sid, rules, verify_hashes=True)
        assert replayed.state_hash() == sim.state.state_hash()
    store.close()


def test_rerun_from_recorded_outputs_reproduces_state(tmp_path: Path) -> None:
    first = _run(tmp_path / "a", ScriptedProvider(scripted))
    store = SQLiteEventStore(tmp_path / "a" / "events.sqlite")
    records = {r["id"]: r["raw_output"] for r in store.iter_inference()}
    store.close()
    recorded = RecordedProvider(records)
    second = _run(tmp_path / "b", recorded)
    assert recorded.misses == []
    for sid in first.sims:
        assert first.sims[sid].state.state_hash() == second.sims[sid].state.state_hash()


def test_persistent_garbage_falls_back_neutrally(tmp_path: Path) -> None:
    def garbage(req: GenerationRequest) -> str:
        if req.messages[0]["content"] in (EDUCATION_SYSTEM, REFLECTION_SYSTEM):
            return scripted(req)
        return "no json at all"

    runner = _run(tmp_path / "g", ScriptedProvider(garbage), budget={"max_fallback_fraction": None})
    u = runner.policy.usage()
    assert u["fallbacks"] == u["decisions"] > 0
    assert u["retries"] >= u["decisions"]
    # every fallback is a neutral wait/continue, and with the fallback guard off the run completes
    assert json.loads((tmp_path / "g" / "manifest.json").read_text())["status"] == "completed"


def test_excessive_fallback_pauses_the_run(tmp_path: Path) -> None:
    """V2: prefer pausing over a day dominated by invented (fallback) behaviour."""

    def garbage(req: GenerationRequest) -> str:
        if req.messages[0]["content"] in (EDUCATION_SYSTEM, REFLECTION_SYSTEM):
            return scripted(req)
        return "no json at all"

    _run(tmp_path / "g", ScriptedProvider(garbage))
    m = json.loads((tmp_path / "g" / "manifest.json").read_text())
    assert m["status"] == "paused" and m["status_reason"].startswith("degraded:")
    assert m["resumable"] is True and m["simulated_days"] == 1


def test_validation_report_matches_recorded_history(tmp_path: Path) -> None:
    from ethosutra.analytics.validation import render_markdown, validation_report

    run_dir = tmp_path / "run"
    runner = _run(run_dir, ScriptedProvider(scripted))
    rep = validation_report(run_dir)
    assert rep["engineering_test_data"] is True and set(rep["societies"]) == set(runner.sims)
    store = SQLiteEventStore(run_dir / "events.sqlite")
    recs = list(store.iter_inference())
    for sid, srep in rep["societies"].items():
        events = list(store.iter_events(sid))
        n_dec = sum(1 for e in events if e.type == "decision_made")
        assert srep["cognition"]["decisions"] == n_dec > 0
        by_policy = srep["cognition"]["by_policy"]
        assert "fallback" not in by_policy and by_policy["llm"] > 0  # the scripted model never needs a fallback
        assert sum(by_policy.values()) == n_dec and set(by_policy) <= {"llm", "daily_cap_rest"}
        assert srep["founders"] == 4 and srep["treatment"] in ("stoic", "control")
        assert srep["memory_beliefs"]["beliefs_formed_by_origin"]["education"] == 4 * 4
        assert srep["memory_beliefs"]["passages_cited"] > 0
        assert sum(srep["memory_beliefs"]["education_stances"].values()) == 4 * 3  # 3 passages per founder
        assert srep["memory_beliefs"]["founders_with_synthesis"] == 4
        assert sum(srep["memory_beliefs"]["memories"].values()) == sum(1 for e in events if e.type == "memory_recorded")
        inf = rep["inference"][sid]
        assert inf["decision"]["calls"] == sum(1 for r in recs if r["society"] == sid and r["purpose"] == "decision")
        assert 0 < inf["decision"]["valid_rate"] < 1  # scripted provider emits some malformed first attempts
    store.close()
    md = render_markdown(rep)
    assert "Engineering test data: **True**" in md and all(sid in md for sid in rep["societies"])
