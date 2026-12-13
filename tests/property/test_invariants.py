"""Property-based tests: arbitrary (possibly nonsensical) plans can never break world invariants."""

from __future__ import annotations

from hypothesis import HealthCheck, given, settings
from hypothesis import strategies as st

from ethosutra.events.reducers import apply_event
from ethosutra.simulation.engine import Decision
from ethosutra.simulation.state import ITEMS, SocietyState
from tests.conftest import make_sim

items = st.sampled_from(["food", "wood", "stone"])
agent_ids = st.sampled_from(["p01", "p02", "p03", "p04", "ghost", "p01"])
coords = st.integers(min_value=-2, max_value=30)

action = st.one_of(
    st.fixed_dictionaries({"type": st.just("move_to"), "x": coords, "y": coords}),
    st.fixed_dictionaries(
        {
            "type": st.just("explore"),
            "direction": st.sampled_from(["north", "south", "east", "west", "up"]),
            "distance": st.integers(-1, 14),
        }
    ),
    st.fixed_dictionaries({"type": st.just("gather"), "resource": items, "hours": st.integers(0, 9)}),
    st.fixed_dictionaries({"type": st.just("drink")}),
    st.fixed_dictionaries({"type": st.just("eat"), "amount": st.integers(-1, 12)}),
    st.fixed_dictionaries({"type": st.just("sleep"), "hours": st.integers(1, 12)}),
    st.fixed_dictionaries({"type": st.just("give"), "to": agent_ids, "item": items, "amount": st.integers(-3, 300)}),
    st.fixed_dictionaries(
        {
            "type": st.just("build"),
            "structure": st.sampled_from(["shelter", "well", "castle"]),
            "hours": st.integers(1, 8),
        }
    ),
    st.fixed_dictionaries({"type": st.just("cultivate"), "hours": st.integers(1, 8)}),
    st.fixed_dictionaries({"type": st.just("harvest"), "hours": st.integers(1, 8)}),
    st.fixed_dictionaries({"type": st.just("talk"), "to": agent_ids, "message": st.text(max_size=50)}),
    st.fixed_dictionaries(
        {
            "type": st.just("offer_exchange"),
            "to": agent_ids,
            "give": st.dictionaries(items, st.integers(0, 50), max_size=2),
            "receive": st.dictionaries(items, st.integers(0, 50), max_size=2),
        }
    ),
    st.fixed_dictionaries(
        {
            "type": st.just("respond_offer"),
            "offer_id": st.sampled_from(["offer1", "offer2"]),
            "response": st.sampled_from(["accept", "reject"]),
        }
    ),
    st.fixed_dictionaries(
        {
            "type": st.just("form_group"),
            "name": st.text(min_size=1, max_size=12),
            "admission": st.sampled_from(["open", "vote"]),
        }
    ),
    st.fixed_dictionaries({"type": st.just("join_group"), "group": st.sampled_from(["group1", "group2"])}),
    st.fixed_dictionaries(
        {
            "type": st.just("propose"),
            "group": st.sampled_from(["group1"]),
            "kind": st.sampled_from(["set_rule", "expel", "dissolve", "custom"]),
            "rule": st.sampled_from(["admission", "norm:share", "taxes"]),
            "value": st.sampled_from(["open", "vote", "be kind", "x"]),
            "agent": agent_ids,
            "text": st.text(max_size=20),
        }
    ),
    st.fixed_dictionaries(
        {
            "type": st.just("vote"),
            "proposal": st.sampled_from(["proposal1", "proposal2"]),
            "vote": st.sampled_from(["yes", "no"]),
        }
    ),
    st.fixed_dictionaries({"type": st.just("deposit"), "item": items, "amount": st.integers(1, 50)}),
    st.fixed_dictionaries({"type": st.just("pick_up"), "item": items, "amount": st.integers(1, 50)}),
    st.fixed_dictionaries({"type": st.just("nonsense"), "payload": st.text(max_size=10)}),
)

plans = st.lists(st.lists(action, min_size=1, max_size=4), min_size=4, max_size=4)


@settings(max_examples=40, deadline=None, suppress_health_check=[HealthCheck.too_slow])
@given(
    schedule=st.lists(plans, min_size=3, max_size=8),
    continue_flags=st.lists(st.booleans(), min_size=8, max_size=8),
)
def test_arbitrary_plans_preserve_invariants(schedule: list[list[list[dict]]], continue_flags: list[bool]) -> None:
    sim, sink = make_sim(n=4)
    for round_i, round_plans in enumerate(schedule):
        for _ in range(3):  # a few ticks per round
            sim.pre_decision()
            for agent, plan in zip(sim.state.living_agents(), round_plans, strict=False):
                sim.apply_decision(
                    Decision(
                        society=sim.state.society_id,
                        agent_id=agent.id,
                        plan=tuple(plan),
                        goal="test",
                        continue_current=continue_flags[round_i % 8],
                        policy="property-test",
                    )
                )
            sim.post_decision()
        state = sim.state
        assert state.resource_totals() == state.ledger_expected_totals()
        for a in state.agents.values():
            assert all(a.inventory.get(i, 0) >= 0 for i in ITEMS)
            assert sum(a.inventory.values()) <= sim.rules.physics.resources.carry_limit
            assert int(state.terrain[a.y, a.x]) != 0
        assert (state.food >= 0).all() and (state.wood >= 0).all() and (state.stone >= 0).all()
    replayed = SocietyState(society_id=sim.state.society_id)
    for ev in sink.events:
        apply_event(replayed, ev, sim.rules)
    assert replayed.state_hash() == sim.state.state_hash()
