"""Build matched world payloads and external environmental schedules.

* ``build_world_payload`` depends only on (WorldConfig, world_seed): every
  society receives an identical copy.
* ``generate_shock_schedule`` depends only on (EnvironmentConfig, experiment
  seed): environmental shocks are identical across matched worlds and can
  never be influenced by any society's behaviour (MasterPrompt §24).
"""

from __future__ import annotations

from typing import Any

from ethosutra.core.rng import stream
from ethosutra.simulation.rules import Rules
from ethosutra.world.config import EnvironmentConfig, WorldConfig
from ethosutra.world.terrain import generate_terrain

SHOCK_SEASONS: dict[str, tuple[int, ...]] = {
    "drought": (1,),  # summer
    "storm": (0, 1, 2, 3),
    "blight": (1, 2),
    "harsh_winter": (3,),
}


def build_world_payload(cfg: WorldConfig, world_seed: int) -> dict[str, Any]:
    rules = Rules(cfg.physics)
    result = generate_terrain(cfg.terrain, world_seed)
    terrain = result.terrain
    food_cap = rules.capacity_array("food", terrain)
    wood_cap = rules.capacity_array("wood", terrain)
    stone = rules.capacity_array("stone", terrain)
    return {
        "world_seed": world_seed,
        "generation_attempt": result.attempt,
        "width": cfg.terrain.width,
        "height": cfg.terrain.height,
        "terrain": terrain.astype(int).flatten().tolist(),
        "food": food_cap.flatten().tolist(),
        "food_cap": food_cap.flatten().tolist(),
        "wood": wood_cap.flatten().tolist(),
        "wood_cap": wood_cap.flatten().tolist(),
        "stone": stone.flatten().tolist(),
        "spawn": [result.spawn[0], result.spawn[1]],
        "physics_hash": rules.config_hash(),
    }


def generate_shock_schedule(
    env: EnvironmentConfig, rules: Rules, experiment_seed: int, horizon_days: int
) -> list[dict[str, Any]]:
    seasons = rules.physics.seasons
    dps = seasons.days_per_season
    years = horizon_days // seasons.days_per_year + 1
    schedule: list[dict[str, Any]] = []
    for year in range(years):
        for spec in env.shocks:
            gen = stream(experiment_seed, "external", "shocks", year, spec.kind)
            if int(gen.integers(0, 1000)) >= spec.annual_probability_permille:
                continue
            allowed = SHOCK_SEASONS.get(spec.kind, tuple(range(len(seasons.names))))
            season = allowed[int(gen.integers(0, len(allowed)))]
            start = year * seasons.days_per_year + season * dps + int(gen.integers(0, dps))
            duration = int(gen.integers(spec.min_days, spec.max_days + 1))
            if start == 0:
                start = 1  # never begin the world mid-catastrophe at Year Zero
            if start >= horizon_days:
                continue
            schedule.append(
                {
                    "id": f"y{year}-{spec.kind}",
                    "kind": spec.kind,
                    "start_day": start,
                    "end_day": start + duration - 1,
                    "severity": spec.severity_permille,
                }
            )
    for i, (kind, start, duration, severity) in enumerate(env.scheduled):
        schedule.append(
            {
                "id": f"sched{i}-{kind}",
                "kind": kind,
                "start_day": start,
                "end_day": start + duration - 1,
                "severity": severity,
            }
        )
    # Resolve overlaps of the same kind deterministically (keep the earlier shock).
    schedule.sort(key=lambda s: (s["start_day"], s["id"]))
    kept: list[dict[str, Any]] = []
    for s in schedule:
        if any(k["kind"] == s["kind"] and k["end_day"] >= s["start_day"] for k in kept):
            continue
        kept.append(s)
    return kept
