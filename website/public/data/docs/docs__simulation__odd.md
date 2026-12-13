# ODD model description (Overview, Design concepts, Details)

Follows the ODD protocol for agent-based models (Grimm et al. 2006; 2020 update). It describes the model
**as implemented** at engine version 0.1 (2026-12-07). Planned features are marked *planned*. Parameter
values are the defaults in `src/ethosutra/world/config.py`; every run records them via the `physics_hash`
in its manifest.

## 1. Purpose and patterns

**Purpose.** To ask whether, and how, societies of language-model-driven individuals diverge when their
founding generation is educated with different philosophical heritages:
- Bhagavad Gita;
- Buddhist;
- Stoic;
- Confucian;
- Machiavellian;
- a non-ethical control.

Each society lives in an identical, isolated world under identical rules. The model is an instrument for
comparing matched societies. It does not predict real cultures.

**Patterns observed (descriptive, not targets):**
- survival and need management;
- division of labour and skill change;
- food storage;
- exchange and gifts;
- communication networks;
- group formation, proposals and votes;
- the content and revision of beliefs.

None of these is scripted or rewarded.

## 2. Entities, state variables and scales

| Entity | State variables |
| --- | --- |
| **Tile** (32 × 32 grid by default) | terrain: water, grassland, forest, mountain, fertile, deposit; food, wood and stone stocks with per-terrain capacities; plot or structure occupancy |
| **Individual** | id, name, sex, birth tick (founders aged 18–45), health, hunger, thirst, energy (0–1000, integers), inventory (food, wood, stone; carry limit 60), five skills (foraging, farming, woodcutting, stonework, building; 10–60 at start), seeded personality traits, position, current action and plan, inbox, memories, beliefs, collapse state |
| **Belief** | statement, status (accepted, qualified, rejected, abandoned), origin (education or reflection), sources (passage ids), supporting/contradicting evidence (memory ids), conviction, revision history |
| **Memory** | kind, text, importance, tick, references (passage, belief, action or person) |
| **Plot** | tile, owner, stage (tilling, growing, mature, failed), labour, growth timer |
| **Structure** | shelter (wood 10, 24 labour-h, protects 4 sleepers), storehouse (wood 15 + stone 10, 36 labour-h, capacity 400, slower spoilage), well (stone 20, 40 labour-h, water on a dry tile); builders, stores, dedication |
| **Group** | members, name, purpose, proposals and votes |
| **Exchange offer** | from, to, goods given and asked, expiry (24 h) |
| **Society** | all of the above for one isolated world copy, plus a neutral id (`society-N`) and a seeded slot |

**Scales.**
- One tick is 1 hour; 24 ticks make a day.
- A season is 30 days; a year is 4 seasons (120 days).
- Space is a discrete tile grid. Vision radius is 4 tiles, hearing radius 2, interaction radius 1.

## 3. Process overview and scheduling

Each tick, every society advances in lockstep (`simulation/engine.py`):
1. **Environment:**
   - day start and season;
   - shocks (drought, storm, blight, harsh winter) from a pre-generated schedule that is identical for all
     societies;
   - resource regeneration and spoilage;
   - crop growth and failure;
   - structure damage.
2. **Physiology:**
   - each individual's hunger, thirst and energy change by the exertion class of its current activity
     (sleep, rest, light, moderate, heavy);
   - needs above 700 damage health;
   - low energy causes collapse;
   - cold nights and storms damage unsheltered people;
   - ageing mortality (Gompertz hazard, applied daily).
3. **Decision requests.** An individual asks for a decision when it is idle or has an unread inbox:
   - at most 2 rounds per tick and 16 decisions per day;
   - beyond the daily cap the engine applies a neutral one-hour rest;
   - requests from **all societies** in a tick are answered in one batch.
4. **Cognition** (outside the engine; section 7). The policy returns a plan of 1–4 actions, or a decision
   to continue the current activity.
5. **Action execution:**
   - each step is re-validated against authoritative state when it starts (`actions/validation.py`);
   - invalid steps are rejected and remembered by the actor;
   - durations are in hours;
   - effects are emitted as events at completion or per hour.
6. **Recording.** Events are committed atomically per tick, with a state hash per day, daily statistics
   and periodic snapshots.

State changes only through events applied by pure reducers (ADR 0001).

## 4. Design concepts

- **Emergence.** Economy, cooperation, institutions and belief dynamics are not programmed. They can arise
  from the action set: gather, cultivate, harvest, build, deposit, withdraw, give, offer and respond to
  exchanges, talk, teach, study, form, join and leave groups, propose, vote, dedicate structures.
- **Adaptation and objectives.** Individuals have no utility function. The language model is asked to live
  as the person sees fit, given what they perceive, remember and believe.
- **Learning.** Skills improve with practice. Beliefs are formed by studying heritage passages (education)
  and by reflection on experience, and can be revised or abandoned with cited evidence.
- **Prediction.** Only what the language model produces; plans are short (≤ 4 steps).
- **Sensing.** Local only:
  - tiles within the vision radius;
  - remembered places;
  - people nearby;
  - messages within hearing radius;
  - own body and inventory, with coarse need labels.

  There is no global view.
- **Interaction:**
  - speech within hearing radius;
  - gifts and exchange offers within interaction radius;
  - teaching;
  - group membership and proposals.
- **Stochasticity.** Terrain, founders, shocks and in-society random outcomes come from stateless seeded
  streams (ADR 0002). Language-model sampling (temperature 0.7, top-p 0.9) is not bit-reproducible on GPU,
  so every output is logged.
- **Collectives.** Groups exist only if individuals form them.
- **Observation.** Everything is an event. Analyses use the event store, the inference log and daily
  statistics (`analytics/`).

## 5. Initialisation

- One world is generated from the world seed, with water, food and forest near the spawn point guaranteed.
- One founder population is generated from the population seed: names, sexes alternating then permuted,
  ages, skills, personalities.
- **Every society receives an identical copy of both.** Societies differ only in their heritage passages
  and in their slot-keyed random streams.
- **Education** (if enabled) happens before day 1. Each founder:
  - studies 6 passages from the society's pool, as a contiguous block of a stratum-interleaved seeded
    order (ADR 0003);
  - states an interpretation, a stance (accept, qualify or reject) and a belief for each passage;
  - then writes a short synthesis ("what matters most to me").

## 6. Input data

- The heritage corpus (`docs/corpus.md`), and nothing else.
- External shocks are generated from the configured annual probabilities, or scheduled explicitly.

## 7. Submodels (summary)

- **Metabolism.** Per-hour (energy, hunger, thirst) change by activity:
  - sleep (+60, +3, +6), rest (+25, +4, +8), light (−8, +6, +11), moderate (−18, +8, +14),
    heavy (−32, +10, +17);
  - damage above 700 at hunger/30 and thirst/10 per hour;
  - recovery of health when needs are below 500;
  - collapse at energy 0, waking at 300.
- **Resources:**
  - per-terrain capacities;
  - food regenerates 12 % per day, scaled by season (spring 1.2, summer 1.0, autumn 0.8, winter 0.2);
  - wood regenerates 1 per day;
  - gathering yield per hour = base × local density (floor 40 %) × (700 + 6 × skill)/1000, halved at night;
  - one food unit relieves 100 hunger, one drink relieves 700 thirst;
  - spoilage is 2 % per day carried and 0.5 % per day stored.
- **Farming:** 8 labour-hours to plant; 15 growing days (no growth in winter); 4 hours to harvest; yield
  30 on fertile land, 14 on grassland; a mature crop expires after 20 days.
- **Movement.** 1–3 ticks per step by terrain; water is impassable; paths are capped at 64 steps.
- **Cognition** (`cognition/`):
  - **Perception** renders the agent's observation as text.
  - **Retrieval** selects 10 memories by an integer score: recency (hyperbolic, 24 h) + 100 × importance +
    keyword relevance (Generative Agents style). It also selects 3 beliefs, by relevance and then by recency
    of revision.
  - **Decision** is one JSON object (thought, goal, continue_current, plan); one retry with the parse
    error fed back; a neutral fallback after repeated failure.
  - **Reflection** runs every 2 days at 21:00 and may form new beliefs or revise or abandon existing ones,
    citing memory ids.
  - The prompts are identical for every society and contain no treatment label (enforced by tests).
- **Demography.** Ageing and Gompertz mortality are implemented. **Births and generational turnover are
  not implemented (planned).** Runs therefore cover one founding generation and must not be described as
  multigenerational.

## 8. Known simplifications

- One founding generation only (no reproduction yet).
- Small worlds (32 × 32) and short horizons in the pilots.
- Goods are limited to food, wood and stone.
- No disease, no predation, no violence action.
- Language-model "thoughts" are self-reports, not verified reasoning.
