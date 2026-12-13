from __future__ import annotations

import itertools

import numpy as np

from ethosutra.simulation.rules import Rules
from ethosutra.world.config import EnvironmentConfig, TerrainGenConfig, WorldConfig
from ethosutra.world.generation import build_world_payload, generate_shock_schedule
from ethosutra.world.terrain import Terrain, generate_terrain, largest_land_component, validate_terrain


def test_terrain_deterministic() -> None:
    cfg = TerrainGenConfig(width=24, height=24, coarse_cell=5)
    a = generate_terrain(cfg, 11)
    b = generate_terrain(cfg, 11)
    assert np.array_equal(a.terrain, b.terrain)
    assert a.spawn == b.spawn


def test_terrain_valid_with_reachable_water_at_spawn() -> None:
    for seed in range(8):
        cfg = TerrainGenConfig(width=24, height=24, coarse_cell=5)
        r = generate_terrain(cfg, seed)
        assert validate_terrain(cfg, r.terrain) == []
        x, y = r.spawn
        assert r.terrain[y, x] in (Terrain.GRASSLAND, Terrain.FERTILE)
        assert largest_land_component(r.terrain)[y, x]
        window = r.terrain[max(0, y - 3) : y + 4, max(0, x - 3) : x + 4]
        assert (window == Terrain.WATER).any()


def test_world_payload_identical_for_all_societies() -> None:
    cfg = WorldConfig(terrain=TerrainGenConfig(width=24, height=24, coarse_cell=5))
    assert build_world_payload(cfg, 5) == build_world_payload(cfg, 5)


def test_shock_schedule_depends_only_on_experiment_seed() -> None:
    rules = Rules(WorldConfig().physics)
    env = EnvironmentConfig()
    s1 = generate_shock_schedule(env, rules, 77, 600)
    s2 = generate_shock_schedule(env, rules, 77, 600)
    assert s1 == s2
    assert generate_shock_schedule(env, rules, 78, 600) != s1 or not s1
    # no two shocks of the same kind overlap
    for kind in {s["kind"] for s in s1}:
        spans = sorted((s["start_day"], s["end_day"]) for s in s1 if s["kind"] == kind)
        for (_a0, a1), (b0, _b1) in itertools.pairwise(spans):
            assert a1 < b0
    assert all(s["start_day"] >= 1 for s in s1)


def test_scheduled_shocks_included() -> None:
    rules = Rules(WorldConfig().physics)
    env = EnvironmentConfig(shocks=(), scheduled=(("drought", 10, 5, 800),))
    s = generate_shock_schedule(env, rules, 1, 100)
    assert s == [{"id": "sched0-drought", "kind": "drought", "start_day": 10, "end_day": 14, "severity": 800}]
