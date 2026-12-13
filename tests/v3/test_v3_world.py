"""V3 integrity tests: adaptive time, conservation, isolation, replay, genealogy, technology, contact, atlas."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pytest

from ethosutra.core.canonical import canonical_dumps
from ethosutra.v3 import calendar as cal
from ethosutra.v3.archive import Archive
from ethosutra.v3.atlas import IMPASSABLE, UNREACHABLE, WATER
from ethosutra.v3.config import ITEMS, CognitionConfig, ExperimentV3Config
from ethosutra.v3.engine import World
from ethosutra.v3.knowledge import TECHS
from ethosutra.v3.manas import Router, education_situations
from ethosutra.v3.policy import PRIORITIES, imitate, trait_default_policy
from ethosutra.v3.state import load_world_state


def make_cfg(**kw: object) -> ExperimentV3Config:
    base: dict[str, object] = dict(
        run_id="t",
        profile="test",
        seed=5,
        treatments=("control", "control"),
        founders_per_society=8,
        horizon_years=3,
        engineering_test_data=True,
        cognition=CognitionConfig(mode="mock"),
    )
    base.update(kw)
    return ExperimentV3Config.model_validate(base)


def make_world(cfg: ExperimentV3Config, *, time_mode: str | None = None) -> World:
    w = World(cfg, time_mode=time_mode)
    w.create()
    w.cognition = Router(cfg)
    ids = {r: [[] for _ in range(cfg.founders_per_society)] for r in range(w.n_regions)}
    education_situations(w, ids)
    return w


@pytest.fixture(scope="module")
def run3() -> World:
    w = make_world(make_cfg())
    w.run_until(3 * cal.DAYS_PER_YEAR)
    return w


# ------------------------------------------------------------------------------------------ CHRONOS
def test_adaptive_equals_reference() -> None:
    cfg = make_cfg(horizon_years=2)
    a, r = make_world(cfg, time_mode="adaptive"), make_world(cfg, time_mode="reference")
    for month in range(1, 2 * 12 + 1):
        a.run_until(month * 30)
        r.run_until(month * 30)
        assert a.state.state_hash() == r.state.state_hash(), f"diverged in month {month}"
    assert [(e["t"], e["type"], e["actors"]) for e in a.events] == [(e["t"], e["type"], e["actors"]) for e in r.events]


def test_runs_are_deterministic() -> None:
    cfg = make_cfg(horizon_years=1)
    a, b = make_world(cfg), make_world(cfg)
    a.run_until(360)
    b.run_until(360)
    assert a.state.state_hash() == b.state.state_hash()


# ------------------------------------------------------------------------------------- conservation
def test_goods_are_conserved(run3: World) -> None:
    w = run3
    s = w.state
    for item in ITEMS:
        stores = sum(w.store(h, item) for h in s.households) + (
            sum(i.treasury_food for i in s.institutions.values()) if item == "food" else 0
        )
        led = s.ledger.get(item, {"in": 0, "out": 0})
        flows_in = sum(w.g_value(k) for k in s.g_rows if k.startswith(f"{item}+"))
        flows_out = sum(w.g_value(k) for k in s.g_rows if k.startswith(f"{item}-"))
        assert stores == led["in"] - led["out"] + flows_in - flows_out, item


def test_wild_stocks_are_conserved(run3: World) -> None:
    w = run3
    s = w.state
    for res in ("forage", "game", "fish", "wood", "stone", "clay", "ore"):
        stock = int(s.T.values(res, s.t).sum())
        led = s.ledger.get(f"tile:{res}", {"in": 0, "out": 0})
        assert stock == s.stats["tile_initial"][res] + led["in"] - led["out"] - w.g_value(f"tile:{res}-extract"), res


def test_extraction_matches_production(run3: World) -> None:
    w = run3
    pairs = {
        "forage": "food+forage",
        "game": "food+hunt",
        "fish": "food+fish",
        "wood": "wood+woodcut",
        "stone": "stone+quarry",
        "clay": "clay+dig_clay",
        "ore": "ore+mine",
    }
    for res, key in pairs.items():
        assert w.g_value(f"tile:{res}-extract") == w.g_value(key), res


def test_no_negative_state(run3: World) -> None:
    w = run3
    s = w.state
    for h, hh in s.households.items():
        if hh.dissolved_t is None:
            for item in ITEMS:
                assert w.store(h, item) >= 0, (h, item)
    for p in s.alive():
        assert 0 <= s.P.value(p.row, "reserve", s.t) <= w.params.nutrition.reserve_max


# -------------------------------------------------------------------------------------- isolation
def test_regions_are_isolated_before_contact() -> None:
    """Changing everything about region 2 (here: its seed-independent founder education content and the
    treatment label) must not change region 1's history before the contact year."""
    from ethosutra.v3.runner import heritage_for

    root = Path(__file__).resolve().parents[2]
    hashes = []
    for second in ("stoic", "buddhist"):
        cfg = make_cfg(treatments=("control", second), cognition=CognitionConfig(mode="local_only"), horizon_years=2)
        texts, ids, _ = heritage_for(cfg, root)
        w = World(cfg)
        w.create()
        w.cognition = Router(cfg, heritage=texts)
        education_situations(w, ids)
        w.run_until(2 * cal.DAYS_PER_YEAR)
        hashes.append((w.state.region_hash(0, w.n_region_tiles), w.state.region_hash(1, w.n_region_tiles)))
    assert hashes[0][0] == hashes[1][0], "region 1 depends on region 2"
    assert hashes[0][1] != hashes[1][1], "region 2 should differ (different curriculum)"


def test_matched_starts() -> None:
    cfg = make_cfg()
    w = World(cfg)
    w.create()
    s = w.state
    a = w.atlas
    S2 = a.S * a.S
    assert all(np.array_equal(a.terrain[r * S2 : (r + 1) * S2], a.terrain[:S2]) for r in range(6))
    roster = [
        sorted(
            (p.name, p.sex, p.birth_t, tuple(sorted(p.traits.items())), tuple(sorted(p.skills.items())))
            for p in s.persons.values()
            if p.pid.startswith(f"r{r + 1}-")
        )
        for r in range(w.n_regions)
    ]
    assert roster[0] == roster[1]


# ------------------------------------------------------------------------------------------ replay
def test_checkpoint_resume_reproduces_history() -> None:
    cfg = make_cfg(horizon_years=2)
    w = make_world(cfg)
    w.run_until(360)
    snap = canonical_dumps(w.state.to_dict())  # serialised at once, as the archive does
    w.run_until(720)
    h_continuous = w.state.state_hash()
    r = World(cfg)
    r.state = load_world_state(json.loads(snap))
    r.rebuild_schedule()
    r.cognition = Router(cfg)
    r.run_until(720)
    assert r.state.state_hash() == h_continuous


def test_resume_at_any_month_reproduces_history() -> None:
    """Checkpoints are taken at month starts, before that day's events; crossings due on the checkpoint
    day itself (a store running out, a death) must happen on that day after a resume too."""
    cfg = make_cfg(horizon_years=2)
    w = make_world(cfg)
    snaps = []
    for t in range(30, 720, 30):
        w.run_until(t)
        snaps.append(canonical_dumps(w.state.to_dict()))
    w.run_until(720)
    h_continuous = w.state.state_hash()
    for snap in snaps:
        r = World(cfg)
        r.state = load_world_state(json.loads(snap))
        r.rebuild_schedule()
        r.cognition = Router(cfg)
        r.run_until(720)
        assert r.state.state_hash() == h_continuous, r.state.t


def test_resume_over_generations_reproduces_history() -> None:
    """Long enough for deaths, births and superseded fertility timers: a schedule rebuilt from any checkpoint
    must continue exactly as the uninterrupted run (stale timer entries must have no effect)."""
    cfg = make_cfg(horizon_years=5, founders_per_society=10)
    w = make_world(cfg)
    snaps = []
    for t in range(360, 1800, 180):
        w.run_until(t)
        snaps.append(canonical_dumps(w.state.to_dict()))
    w.run_until(1800)
    h_continuous = w.state.state_hash()
    for snap in snaps:
        r = World(cfg)
        r.state = load_world_state(json.loads(snap))
        r.rebuild_schedule()
        r.cognition = Router(cfg)
        r.run_until(1800)
        assert r.state.state_hash() == h_continuous, r.state.t


def test_imitation_does_not_depend_on_the_stored_order_of_priorities() -> None:
    """A checkpoint stores a policy's priorities with sorted keys; a running world keeps the engine's order.
    The seeded variation of an imitated policy must land on the same priorities either way."""
    traits = {"openness": 70, "conscientiousness": 40, "extraversion": 55, "agreeableness": 60, "neuroticism": 30}
    model = trait_default_policy(traits, 5, "r1-p0001")
    assert list(model["priorities"]) == list(PRIORITIES)
    stored = {**model, "priorities": dict(sorted(model["priorities"].items()))}
    reverse = {**model, "priorities": dict(reversed(list(model["priorities"].items())))}
    for t in range(0, 100 * cal.DAYS_PER_YEAR, cal.DAYS_PER_YEAR):
        a = imitate(model, 5, "r1-p0002", t)
        assert imitate(stored, 5, "r1-p0002", t) == a, t
        assert imitate(reverse, 5, "r1-p0002", t) == a, t
        assert list(a["priorities"]) == list(PRIORITIES)


def test_resume_reproduces_a_coming_of_age() -> None:
    """Resuming two months before the first coming of age (a young adult imitating a role model, day 6510)
    must continue exactly as the uninterrupted run, events included. Seed 3 is one where the stored order of
    the role model's priorities changed the imitated policy before the fix."""
    cfg = make_cfg(horizon_years=19, seed=3, founders_per_society=6)
    w = make_world(cfg)
    w.run_until(6450)
    snap = canonical_dumps(w.state.to_dict())
    seen = len(w.events)
    w.run_until(6570)
    after = w.events[seen:]
    imitations = [
        e for e in after if e["type"] == "policy.adopted" and str(e["payload"]["source"]).startswith("imitation:")
    ]
    assert imitations, "the test needs a coming of age with a role model after the checkpoint"
    r = World(cfg)
    r.state = load_world_state(json.loads(snap))
    r.rebuild_schedule()
    r.cognition = Router(cfg)
    r.run_until(6570)
    assert canonical_dumps(r.events) == canonical_dumps(after)
    assert r.state.state_hash() == w.state.state_hash()


def test_event_chain_detects_tampering(tmp_path: Path, run3: World) -> None:
    arc = Archive(tmp_path / "a.sqlite")
    arc.append_events(run3.events[:200])
    assert arc.verify_chain() == (True, 200)
    arc.db.execute("UPDATE events SET payload='{}' WHERE seq=50")
    arc.db.commit()
    ok, seq = arc.verify_chain()
    assert not ok and seq == 50


# ------------------------------------------------------------------------------- genealogy, biology
def test_lineage_integrity(run3: World) -> None:
    s = run3.state
    born = [p for p in s.persons.values() if p.generation > 0]
    assert born, "no births in three years"
    for p in born:
        m = s.persons[p.mother or ""]
        assert p.pid in m.children
        f = s.persons.get(p.father or "")
        assert p.generation == max(m.generation, f.generation if f else 0) + 1
        assert sum(p.lineage.values()) == 1000
        mother_age = (p.birth_t - m.birth_t) // 360
        assert 15 <= mother_age < 50
    for p in s.persons.values():
        assert p.alive == (p.death_t is None)


def test_births_follow_pregnancies(run3: World) -> None:
    conceived = {(e["actors"][0], e["t"] + 270) for e in run3.events if e["type"] == "pregnancy.conceived"}
    for e in run3.events:
        if e["type"] == "person.born":
            assert (e["actors"][1], e["t"]) in conceived


# ------------------------------------------------------------------------------------- technology
def test_technology_prerequisites(run3: World) -> None:
    for p in run3.state.persons.values():
        for x in p.techs:
            assert all(q in p.techs for q in TECHS[x].prereqs), (p.pid, x)


def test_projects_consumed_materials(run3: World) -> None:
    for e in run3.events:
        if e["type"] == "construction.started":
            spec = run3.params.economy.structures[e["payload"]["kind"]]
            for item, q in e["payload"]["materials"].items():
                assert q == getattr(spec, item)


# ------------------------------------------------------------------------------------- atlas, contact
def test_paths_never_enter_water_or_peaks() -> None:
    w = World(make_cfg())
    a = w.atlas
    src = a.founding_site(0)
    for links_open in (False, True):
        d = a.distance_field(src, links_open)
        for i in np.nonzero(d >= 0)[0]:
            assert int(a.terrain[i]) not in IMPASSABLE
        for tgt in (a.founding_site(1), a.founding_site(0) + 5, int(np.nonzero(a.terrain == WATER[0])[0][0])):
            path = a.path(src, tgt, links_open)
            if path is not None:
                assert all(int(a.terrain[x]) not in IMPASSABLE for x in path)
    closed = a.distance_field(src, False)
    assert closed[a.founding_site(1)] == UNREACHABLE  # other regions unreachable before contact
    assert a.distance_field(src, True)[a.founding_site(1)] > 0


def test_no_contact_before_contact_year(run3: World) -> None:
    s = run3.state
    assert not s.links_open and not s.contacts
    for st in s.settlements.values():
        assert all(s.settlements[x].region == st.region for x in st.knows)
        assert int(run3.atlas.region[st.tile]) == st.region
    for _hid, hh in s.households.items():
        assert int(run3.atlas.region[s.settlements[hh.settlement].tile]) == hh.region
