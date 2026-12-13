"""Regression tests for defects found by the pre-launch code review (protocol change log, 2026-12-09)."""

from __future__ import annotations

import json
from typing import Any

import numpy as np

from ethosutra.v3 import calendar as cal
from ethosutra.v3 import economy, society
from ethosutra.v3.analysis import budget_checks
from ethosutra.v3.config import CognitionConfig, ExperimentV3Config
from ethosutra.v3.engine import World
from ethosutra.v3.knowledge import TECHS
from ethosutra.v3.laya import decide as laya_decide
from ethosutra.v3.manas import LayaGate, Router, education_situations
from ethosutra.v3.policy import RECONSIDER
from ethosutra.v3.state import Institution

ITEMS_ZEROED = ("food", "wood", "stone", "clay", "ore", "fiber")
REPLY = json.dumps({"reflection": "r", "beliefs": [], "drop_beliefs": [], "policy": None, "institution": None})


def cfg(mode: str = "mock", **kw: Any) -> ExperimentV3Config:
    base: dict[str, Any] = dict(
        run_id="t",
        profile="test",
        seed=11,
        treatments=("control", "control"),
        founders_per_society=4,
        horizon_years=3,
        engineering_test_data=True,
        cognition=CognitionConfig(mode=mode, external_budget=40, contact_reserve_per_society=1, laya_enabled=False),
    )
    base.update(kw)
    return ExperimentV3Config.model_validate(base)


def world(c: ExperimentV3Config, router: Router | None = None) -> World:
    w = World(c)
    w.create()
    w.cognition = router or Router(c)
    education_situations(w, {r: [[] for _ in range(c.founders_per_society)] for r in range(w.n_regions)})
    return w


class Recorder:
    """A caller that answers every request with a valid, content-free reply and remembers what it was asked."""

    def __init__(self, text: str | None = REPLY, error: str | None = None) -> None:
        self.text, self.error = text, error
        self.items: list[dict[str, Any]] = []

    def __call__(self, tier: str, items: list[dict[str, Any]]) -> list[dict[str, Any]]:
        self.items += items
        return [
            {"text": self.text, "error": self.error, "model": "m", "latency_ms": 1.0, "tokens": [1, 1]} for _ in items
        ]


def test_regrowth_takes_fresh_versions_from_the_table_clock() -> None:
    w = world(cfg())
    w.run_until(40)
    T = w.state.T
    before, clock0 = T.version[: T.n].copy(), T.clock
    w._regrowth()
    changed = T.version[: T.n] != before
    assert changed.any()
    fresh = T.version[: T.n][changed]
    assert (fresh > clock0).all() and len(np.unique(fresh)) == fresh.size and T.clock == clock0 + fresh.size


def test_restitution_flows_to_the_wronged_household() -> None:
    w = world(cfg())
    w.run_until(1)
    s, t = w.state, w.state.t
    sid, x, y = next(
        (k, *sorted(h for h in st.households if s.households[h].dissolved_t is None)[:2])
        for k, st in sorted(s.settlements.items())
        if len([h for h in st.households if s.households[h].dissolved_t is None]) >= 2
    )
    victim, offender = y, x  # the wronged household has the larger id: the old rule paid the other way
    for h, food in ((offender, 60_000), (victim, 0)):
        s.H.set_value(s.households[h].row, "food", t, food)
    for m in s.households[victim].members:
        s.persons[m].policy = {**s.persons[m].policy, "conflict_style": "negotiate"}
    key = "|".join(sorted((x, y)))
    s.stats["grievance"] = {key: 600}
    s.stats["grievance_meta"] = {key: {"victim": victim, "kind": "theft"}}

    class Always:
        def integers(self, lo: int, hi: int | None = None) -> int:
            return 0

    society._resolve_disputes(w, Always(), sid)  # type: ignore[arg-type]
    assert w.store(victim, "food") > 0
    assert w.store(offender, "food") < 60_000
    assert key not in s.stats["grievance"] and key not in s.stats["grievance_meta"]


def test_households_gather_materials_for_research() -> None:
    w = world(cfg())
    w.run_until(1)
    s, t = w.state, w.state.t
    tech = "pottery"
    assert "clay" in TECHS[tech].materials
    for hid in sorted(s.households):
        if w.best_tile(hid, "clay") is None:
            continue
        members = [s.persons[m] for m in s.households[hid].members if s.persons[m].alive]
        # numeracy costs nothing and stays affordable: it must not block gathering for the objective
        members[0].techs = sorted(set(members[0].techs) | set(TECHS[tech].prereqs))
        for item in ITEMS_ZEROED:
            s.H.set_value(s.households[hid].row, item, t, 0)
        goal = economy._research_material_goal(w, hid, members, {"learning_objectives": [tech]})
        assert goal is not None and goal[0] == "dig_clay"
        return
    raise AssertionError("no household can reach clay")


def test_situation_ids_are_unique_within_a_day() -> None:
    w = world(cfg())
    w.run_until(1)
    p = w.state.alive()[0]
    w.situations.clear()
    w.raise_situation(p, "bereavement", {"stakes": 50, "novelty": 30})
    w.raise_situation(p, "bereavement", {"stakes": 50, "novelty": 30})
    assert len({x.sid for x in w.situations}) == 2


def test_decade_situations_are_raised_for_those_who_chose_them() -> None:
    assert "decade" in RECONSIDER
    assert not {"contact", "bereavement", "discovery"} & set(RECONSIDER)  # occasions that never deliberate
    w = world(cfg())
    w.run_until(1)
    adults = [p for p in w.state.alive() if w.age_days(p) >= 16 * 360]
    for i, p in enumerate(adults):
        p.policy = {**p.policy, "reconsider_when": ["decade"] if i % 2 == 0 else ["famine"]}
    w.situations.clear()
    w.state.t = 10 * cal.DAYS_PER_YEAR  # the first day of year 11
    w._on_year("~", None)
    raised = {x.person for x in w.situations if x.category == "decade"}
    assert raised == {p.pid for i, p in enumerate(adults) if i % 2 == 0}


def test_a_failed_call_is_recorded_as_an_external_request_with_a_local_fallback() -> None:
    c = cfg("external")
    recs: list[dict[str, Any]] = []
    caller = Recorder(text=None, error="provider error")
    w = world(c, Router(c, caller=caller, on_decision=recs.append))
    w.run_until(1)
    edu = [d for d in recs if d["category"] == "education"]
    assert edu and all(d["layer"] == "external" and d["fallback"] == "local" and not d["applied"] for d in edu)
    assert budget_checks(c, recs)["external_total"] == len(caller.items) == len(edu)


def test_stored_replies_are_reused_and_replay_needs_the_same_prompt() -> None:
    c = cfg("external")
    first = Recorder()
    w1 = world(c, Router(c, caller=first))
    w1.run_until(1)
    assert first.items
    # a pause after the replies arrived but before the step was recorded: the resumed step must not ask again
    replies = {it["sid"]: {"prompt_hash": it["prompt_hash"], "text": REPLY, "error": None} for it in first.items}
    again = Recorder()
    w2 = world(c, Router(c, caller=again, replies=replies))
    w2.run_until(1)
    assert again.items == [] and w2.state.state_hash() == w1.state.state_hash()
    # a recorded decision whose prompt differs is not replayed: the call is made
    stale = {it["sid"]: {"prompt_hash": "0" * 64, "layer": "external", "data": None} for it in first.items}
    third = Recorder()
    w3 = world(c, Router(c, caller=third, recorded=stale))
    w3.run_until(1)
    assert len(third.items) == len(first.items)


def test_laya_applies_the_evaluated_temperature_for_its_category() -> None:
    logits = (2.0, 1.0, 0.5, -1.0)

    class Decider:
        def evaluate_detailed(self, items: list[Any]) -> list[Any]:
            return [(laya_decide(items[0].item_id, logits, 1.76, 600, 1.0), logits)]

    w = world(cfg())
    recs: list[dict[str, Any]] = []
    gate = LayaGate(
        Decider,
        act_categories=("conflict_response",),
        shadow=True,
        per_region_month=2,
        min_confidence=600,
        temperature_permille={"conflict_response": 500},
        on_decision=recs.append,
    )
    options = (("negotiate", "a"), ("mediate", "b"), ("avoid", "c"), ("assert", "d"))
    choice = gate.decide(w, 0, "conflict_response", "k1", "How do I respond?", options, "state", 1)
    sharp, shipped = laya_decide("k1", logits, 0.5, 600, 1.0), laya_decide("k1", logits, 1.76, 600, 1.0)
    assert recs[0]["temperature_permille"] == 500 and recs[0]["confidence"] == sharp.confidence > shipped.confidence
    assert choice == (None if sharp.abstained else sharp.choice)


def test_a_pause_mid_step_never_resends_replies_already_received(tmp_path: Any) -> None:
    from pathlib import Path
    from types import SimpleNamespace

    from ethosutra.inference.base import ProviderPaused
    from ethosutra.v3.archive import Archive
    from ethosutra.v3.runner import ChroniclesRunner, CodexCaller

    class FakeProvider:
        def __init__(self, fail_after: int | None) -> None:
            self.batches, self.requests, self.fail_after = 0, 0, fail_after
            self.asked: list[str] = []

        def generate(self, reqs: list[Any]) -> list[Any]:
            self.batches += 1
            if self.fail_after is not None and self.batches > self.fail_after:
                raise ProviderPaused("quota_exhausted", "test window", provider="codex")
            self.requests += len(reqs)
            self.asked += [r.request_id for r in reqs]
            return [
                SimpleNamespace(
                    text=REPLY, error=None, model="m", latency_ms=1.0, prompt_tokens=1, completion_tokens=1, extra={}
                )
                for _ in reqs
            ]

    class FakeCaller(CodexCaller):
        def __init__(self, c: ExperimentV3Config, fail_after: int | None) -> None:
            super().__init__(c, Path.cwd())
            self.interval = 0.0
            self.fake = FakeProvider(fail_after)

        def _provider(self, tier: str) -> Any:
            return self.fake

    c = cfg("external")
    run_dir = Path(tmp_path) / "r"
    first = FakeCaller(c, fail_after=2)
    st = ChroniclesRunner(c, run_dir, caller=first).run()
    assert st["state"] == "paused" and first.fake.requests > 0
    a = Archive(run_dir / "archive.sqlite", readonly=True)
    stored = [d for d in a.decisions().values() if d.get("kind") == "reply"]
    assert len(stored) == first.fake.requests == a.get_meta("requests_sent")
    a.close()

    second = FakeCaller(c, fail_after=None)
    st = ChroniclesRunner(c, run_dir, caller=second).run()
    n_edu = c.founders_per_society * len(c.treatments)
    assert st["state"] == "completed"
    edu = lambda ids: {x for x in ids if ":education:" in x}  # noqa: E731
    assert edu(first.fake.asked).isdisjoint(edu(second.fake.asked))  # nothing answered before the pause is re-sent
    assert len(edu(first.fake.asked) | edu(second.fake.asked)) == n_edu
    assert st["requests_sent"] == first.fake.requests + second.fake.requests <= c.cognition.external_budget


def test_laya_temperature_must_lie_on_the_evaluated_grid() -> None:
    import pytest

    with pytest.raises(ValueError, match="evaluated grid"):
        cfg(cognition=CognitionConfig(mode="mock", laya_temperature_permille={"conflict_response": 100}))


def test_a_laya_record_is_replayed_only_for_the_same_item() -> None:
    calls: list[str] = []

    class Decider:
        def evaluate_detailed(self, items: list[Any]) -> list[Any]:
            calls.append(items[0].item_id)
            logits = (2.0, 0.0)
            return [(laya_decide(items[0].item_id, logits, 1.0, 600, 1.0), logits)]

    w = world(cfg())
    stale = {"laya:k": {"item_hash": "0" * 64, "choice": 1, "confidence": 999, "abstained": False}}
    gate = LayaGate(
        Decider, act_categories=("x",), shadow=False, per_region_month=2, min_confidence=600, recorded=stale
    )
    gate.decide(w, 0, "x", "k", "Which?", (("a", "A"), ("b", "B")), "state", 0)
    assert calls == ["laya:k"]  # a changed item is evaluated afresh, never answered from the old record


def test_an_institution_without_an_inheritance_rule_leaves_later_laws_in_force() -> None:
    w = world(cfg())
    sid = sorted(w.state.settlements)[0]
    region = w.state.settlements[sid].region

    def found(iid: str, law: str) -> None:
        w.state.institutions[iid] = Institution(iid, region, iid, "p", 0, "x", sid, rules={"inheritance": law})

    assert w._inheritance_law(sid) == "children"
    found("i1", "none")  # the local template: no rule of its own
    assert w._inheritance_law(sid) == "children"
    found("i2", "eldest")  # a later institution's law applies (it was shadowed by "none" before the fix)
    assert w._inheritance_law(sid) == "eldest"
    found("i0", "community")  # the oldest institution that sets a law wins
    assert w._inheritance_law(sid) == "community"
