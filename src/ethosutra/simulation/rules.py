"""Pure helper functions over PhysicsConfig shared by the engine and reducers."""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np

from ethosutra.core.canonical import canonical_hash
from ethosutra.world.config import ExertionRates, PhysicsConfig
from ethosutra.world.terrain import TERRAIN_NAMES, Terrain


@dataclass(frozen=True)
class Rules:
    physics: PhysicsConfig
    _caps: dict[str, np.ndarray] = field(default_factory=dict, compare=False, repr=False)

    # -- time ---------------------------------------------------------------
    @property
    def ticks_per_day(self) -> int:
        return self.physics.ticks_per_day

    @property
    def days_per_year(self) -> int:
        return self.physics.seasons.days_per_year

    def day_of(self, tick: int) -> int:
        return tick // self.ticks_per_day

    def hour_of(self, tick: int) -> int:
        return tick % self.ticks_per_day

    def season_index(self, tick: int) -> int:
        s = self.physics.seasons
        return (self.day_of(tick) // s.days_per_season) % len(s.names)

    def season_name(self, tick: int) -> str:
        return self.physics.seasons.names[self.season_index(tick)]

    def year_of(self, tick: int) -> int:
        return self.day_of(tick) // self.days_per_year

    def is_night(self, tick: int) -> bool:
        s = self.physics.seasons
        h = self.hour_of(tick)
        return h >= s.night_start_hour or h < s.night_end_hour

    def age_days(self, birth_tick: int, tick: int) -> int:
        return (tick - birth_tick) // self.ticks_per_day

    def age_years(self, birth_tick: int, tick: int) -> int:
        return self.age_days(birth_tick, tick) // self.days_per_year

    def max_health(self, age_years: int) -> int:
        d = self.physics.demography
        if age_years <= d.max_health_decline_start_age:
            return 1000
        return max(100, 1000 - (age_years - d.max_health_decline_start_age) * d.max_health_decline_per_year)

    # -- terrain ------------------------------------------------------------
    def terrain_name(self, code: int) -> str:
        return TERRAIN_NAMES[code]

    def step_cost(self, code: int) -> int | None:
        """Ticks to enter a tile of this terrain, or None if impassable."""
        if code == Terrain.WATER:
            return None
        return self.physics.movement.ticks_per_step[TERRAIN_NAMES[code]]

    def capacity_array(self, resource: str, terrain: np.ndarray) -> np.ndarray:
        table = getattr(self.physics.resources, f"{resource}_capacity")
        lut = np.array([table[name] for name in TERRAIN_NAMES], dtype=np.int64)
        return lut[terrain.astype(np.int64)]

    def exertion(self, name: str) -> ExertionRates:
        rates: ExertionRates = getattr(self.physics.metabolism, name)
        return rates

    def config_hash(self) -> str:
        return canonical_hash(self.physics.model_dump(mode="json"))


def chebyshev(a: tuple[int, int], b: tuple[int, int]) -> int:
    return max(abs(a[0] - b[0]), abs(a[1] - b[1]))
