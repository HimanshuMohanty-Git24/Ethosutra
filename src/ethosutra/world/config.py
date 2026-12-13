"""World generation and physical-rule configuration.

All physical parameters are integers (fixed-point where noted) so that the
authoritative simulation is platform independent. Every parameter here is a
modelling assumption; see docs/simulation/physical-rules.md for rationale and
sensitivity notes. None of these parameters may depend on a philosophical
treatment — the same PhysicsConfig instance is shared by every society in an
experiment and its hash is recorded in the run manifest.
"""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field, model_validator


class _Frozen(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class TerrainGenConfig(_Frozen):
    width: int = Field(32, ge=12, le=256)
    height: int = Field(32, ge=12, le=256)
    coarse_cell: int = Field(6, ge=2, le=32, description="Noise lattice spacing in tiles.")
    water_level: int = Field(300, ge=0, le=1000, description="Elevation (0..1000) below which tiles are water.")
    mountain_level: int = Field(780, ge=0, le=1000)
    forest_moisture: int = Field(560, ge=0, le=1000)
    fertile_moisture: int = Field(470, ge=0, le=1000)
    fertile_water_distance: int = Field(2, ge=1, le=10)
    deposit_permille: int = Field(250, ge=0, le=1000, description="Share of mountain tiles that are stone deposits.")
    min_water_fraction_permille: int = 60
    max_water_fraction_permille: int = 350
    min_forest_fraction_permille: int = 80
    spawn_water_radius: int = 3
    spawn_food_radius: int = 3
    max_attempts: int = 200


class ExertionRates(_Frozen):
    """Per-hour change of (energy, hunger, thirst) for an activity class."""

    energy: int
    hunger: int
    thirst: int


class MetabolismConfig(_Frozen):
    sleep: ExertionRates = ExertionRates(energy=60, hunger=3, thirst=6)
    rest: ExertionRates = ExertionRates(energy=25, hunger=4, thirst=8)
    light: ExertionRates = ExertionRates(energy=-8, hunger=6, thirst=11)
    moderate: ExertionRates = ExertionRates(energy=-18, hunger=8, thirst=14)
    heavy: ExertionRates = ExertionRates(energy=-32, hunger=10, thirst=17)
    need_max: int = 1000
    hunger_damage_threshold: int = 700
    hunger_damage_divisor: int = 30
    thirst_damage_threshold: int = 700
    thirst_damage_divisor: int = 10
    recovery_sleep_per_hour: int = 4
    recovery_awake_per_hour: int = 1
    recovery_max_hunger: int = 500
    recovery_max_thirst: int = 500
    collapse_energy: int = 0
    collapse_wake_energy: int = 300
    cold_damage_per_hour: int = 2
    storm_damage_per_hour: int = 3
    exposure_sleep_energy_divisor: int = 2


class ResourceConfig(_Frozen):
    # Tile capacities by terrain name (food/wood/stone units).
    food_capacity: dict[str, int] = {
        "water": 20,
        "grassland": 12,
        "forest": 20,
        "mountain": 3,
        "fertile": 15,
        "deposit": 0,
    }
    wood_capacity: dict[str, int] = {
        "water": 0,
        "grassland": 0,
        "forest": 150,
        "mountain": 0,
        "fertile": 0,
        "deposit": 0,
    }
    stone_capacity: dict[str, int] = {
        "water": 0,
        "grassland": 0,
        "forest": 0,
        "mountain": 300,
        "fertile": 0,
        "deposit": 600,
    }
    # Logistic regeneration: regen = rate * stock * (cap - stock) / cap  (permille rate per day),
    # with a minimum seed regeneration so depleted tiles can recover.
    food_regen_permille: int = 120
    food_regen_floor: int = 1
    wood_regen_per_day: int = 1
    # Gathering yield per hour at full stock density and skill 50, in milli-units.
    gather_milli_per_hour: dict[str, int] = {"food": 1000, "wood": 3000, "stone": 2000}
    density_floor_permille: int = 400
    night_yield_permille: int = 500
    food_hunger_relief: int = 100
    drink_thirst_relief: int = 700
    spoilage_permille_per_day: int = 20
    stored_spoilage_permille_per_day: int = 5
    carry_limit: int = 60


class SeasonConfig(_Frozen):
    names: tuple[str, ...] = ("spring", "summer", "autumn", "winter")
    days_per_season: int = Field(30, ge=1)
    food_regen_multiplier_permille: tuple[int, ...] = (1200, 1000, 800, 200)
    crop_growth: tuple[bool, ...] = (True, True, True, False)
    cold_nights: tuple[bool, ...] = (False, False, False, True)
    night_start_hour: int = 20
    night_end_hour: int = 6

    @model_validator(mode="after")
    def _lengths(self) -> SeasonConfig:
        n = len(self.names)
        if not (len(self.food_regen_multiplier_permille) == len(self.crop_growth) == len(self.cold_nights) == n):
            raise ValueError("season tables must have one entry per season")
        return self

    @property
    def days_per_year(self) -> int:
        return self.days_per_season * len(self.names)


class FarmingConfig(_Frozen):
    planting_labor_hours: int = 8
    growth_days: int = 15
    harvest_labor_hours: int = 4
    yield_by_terrain: dict[str, int] = {"fertile": 30, "grassland": 14}
    expiry_days_after_mature: int = 20


class StructureSpec(_Frozen):
    wood: int = 0
    stone: int = 0
    labor_hours: int
    capacity: int = 0
    description: str


class ConstructionConfig(_Frozen):
    structures: dict[str, StructureSpec] = {
        "shelter": StructureSpec(
            wood=10,
            labor_hours=24,
            capacity=4,
            description="Protects up to 4 sleepers from cold and storms; improves rest.",
        ),
        "storehouse": StructureSpec(
            wood=15,
            stone=10,
            labor_hours=36,
            capacity=400,
            description="Stores goods; stored food spoils more slowly.",
        ),
        "well": StructureSpec(
            stone=20,
            labor_hours=40,
            capacity=0,
            description="Provides drinking water on a dry tile.",
        ),
    }


class MovementConfig(_Frozen):
    ticks_per_step: dict[str, int] = {
        "grassland": 1,
        "fertile": 1,
        "forest": 2,
        "mountain": 3,
        "deposit": 2,
    }
    vision_radius: int = 4
    hearing_radius: int = 2
    interaction_radius: int = 1
    max_path_length: int = 64


class DemographyConfig(_Frozen):
    # Gompertz mortality: annual hazard = a * exp(b * age_years), applied per day.
    # Expressed in fixed point: base_permille_per_year_at_30 and doubling_years.
    mortality_base_per_million_per_day_at_30: int = 3
    mortality_doubling_years: int = 8
    max_health_decline_start_age: int = 50
    max_health_decline_per_year: int = 10


class PhysicsConfig(_Frozen):
    metabolism: MetabolismConfig = MetabolismConfig()
    resources: ResourceConfig = ResourceConfig()
    seasons: SeasonConfig = SeasonConfig()
    farming: FarmingConfig = FarmingConfig()
    construction: ConstructionConfig = ConstructionConfig()
    movement: MovementConfig = MovementConfig()
    demography: DemographyConfig = DemographyConfig()
    ticks_per_day: int = Field(24, ge=1)


class ShockSpec(_Frozen):
    kind: str = Field(..., pattern="^(drought|storm|blight|harsh_winter)$")
    annual_probability_permille: int = Field(..., ge=0, le=1000)
    min_days: int = Field(1, ge=1)
    max_days: int = Field(5, ge=1)
    severity_permille: int = Field(500, ge=0, le=1000)


class EnvironmentConfig(_Frozen):
    shocks: tuple[ShockSpec, ...] = (
        ShockSpec(kind="drought", annual_probability_permille=350, min_days=5, max_days=15, severity_permille=700),
        ShockSpec(kind="storm", annual_probability_permille=900, min_days=1, max_days=2, severity_permille=500),
        ShockSpec(kind="blight", annual_probability_permille=250, min_days=1, max_days=1, severity_permille=600),
        ShockSpec(
            kind="harsh_winter",
            annual_probability_permille=300,
            min_days=10,
            max_days=20,
            severity_permille=500,
        ),
    )
    # Optional explicit, pre-scheduled shocks: (kind, start_day, duration_days, severity_permille)
    scheduled: tuple[tuple[str, int, int, int], ...] = ()


class WorldConfig(_Frozen):
    terrain: TerrainGenConfig = TerrainGenConfig()
    physics: PhysicsConfig = PhysicsConfig()
    environment: EnvironmentConfig = EnvironmentConfig()
