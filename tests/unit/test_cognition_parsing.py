"""Model-output parsing and prompt neutrality."""

from __future__ import annotations

import re

from ethosutra.cognition import prompts as P
from ethosutra.cognition.parsing import extract_json_object, parse_decision, parse_object
from ethosutra.cognition.perception import perceive
from ethosutra.simulation.rules import Rules
from tests.conftest import SMALL_WORLD, make_sim

TREATMENT_WORDS = re.compile(
    r"stoic|buddh|confuc|machiavell|dharm|gita|krishna|philosoph|treatment|experiment|control group|"
    r"society-\d|civilization|virtue|doctrine",
    re.I,
)


def test_extract_json_handles_fences_think_tags_and_trailing_commas() -> None:
    text = '<think>{"not": "this"}</think>Sure!\n```json\n{"a": 1, "b": {"c": "x}y"},}\n```'
    assert extract_json_object(text) == {"a": 1, "b": {"c": "x}y"}}
    assert extract_json_object("no json here") is None
    assert extract_json_object('[1, 2] then {"k": [1, 2,]}') == {"k": [1, 2]}


def test_parse_decision_valid_and_partial_plans() -> None:
    ok = parse_decision(
        '{"thought": "t", "goal": "g", "continue_current": false, '
        '"plan": [{"type": "drink"}, {"type": "sleep", "hours": 8}]}'
    )
    assert ok.ok and [s["type"] for s in ok.plan] == ["drink", "sleep"] and not ok.errors
    # a malformed step drops itself and everything after it, keeping the valid prefix
    part = parse_decision('{"plan": [{"type": "drink"}, {"type": "fly"}, {"type": "rest", "hours": 1}]}')
    assert part.ok and [s["type"] for s in part.plan] == ["drink"] and part.dropped_steps == 2
    assert part.errors and "step 2" in part.errors[0]
    # too many steps are truncated, not rejected
    many = parse_decision('{"plan": [' + ",".join(['{"type": "wait", "hours": 1}'] * 6) + "]}", max_steps=4)
    assert many.ok and len(many.plan) == 4 and many.dropped_steps == 2


def test_parse_decision_failures_and_continue_current() -> None:
    assert not parse_decision("I will walk north.").ok
    empty = parse_decision('{"plan": []}')
    assert not empty.ok and empty.errors == ["the plan is empty"]
    busy = parse_decision('{"continue_current": "yes", "plan": []}', busy=True)
    assert busy.ok and busy.continue_current and busy.plan == []
    bad_struct = parse_decision('{"plan": "go north"}')
    assert not bad_struct.ok


def test_parse_object_required_fields() -> None:
    r = parse_object('{"stance": "accept"}', ("stance", "belief"))
    assert not r.ok and r.error is not None and "belief" in r.error
    assert parse_object('{"stance": "accept", "belief": "x"}', ("stance", "belief")).ok


def test_system_prompts_are_neutral() -> None:
    rules = Rules(SMALL_WORLD.physics)
    for text in (P.system_prompt(rules), P.EDUCATION_SYSTEM, P.REFLECTION_SYSTEM):
        assert not TREATMENT_WORDS.search(text), TREATMENT_WORDS.search(text)


def test_decision_prompt_identical_across_societies_and_label_free() -> None:
    """Two societies with identical states produce identical prompts (no treatment leakage)."""
    a, _ = make_sim(society="society-1", slot=0)
    b, _ = make_sim(society="society-2", slot=1)
    for aid in sorted(a.state.agents):
        pa = P.decision_prompt(
            perceive(a.state, a.state.agents[aid], a.rules).data,
            a.state.agents[aid],
            a.rules,
            memories_k=10,
            beliefs_k=3,
            tick=a.state.tick,
        )[0]
        pb = P.decision_prompt(
            perceive(b.state, b.state.agents[aid], b.rules).data,
            b.state.agents[aid],
            b.rules,
            memories_k=10,
            beliefs_k=3,
            tick=b.state.tick,
        )[0]
        assert pa == pb
        assert not TREATMENT_WORDS.search(pa)
