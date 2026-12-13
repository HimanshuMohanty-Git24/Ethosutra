"""Stage A engine verification with the mock policy (engineering test data)."""

from __future__ import annotations

from ethosutra.events.reducers import apply_event
from ethosutra.simulation.state import ITEMS, SocietyState
from tests.conftest import make_sim, run_mock


def _invariants(sim) -> None:  # type: ignore[no-untyped-def]
    st = sim.state
    assert st.resource_totals() == st.ledger_expected_totals(), "resource conservation violated"
    assert (st.food >= 0).all() and (st.wood >= 0).all() and (st.stone >= 0).all()
    assert (st.food <= st.food_cap).all()
    for a in st.agents.values():
        for item in ITEMS:
            assert a.inventory.get(item, 0) >= 0
        assert sum(a.inventory.values()) <= sim.rules.physics.resources.carry_limit
        assert 0 <= a.health <= 1000 and 0 <= a.hunger <= 1000 and 0 <= a.thirst <= 1000
        assert 0 <= a.energy <= 1000
        assert st.in_bounds(a.x, a.y)
        assert int(st.terrain[a.y, a.x]) != 0, "agent standing on water"
    for s in st.structures.values():
        assert all(v >= 0 for v in s.store.values())


def test_invariants_hold_every_day() -> None:
    sim, _ = make_sim(n=6)
    for _day in range(12):
        run_mock(sim, 24)
        _invariants(sim)
    assert sim.state.tick == 12 * 24


def test_replay_reproduces_state_hash() -> None:
    sim, sink = make_sim(n=6)
    run_mock(sim, 24 * 6)
    replayed = SocietyState(society_id=sim.state.society_id)
    for ev in sink.events:
        apply_event(replayed, ev, sim.rules)
    assert replayed.state_hash() == sim.state.state_hash()
    # memories themselves (not just the digest) replay identically
    for aid, a in sim.state.agents.items():
        assert [m.to_dict() for m in replayed.agents[aid].memories] == [m.to_dict() for m in a.memories]


def test_engine_is_deterministic_across_runs() -> None:
    a, _ = make_sim(n=5)
    b, _ = make_sim(n=5)
    run_mock(a, 24 * 4)
    run_mock(b, 24 * 4)
    assert a.state.state_hash() == b.state.state_hash()


def test_different_slots_use_independent_streams_but_same_world() -> None:
    a, _ = make_sim(n=5, slot=0, society="society-1")
    b, _ = make_sim(n=5, slot=1, society="society-1")
    assert a.state.state_hash() == b.state.state_hash()  # identical initial conditions
    run_mock(a, 24 * 3)
    run_mock(b, 24 * 3)
    assert a.state.state_hash() != b.state.state_hash()


def test_snapshot_resume_equivalence(tmp_path) -> None:  # type: ignore[no-untyped-def]
    from ethosutra.events.sink import MemorySink
    from ethosutra.simulation.engine import SocietySimulation
    from ethosutra.simulation.state import SocietyState as SS

    full, _ = make_sim(n=5)
    run_mock(full, 24 * 6)

    part, _ = make_sim(n=5)
    run_mock(part, 24 * 3)
    snapshot = part.state.to_dict(include_memories=True)
    resumed = SocietySimulation(
        society_id=part.state.society_id,
        slot=part.slot,
        seed=part.seed,
        rules=part.rules,
        sink=MemorySink(),
        heritage=part.heritage,
        shock_schedule=part.shock_schedule,
    )
    resumed.state = SS.from_dict(snapshot)
    assert resumed.state.state_hash() == part.state.state_hash()
    run_mock(resumed, 24 * 3)
    assert resumed.state.state_hash() == full.state.state_hash()


def test_rejected_actions_do_not_mutate_physical_state() -> None:
    from ethosutra.simulation.engine import Decision

    sim, sink = make_sim(n=3)
    st = sim.state
    a = st.living_agents()[0]
    before = {k: v for k, v in st.to_dict(include_memories=False).items() if k in ("food", "wood", "stone")}
    inv_before = dict(a.inventory)
    sim.pre_decision()
    sim.apply_decision(
        Decision(
            society=st.society_id,
            agent_id=a.id,
            plan=({"type": "eat", "amount": 9},),
            goal=None,
            continue_current=False,
            policy="test",
        )
    )
    rejected = [e for e in sink.events if e.type == "action_rejected"]
    assert rejected and "you have only 4 food" in rejected[-1].payload["reason"]
    assert rejected[-1].payload["stage"] == "semantic"
    sim.apply_decision(
        Decision(
            society=st.society_id,
            agent_id=a.id,
            plan=({"type": "eat", "amount": 50},),
            goal=None,
            continue_current=False,
            policy="test",
        )
    )
    rejected = [e for e in sink.events if e.type == "action_rejected"]
    assert rejected[-1].payload["stage"] == "schema"
    assert a.inventory == inv_before
    after = {k: v for k, v in st.to_dict(include_memories=False).items() if k in ("food", "wood", "stone")}
    assert all((before[k] == after[k]).all() for k in before)
    assert a.action is None and a.plan == []
