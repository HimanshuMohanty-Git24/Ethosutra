"""V3 configuration: world physics, biology, economy, cognition and experiment profiles.

Every parameter is an integer (fixed point where noted) so that the configuration hashes canonically
and the simulation stays platform independent. None of these values may depend on a philosophical
treatment: one ``WorldParams`` instance is shared by every founding region of an experiment, and its
hash is written into the run manifest. Rationale and sources: docs/simulation/v3-world.md.

Units: quantities of goods are milli-units (1000 = one unit; one unit of food is one adult-day ration);
rates are per day; probabilities are permille unless a name says ``micro`` (per million).
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from ethosutra.core.canonical import canonical_hash

ITEMS: tuple[str, ...] = (
    "food",
    "wood",
    "stone",
    "clay",
    "ore",
    "fiber",
    "hides",
    "tools",
    "pottery",
    "cloth",
    "metal",
    "livestock",
)
SKILLS: tuple[str, ...] = (
    "foraging",
    "hunting",
    "fishing",
    "farming",
    "herding",
    "woodwork",
    "masonry",
    "crafting",
    "healing",
    "teaching",
    "scholarship",
    "leadership",
)
TRAITS: tuple[str, ...] = (
    "openness",
    "conscientiousness",
    "extraversion",
    "agreeableness",
    "neuroticism",
    "aptitude",  # learning aptitude (cognitive profile); never used to grant authority
)
TREATMENTS: tuple[str, ...] = ("dharmic", "buddhist", "stoic", "confucian", "machiavellian", "control")


class _Frozen(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


# --------------------------------------------------------------------------------------------- atlas
class AtlasConfig(_Frozen):
    region_size: int = Field(32, ge=16, le=96, description="Tiles per side of a founding region (1 tile = 1 km2).")
    frontier_length: int = Field(12, ge=4, le=64, description="Tiles along each mountain-pass link.")
    frontier_width: int = Field(5, ge=3, le=16)
    coast_rows: int = Field(3, ge=1, le=8, description="Rows of shore sea on the region's inner edge.")
    mountain_rows: int = Field(3, ge=1, le=8, description="Rows of high mountains on the region's outer edge.")
    noise_cell: int = Field(6, ge=2, le=24)
    lake_level: int = Field(170, ge=0, le=1000, description="Inland elevation (0..1000) below which water pools.")
    hill_level: int = Field(640, ge=0, le=1000)
    peak_level: int = Field(860, ge=0, le=1000)
    river_sources: int = Field(3, ge=0, le=12)
    forest_moisture: int = Field(540, ge=0, le=1000)
    fertile_river_distance: int = Field(2, ge=1, le=6)
    ore_deposit_permille: int = Field(180, ge=0, le=1000, description="Share of hill tiles holding ore.")
    clay_river_distance: int = Field(1, ge=0, le=4)
    contact_year: int = Field(60, ge=1, description="Year in which the passes and the sea become passable.")
    contact_introduction: Literal["none", "nearest"] = Field(
        "none",
        description="none (pre-registered): peoples meet only through exploration and migration. nearest (the "
        "exploratory contact branch, ADR 0013): when the links open, each living settlement learns of its nearest "
        "foreign settlement, by the same rule for every people.",
    )


class ResourceConfig(_Frozen):
    """Tile stocks (milli-units per tile) by terrain, and monthly logistic regrowth (permille of the gap)."""

    forage_cap: dict[str, int] = {
        "plains": 900_000,
        "fertile": 1_100_000,
        "forest": 800_000,
        "hills": 400_000,
        "highland": 500_000,
        "marsh": 700_000,
    }
    game_cap: dict[str, int] = {
        "plains": 500_000,
        "fertile": 300_000,
        "forest": 900_000,
        "hills": 500_000,
        "highland": 600_000,
        "marsh": 300_000,
    }
    fish_cap_river: int = 600_000
    fish_cap_shore: int = 900_000
    fish_cap_lake: int = 700_000
    wood_cap: dict[str, int] = {"forest": 6_000_000, "plains": 300_000, "fertile": 200_000, "highland": 800_000}
    stone_cap: dict[str, int] = {"hills": 20_000_000, "mountain": 40_000_000, "highland": 6_000_000}
    clay_cap: int = 8_000_000
    ore_cap: int = 3_000_000
    forage_regen_permille: int = 180  # share of (cap - stock) regrown per month in the growing seasons
    game_regen_permille: int = 90
    fish_regen_permille: int = 120
    wood_regen_permille: int = 12
    season_regen_permille: tuple[int, int, int, int] = (1200, 1000, 700, 150)
    season_forage_permille: tuple[int, int, int, int] = (1000, 1200, 1100, 300)
    season_game_permille: tuple[int, int, int, int] = (1000, 1000, 1100, 800)
    season_fish_permille: tuple[int, int, int, int] = (1100, 1100, 1000, 600)
    density_floor_permille: int = 250  # yield at a nearly empty tile, as a share of full-stock yield
    depleted_permille: int = 100  # below this share of capacity people stop working a tile until it regrows


# ----------------------------------------------------------------------------------------- production
class ProductionConfig(_Frozen):
    """Milli-units produced per worker-day at skill 50, full tile stock, basic tools, no travel."""

    # Forager returns: roughly 3,000-6,000 kcal per adult worker-day before processing losses in ethnographic
    # studies (Kaplan et al. 2000; Marlowe 2010); one ration = 2,000 kcal. Values are per working day.
    forage_food: int = 2800
    forage_fiber: int = 200
    hunt_food: int = 3400
    hunt_hides: int = 150
    fish_food: int = 3000
    woodcut_wood: int = 3000
    quarry_stone: int = 1500
    dig_clay: int = 1800
    mine_ore: int = 450
    herd_food_per_head: int = 120  # sustainable offtake per animal per day (milk, meat), with herding labor
    herd_heads_per_worker: int = 25
    skill_slope_permille: int = 8  # +0.8 % output per skill point above 50 (and -0.8 % below)
    tools_bonus_permille: int = 300  # +30 % for workers equipped with tools
    metal_tools_bonus_permille: int = 250  # a further +25 % with metal tools
    travel_hours_per_day: int = 10  # working daylight; travel time to the work tile is deducted from it
    work_days_per_week: int = 5  # one rest day in six
    tool_wear_per_worker_day: int = 4  # milli-tools used up per worker-day of tool-using labor


class FarmingConfig(_Frozen):
    sow_mha_per_worker_day: int = 25  # milli-ha cleared, tilled, sown and tended per worker-day (hand tillage)
    plough_sow_bonus_permille: int = 800
    harvest_worker_days_per_ha: int = 20  # reaping, threshing, processing
    yield_per_ha: dict[str, int] = {"fertile": 900_000, "plains": 520_000, "highland": 300_000}
    irrigation_yield_permille: int = 350
    drought_yield_permille: int = 450  # yield kept in a drought season
    fertility_loss_per_crop_permille: int = 40  # fertility points lost per cropped year
    fertility_recovery_per_fallow_year_permille: int = 120
    fertility_floor: int = 300
    max_field_ha_per_tile: int = 60
    seed_food_per_ha: int = 150_000  # food set aside as seed when sowing (yield:seed about 6:1)


class StructureSpec(_Frozen):
    wood: int = 0
    stone: int = 0
    clay: int = 0
    metal: int = 0
    labor_days: int
    capacity: int = 0
    lifetime_years: int = 30
    requires: str | None = None  # technology id
    description: str


class EconomyConfig(_Frozen):
    spoilage_month_permille: int = 60  # stored food lost per month without storage technology (drying, smoking)
    spoilage_pottery_permille: int = 35
    spoilage_granary_permille: int = 15
    spoilage_cold_permille: int = 600  # winter months spoil at this share of the normal rate
    fuel_wood_per_day: int = 120  # milli-wood per household per day (cooking)
    fuel_wood_winter_extra: int = 300  # extra per household per winter day (heating)
    reserve_alert_days: int = 10  # replan when food would last fewer days than this
    structures: dict[str, StructureSpec] = {
        "dwelling": StructureSpec(
            wood=18_000,
            labor_days=24,
            capacity=7,
            lifetime_years=25,
            description="Houses up to 7 people; shelter from winter cold.",
        ),
        "granary": StructureSpec(
            wood=20_000,
            stone=15_000,
            labor_days=40,
            capacity=0,
            requires="storage",
            description="Food stored by its household spoils slowly.",
        ),
        "well": StructureSpec(
            stone=25_000,
            labor_days=35,
            requires="masonry",
            description="Fresh water: a settlement may stand away from rivers and lakes.",
        ),
        "workshop": StructureSpec(
            wood=15_000, stone=10_000, labor_days=30, description="Craft work there yields 30 % more."
        ),
        "kiln": StructureSpec(
            stone=10_000,
            clay=20_000,
            labor_days=20,
            requires="pottery",
            description="Needed to fire pottery and smelt metal.",
        ),
        "meeting_hall": StructureSpec(
            wood=40_000,
            stone=20_000,
            labor_days=80,
            capacity=60,
            description="Gathering place: institutions meeting there lose less to dispute.",
        ),
        "school": StructureSpec(
            wood=30_000,
            stone=10_000,
            labor_days=60,
            capacity=30,
            description="Teaching there reaches more learners and doubles their progress.",
        ),
        "irrigation": StructureSpec(
            stone=10_000,
            labor_days=120,
            requires="irrigation",
            description="Raises crop yields on fields of the tile and protects against drought.",
        ),
        "wall": StructureSpec(
            stone=80_000, labor_days=200, requires="masonry", description="Defenders of the settlement count double."
        ),
        "boat": StructureSpec(
            wood=30_000,
            labor_days=40,
            requires="boats",
            description="Sea travel along the coast once the sea is passable; better fishing.",
        ),
        "library": StructureSpec(
            wood=20_000,
            stone=30_000,
            labor_days=90,
            requires="writing",
            description="Preserves written knowledge: technologies and texts are not lost.",
        ),
    }
    recipes: dict[str, dict[str, int]] = {
        # output item -> inputs per unit (milli) and labor (worker-days per unit, key "labor_milli")
        "tools": {"wood": 1500, "stone": 1000, "labor_milli": 1500},
        "pottery": {"clay": 2000, "wood": 1000, "labor_milli": 800},
        "cloth": {"fiber": 3000, "labor_milli": 2000},
        "metal": {"ore": 3000, "wood": 4000, "labor_milli": 3000},
    }
    recipe_requires: dict[str, str] = {"pottery": "pottery", "cloth": "weaving", "metal": "metallurgy"}
    tool_lifetime_days: int = 400
    livestock_growth_month_permille: int = 30
    livestock_capture_per_hunt_day_milli: int = 30  # with domestication known, hunting captures animals


# ------------------------------------------------------------------------------------------ biology
class DemographyConfig(_Frozen):
    # Siler mortality h(x) = a1 e^{-b1 x} + a2 + a3 e^{b3 x} per year, x = age in years. Defaults are close to
    # the forager composite reported by Gurven & Kaplan (2007); the background share is scaled down because
    # starvation, epidemics, violence and childbirth are modelled explicitly.
    siler_a1_micro: int = 422_000
    siler_b1_milli: int = 1131
    siler_a2_micro: int = 13_000
    siler_a3_micro: int = 47
    siler_b3_milli: int = 86
    background_share_permille: int = 700
    # Monthly fecundability (probability of conception per cycle) for a woman in a union, by 5-year band.
    fecundability_permille: dict[str, int] = {
        "15": 100,
        "20": 200,
        "25": 200,
        "30": 170,
        "35": 120,
        "40": 50,
        "45": 10,
    }
    pregnancy_days: int = 270
    miscarriage_permille: int = 150
    miscarriage_day: int = 75
    postpartum_infecund_days: int = 420  # lactational infecundity after a live birth
    infant_death_infecund_days: int = 60  # ends early if the infant dies
    maternal_death_permille: int = 12
    male_births_per_1000: int = 512
    adult_age: int = 16
    union_max_age: int = 55
    union_max_age_gap: int = 15
    union_month_permille: int = 90  # monthly chance that an unpartnered adult who seeks a partner finds one
    union_dissolution_year_permille: int = 6
    elder_age: int = 60
    trait_mutation_sd: int = 8  # child traits: parental mean plus noise (points on 0..100)


class NutritionConfig(_Frozen):
    need_by_age: tuple[tuple[int, int], ...] = ((0, 300), (3, 500), (10, 800), (16, 1000), (60, 850))
    pregnancy_extra: int = 150
    lactation_extra: int = 200
    reserve_max: int = 30_000  # body reserve, milli-rations (about a month of food)
    reserve_start: int = 20_000
    low_permille: int = 500  # below 50 % of the maximum: hungry
    severe_permille: int = 150  # below 15 %: starving


class HealthConfig(_Frozen):
    hungry_mortality_permille: int = 1500
    starving_mortality_permille: int = 5000
    empty_reserve_death_micro_per_day: int = 120_000  # acute starvation hazard once the reserve is gone
    hungry_fecundity_permille: int = 500
    starving_fecundity_permille: int = 80
    exposure_mortality_permille: int = 1400  # winter without a dwelling place or fuel
    healer_mortality_permille: int = 900  # a skilled healer in the settlement and herbal medicine known
    child_care_labor_permille: int = 500  # mothers of children under 2 work at half capacity


class DiseaseConfig(_Frozen):
    transmission_micro_per_day: int = 260_000  # per susceptible per day at 100 % infectious prevalence
    infectious_days: int = 10
    fatality_permille_child: int = 90
    fatality_permille_adult: int = 30
    fatality_permille_elder: int = 120
    immunity_years: int = 12
    epidemic_year_permille: int = 120  # yearly chance of an outside pathogen reaching a region (external)
    epidemic_seed_cases: int = 2
    medicine_fatality_permille: int = 650  # fatality multiplier with herbal medicine and a healer


class KnowledgeConfig(_Frozen):
    parent_belief_month_permille: int = 40  # chance a child aged 5..15 adopts one belief held by a parent
    teacher_belief_month_permille: int = 60
    peer_belief_month_permille: int = 8
    conversation_pairs_per_100: int = 30  # monthly conversations per 100 residents of a settlement
    belief_decay_month: int = 4  # confidence lost per month without reinforcement
    belief_reinforce: int = 40
    belief_drop_below: int = 120  # a belief below this confidence is dropped
    skill_gain_per_100_practice_days: int = 3
    teaching_skill_gain_per_month: int = 4
    tech_observe_month_permille: int = 120  # a household member learns a technology seen in daily use
    research_effort_scale: int = 1500  # permille multiplier on Tech.effort_days
    memory_cap: int = 40


class ConflictConfig(_Frozen):
    raid_casualty_permille: int = 60
    battle_casualty_permille: int = 120
    defender_wall_multiplier_permille: int = 2000
    metal_strength_permille: int = 1400
    grievance_decay_year_permille: int = 250


class WorldParams(_Frozen):
    atlas: AtlasConfig = AtlasConfig()
    resources: ResourceConfig = ResourceConfig()
    production: ProductionConfig = ProductionConfig()
    farming: FarmingConfig = FarmingConfig()
    economy: EconomyConfig = EconomyConfig()
    demography: DemographyConfig = DemographyConfig()
    nutrition: NutritionConfig = NutritionConfig()
    health: HealthConfig = HealthConfig()
    disease: DiseaseConfig = DiseaseConfig()
    knowledge: KnowledgeConfig = KnowledgeConfig()
    conflict: ConflictConfig = ConflictConfig()

    def hash(self) -> str:
        return canonical_hash(self.model_dump(mode="json"))


# ---------------------------------------------------------------------------------------- cognition
class TierSpec(_Frozen):
    model: str
    reasoning_effort: str


class CognitionConfig(_Frozen):
    mode: Literal["external", "local_only", "mock"] = "external"
    provider: str = "codex"
    tiers: dict[str, TierSpec] = {
        "luna": TierSpec(model="gpt-5.6-luna", reasoning_effort="low"),
        "terra": TierSpec(model="gpt-5.6-terra", reasoning_effort="low"),
        "sol": TierSpec(model="gpt-5.6-sol", reasoning_effort="medium"),
        "astra": TierSpec(model="gpt-5.6-sol", reasoning_effort="high"),
    }
    external_budget: int = Field(600, ge=0, description="Hard cap on external requests for the whole run.")
    education_passages: int = Field(4, ge=1, le=8)
    contact_reserve_per_society: int = Field(10, ge=0)
    # complexity score (0..100) needed for each external service level
    luna_min_score: int = 45
    terra_min_score: int = 60
    sol_min_score: int = 75
    astra_min_score: int = 92
    laya_enabled: bool = True
    laya_categories: tuple[str, ...] = ()  # categories allowed to act on Laya's choice (set after validation)
    laya_shadow: bool = True  # score validated-or-not categories in shadow and record agreement
    laya_min_confidence_permille: int = 600
    # temperature (x1000) per category, from the evaluation's pre-specified refit (empty: shipped temperatures)
    laya_temperature_permille: dict[str, int] = {}


class ExperimentV3Config(_Frozen):
    run_id: str = Field(..., pattern=r"^[A-Za-z0-9_.-]+$")
    profile: Literal["genesis", "chronicles", "eternity", "reference", "null", "test"] = "chronicles"
    seed: int = Field(..., ge=0)
    treatments: tuple[str, ...] = TREATMENTS
    founders_per_society: int = Field(20, ge=2, le=200)
    horizon_years: int = Field(100, ge=1, le=1000)
    engineering_test_data: bool = False
    time_mode: Literal["adaptive", "reference"] = "adaptive"
    checkpoint_every_years: int = Field(5, ge=1)
    frame_every_days: int = Field(30, ge=6)
    cognition: CognitionConfig = CognitionConfig()
    world: WorldParams = WorldParams()
    corpus_anonymize: bool = False
    notes: str = ""

    @model_validator(mode="after")
    def _check(self) -> ExperimentV3Config:
        bad_t = {k: v for k, v in self.cognition.laya_temperature_permille.items() if not 500 <= v <= 5000}
        if bad_t:
            raise ValueError(f"laya_temperature_permille outside the evaluated grid 500..5000: {bad_t}")
        unknown = [t for t in self.treatments if t not in TREATMENTS]
        if unknown:
            raise ValueError(f"unknown treatments: {unknown}")
        if len(set(self.treatments)) != len(self.treatments) and self.profile not in ("test", "reference", "null"):
            raise ValueError("a treatment may appear only once outside the test, reference and null profiles")
        return self

    def hash(self) -> str:
        return canonical_hash(self.model_dump(mode="json"))


PROFILES: dict[str, dict[str, int]] = {
    "genesis": {"founders_per_society": 20, "horizon_years": 25},
    "chronicles": {"founders_per_society": 20, "horizon_years": 100},
    "eternity": {"founders_per_society": 20, "horizon_years": 300},
}


def load_config(path: str) -> ExperimentV3Config:
    import yaml  # noqa: PLC0415

    with open(path, encoding="utf-8") as fh:
        data = yaml.safe_load(fh)
    return ExperimentV3Config.model_validate(data)
