"""Shared fixtures. All runs here use the mock policy and are engineering test data."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from ethosutra.agents.population import generate_founders
from ethosutra.cognition.mock_policy import mock_decide
from ethosutra.events.sink import MemorySink
from ethosutra.experiments.config import ExperimentConfig
from ethosutra.simulation.engine import SocietySimulation
from ethosutra.simulation.rules import Rules
from ethosutra.world.config import TerrainGenConfig, WorldConfig
from ethosutra.world.generation import build_world_payload, generate_shock_schedule

SMALL_WORLD = WorldConfig(terrain=TerrainGenConfig(width=24, height=24, coarse_cell=5))


class StaticHeritage:
    """Minimal heritage library for tests."""

    def __init__(self) -> None:
        self.passages = [{"id": f"t{i}", "text": f"Test passage number {i} about water and work."} for i in range(5)]

    def select(self, topic: str, exclude: set[str]) -> dict[str, Any] | None:
        for p in self.passages:
            if p["id"] not in exclude:
                return p
        return None


@pytest.fixture
def world_cfg() -> WorldConfig:
    return SMALL_WORLD


@pytest.fixture
def rules(world_cfg: WorldConfig) -> Rules:
    return Rules(world_cfg.physics)


def make_sim(
    world_cfg: WorldConfig = SMALL_WORLD,
    *,
    seed: int = 7,
    slot: int = 0,
    n: int = 6,
    world_seed: int = 3,
    pop_seed: int = 5,
    society: str = "society-1",
    horizon_days: int = 200,
    heritage: Any = None,
) -> tuple[SocietySimulation, MemorySink]:
    rules = Rules(world_cfg.physics)
    payload = build_world_payload(world_cfg, world_seed)
    founders = generate_founders(
        count=n, population_seed=pop_seed, rules=rules, spawn=(payload["spawn"][0], payload["spawn"][1])
    )
    sink = MemorySink()
    sched = generate_shock_schedule(world_cfg.environment, rules, seed, horizon_days)
    sim = SocietySimulation(
        society_id=society,
        slot=slot,
        seed=seed,
        rules=rules,
        sink=sink,
        shock_schedule=sched,
        heritage=heritage if heritage is not None else StaticHeritage(),
    )
    sim.initialize(payload, founders)
    return sim, sink


def run_mock(sim: SocietySimulation, ticks: int) -> None:
    for _ in range(ticks):
        sim.step(mock_decide)


@pytest.fixture
def mock_config(tmp_path: Path) -> ExperimentConfig:
    return ExperimentConfig.model_validate(
        {
            "id": "test-run",
            "seed": 1234,
            "societies": [{"treatment": "control"}, {"treatment": "stoic"}],
            "founders_per_society": 5,
            "horizon_days": 3,
            "world": SMALL_WORLD.model_dump(mode="json"),
            "cognition": {"policy": "mock", "education": {"enabled": False}},
            "engineering_test_data": True,
        }
    )
