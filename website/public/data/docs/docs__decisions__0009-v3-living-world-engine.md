# ADR 0009 — V3 living-world engine: CHRONOS adaptive time, exact lazy state and exact resume

Status: accepted (2026-12-09). Code: `src/ethosutra/v3/` (`calendar.py`, `lazy.py`, `engine.py`, `state.py`,
`archive.py`, `runner.py`). Model description: `docs/simulation/v3-world.md`. Directive: `MasterPromptV3.md`.

## Context

V3 asks for a century of six founding societies — births, deaths, households, farming, herding,
institutions, contact — on one laptop (16 cores, 16 GB) with a plan allowance of a few hundred model
requests. The V2 engine advances every individual hour by hour, which cannot cover 100 years. V2 runs must
still replay exactly, and the V3 rules that a run be deterministic, event-sourced and treatment-blind still
apply.

## Decisions

1. **A separate engine.** V3 lives in `ethosutra.v3` beside the V2 engine. V2 code paths are unchanged, so
   V2 universes still replay byte for byte. The two share only the provider gateway and the corpus.
2. **One integer day clock.** Every timestamp is a whole day: 360-day year, 30-day month, 6-day week, four
   seasons. Events on the same day are ordered by phase, then sequence number. No fractional time.
   Wall-clock acceleration never changes the rate of ageing.
3. **Exact piecewise-linear state.** Quantities that change continuously (body reserves, hazard
   accumulators, household stores, tile stocks, project progress) are `LazyTable` cells holding (v0, rate,
   t0). A rate changes only at a day boundary, and changing it re-bases the cell first. Integrating k days
   in one step is then the same integer arithmetic as k single days.
4. **Closed-form events.** The day a cell crosses a level (food runs out, a hazard reaches its exponential
   threshold, a project completes) is computed in closed form and put on a heap with the cell's version.
   An entry whose version no longer matches is ignored. Demographic events use integrated hazards with
   once-drawn exponential thresholds (the random-time-change form of a Poisson process), so the event day is
   exact rather than sampled.
5. **Two schedulers, one history.** `adaptive` jumps from event to event. `reference` re-bases every cell
   every day and scans for crossings. For the same seed and inputs both must produce identical yearly
   state hashes. `tests/v3` checks this, and so do the configs `v3-reference` and
   `v3-reference-adaptive`.
6. **Exact resume.** A checkpoint is the complete canonical world state at the start of a day (year
   boundaries). Resuming loads it, drops later events, rebuilds the schedule from state alone, and replays
   recorded cognitive decisions. While building V3 we found three ways a rebuilt schedule can diverge from
   a continuous run, and made each one a rule:
   - (a) During a rebuild, crossings are searched from day t−1, so one due on the checkpoint day itself is
     kept (`World._after`).
   - (b) Timer events (fecundity, nursing) act only if they are still the person's current timer, so
     superseded heap entries are no-ops.
   - (c) Cell versions come from one clock per table, so a stale entry can never match a cell that was
     created or re-assigned after it. This covers every write, including the vectorised monthly regrowth
     of wild stocks.
   - (d) Random draws never follow a dict's stored order. A checkpoint stores keys sorted, while a running
     world keeps the order they were inserted in. Found after the V3 campaign (protocol change log,
     2026-12-11):
     - until then `imitate` drew the changes to a role model's priorities in stored order;
     - it now draws them in the fixed `PRIORITIES` order, the order the engine builds them in, so
       uninterrupted runs are unchanged.

   `tests/v3/test_v3_world.py` requires identical state when it resumes:
   - at every month of a 2-year run;
   - at half-year points over 5 years;
   - two months before a coming of age in year 18 (events too).
7. **Event-sourced archive.** One SQLite file per run (`archive.sqlite`) holds:
   - a hash-chained append-only event log;
   - routed decisions with prompt hashes and raw outputs;
   - checkpoints and yearly state and region hashes;
   - monthly observatory frames. Frames are derived views and are never history.
8. **Neutrality.** All six regions share one `WorldParams` (hashed into the manifest) and start from
   identical land. RNG streams are keyed by (process, residence region, day), and people are visited in
   sorted id order, so before contact one region's history cannot move another region's random numbers.
   The only treatment-dependent input is the curriculum that founders receive.

## Consequences

- A 100-year, six-society world runs in hours of CPU. The model allowance, not simulation, limits a run.
- Every new continuously changing quantity must be a `LazyTable` cell with an explicit rate, not a daily
  loop. A new timer must validate itself when it fires (rule b).
- Reference-mode runs are about an order of magnitude slower. They are used for verification, not for
  experiments.
- The 360-day year and the simplified biology are documented simplifications, not claims about history.
