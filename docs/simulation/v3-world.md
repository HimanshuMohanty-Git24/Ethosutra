# V3 world model: CHRONOS, PRAKRITI, JIVA, SAMAAJ, SMRITI/MAYA

This document describes the V3 world engine **as implemented** in `src/ethosutra/v3/` (2026-12-09). It is
written for researchers who audit the model. Cognition (MANAS, the household planner as a cognitive layer,
Laya, external deliberation, budgets) is described in [v3-cognition.md](v3-cognition.md). The design
decisions are recorded in ADR 0009 (engine), 0010 (MANAS), 0011 (Laya) and 0012 (observatory). The
pre-registered research protocol is `research/protocols/v3-chronicles.md`.

Every number below is read from the code. Where a parameter has a literature source, the source is the one
named in the code comment; where the code names none, the value is an engineering choice. Places where the
code and its own comments or docstrings disagree are marked **Note** and collected in §10.

## Conventions

| Quantity | Representation |
| --- | --- |
| All authoritative state | integers (`core/canonical.py` rejects floats in canonical state) |
| Goods | milli-units: 1000 = one unit. One unit of food is one adult-day ration (the need of a person aged 16-59, §3.3) |
| Livestock | milli-heads: 1000 = one animal |
| Time | whole days since the world began (`calendar.py`) |
| Rates | per day, unless a name says month or year |
| Probabilities | permille (1000 = certain), unless a name says `micro` (per million) |
| Hazards | micro-units per day |
| Travel cost | tenths of an hour on foot (`atlas.py`) |
| Area | one tile = 1 km² (`AtlasConfig.region_size` description); fields in milli-hectares (mha) |

All physical, biological and economic parameters live in one `WorldParams` object (`config.py`). Its
canonical hash is written into the run manifest (`world_params_hash`). Constants that are fixed in code
rather than in `WorldParams` are listed in §8; they are covered by the manifest's `code_fingerprint` and
`git_commit`, not by the parameter hash.

---

## 1. CHRONOS: time, scheduling and exact resume

### 1.1 Calendar

Code: `calendar.py`.

| Constant | Value |
| --- | --- |
| `DAYS_PER_WEEK` | 6 |
| `DAYS_PER_MONTH` | 30 (5 weeks) |
| `MONTHS_PER_SEASON` | 3 |
| `DAYS_PER_SEASON` | 90 |
| `SEASONS` | spring, summer, autumn, winter (season index 0..3) |
| `DAYS_PER_YEAR` | 360 |
| `MONTHS_PER_YEAR` | 12 |

Day 0 is year 1, spring, day 1. `year_of(t) = t // 360 + 1`; age in years is `(t - birth_t) // 360`. Because
30 is a multiple of 6, every month start is also a week start. The calendar is fixed and not configurable.

**Simplification.** The 360-day year (no leap days, equal seasons, 30-day months) is a documented
simplification. Every age-dependent rule (mortality, fecundity, need, labour, coming of age) reads ages in
these 360-day years. Ageing advances on the same clock as everything else; running the simulation faster
in wall-clock time never changes the rate of ageing.

### 1.2 The event queue and same-day ordering

Code: `engine.World.push`, `World.run_until`, `calendar.PHASE_*`, `engine.PRIO`.

The engine is a priority queue (heap) of scheduled entries. An entry is ordered by the tuple

`(day, phase, kind priority, entity key, insertion sequence)`.

| Phase | Value | What runs |
| --- | --- | --- |
| reference scan | -1 | the daily scan of the reference scheduler (§1.5) |
| `PHASE_DISCRETE` | 0 | threshold crossings and timers: deaths, births, conceptions, infections, recoveries, stores or tiles running out, projects and field work completed |
| `PHASE_MONTH` | 10 | monthly processes |
| `PHASE_SEASON` | 20 | seasonal processes |
| `PHASE_YEAR` | 30 | annual processes |
| `PHASE_WEEK` | 40 | weekly household planning, sharing and exchange |
| `PHASE_COGNITION` | 50 | situations raised during the day are resolved (v3-cognition.md) |

Within `PHASE_DISCRETE`, kinds are ordered by `PRIO`: death 0; birth and miscarriage 1; recovery 2;
conception 3; infection 4; nutrition band 5; fecundity and nursing timers 6; store 7; tile 8; project and
field 9. Remaining ties are broken by the entity key (a stable id string) and finally by insertion
sequence.

`run_until(t_end)` processes every entry dated before `t_end` and then sets the clock to `t_end`. "The state
at day t" therefore always means the state at the **start** of day t, before that day's events.

Events of the same day are ordered by phase, then by kind priority (`engine.PRIO`), then by entity key, and
only then by insertion sequence (`World.push`). For example, a birth and a death due on the same day are both `PHASE_DISCRETE`
entries; the death (priority 0) is processed first even if the birth (priority 1) was scheduled earlier.

### 1.3 Exact piecewise-linear state (`LazyTable`)

Code: `lazy.py` (`LazyTable`), `state.py`.

Every quantity that changes continuously is a cell of a `LazyTable`:

| Table | Rows | Columns |
| --- | --- | --- |
| `P` | persons | `reserve` (body reserve), `mort`, `conc`, `inf` (hazard accumulators) |
| `H` | households | the 12 goods of `ITEMS` (§4.1) |
| `T` | tiles | `forage`, `game`, `fish`, `wood`, `stone`, `clay`, `ore` |
| `J` | projects and field rows | `progress` |
| `G` | conservation keys | `v` (integrals of named flows, §4.2) |

A cell holds a reference value `v0`, an integer `rate` per day, a reference day `t0` and a `version`. Its value
on any day is `v0 + rate * (t - t0)`. Integrating k days in one step is therefore exactly the same integer
arithmetic as integrating one day k times. A rate changes only at a day boundary, and `set_rate`, `add` and
`set_value` first re-base the cell to the current day. Discrete changes (transfers, spoilage, harvest
settlement, monthly regrowth) are applied with `add`/`set_value` or by direct re-basing.

Serialisation (`to_state`) stores only the values at the current day and the rates. Reference days and
versions are not part of the saved state or its hash. On load, every cell is re-based to the load day,
versions are set to 0 and the table's version clock to 0.

### 1.4 Closed-form threshold crossings

Code: `lazy.first_day_below`, `lazy.first_day_at_least`, `engine.World._schedule_person`,
`_schedule_household`, `_schedule_tile`, `_schedule_project`, `_schedule_field`, `_sched`, `_valid`.

For a cell with value `v0 + rate*(tau - t0)` and a level L, the first day `tau > after`:

- `first_day_below` (falling, rate < 0): `d = (v0 - L) // (-rate) + 1`, `tau = t0 + d`;
- `first_day_at_least` (rising, rate > 0): `d = ceil((L - v0) / rate)`, `tau = t0 + max(d, 0)`;
- if the computed `tau` is not after `after`, the crossing is put on `after + 1`; with the wrong sign of
  rate there is no crossing.

| Crossing kind | Condition | Handler |
| --- | --- | --- |
| `death`, `concept`, `infect` | accumulator `mort` / `conc` / `inf` ≥ the person's exponential threshold (§3.1) | `_on_death`, `_on_concept`, `_on_infect` |
| `band` | body reserve crosses the next nutrition-band level (1; 4,500; 15,000; 30,000 milli-rations with defaults) in the direction of its rate | `_on_band` |
| `store` | a household store with negative rate falls below 0 | `_on_store` / `_settle_store` |
| `tile` | a tile stock under extraction falls below its depletion floor `max(1, cap × depleted_permille / 1000)` | `_on_tile` |
| `project` | project progress ≥ required labour | `_on_project` |
| `field` | sown area ≥ field size (spring) or harvested area ≥ sown area (autumn) | `_on_field` |

Each heap entry carries the cell's `(column, version)` at scheduling time. When the entry is popped,
`_valid` compares it with the cell's current version; an entry whose version no longer matches (the rate or
value changed since) is ignored. `_sched` keeps at most one pending heap entry per `(kind, key, version)`.

### 1.5 Adaptive and reference schedulers

Code: `engine.World._sched`, `World._on_day`; test `tests/v3/test_v3_world.py::test_adaptive_equals_reference`;
configs `configs/experiments/v3-reference.yaml`, `v3-reference-adaptive.yaml`.

- **adaptive** (`time_mode: adaptive`, the default): crossings are scheduled analytically when a rate
  changes, and the engine jumps from one heap entry to the next.
- **reference** (`time_mode: reference`): `_sched` schedules nothing. Instead a `day` entry at phase -1 runs
  every day: it re-bases every cell of `P`, `H`, `T`, `J` to the current day, scans the same conditions as
  the table in §1.4, and pushes every crossing found for the same day at `PHASE_DISCRETE`.

The two must produce identical histories. The test compares the full state hash at every month of a
2-year, 2-region run and the list of `(t, type, actors)` of all events. Reference mode is for verification;
experiments use adaptive mode.

### 1.6 Process cadence

Code: `engine.World._on_week`, `_on_month`, `_on_season`, `_on_year`, `_on_cognition`.

| Cadence (phase) | Processes, in execution order |
| --- | --- |
| discrete (0) | crossings and timers of §1.4; births (`_on_birth`), miscarriages, recoveries, fecundity and nursing timers |
| monthly (10) | 1. `interval.month` record per household (stores, rates, plan, transfers; not on day 0); 2. regrowth of wild stocks; 3. food spoilage, tool wear, livestock births; 4. structure decay; 5. biology: immunity expiry, refresh of every person's hazard rates, coming of age, refresh of every household; 6. skills from practice; 7. unions; 8. household fission; 9. transmission of technologies and beliefs, belief decay; 10. exploration; 11. institutions; 12. conflict; 13. migration; 14. trade between settlements; 15. every household marked for re-planning; 16. observatory frame |
| seasonal (20) | expired shocks end; new shocks drawn; at winter start, end of harvest (field accounting, soil fertility); every household marked for re-planning; every person's hazard rates refreshed |
| yearly (30) | contact opening in the contact year; epidemic draw and seeding; `year.summary` per region for the year just ended |
| weekly (40) | re-planning of every household marked for re-planning (or never planned), in sorted id order; then sharing and exchange in every settlement |
| cognition (50) | all situations raised that day, sorted by situation id, go to the router |

On a year start the order is therefore: discrete crossings, month, season, year, week, cognition.

### 1.7 Checkpoints and exact resume

Code: `runner.ChroniclesRunner.run`, `.checkpoint`, `._setup`; `archive.Archive`; `engine.World.rebuild_schedule`.

**When checkpoints are written.** The runner advances the world one month at a time (`run_until` to the next
month boundary). A checkpoint is written:

- once after day 0 (founding and education), at the start of day 1;
- at every year start whose year count is a multiple of `checkpoint_every_years` (default 5);
- when an operator pause/stop or the session time limit is handled (at a month boundary);
- on extinction and on completion.

A provider pause does **not** write a checkpoint (v3-cognition.md §11). At every year start the runner also
stores the state hash and the per-region hashes (`hashes` table).

**What a checkpoint holds.** The complete canonical world state (`WorldState.to_dict`: all `LazyTable`
values and rates, persons, households, settlements, structures, projects, beliefs, texts, institutions,
id counters, contact state, active shocks, the conservation ledger and statistics, which include the
cognitive budget counters and Laya usage counters), its hash, the per-region hashes, and the event sequence
number and hash-chain head at that moment.

**Resume.** `_setup` loads the latest checkpoint, refuses to continue if the loaded state does not reproduce
its stored hash, deletes the events recorded after the checkpoint's event sequence number, deletes frames,
hashes and checkpoints dated after it, rebuilds the schedule from the state alone, and re-attaches the
cognitive router. Recorded decisions are kept and replayed (v3-cognition.md §10), so the world re-traces the
same history.

**What is rebuilt rather than stored** (`rebuild_schedule`): the heap; the next week, month, season and year
entries (`next_multiple(t - 1, period)`, so a periodic entry due on the checkpoint day itself is kept);
pregnancy, fecundity, nursing and recovery timers that are still in the future or due today; the
per-tile extraction and per-project labour registers (re-derived from each household's stored plan);
resource capacities (derived from the atlas); every threshold crossing.

Tests: `test_checkpoint_resume_reproduces_history`, `test_resume_at_any_month_reproduces_history` (resume
from every month start of a 2-year run), `test_resume_over_generations_reproduces_history` (resume from
half-year points of a 5-year run). Each requires the final state hash to equal the uninterrupted run's.

### 1.8 Resume-determinism rules

A schedule rebuilt from a checkpoint must behave exactly like the heap of an uninterrupted run, which also
contains superseded entries. The engine enforces three rules (ADR 0009, decision 6):

- **(a) Crossings due on the checkpoint day are kept.** A checkpoint is taken at the start of day t, before
  that day's events. While the schedule is being rebuilt, `World._after()` returns `t - 1` instead of `t`,
  so crossings are searched from day t−1 and one due on day t itself is scheduled for day t (not t+1).
- **(b) Timers validate themselves.** A fecundity or nursing timer acts only if it is still the person's
  current timer (`_on_fecund` requires `infecund_until == t`; `_on_nursing` requires `nursing_until == t`).
  A death, an infant's death or a later pregnancy leaves earlier timer entries in the heap of a continuous
  run; a rebuilt schedule would not contain them, so they must have no effect. Births, miscarriages and
  recoveries check their own dates in the same way (`pregnancy["due"] == t`, `pregnancy["miscarry"] == t`,
  `disease["until"] == t`).
- **(c) One version clock per table.** `LazyTable` versions are drawn from one counter per table
  (`LazyTable.clock`, incremented by `add_row` and every version bump), so a version is never reused by
  another cell, and a stale scheduled crossing can never match a cell that was created or re-assigned
  later. The vectorised monthly regrowth (`World._regrowth`) follows the same rule: the regrown cells of a
  resource receive consecutive fresh versions `T.clock + 1, T.clock + 2, …` in row order, and `T.clock`
  advances by their number.

### 1.9 Run-level parameters

Code: `config.ExperimentV3Config`, `config.PROFILES`.

| Parameter | Default | Meaning |
| --- | --- | --- |
| `treatments` | all six | one founding region per entry, in order (r1, r2, ...) |
| `founders_per_society` | 20 | founders per region (2..200) |
| `horizon_years` | 100 | simulated years |
| `time_mode` | adaptive | adaptive or reference scheduler |
| `checkpoint_every_years` | 5 | years between regular checkpoints (`configs/experiments/v3-chronicles.yaml` sets 1) |
| `frame_every_days` | 30 | observatory frame interval (frames are derived views, never history) |
| `corpus_anonymize` | false | anonymise curriculum passages |

Profiles: genesis (20 founders, 25 years), chronicles (20, 100), eternity (20, 300). A treatment may appear
only once except in the `test`, `reference` and `null` profiles.

---

## 2. PRAKRITI: the atlas

Code: `atlas.py` (`region_template`, `link_template`, `build_atlas`, `Atlas.distance_field`, `Atlas.path`,
`resource_caps`, `base_fertility`), `config.AtlasConfig`, `config.ResourceConfig`.

### 2.1 Layout

The atlas always has `N_REGIONS = 6` founding regions, whatever the number of treatments; regions without a
treatment stay empty. Every region is an identical copy of one procedurally generated `S × S` template
(`S = region_size`, default 32), with the same founding site, so the primary experiment starts from exactly
matched land. Orientation is the same in every region:

- the outer edge (local `y = 0`) is `mountain_rows` rows of impassable peaks;
- the inner edge is `coast_rows` rows of sea ("the inner sea"); each region's sea rows are its own and are
  not connected to the sea tiles of other regions in the movement graph;
- the west and east edges are mountain ridges with one pass each, at `y = S // 2`.

Six identical mountain links (`frontier_length × frontier_width` tiles, default 12 × 5) join the regions in
a ring: region k's east pass connects to the first row of link k, whose last row connects to the west pass of
region (k+1) mod 6. Each connection is a single edge between the pass tile and the middle tile of the link's
end row. With defaults the atlas has 6 × 32 × 32 + 6 × 12 × 5 = 6,504 tiles.

Tiles are indexed in one flat array: region r occupies `r*S*S + y*S + x`; link k occupies
`6*S*S + k*L*W + j*W + i` (j along the link from region k's side).

### 2.2 Region template generation

`region_template` tries up to 60 seeded attempts (`stream(seed, "atlas", "region", attempt)`) and accepts the
first that is connected:

1. **Elevation** (0..1000): `(gradient × 50 + noise × 50) / 100`, where the gradient falls linearly from 1000
   at the outer edge to 0 at the inner edge and `noise` is a two-octave integer value noise (coarse lattice
   cell `noise_cell`, fine cell `noise_cell // 2`).
2. **Fixed bands**: sea for `y ≥ S - coast_rows`; mountain for `y < mountain_rows` and for the side columns
   `x = 0`, `x = S-1` above the sea rows; interior tiles with elevation ≥ `peak_level` become mountain;
   interior tiles with elevation < `lake_level` and `y < S - coast_rows - 2` become lake.
3. **Passes**: the tiles `(0, S//2)` and `(S-1, S//2)` become highland, and so do the adjacent inner tiles
   `(1, S//2)`, `(S-2, S//2)` if they were impassable.
4. **Rivers**: up to `river_sources` sources are taken from the highest land tiles, each at least `S // 4`
   tiles (Chebyshev) from the others. Each river moves to the lowest 4-neighbour (excluding mountains) on a
   routing surface `(gradient × 62 + noise × 38) / 100`, which is lowered behind the river so that it cannot
   climb, until it reaches sea or lake or has taken 3S steps.
5. **Moisture**: `(clip(1000 − 90 × distance to water or river, 0, 1000) × 50 + second noise × 50) / 100`
   (Chebyshev distance).
6. **Land classes**, in this order on land that is not highland: hills where elevation ≥ `hill_level`;
   marsh where the tile is within 1 tile of sea or lake, elevation < `lake_level + 70`, moisture ≥ 700 and
   not a river tile; fertile within `fertile_river_distance` of a lake or river; forest where moisture ≥
   `forest_moisture`; plains otherwise.
7. **Deposits**: ore on a hill tile with probability `ore_deposit_permille`; clay on non-hill land within
   `clay_river_distance` of a lake or river.
8. **Founding site**: among fertile or plains tiles with fresh water within 1 tile and
   `S//3 ≤ y ≤ S - coast_rows - 3`, the tile maximising `−10 × |x − (S−1−x)| − 6 × |y − S//2| + 40·[fertile]`
   (ties: smaller y, then smaller x). With these bounds the founding site is never on the coast.
9. **Connectivity**: the template is rejected unless the 8-connected land component of the founding site
   contains both pass tiles and at least `S²/3` tiles. Land outside that component is turned into mountain,
   so no region contains unreachable enclaves.

**Link template** (`link_template`): highland, with hills where the link noise ≥ 720 and forest where it is
< 300; the middle column is cleared of hills; one row at `j = L // 3` is a river ("a stream crosses the
pass"); ore on link hills with probability 300 permille (fixed in code, not `ore_deposit_permille`); no clay.

### 2.3 Terrain classes and movement

| Terrain | Passable | Travel cost per tile (tenths of an hour) |
| --- | --- | --- |
| sea | no | — |
| lake | no | — |
| mountain | no | — |
| hills | yes | 7 |
| forest | yes | 6 |
| plains | yes | 3 |
| fertile | yes | 3 |
| marsh | yes | 8 |
| highland | yes | 6 |

The cost of an edge from tile a to neighbour b is `(cost(a) + cost(b) + 1) // 2`, plus 3 if b is a river tile
(a ford), times 14/10 for a diagonal step. `distance_field(src, links_open)` is a Dijkstra search over the
8-neighbour graph plus the pass edges; it never enters sea, lake or mountain tiles, and never enters link
tiles while the links are closed. `path()` returns no path if the target is impassable or unreachable.

Derived tile flags: **water access** = a land tile that is a river tile or adjacent to a lake or river tile
(required for a new settlement site, §5.3); **coast** = a land tile adjacent to sea (required for a boat,
§4.7).

### 2.4 Contact year

The links are impassable until the start of year `contact_year` (default 60, day 21,240). The yearly process
then sets `links_open`, emits `contact.opening` and gives every living person the memory "The snows have
left the high passes; the sea has calmed." By default (`atlas.contact_introduction = "none"`, the
pre-registered design) nothing else is forced: meetings arise only from exploration and sea voyages (§5.4).
Before the contact year no person, good, message or belief can leave a region.

With `contact_introduction = "nearest"`, used only by the exploratory contact branch (ADR 0013),
`society.contact_opening` also introduces each living settlement, in id order, to its nearest foreign
settlement by path distance over the open links (ties by id), unless it already knows it. It does this through
`make_contact`, with the same news text for both sides ("Word came along the newly opened routes of a people
living at a distant place.").

Two properties limit natural contact in practice:
- a boat needs a coastal settlement, and the founding site is inland;
- exploration reveals the nearest unknown tiles first (§5.4).

In `v3-chronicles-002` they meant no contact by year 80.

### 2.5 Resources

Each tile has a pristine capacity per resource (`resource_caps`; impassable tiles have none) and a current
stock in table `T`, which starts at capacity.

| Terrain | forage | game | wood | stone |
| --- | --- | --- | --- | --- |
| plains | 900,000 | 500,000 | 300,000 | 0 |
| fertile | 1,100,000 | 300,000 | 200,000 | 0 |
| forest | 800,000 | 900,000 | 6,000,000 | 0 |
| hills | 400,000 | 500,000 | 0 | 20,000,000 |
| highland | 500,000 | 600,000 | 800,000 | 6,000,000 |
| marsh | 700,000 | 300,000 | 0 | 0 |

Fish capacity is the largest that applies: river tile 600,000; coast tile 900,000; tile adjacent to a lake
700,000. Clay tiles hold 8,000,000 clay; ore tiles 3,000,000 ore. (All in milli-units per tile.)

**Note.** `ResourceConfig.stone_cap` also lists `mountain: 40,000,000`, but mountain tiles are impassable
and receive no stocks, so this value is never used.

**Regrowth** (`World._regrowth`, monthly, vectorised): for forage, game, fish and wood,
`stock += (cap − stock) × regen_permille / 1000 × season_regen_permille[season] / 1000`. Stone, clay and ore
never regrow. **Note.** The `ResourceConfig` docstring calls this "logistic regrowth"; the code adds a
share of the gap to capacity (relaxation towards capacity), not a logistic term.

**Depletion.** A tile under extraction whose stock falls below `depleted_permille` of capacity raises a
`tile` crossing: extraction there stops, any overdraw is taken back from the extracting households in
proportion to their extraction, their plans drop the tile, they re-observe it, and `tile.exhausted` is
emitted (`_on_tile`).

**Stock density effect** on yields: `density = density_floor + (1000 − density_floor) × min(stock, cap)/cap`
(permille), i.e. a nearly empty tile yields 25 % of a full one with defaults.

**Soil fertility** (`base_fertility`, permille): fertile 1000, plains 800, forest 650, highland 550, marsh
400, other terrain 0. Fertility changes with cropping (§4.4).

### 2.6 Parameters

`AtlasConfig`:

| Parameter | Default | Unit / meaning |
| --- | --- | --- |
| `region_size` | 32 | tiles per side of a region (1 tile = 1 km²) |
| `frontier_length` | 12 | tiles along each link |
| `frontier_width` | 5 | tiles across each link |
| `coast_rows` | 3 | rows of sea on the inner edge |
| `mountain_rows` | 3 | rows of peaks on the outer edge |
| `noise_cell` | 6 | tiles per coarse noise lattice cell |
| `lake_level` | 170 | elevation (0..1000) below which interior tiles are lakes |
| `hill_level` | 640 | elevation of hills |
| `peak_level` | 860 | elevation of impassable peaks |
| `river_sources` | 3 | river sources per region |
| `forest_moisture` | 540 | moisture (0..1000) above which land is forest |
| `fertile_river_distance` | 2 | tiles from a lake or river within which land is fertile |
| `ore_deposit_permille` | 180 | share of hill tiles holding ore |
| `clay_river_distance` | 1 | tiles from a lake or river within which land holds clay |
| `contact_year` | 60 | year in which the links become passable |
| `contact_introduction` | `none` | `nearest`: introduce each settlement to its nearest foreign settlement when the links open (exploratory branch only, ADR 0013) |

`ResourceConfig` (beyond the capacity table above):

| Parameter | Default | Unit / meaning |
| --- | --- | --- |
| `forage_regen_permille` | 180 | share of (cap − stock) regrown per month |
| `game_regen_permille` | 90 | idem |
| `fish_regen_permille` | 120 | idem |
| `wood_regen_permille` | 12 | idem |
| `season_regen_permille` | (1200, 1000, 700, 150) | regrowth multiplier, spring..winter |
| `season_forage_permille` | (1000, 1200, 1100, 300) | foraging yield multiplier by season |
| `season_game_permille` | (1000, 1000, 1100, 800) | hunting yield multiplier by season |
| `season_fish_permille` | (1100, 1100, 1000, 600) | fishing yield multiplier by season |
| `density_floor_permille` | 250 | yield at a nearly empty tile, as a share of full-stock yield |
| `depleted_permille` | 100 | stock share below which work on a tile stops |

All atlas and resource values are engineering choices (no source is stated in the code).

---

## 3. JIVA: biology and families

Code: `demography.py`, `engine.py` (person dynamics, discrete handlers), `config.DemographyConfig`,
`NutritionConfig`, `HealthConfig`, `DiseaseConfig`.

### 3.1 Integrated hazards

Code: `demography.exp_threshold`; `engine.World.refresh_person`, `_schedule_person`.

Death, conception and infection are competing Poisson processes with time-varying rates. They are not
sampled day by day. Each living person carries, per process, an accumulated hazard `H` (cell `mort`, `conc`,
`inf` of table `P`, micro-units) that grows at the current daily rate, and a threshold `E` drawn once from
an exponential distribution:

`E = int(−ln(u) × 10⁶) + 1`, with `u` uniform on (0, 1) from `stream(seed, "E", process, pid[, n])`.

The event happens on the first day boundary at which `H ≥ E`, computed in closed form (§1.4). The code
describes this as the random-time-change representation of a Poisson process, as in the next-reaction method
of Gibson & Bruck (2000). The mortality threshold is drawn once per life. After a conception the `conc`
accumulator is reset to 0 and a new threshold is drawn (indexed by the number of conceptions); after an
infection the same happens for `inf` (indexed by the number of infections).

Rates change only at discontinuities, never continuously: the monthly biology step, the start of each
season, nutrition-band crossings, pregnancy events, union and bereavement, household changes and disease
changes in the settlement. Background mortality is looked up by age in completed months and nutritional need
by age in completed years; both take effect when the person's rates are next refreshed (at least monthly).

### 3.2 Mortality

Code: `demography.background_mortality`, `_siler_table`; `engine.World.mortality_rate`, `_on_death`.

**Background hazard (Siler).** `h(x) = a1·e^(−b1·x) + a2 + a3·e^(b3·x)` per year, x = age in years. The code
comment states that the defaults are close to the forager composite reported by Gurven & Kaplan (2007), with
the background share scaled down because starvation, epidemics, violence and childbirth are modelled
explicitly. Implementation: a table over ages 0..1499 months, evaluated at mid-month; the yearly hazard is
capped at 5.0; the daily hazard is the yearly hazard / 360; it is multiplied by `background_share_permille`
and floored at 1 micro per day; ages beyond 1,499 months use the last entry. The table is computed once per
parameter set in floating point and truncated to integers.

**Modifiers** (summed into one daily hazard; `mortality_rate`):

| Component | Condition | Hazard added (micro per day) |
| --- | --- | --- |
| background | always | Siler value B |
| hunger | reserve band "hungry" | B × (1500 − 1000) / 1000 |
| hunger | reserve band "starving" | B × (5000 − 1000) / 1000 |
| starvation | reserve empty | 120,000 (replaces the hunger term) |
| exposure | winter, and the person is exposed (below) | B × (1400 − 1000) / 1000; doubled during a harsh-winter shock |

The total is multiplied by 900/1000 if the person's settlement has a healer: a living resident who knows
herbal medicine and has healing skill ≥ 40. A person is **exposed** in winter if they have no household, or
are not among the first `capacity × number of completed dwellings` members (ordered by age, eldest first)
and the household holds less than one unit of cloth per member, or if the household's wood store is empty.

**Cause of death.** When the `mort` threshold is crossed, the cause is drawn in proportion to the hazard
components at that moment (`stream(seed, "cause", pid)`). The background component is reported as "old age"
(age ≥ 60), "infant illness" (age < 5) or "illness or accident". Deaths from childbirth, epidemic disease and
violence come from their own processes (§3.5, §3.6, §5.6).

### 3.3 Nutrition and the body reserve

Code: `demography.need`, `reserve_band`, `band_levels`; `engine.World.need_of`, `intake_of`,
`_set_reserve_rate`, `household_consumption`, `refresh_household`, `_settle_store`.

Daily need (milli-rations): 300 from birth, 500 from age 3, 800 from age 10, 1000 from age 16, 850 from age 60;
plus 150 during pregnancy and 200 while nursing. While the body reserve is below its maximum, a person also
eats a refill of 300 milli-rations per day (fixed in code) until the reserve is full.

The **body reserve** (cell `reserve`) holds up to 30,000 milli-rations (about a month of food); founders and
newborns start with 20,000. Its rate is intake minus need, clamped so that it never leaves [0, 30,000].

| Band | Reserve (defaults) | Effects |
| --- | --- | --- |
| 3 fed | ≥ 15,000 (50 %) | none |
| 2 hungry | < 15,000 | mortality and fecundity modifiers |
| 1 starving | < 4,500 (15 %) | stronger modifiers; labour halved; disease fatality doubled |
| 0 empty | ≤ 0 | acute starvation hazard; no conception; labour halved; disease fatality doubled |

**Household food modes.** A household is `stocked` if its food store is positive or its planned food
production covers consumption; members then eat need + refill. Otherwise it is `rationing`: each member eats
`(need + refill) × production / consumption`. When a food store crosses zero (a `store` crossing), it is set
to 0 and the deficit is charged to the members' reserves in proportion to need; `store.shortage` is emitted
and members whose policy lists `famine` among `reconsider_when` raise a famine situation (v3-cognition.md).

### 3.4 Labour capacity

Code: `demography.labor_capacity`, `engine.World.labor`.

Share of a full adult working day (permille), fixed in code: age < 6: 0; 6-11: 250; 12-15: 600; 16-59: 1000;
60-69: 700; ≥ 70: 350. Multipliers: sick (infectious) 0; starving or empty reserve × 0.5; the last 60 days of
pregnancy × 0.6; a mother with a living child under 720 days × `child_care_labor_permille` (500).

### 3.5 Fertility, pregnancy, birth and nursing

Code: `demography.fecundability`; `engine.World.conception_rate`, `_on_concept`, `_on_miscarry`, `_on_birth`,
`_maternal_risk`, `_on_fecund`, `_on_nursing`, `kill`.

**Conception.** Only a woman who is not pregnant, past her infecund date, and whose living partner lives in
the same household can conceive. Her daily hazard is `−ln(1 − f/1000) / 30 × 10⁶` micro, where f is the
monthly fecundability of her five-year age band (15-19: 100; 20-24: 200; 25-29: 200; 30-34: 170; 35-39: 120;
40-44: 50; 45-49: 10 permille; 0 below 15 and from 50). It is multiplied by 500/1000 when hungry and 80/1000
when starving, and is 0 with an empty reserve.

**Pregnancy.** At conception a miscarriage is decided (150 permille, `stream(seed, "pregnancy", pid, n)`). A
miscarriage happens 75 days after conception and is followed by 30 days of infecundity (fixed in code);
otherwise the birth is due 270 days after conception.

**Birth.** The child's sex is male with probability 512/1000. Each of the six traits is the parents' mean
plus a rounded normal deviate with standard deviation 8 points, clamped to 0..100. Lineage shares (founding
region of descent, permille) are the halves of the parents' shares. The child starts with skills 0, the basic
technologies, the mother's set of known tiles and an invented neutral name (`demography.make_name`). The
mother is infecund for 420 days and nursing for 720 days (fixed in code); she dies in childbirth with
probability 12 permille, × 600/1000 if her settlement has a healer (the factor is fixed in code).

If an infant under 720 days dies, the mother's nursing ends at once and her infecundity ends at most 60 days
later (`infant_death_infecund_days`).

### 3.6 Disease

Code: `engine.World.infection_rate`, `infect`, `_on_infect`, `_on_recover`, `_disease_changed`,
`_seed_epidemic`, `_on_year`, `_biology_month`.

An SIR process per settlement. A susceptible resident's infection hazard is
`transmission_micro_per_day × infectious / residents` (micro per day; frequency-dependent within the
settlement). It is recomputed for everyone in the settlement whenever someone there is infected, recovers,
dies or moves.

At infection the outcome is decided (`stream(seed, "disease", pid, n)`): case fatality 90 permille under age
10, 120 from age 60, 30 otherwise; doubled if the person is starving or has an empty reserve; × 650/1000 if
the settlement has a healer. The person is infectious for 10 days, cannot work, and then dies of "epidemic
disease" (if fatal) or recovers with immunity for 12 years, after which the monthly step makes them
susceptible again.

**Epidemics** come from outside. Each year after the first, one draw from an external stream
(`stream(seed, "epidemic", year)`, identical in every region) fires with probability 120 permille; if it
fires, 2 susceptible residents of every region are infected.

**Note.** The `DiseaseConfig` comment describes `epidemic_year_permille` as the yearly chance of a pathogen
reaching "a region"; the code makes one draw per year for all regions together.

### 3.7 Founders

Code: `engine.generate_founders`, `World.create`.

The founding roster depends only on the seed and the roster size and is cloned into every region; only the
region tag of the ids differs. Sexes alternate and are then permuted (equal numbers for an even roster). Age
is 16-35 years plus 0-359 days. Each of the six traits (openness, conscientiousness, extraversion,
agreeableness, neuroticism, learning aptitude) is the sum of four draws from 0..25. Each of the 12 skills is
drawn from 15..55. Names are invented syllables, unique within the roster.

All founders of a region live in one founding settlement at the founding site. Each founder starts in a
household of their own holding 30 units of food, 8 units of wood and 2 units of tools, knows the basic
technologies, and knows every tile within 6 hours (60 tenths) of the site, recorded in the household's tile
estimates (§6.6).

### 3.8 Kinship and families

Code: `state.Person`, `knowledge.ancestors`, `close_kin`, `kin_weight`.

Each person records mother, father, partner, past partners, children, generation (founders 0; a child is one
more than the larger of its parents' generations) and lineage shares. Dead persons are kept, so genealogy is
never discarded.

- `kin_weight` (0..3): 3 for parent, child or (half-)sibling; 2 for relations sharing an ancestor within two
  generations (grandparents, aunts and uncles, first cousins); 1 for a shared ancestor within three
  generations; 0 otherwise.
- `close_kin` (excluded as partners): parents, children, grandparents, siblings, half-siblings, aunts and
  uncles, first cousins.

Kinship weights sharing (§4.6), fostering (§3.9), role-model choice (v3-cognition.md §8), institution
joining (§5.5) and conversation partners (§6.3).

### 3.9 After a death: households, fostering and inheritance

Code: `engine.World.kill`, `_household_after_loss`, `_foster_household`, `dissolve_household`, `_heirs`,
`_inheritance_law`.

On a death: the partner becomes unpartnered and receives a memory; parents and children receive memories;
institution membership and roles are vacated; the person leaves the household.

- If no member of the household is left alive, the household is dissolved.
- If members are left but none is aged 14 or more, the **orphans are fostered**: each child (in id order)
  goes to the household of the same region, with at least one adult aged 16 or more, that maximises
  `100 × kin + 50 × [same settlement] − 3 × load`, where kin is the highest `kin_weight` between the child
  and an adult of that household and load is members per adult in tenths, counting children already placed
  in this round (so orphans are spread out). `household.fostered` is emitted for each child. When all
  children are placed, the household is dissolved with the foster households as heirs.

**Dissolution and inheritance.** The estate (every store) is divided equally among the heirs, the remainder
to the first heir; texts, unfinished projects and structures pass to the first heir. Without heirs, goods
are lost and projects abandoned. Default heirs (`_heirs`) are the households of the deceased members'
living children. The first institution in the settlement whose rules set an inheritance law changes this:
`eldest` keeps only each deceased member's eldest child; `community`, or no child household, gives the
estate to up to three other households of the settlement. A settlement whose last household leaves is
abandoned (`settlement.abandoned`).

A charter may also set `inheritance: none` (the local template always does): that institution sets no law,
so custom (`children`) applies until an institution of the settlement sets one. When several living
institutions set a law, the oldest (lowest id) applies.

### 3.10 Parameters

`DemographyConfig`:

| Parameter | Default | Unit / meaning |
| --- | --- | --- |
| `siler_a1_micro` | 422,000 | a1 = 0.422 per year |
| `siler_b1_milli` | 1131 | b1 = 1.131 per year of age |
| `siler_a2_micro` | 13,000 | a2 = 0.013 per year |
| `siler_a3_micro` | 47 | a3 = 0.000047 per year |
| `siler_b3_milli` | 86 | b3 = 0.086 per year of age |
| `background_share_permille` | 700 | share of the Siler hazard applied |
| `fecundability_permille` | 15: 100, 20: 200, 25: 200, 30: 170, 35: 120, 40: 50, 45: 10 | monthly conception probability by five-year band |
| `pregnancy_days` | 270 | days |
| `miscarriage_permille` | 150 | per pregnancy |
| `miscarriage_day` | 75 | days after conception |
| `postpartum_infecund_days` | 420 | days after a live birth |
| `infant_death_infecund_days` | 60 | days, if the infant dies |
| `maternal_death_permille` | 12 | per birth |
| `male_births_per_1000` | 512 | |
| `adult_age` | 16 | years (coming of age) |
| `union_max_age` | 55 | years (seeking a partner) |
| `union_max_age_gap` | 15 | years |
| `union_month_permille` | 90 | monthly chance that a seeking woman looks for a partner (§5.1) |
| `union_dissolution_year_permille` | 6 | per couple per year |
| `elder_age` | 60 | not used (ages 60 are fixed in code where they appear) |
| `trait_mutation_sd` | 8 | points (0..100 scale) |

`NutritionConfig`:

| Parameter | Default | Unit / meaning |
| --- | --- | --- |
| `need_by_age` | (0, 300), (3, 500), (10, 800), (16, 1000), (60, 850) | (from age in years, milli-rations per day) |
| `pregnancy_extra` | 150 | milli-rations per day |
| `lactation_extra` | 200 | milli-rations per day |
| `reserve_max` | 30,000 | milli-rations |
| `reserve_start` | 20,000 | milli-rations |
| `low_permille` | 500 | hungry below this share of `reserve_max` |
| `severe_permille` | 150 | starving below this share |

`HealthConfig`:

| Parameter | Default | Unit / meaning |
| --- | --- | --- |
| `hungry_mortality_permille` | 1500 | background hazard multiplier when hungry |
| `starving_mortality_permille` | 5000 | multiplier when starving |
| `empty_reserve_death_micro_per_day` | 120,000 | acute starvation hazard |
| `hungry_fecundity_permille` | 500 | fecundity multiplier when hungry |
| `starving_fecundity_permille` | 80 | multiplier when starving |
| `exposure_mortality_permille` | 1400 | background multiplier for winter exposure |
| `healer_mortality_permille` | 900 | total hazard multiplier with a healer |
| `child_care_labor_permille` | 500 | labour multiplier for mothers of infants |

`DiseaseConfig`:

| Parameter | Default | Unit / meaning |
| --- | --- | --- |
| `transmission_micro_per_day` | 260,000 | hazard per susceptible at 100 % infectious prevalence |
| `infectious_days` | 10 | days |
| `fatality_permille_child` | 90 | under age 10 |
| `fatality_permille_adult` | 30 | ages 10-59 |
| `fatality_permille_elder` | 120 | age 60 and over |
| `immunity_years` | 12 | years |
| `epidemic_year_permille` | 120 | yearly probability of an outside epidemic |
| `epidemic_seed_cases` | 2 | cases per region |
| `medicine_fatality_permille` | 650 | case-fatality multiplier with a healer |

Apart from the Siler defaults (Gurven & Kaplan 2007, as stated in the code), the biological values are
engineering choices.

---

## 4. SAMAAJ: the economy

Code: `economy.py`, `engine.py` (household dynamics, farming, projects, sharing and exchange),
`config.ProductionConfig`, `FarmingConfig`, `EconomyConfig`, `ResourceConfig`.

### 4.1 Goods and units

`ITEMS`: food, wood, stone, clay, ore, fiber, hides, tools, pottery, cloth, metal, livestock, held per
household in table `H` (milli-units; livestock in milli-heads). One unit of food is one adult-day ration.
Exchange uses fixed base values (`economy.BASE_VALUE`, units per unit): food 1, wood 1, stone 1, clay 1, ore 3,
fiber 1, hides 2, tools 8, pottery 4, cloth 6, metal 15, livestock 20.

### 4.2 Household stores, flows and conservation

Code: `engine.World.refresh_household`, `_register_plan`, `_set_io`, `_settle_store`; `state.WorldState.flow`;
`analysis.state_checks`.

A household's plan (§4.3) is turned into exact daily flows: production inflows per activity, input outflows
(seed, craft inputs), firewood (`fuel_wood_per_day`, plus `fuel_wood_winter_extra` per winter day) and food
eaten. The net of these is each store's rate. Inflows and outflows are kept as named rates (`Household.io`,
e.g. `food+forage`, `wood-fuel`) whose integrals live in table `G`; discrete changes (harvest settlement,
spoilage, construction materials, regrowth, losses) are entered in a ledger (`WorldState.ledger`). An input
that runs out stops the activities that need it; a non-food store at zero can only draw what flows in.

The conservation identities checked by the integrity gate are:

- goods: stores + institution treasuries = ledger in − ledger out + integrated inflows − integrated outflows;
- wild stocks: stock = initial + ledger − integrated extraction;
- extraction of each resource = the matching production flow.

### 4.3 The household planner

Code: `economy.plan_household`, `_needs`, `food_options`, `labor_slots`, `household_policy`;
`engine.World.replan`, `_realise_plan`.

The planner is the local-policy layer of MANAS (v3-cognition.md §2). It runs at the weekly step for every
household marked for re-planning. Households are marked after every monthly and seasonal step and by many
events (transfers, shortages, band changes, births, completions, tile exhaustion, illness), so most
households are re-planned weekly and all at least monthly.

It works on the **household policy**: the blend of the personal policies of the members aged 16 or more
(integer means of numeric fields; majority for enumerations and booleans, ties to the eldest), or the
eldest member's policy (or trait default) if no adult has one (`policy.blend`, `household_policy`).

Each member's labour capacity is split into quarter-day slots (`max(1, capacity // 250)` slots of equal
size). Slots are assigned in this order:

1. **Farming window.** In spring, if the household knows cultivation and its field is not fully sown:
   `max(1, slots × (3 + security // 3) // 10)` slots sow. In autumn, if sown land is still standing (anyone
   may reap): `slots × 3 // 4 + 1` slots harvest, and the harvest is counted as covering consumption.
2. **Herding.** If the household knows domestication and holds at least one animal:
   `min(free slots, max(1, ceil(4 × heads / herd_heads_per_worker)))` slots herd.
3. **Food until current consumption is covered.** Slots go to the best wild-food option (forage, hunt or
   fish on a known tile within 4 hours) by expected yield per worker-day computed from the household's
   **beliefs** about tile stocks (§6.6): `base × density × season × travel / (1 + 0.25 × other households
   working the tile)`. Each (activity, tile) takes at most `SLOTS[activity] × 4` quarter-day slots (forage 4
   workers, hunt 2, fish 3).
4. **Every remaining slot** goes to the highest-valued use. Values (plus a seeded integer noise of 0..4 from
   `stream(seed, "plan", hid, t)`) are:

| Use | Value | Condition |
| --- | --- | --- |
| rest | 6 × leisure | always |
| add to the food reserve | (5 + security) × 12 × min(1, gap / target) | target = `food_reserve_days` × consumption, + 30 days of consumption in summer, + 60 in autumn |
| woodcut | min(10, shortfall × 10 / target + 1) × (5 + security) | wood < 45,200 milli-wood (= (120 + 300) × 60 + 20,000) |
| build | 12 × (4 + max(family, security, community)) | a household construction project is open, or has just been started |
| gather a missing structure material (`GATHER_FOR`: wood → woodcut, stone → quarry, clay → dig clay, ore → mine) | 9 × (4 + security // 2 + craft // 2) | the next needed structure lacks the material and a known tile within 3 hours holds it (§4.7); only the first missing material is considered |
| craft tools | 8 × (3 + craft) | tools < 1 unit per worker, wood ≥ 1.5 and stone ≥ 1 unit |
| quarry for tools | 6 × (2 + craft) | tools short and stone < 1 unit |
| craft pottery, cloth or metal | 5 × (2 + craft) | technology known, inputs in store, a kiln in the settlement for pottery and metal, stock < 4 units × max(1, members // 2) |
| research | 7 × knowledge | a member has a researchable technology (§6.1) |
| gather a material for research (same activities) | 6 × (2 + knowledge) | a member has a researchable technology, and a worker of the household has a research topic that is unaffordable and lacks only gatherable materials (§6.1) |
| teach | 6 × (teaching_willingness + family // 2) | children aged 6-15 in the household, willingness > 0 |
| explore | 4 × exploration + 20 if fewer than 60 tiles are known + 35 if food is scarce | always |
| care | 15 × (3 + family) | a member is infectious |
| ritual | 5 × devotion | always |
| shared duty | 60 + 5 × community, or 6 × community if community ≥ 6 | the household owes labour to an institution with an open community project, or (second form) such a project exists |

When two rows value the same activity (e.g. quarrying for tools, for a structure and for research), the
larger value is used. Each time a slot is given to one of these uses, that use's value is multiplied by 0.7
(diminishing returns). A slot given to the food reserve adds a month of its expected production to the expected stock.

`_realise_plan` then turns each slot into exact flows from the **objective** world (§4.4) and credits 6
practice days to the activity's skill (§6.2). `rest`, `care` and `explore` produce nothing directly;
`teach`, `ritual` and `explore` act through the monthly processes (§5.4, §6.3).

### 4.4 Production

**Wild extraction** (`economy.flow_yield`). One worker slot of capacity c on a tile yields, in milli-units
per day averaged over the 6-day week,

`base × skill × tools × density × season × travel × c × (work_days_per_week / 6)`

(all factors in permille), where

- base: forage 2800 food + 200 fiber; hunt 3400 food + 150 hides; fish 3000 food (× 1.2 with a boat, fixed in
  code); woodcut 3000 wood; quarry 1500 stone; dig clay 1800 clay; mine 450 ore;
- skill factor `clamp(1000 + 8 × (skill − 50), 400, 1600)`;
- tools: × 1.3 if the household holds at least one unit of tools, a further + 0.25 if it also holds one unit
  of metal;
- density: §2.5; season: the multipliers of §2.6 (1000 for non-food resources);
- travel factor `(100 − 2 × cost) / 100` with cost in tenths of an hour from the settlement (10 working hours
  per day; zero at 5 hours one way); food options are considered up to 4 hours, material tiles up to 3 hours;
- with domestication known, hunting also captures 30 milli-heads of livestock per worker-day (scaled the same
  way).

The tile stock falls by the main product (food, wood, stone, clay or ore); by-products (fiber, hides,
livestock) do not deplete it. The code comment on `ProductionConfig` gives the rationale for the forager
returns: roughly 3,000-6,000 kcal per adult worker-day in ethnographic studies (Kaplan et al. 2000; Marlowe
2010), one ration = 2,000 kcal.

**Note.** The `ProductionConfig` comment says "+30 % for workers equipped with tools"; the code gives the
bonus to every worker of a household that holds at least one unit of tools.

**Herding** (`_realise_plan`). A herding slot tends `min(livestock / herding slots, 25 heads × c)` animals;
each tended animal yields 120 milli-food per day (× skill factor). Offtake does not reduce the herd. Herds
grow monthly by 30 permille if the household holds at least 2 animals, up to 25 heads per member with labour
capacity ≥ 500 (§4.5).

**Farming** (`engine.World.field_tile`, `_ensure_field`, `farm_need`, `_field_yield`, `_on_field`,
`_end_of_harvest`).

- A household farms one field on a known fertile, plains or highland tile within 2 hours, chosen by
  `10 × fertility − 20 × distance`. Its size is `max(1 ha, min(free area, 1 ha × household size))`; a tile
  holds at most 60 ha of fields.
- **Spring (sowing):** sowing rate per slot = 25 mha per worker-day × skill factor × c × 5/6, × 1.8 with the
  plough if the household also holds at least 2 animals. Seed of 150,000 milli-food per hectare sown is drawn
  from the food store (yield to seed about 6:1).
- **Autumn (harvest):** harvest rate per slot = (1 ha / 20 worker-days) × skill factor × c × 5/6. Food per
  hectare reaped = `yield_per_ha[terrain] × fertility / 1000` (fertile 900,000, plains 520,000, highland
  300,000 milli-food per ha at fertility 1000); × 1.35 with irrigation on the tile; otherwise × 0.45 during a
  drought shock; × 1.1 if a member knows the calendar (fixed in code).
- **Winter start:** sown land not harvested is lost (`field.harvested` reports sown, harvested and lost
  area). Fertility of every cropped tile falls by 40 per year (not below `min(base, 300)`); every other tile
  recovers 120 per year up to its base.

**Crafts** (`EconomyConfig.recipes`). Output per slot = `1000 / labour per unit × c × skill factor × workshop
× 5/6` milli-units per day (workshop × 1.3 if the household owns one).

| Output | Inputs per unit | Labour per unit | Requires |
| --- | --- | --- | --- |
| tools | 1.5 wood, 1 stone | 1.5 worker-days | — |
| pottery | 2 clay, 1 wood | 0.8 worker-days | pottery technology; a kiln in the settlement (planner) |
| cloth | 3 fiber | 2 worker-days | weaving |
| metal | 3 ore, 4 wood | 3 worker-days | metallurgy; a kiln in the settlement (planner) |

### 4.5 Storage, spoilage, wear, fuel and herds

Code: `engine.World._spoilage_and_wear`, `refresh_household`.

Monthly, as discrete deductions at the month start:

- **food spoilage**: 60 permille of the household's food per month; 35 if it holds at least one unit of
  pottery; 15 if it owns a granary; × 600/1000 in winter;
- **tool wear**: tools × 30 / 400 per month (a 400-day tool lifetime), whether or not the tools are used;
- **livestock births**: as in §4.4.

Firewood is a continuous outflow (120 milli-wood per household per day, + 300 per winter day). A household
without wood in winter is exposed (§3.2).

### 4.6 Sharing, loans and exchange within a settlement

Code: `engine.World._share_and_exchange`, `transfer`, `_market`; `economy.surplus_and_wants`.

Weekly, in every settlement with at least two households, using each household's blended policy:

1. **Sharing.** Households that are rationing or hold less than 5 days of food are served in order of fewest
   days. Each needs `20 days of consumption − food`. Donors are households whose food exceeds
   `(food_reserve_days + 10)` days of their own consumption; a donor gives `surplus × level / 10`, where level
   is `share_kin` if it is kin (kin_weight ≥ 2 between any two members) and `share_neighbors` otherwise.
   Donors are taken in order of kinship, then affinity. With `reciprocity` false the transfer is a **gift**
   (raising the recipients' affinity and trust towards the givers); with `reciprocity` true it is a **loan**
   recorded as credit.
2. **Repayment.** A debtor repays from food above `(food_reserve_days + 15)` days of consumption if its
   `honesty` ≥ 3.
3. **Barter.** Each household has surpluses and wants against fixed targets: food `food_reserve_days` ×
   consumption, wood 30 units, stone 10, tools 1 per worker, pottery 2, cloth 1 per member. A surplus is
   `have − 1.5 × target` when `have > 1.5 × target + 5 units`; a want is `target − have`. A household pays for
   a wanted good with the first (alphabetical) surplus good the other household wants, at base-value prices.
   Barter requires both households' `trust_default` ≥ 3, unless the settlement has an institution with the
   `market` provision, in which case trust is not required and any surplus good may be used to pay.

Trade between settlements is described in §5.7.

### 4.7 Construction and structures

Code: `engine.World.next_structure_goal`, `start_project`, `household_project`, `community_project`,
`_on_project`, `_structures_decay`; `society._operate`.

A household's next structure goal is the first of: a **dwelling** if its members exceed its dwelling
capacity (built or under construction); a **granary** if it knows storage, has none and has at least 3
members; a **kiln** if it knows pottery and the settlement has none; a **workshop** if its craft priority is
≥ 6, it has none and has at least 3 members; a **boat** if it knows boats, the settlement tile is on the coast
and it has none; **irrigation** if it knows irrigation and its field tile has none. A structure whose
technology is not known is skipped. If the materials are in store they are deducted and the project starts at
once; otherwise the planner values gathering the first missing material.

A project needs `labor_days × 1000` milli worker-days. Each `build` slot adds `c × skill factor × 5/6`
(masonry if the structure needs more stone than wood, else woodwork); a `duty` slot adds `c × 5/6` to the
settlement's community project. On completion a structure is created with a lifetime; it decays at the
first monthly step after its lifetime (`structure.decayed`). Builders' household members gain 2 reputation.

| Structure | Wood | Stone | Clay | Labour (days) | Capacity | Lifetime (years) | Requires | Operational effect in the code |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| dwelling | 18 | — | — | 24 | 7 | 25 | — | winter shelter for up to 7 members |
| granary | 20 | 15 | — | 40 | — | 30 | storage | food spoilage 15 permille/month for the owning household; institution treasuries in a settlement with a granary spoil at that rate |
| well | — | 25 | — | 35 | — | 30 | masonry | none found |
| workshop | 15 | 10 | — | 30 | — | 30 | — | craft output × 1.3 |
| kiln | — | 10 | 20 | 20 | — | 30 | pottery | needed in the settlement before the planner crafts pottery or metal |
| meeting_hall | 40 | 20 | — | 80 | 60 | 30 | — | none found (capacity unused) |
| school | 30 | 10 | — | 60 | 30 | 30 | — | teaching skill gain doubled in the settlement (capacity unused) |
| irrigation | — | 10 | — | 120 | — | 30 | irrigation | yield × 1.35 on the tile and no drought loss |
| wall | — | 80 | — | 200 | — | 30 | masonry | defenders count double in raids |
| boat | 30 | — | — | 40 | — | 30 | boats | fishing × 1.2; sea voyages after the contact year (§5.4) |
| library | 20 | 30 | — | 90 | — | 30 | writing | none found |

(Materials in units.) Households build dwellings, granaries, kilns, workshops, boats and irrigation;
institutions build meeting halls, wells, walls, schools, libraries and granaries (§5.5). A structure built by
an institution is owned by it, so an institution's granary does not lower its members' household spoilage.

**Note.** The descriptions of the well ("a settlement may stand away from rivers and lakes"), the meeting
hall ("institutions meeting there lose less to dispute") and the library ("technologies and texts are not
lost") have no implementation; new settlement sites still require water access.

### 4.8 Tools

Tools are crafted (§4.4), wear out (§4.5) and raise extraction yields (§4.4). A household is short of tools
when it holds less than one unit per worker; this drives tool crafting and quarrying in the planner and
tool wants in barter.

### 4.9 Parameters

`ProductionConfig` (milli-units per worker-day at skill 50, full tile stock, basic tools, no travel):

| Parameter | Default | Unit / meaning |
| --- | --- | --- |
| `forage_food` | 2800 | milli-food |
| `forage_fiber` | 200 | milli-fiber |
| `hunt_food` | 3400 | milli-food |
| `hunt_hides` | 150 | milli-hides |
| `fish_food` | 3000 | milli-food |
| `woodcut_wood` | 3000 | milli-wood |
| `quarry_stone` | 1500 | milli-stone |
| `dig_clay` | 1800 | milli-clay |
| `mine_ore` | 450 | milli-ore |
| `herd_food_per_head` | 120 | milli-food per tended animal per day |
| `herd_heads_per_worker` | 25 | animals per full worker-day |
| `skill_slope_permille` | 8 | output change per skill point from 50 |
| `tools_bonus_permille` | 300 | |
| `metal_tools_bonus_permille` | 250 | |
| `travel_hours_per_day` | 10 | working daylight hours |
| `work_days_per_week` | 5 | of 6 |
| `tool_wear_per_worker_day` | 4 | not used (wear is by lifetime, §4.5) |

`FarmingConfig`:

| Parameter | Default | Unit / meaning |
| --- | --- | --- |
| `sow_mha_per_worker_day` | 25 | milli-ha cleared, tilled, sown and tended per worker-day |
| `plough_sow_bonus_permille` | 800 | |
| `harvest_worker_days_per_ha` | 20 | worker-days |
| `yield_per_ha` | fertile 900,000; plains 520,000; highland 300,000 | milli-food per ha at fertility 1000 |
| `irrigation_yield_permille` | 350 | yield increase |
| `drought_yield_permille` | 450 | yield kept in a drought season |
| `fertility_loss_per_crop_permille` | 40 | fertility points per cropped year |
| `fertility_recovery_per_fallow_year_permille` | 120 | fertility points per fallow year |
| `fertility_floor` | 300 | |
| `max_field_ha_per_tile` | 60 | ha |
| `seed_food_per_ha` | 150,000 | milli-food per ha sown |

`EconomyConfig`:

| Parameter | Default | Unit / meaning |
| --- | --- | --- |
| `spoilage_month_permille` | 60 | per month |
| `spoilage_pottery_permille` | 35 | per month |
| `spoilage_granary_permille` | 15 | per month |
| `spoilage_cold_permille` | 600 | winter multiplier |
| `fuel_wood_per_day` | 120 | milli-wood per household per day |
| `fuel_wood_winter_extra` | 300 | milli-wood per household per winter day |
| `reserve_alert_days` | 10 | not used |
| `structures` | table in §4.7 | |
| `recipes`, `recipe_requires` | table in §4.4 | |
| `tool_lifetime_days` | 400 | days |
| `livestock_growth_month_permille` | 30 | per month |
| `livestock_capture_per_hunt_day_milli` | 30 | milli-heads per hunt worker-day |

Apart from the forager returns (sources named above), these values are engineering choices.

---

## 5. SAMAAJ: society

Code: `society.py`, `config.DemographyConfig` (unions), `config.ConflictConfig`.

Randomness is one stream per (process, entity, day), keyed by ids that carry the region tag, and people,
households and settlements are visited in sorted id order (§7).

### 5.1 Unions

Code: `society.unions_month`, `form_union`, `dissolve_union`.

Monthly, per region of residence:

- **Dissolution.** Each couple (checked from the woman's side) separates with probability 6/12,000 per month
  (6 permille per year). The younger partner leaves, founding a household in the same settlement with a share
  `1 / max(2, members)` of the stores; children stay.
- **Formation.** Seekers are unpartnered persons aged 16 to under 55 whose policy has `seek_partner` true
  (persons without a policy count as seeking). Each seeking woman, with probability 90 permille, looks for a
  partner among seeking men who live in her settlement or in a settlement her settlement knows within 15
  hours (`CONTACT_DISTANCE // 2`), are within 15 years of her age and are not close kin. The man with the
  highest `affinity(woman→man) + affinity(man→woman) + 200 × [same settlement] + U(0, 400)` is chosen.

**Note.** `union_month_permille` is described as the monthly chance that "an unpartnered adult" finds a
partner; the code draws it for women only, and men are matched passively.

**Where the couple lives** (`form_union`): if both head their own households, they live in the one with more
food per member, and the mover's household transfers all its stores (and its under-age children); if one is a
sole adult, the other moves in with a dowry of `1 / max(2, n)` of their household's stores; otherwise they
found a new household in the settlement of the better-provisioned partner, each bringing
`1 / max(3, n + 1)`.

### 5.2 Household fission

Code: `society.households_month`.

A household with at least 10 living members and at least two resident couples splits monthly: the youngest
couple and their under-age children found a new household in the same settlement, taking the share
(movers / members) of every store, and a copy of the household's tile estimates.

### 5.3 Migration

Code: `society.migration_month`, `_site_score`, `_work_return`, `move_household`.

Each household counts **rationing months** (+1 in a month in which it is rationing or holds less than 5 days of
food, otherwise −1, not below 0). A household is **pressed** at 2 or more rationing months; it is in a
**crowded** settlement at 35 or more residents and at least 4 households. A pressed household considers
moving with probability `150 + 50 × risk_tolerance` permille per month; a crowded one with
`10 × risk_tolerance + 6 × exploration`.

Candidate sites are known tiles with water access, passable, and at least 2.5 hours from the current
settlement. A site's score is the household's believed wild food (forage + game + fish estimates) within 1.5
hours, divided by the number of people living within 1.5 hours (including the household). The household moves
only if the best site scores more than 1.2 × the current site; a pressed household that is not crowded also
requires the best site's expected food per worker-day (over its best options, one per worker) to exceed 1.1 ×
the current value ("the shortage is of hands, not of land").

A moving household joins a living settlement of the same region within 1.5 hours of the target, or founds a
new settlement there (which knows the old settlement and everything it knew). It abandons its construction
projects, leaves its structures behind, gives up its fields and re-plans. After the contact year a household
may move into a link or into another region.

### 5.4 Exploration and contact

Code: `society.exploration_month`, `_sea_landing`, `make_contact`, `_leader_or_elder`.

Monthly, for every household:

- **Everyday movement**: the 8 stalest tile estimates within 1.5 hours are refreshed from the objective
  stocks.
- **Exploration**, if the plan has explore slots with total capacity e (permille worker-days per day): the
  `max(1, 12 × e / 1000)` nearest unknown reachable tiles within 40 hours are discovered, and as many of the
  stalest known tiles within 40 hours are re-observed.
- **Sea voyage**, after the contact year, for a household owning a boat: with probability `250 × e / 1000`
  permille, a landing on a random coast tile of a random other region reveals up to 12 unknown tiles within 6
  hours of the landing.

Discovered tiles are added to the household's estimates and to its members' known-tile sets. If a
discovered tile or one of its neighbours holds a living settlement not yet known, the two settlements learn of
each other (`make_contact`). Within a region this is only recorded (`exploration` event). Between regions,
every such meeting of two settlements gives the residents of both settlements memories, and the leader (or
else the most reputable, then eldest adult) of each side raises a `contact` situation (v3-cognition.md); the
first meeting between two regions is also recorded in `state.contacts` and emitted as `contact.first`.

### 5.5 Institutions

Code: `society.institutions_month`, `template_proposal`, `found_institution`, `validate_institution`,
`_choose_leader`, `_operate`, `_sanction`.

**Founding.** In a settlement with at least 3 households and fewer than 3 institutions, each month the first
adult (in id order) who belongs to no institution and whose `institution_building` is ≥ 6 raises, with
probability `8 × (institution_building − 5)` permille, an `institution` situation carrying a template
proposal derived from their own policy. External deliberation may replace the proposal; otherwise the
template is used (v3-cognition.md). A proposal is a bounded charter:

| Field | Values |
| --- | --- |
| provisions | non-empty subset of relief, projects, school, market, defense, observance, dispute |
| contribution_permille | 0..300 (share of food surplus given) |
| labor_days_per_month | 0..6 |
| leadership | election, seniority, merit, hereditary, rotation, council |
| sanction | none, warning, expel |
| inheritance | children, eldest, community, none |
| build | up to 2 of meeting_hall, well, wall, school, library, granary |

The **template** takes the provisions mapped from the founder's two highest priorities (community, security,
family → relief; knowledge → school; devotion, leisure → observance; status → dispute; craft → market;
exploration → projects), adds `dispute` for a negotiating or mediating conflict style, contributes
`min(300, 20 × share_neighbors)`, asks 2 labour days if community ≥ 7 else 1, maps `authority_preference` to
leadership (egalitarian → rotation, consensus → council, merit and strong_leader → merit, seniority,
hereditary), sets the sanction to expel (reciprocity and honesty ≥ 7), warning (reciprocity) or none, and the
inheritance to `none`; it builds the building of its first provision.

**Vote.** The head (eldest adult) of each household of the settlement votes. The founder votes yes; another
head votes yes if `institution_building + affinity to the founder / 200 + 2 × [authority preference matches
the leadership rule] − (contribution / 100 if not reciprocity)` ≥ 5. The institution is founded if the yes
votes reach `max(2, ceil(heads / 3))`; the yes voters become members. A charter with `observance` records
the founder's two strongest beliefs as its creed.

**Operation** (monthly): members who died or moved away are removed; each adult non-member joins with
probability 150 permille if `institution_building + kin + 2 × [a household member is a member]` ≥ 6; an
institution with fewer than 2 members dissolves. Leaders are chosen by rule: council (none); seniority
(eldest); merit (highest reputation + 5 × leadership skill); hereditary (eldest adult child of the current
leader, else merit); rotation (next member by id, yearly); election (each member votes for the member with
the highest affinity + reputation + U(0, 100); 5-year terms).

| Provision | Effect |
| --- | --- |
| relief | members' households give `contribution_permille` of their food surplus over `food_reserve_days` to a treasury; a household with `honesty` ≤ 3 shirks unless a draw 0..9 is below honesty + 4, and is sanctioned (warning: −10 reputation; expel: also removed); households rationing or below 5 days of food receive up to 20 days of consumption; the treasury spoils monthly |
| projects (or a build list) | if no community project is open: the first listed building not yet present whose technology members know; materials are levied from member households' stores above 10 units each; if they suffice the project starts, owned by the institution |
| school | teachers in the settlement may teach children of households with an institution member (§6.3) |
| market | barter in the settlement needs no trust threshold and any surplus can pay (§4.6) |
| defense | members count 1.5 in raid strength (§5.6) |
| observance | creed beliefs held by members gain 20 confidence per month; members without them adopt each with probability 50 permille per month at 500 |
| dispute | grievances in the settlement are resolved by the institution with restitution (§5.6) |

`labor_days_per_month` acts only through its sign: households owing any labour to an institution with an open
community project value shared duty at `60 + 5 × community` (§4.3).

### 5.6 Conflict

Code: `society.conflict_month`, `_resolve_disputes`, `_raids`, `_strength`; `config.ConflictConfig`.

Monthly, per settlement. Grievances (between households or settlements) decay by 250 permille at the first
month of each year.

- **Theft.** A household that is rationing or holds less than 3 days of food, whose blended `honesty` ≤ 3 and
  `risk_tolerance` ≥ 5, steals with probability 150 permille from the household holding most food among
  those with more than 40 days of it: `min(victim food / 10, 15 days of consumption)`. With probability 500
  permille the theft is noticed: grievance +300 with the victim recorded as the wronged party,
  `conflict.dispute`, and affinity −200 and trust −300 between the households' members.
- **Grievance records** (`_add_grievance`). A grievance is one symmetric amount per pair, stored under the two
  ids in sorted order in `stats["grievance"]`. When a theft or a raid adds to it, `stats["grievance_meta"]`
  records the wronged party (`victim`) and the kind (`theft` or `raid`). A fight adds to the amount and keeps
  the pair's earlier record. The record is deleted when the grievance reaches 0, decays away or is resolved.
- **Disputes.** A grievance ≥ 300 between two households of the settlement is handled by the **wronged**
  household (from the record; without a record, the first id in sorted order), with its blended conflict
  style (Laya may choose it for the wronged household's head, v3-cognition.md §9): a council (an institution
  with the `dispute` provision) resolves it; negotiate or mediate resolve it with probability 500 permille;
  avoid resolves it by avoidance and sets the wronged household's rationing months to at least 6 (pushing it
  towards migration); assert or retaliate lead, with probability 300 permille, to a fight in which each adult
  of both households dies with probability 15 permille and the grievance grows by 200. A resolution other
  than avoidance transfers restitution of `min(other party's food / 5, 30 × grievance)` from the other party
  to the wronged household.
- **Raids.** If at least half of a settlement's households have 2 or more rationing months, and at least half
  are "hawks" (conflict style assert or retaliate and `share_strangers` ≤ 3), the settlement raids with
  probability 100 permille the known settlement with most food within 30 hours. Strength sums adults aged
  16-59 who are not sick: 1000 each, × 1.4 if the household holds a unit of metal, × 1.5 for members of a
  defense institution; defenders × 2 behind a wall. The raid succeeds with probability att / (att + def).
  Each adult on either side dies with probability `min(400, 60 × opposing strength / own strength)` permille.
  A successful raid takes 30 % of each target household's food; the target households, in sorted id order,
  give their share to the hungry attacking households in turn (the i-th target household to hungry household
  i mod their number). The settlements' grievance grows by 800 with the target recorded as the wronged
  party, and the first adult resident of the target whose policy lists `conflict` raises a conflict
  situation.

### 5.7 Trade between settlements

Code: `society.trade_month`, `_trade_pair`.

Monthly, each pair of living settlements that know each other and lie within 30 hours trades: households
exchange wanted goods for surpluses (§4.6) at base-value prices with a distance mark-up of
`(1000 + distance) / 1000`. Both households need `trust_default` ≥ 3, or ≥ 4 between regions; between regions
only goods the other side wants can pay. At most 6 trades per pair per month. Each trade raises the affinity
and trust of the two household heads; with probability 300 permille they converse (belief transmission,
§6.3); between regions, with probability 80 permille, each head learns a technology of the other whose
prerequisites they know.

### 5.8 Parameters

`ConflictConfig`:

| Parameter | Default | Unit / meaning |
| --- | --- | --- |
| `raid_casualty_permille` | 60 | casualty scale at equal strength |
| `battle_casualty_permille` | 120 | not used |
| `defender_wall_multiplier_permille` | 2000 | defender strength multiplier behind a wall |
| `metal_strength_permille` | 1400 | strength multiplier with metal |
| `grievance_decay_year_permille` | 250 | per year |

The social rules' other thresholds are constants in `society.py` (§8). All are engineering choices.

---

## 6. SMRITI and MAYA: knowledge, beliefs, memory and perception

Code: `knowledge.py`, `society.transmission_month`, `engine.World._skills_month`, `_ensure_research`,
`config.KnowledgeConfig`.

### 6.1 Technology graph and research

A technology is usable only by people who know it; knowledge is held by persons. The graph constrains what is
possible; it does not order history.

| Technology | Prerequisites | Mean effort (worker-days) | Materials consumed | Operational effect |
| --- | --- | --- | --- | --- |
| foraging, hunting, fishing, fire, stone tools, shelter building | — (basic, known by all) | — | — | prerequisites only |
| cultivation | foraging | 140 | 20 food | sowing (§4.4) |
| domestication | hunting | 160 | 30 food | herding; livestock capture by hunting |
| pottery | fire | 90 | 10 clay, 10 wood | kiln goal; pottery craft; pottery in store slows spoilage |
| weaving | foraging | 90 | 10 fiber | cloth craft (cloth shelters in winter) |
| storage | pottery | 80 | 10 wood | granary |
| herbal medicine | foraging | 160 | 5 food | healer (with healing ≥ 40): mortality, childbirth and disease fatality reduced |
| masonry | stone tools | 110 | 20 stone | well, wall |
| irrigation | cultivation, masonry | 220 | 20 stone | irrigation structure |
| plough | cultivation, domestication | 170 | 15 wood | sowing × 1.8 with 2 animals |
| boats | fishing | 130 | 30 wood | boat structure |
| metallurgy | pottery, masonry | 260 | 15 ore, 20 wood | metal craft |
| numeracy | — | 130 | — | prerequisite of writing and the calendar |
| writing | numeracy | 260 | 5 clay | literacy and texts (§6.3) |
| calendar | numeracy | 160 | — | harvest × 1.1 |
| wheel | domestication, stone tools | 160 | 15 wood | none found |

(Materials in units.)

**Research.** A person can research a technology whose prerequisites they know. The topic is the one already
under way; else the first affordable technology among the household's learning objectives, then the person's
own; else a random affordable one (`economy._research_topic`). The materials are consumed when the project
starts. Required effort = `effort_days × U(0.6, 1.6) × research_effort_scale / 1000` worker-days
(`stream(seed, "research", pid, tech, t)`). A research slot contributes `c × (500 + 10 × aptitude)/1000 ×
skill factor(scholarship) × 5/6` per day. On completion the researcher learns the technology, gains 50
reputation and a memory, and `discovery` is emitted (no situation is raised). Switching topic abandons the
old project and its materials.

**Gathering materials for research** (`economy._research_material_goal`). The candidate topics are the
technologies that the household's workers (members with labour capacity above 0, so no child under 6 and no
one who is ill) could research, that the household cannot yet afford, and whose missing materials are all
gatherable (wood, stone, clay or ore; food and fiber are not). Affordable topics do not prevent gathering for
another one. The target is the first candidate among the household's learning objectives; otherwise the
candidate with the least missing in total (milli-units summed over its missing materials; ties by id). The
planner values gathering the target's missing materials, in alphabetical order the first for which a known
tile within 3 hours holds stock, at `6 × (2 + knowledge)` (§4.3). Besides transfers between households,
this sub-goal and structure goals are the only ways clay and ore enter household stores.

**Diffusion.** Monthly, per settlement: a resident aged 10 or more learns a technology in daily use in the
settlement (prerequisites known) with probability 120 permille if a member of their own household knows it,
20 otherwise; a teacher teaches each learner one teachable technology with probability 250 permille; trade
between regions transfers technologies (§5.7). A technology is lost when its last knower dies.

### 6.2 Skills

Twelve skills (0..100): foraging, hunting, fishing, farming, herding, woodwork, masonry, crafting, healing,
teaching, scholarship, leadership. Each slot assigned in a plan credits 6 practice days to the activity's
skill (`economy.ACTIVITY_SKILL`; exploring credits foraging, ritual credits leadership, care credits
healing). Monthly, each skill rises by `practice days × 3 / 100` (integer), up to 100, and practice is reset.
Teaching adds 4 per month (8 with a school building) in the teacher's best skill, up to the teacher's level;
each teaching month adds 1 to the teacher's teaching skill.

Because practice is credited per assigned slot at each re-planning (6 days for a quarter-day slot as for a
full day), skill growth depends on how often a household is re-planned, not only on time worked.

### 6.3 Beliefs

**Records.** A belief is a statement (≤ 300 characters) with an id, origin (education, reflection, written,
...), author, creation day, source passages (opaque ids) and an optional parent belief it revises. A person's
holding of a belief has a confidence 0..1000, the day and route of acquisition, a stance and the day last
reinforced. A person holds at most 12 beliefs (`BELIEF_CAP`); beyond that the weakest is dropped
(`belief.dropped`, "displaced").

**Formation.** Founders form beliefs in their education; anyone may form or revise beliefs in deliberation
(v3-cognition.md). Without external deliberation, each studied passage's first line becomes a belief held at
`400 + 4 × openness`.

**Transmission** (monthly, per settlement; adoption never depends on which tradition a statement comes from):

| Route | Rule |
| --- | --- |
| parents | each child aged 5-15 with a living parent adopts, with probability 40 permille, one of a random parent's non-rejected beliefs (weighted by confidence) at 70 % of the parent's confidence |
| teachers | each learner of a teacher adopts one of the teacher's beliefs with probability `60 × teaching_willingness / 5` permille, at 70 % |
| conversation | `max(1, 30 × talkers / 100)` conversations per month among residents aged 10 or more; the partner is drawn with weight `1 + 3 × kin + 3 × [same household] + affinity / 100`; the speaker offers one of their three strongest non-rejected beliefs (weighted by confidence); if the listener holds it, both gain 40 confidence; otherwise the listener adopts it, at 60 % of the speaker's confidence, with probability `400 × confidence/1000 × trust/1000 × (500 + 10 × openness)/1000` permille, where trust is the listener's trust in the speaker (default `300 + 40 × trust_default`) |
| institutions | creed adoption and reinforcement (§5.5) |
| texts | a literate adult (knows writing) with knowledge priority ≥ 5 writes their strongest belief (confidence ≥ 600) with probability 30 permille per month into a text held by the household; a literate person adopts a household text's belief at 600 with probability 60 permille per month |
| ritual | a person whose plan includes ritual gains 40 confidence in their three strongest beliefs |

**Decay.** A belief not reinforced within the last month loses 4 confidence per month and is dropped below 120
(`belief.dropped`, "faded").

### 6.4 Memories

Each person keeps at most 40 memories (`knowledge.remember`): the 10 most recent and the most important of
the rest (importance 1..10, ties to the more recent). Memories are written by events (births, deaths,
unions, discoveries, migration, contact, raids, institutions, deliberation reflections). They feed only the
person's later prompts (v3-cognition.md §6).

### 6.5 Relationships

Each person keeps at most 40 relationships `[affinity −1000..1000, trust 0..1000, last day]`; a new
relationship starts at affinity 0, trust 500; beyond 40, the one with the smallest |affinity| (then oldest) is
dropped. Relationships change through interactions: births (+400/+300 between parents and child), unions
(+300/+200), separations (−300/−100), gifts (+60/+40 for the receiver), exchanges (+20/+15), trade between
heads (+40/+30), conversations (+10/+5), teaching (+30/+30), institutional relief (+30/+30 towards the
founder), noticed theft (−200/−300).

### 6.6 Objective state and what individuals know

The engine keeps the objective world (tile stocks in `T`, stores, fertility, other people's states) apart from
what individuals and households know:

- **Tile estimates** (`Household.tile_est`): for every tile the household knows, the day it was observed and
  the forage, game, fish and wood stocks seen then. The planner's food options and the migration site score
  read these estimates; the yields that follow come from the objective stocks (`flow_yield`). Working a tile,
  exhaustion of a tile, everyday movement and exploration refresh estimates.
- **Known tiles**: a household considers only tiles in its estimates. Within those, the choice of material
  tiles (stone, clay, wood) and of the field tile reads the objective stock and fertility.
- **Technologies** are per person; a household can use what any living member knows.
- **Beliefs, memories and relationships** are per person (§6.3-6.5).
- Each person also has a set of known tiles (`Person.known`); it is recorded state and is not read by any rule.

Prompts are built from the person's own records (v3-cognition.md §6).

### 6.7 Parameters

`KnowledgeConfig`:

| Parameter | Default | Unit / meaning |
| --- | --- | --- |
| `parent_belief_month_permille` | 40 | per child per month |
| `teacher_belief_month_permille` | 60 | per learner per month, at willingness 5 |
| `peer_belief_month_permille` | 8 | not used |
| `conversation_pairs_per_100` | 30 | conversations per month per 100 residents aged ≥ 10 |
| `belief_decay_month` | 4 | confidence per month without reinforcement |
| `belief_reinforce` | 40 | confidence per reinforcement |
| `belief_drop_below` | 120 | confidence |
| `skill_gain_per_100_practice_days` | 3 | skill points |
| `teaching_skill_gain_per_month` | 4 | skill points |
| `tech_observe_month_permille` | 120 | per technology per month (household); one sixth from neighbours |
| `research_effort_scale` | 1500 | permille multiplier on mean effort |
| `memory_cap` | 40 | not used (`remember` uses its own default of 40) |

All are engineering choices.

---

## 7. Neutrality

Code: `config.py`, `engine.py`, `society.py`, `runner.heritage_for`, `core/rng.py`; tests
`test_regions_are_isolated_before_contact`, `test_matched_starts`.

- **One parameter set.** A single `WorldParams` instance is shared by every region; its hash is in the
  manifest. No parameter, coefficient or rule depends on a treatment.
- **Matched starts.** Every region is the same atlas template with the same founding site; the founding
  roster is identical in every region except for the region tag in ids.
- **No treatment input except the curriculum.** The engine reads `cfg.treatments` only for its length (the
  number of regions). The only treatment-dependent input is the pool of curriculum passages each founder
  studies (`runner.heritage_for`); passages are identified by opaque ids. Treatment labels are attached to
  regions only in the manifest and in the analysis.
- **Stateless random streams.** Every draw comes from `stream(seed, namespace..., t)`, a fresh generator
  derived from the seed and the namespace (`core/rng.py`). Namespaces use the process name and stable,
  region-local ids (`r3-p0042`, `r3-h007`, settlement and institution ids) and the day, so one region's
  history never changes another region's random numbers, and no RNG state needs to be saved. Ids are numbered
  per region. Environmental shocks (`stream(seed, "shock", year, season)`) and epidemics (`stream(seed,
  "epidemic", year)`) are external streams: the same years and seasons in every region.
- **Sorted iteration.** People, households, settlements, projects and institutions are visited in sorted id
  order wherever order can affect events.
- **Isolation before contact.** Until the contact year no path leaves a region, settlements know only
  settlements of their own region, fostering and inheritance stay within a region, and sea voyages are
  impossible. The integrity gate checks that before the contact year no one lives outside their region,
  holds a belief from another region, or knows a settlement of another region.
- **Equal cognition.** Cognitive envelopes and Laya caps are equal per region (v3-cognition.md §5, §9).

Caveats are listed in §9.

---

## 8. Constants fixed in code

These values are not in `WorldParams` and so are not covered by `world_params_hash` (they are covered by the
manifest's code fingerprint). All are engineering choices.

| Where | Constant |
| --- | --- |
| `engine._on_season` | drought shock: 120 permille in each of spring, summer and autumn; harsh winter: 200 permille each winter; each lasts one season and applies to all regions |
| `engine.intake_of`, `household_consumption` | refill of 300 milli-rations per day while the reserve is below maximum |
| `engine._on_birth`, `kill` | nursing 720 days; infant age limit 720 days |
| `engine._on_miscarry` | 30 days of infecundity after a miscarriage |
| `engine._maternal_risk` | childbirth risk × 600/1000 with a healer |
| `engine._healer` | a healer knows herbal medicine and has healing ≥ 40 |
| `engine.labor` | late pregnancy = the last 60 days |
| `engine._field_yield` | calendar × 1.1 |
| `engine._realise_plan` | plough needs ≥ 2 animals; research labour × (500 + 10 × aptitude)/1000; 6 practice days per slot |
| `engine._ensure_research` | effort multiplier 600..1600 permille |
| `engine.field_tile`, `best_tile`, `create` | field within 20, material tiles within 30, founding knowledge within 60 tenths of an hour |
| `engine.create` | founder household stores: 30 food, 8 wood, 2 tools (units) |
| `engine._household_after_loss`, `_foster_household` | orphans: no member aged ≥ 14; foster households need an adult aged ≥ 16 |
| `demography.labor_capacity` | capacity by age 0/250/600/1000/700/350; starving × 0.5; late pregnancy × 0.6 |
| `atlas` | movement costs, river ford +3, diagonal × 1.4, base fertility table, link template (hills, forest, ore 300 permille) |
| `economy` | `SLOTS`, `BASE_VALUE`, food options within 4 h (`MAX_RADIUS`), crowding 250 permille per other household, boat fishing × 1.2, wood target 45,200, barter targets |
| `society` | `BELIEF_CAP` 12; `CONTACT_DISTANCE` 30 h (unions within half of it); migration radii 1.5 h and 2.5 h, thresholds 1.2 and 1.1; crowded at 35 residents and 4 households; fission at 10 members; theft 150, detection 500, fight 300, fight death 15, raid 100 permille; raid loot 30 %; casualty cap 400 permille; defense × 1.5; teaching: 15 learners, technology 250 permille; writing 30 and reading 60 permille |
| `knowledge` | 40 memories; 40 relationships |

---

## 9. Limitations and simplifications

- **Calendar.** 360-day years and four equal seasons (§1.1).
- **Biology.** Hazards are piecewise constant between discontinuities; age effects change monthly. One Siler
  background hazard is scaled down by a fixed share. Nutrition is a single body reserve with four bands; no
  micronutrients, injuries other than violence, or chronic disease. Disease is a single SIR pathogen per
  epidemic, mixing homogeneously within a settlement, with outcome decided at infection. Pregnancy outcomes
  and sex ratios are fixed probabilities.
- **Float in derived tables.** The Siler table and the exponential thresholds are computed with
  floating-point `math` functions and truncated to integers; children's trait noise uses a normal deviate.
  Results are deterministic for a given platform and NumPy version; a different floating-point library could
  in principle change an integer by one.
- **Economy.** Fixed base values set exchange ratios; there are no prices formed by supply and demand. Tile
  stocks regrow monthly as discrete jumps. Hides have no use. The planner uses weekly quarter-day slots and
  linear value scores; its weights are researcher-authored. Structures are owned by single households or
  institutions; there is no land tenure beyond field claims.
- **Inert parts.** The well, meeting hall, library and wheel have no operational effect. Several
  configuration parameters are not used (§10).
- **Perception.** Households hold beliefs about wild food and wood stocks only; material stocks and soil
  fertility of known tiles are read objectively.
- **Social rules.** Union formation is initiated by women only; marriage markets reach 15 hours; household
  fission, migration, theft, raids and institutional rules are deterministic thresholds over policies with
  fixed probabilities. Institutions have a bounded vocabulary of provisions, leadership rules and sanctions.
- **Position effects after contact.** Before contact, regions cannot interact and processing order is
  irrelevant. After contact, entities are visited in sorted id order, and ids begin with the region tag, so
  within one monthly step a lower-numbered region acts first where regions compete (shared tiles, trade
  pairs, raids). Treatments are assigned to regions by a hash (protocol §2), so this is a position effect;
  in a single run it is confounded with treatment.
- **Single history.** Each treatment is one run of one world; within-region randomness (demography,
  behaviour) differs between regions even under identical curricula. The protocol's null model
  (`v3-null-local`) estimates its size.

---

## 10. Notes: code and comment discrepancies

Collected from the sections above; each describes what the code does.

1. `ResourceConfig` docstring: regrowth is a share of the gap to capacity, not logistic (§2.5).
2. `ResourceConfig.stone_cap["mountain"]` is never applied (§2.5).
3. `ProductionConfig` comment: the tools bonus applies to every worker of a household holding one unit of
   tools (§4.4).
4. `DemographyConfig.union_month_permille` applies to women only (§5.1).
5. `DiseaseConfig.epidemic_year_permille`: one draw per year for all regions (§3.6).
6. Structure descriptions of the well, meeting hall and library, and the wheel's description, have no
   implementation; meeting-hall and school capacities are not used (§4.7, §6.1).
7. Unused parameters: `ProductionConfig.tool_wear_per_worker_day`, `EconomyConfig.reserve_alert_days`,
   `DemographyConfig.elder_age`, `KnowledgeConfig.peer_belief_month_permille`, `KnowledgeConfig.memory_cap`,
   `ConflictConfig.battle_casualty_permille`.
8. Event types declared in `engine.EVENT_VERSIONS` but never emitted: `conflict.battle`, `treaty`,
   `institution.relief`, `literacy`, `education`.
