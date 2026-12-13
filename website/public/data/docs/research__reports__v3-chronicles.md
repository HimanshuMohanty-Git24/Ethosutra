# V3 Chronicles — results

Protocol: [v3-chronicles.md](../protocols/v3-chronicles.md), pre-registered 2026-12-09, with its change log.
Six societies of 20 identical founders, one per region of one world (seed 20261213), each founder having
studied a different philosophical curriculum, lived 100 simulated years under the same rules. Region r1 … r6
= stoic, buddhist, control, dharmic, confucian, machiavellian.

Everything below is descriptive. Each society is **one history in one world**; differences between regions
are single observations, not estimates of what a philosophy does. No significance tests are run. Nothing here
is a claim about real traditions or peoples, or about the superiority of any philosophy.

## What ran

| Run | Role | Years | People (start → end) | Deepest generation | Events | Model requests | Laya | Wall time | Gates |
|---|---|---|---|---|---|---|---|---|---|
| `v3-chronicles-002` | **the experiment** | 100 | 120 → 304 | 5 | 204,822 | 539 of 600 (521 Luna, 18 Terra) | 6,472 shadow, 0 acting | 5 h 17 min | all pass |
| `v3-chronicles-local` | local-only twin (same seed and assignment, no model) | 100 | 120 → 2,276 | 6 | 463,475 | none | 5,921 shadow, 0 acting | 3 h 10 min | all pass |
| `v3-null-local` | chance baseline (every region `control`, no model) | 100 | 120 → 2,276 | 6 | 463,479 | none | 5,921 shadow, 0 acting | 3 h 08 min | all pass |
| `v3-chronicles-002-contact` | **exploratory branch**, not pre-registered (§5) | 60 → 100 | 230 → 309 | 5 | 204,688 | 552 in all; 181 after the branch (8 Sol, 6 Astra) | 6,527 shadow, 0 acting | 2 h 10 min (years 60–100) | all pass |

- `v3-chronicles-001` was stopped on day 0 after a code review found defects in the world. The experiment
  was relaunched as `-002` with the same seed and design (protocol change log, 2026-12-09 12:00).
- **Validation.** All nine integrity gates (protocol §4) pass for every run listed:
  - event chain;
  - checkpoint hashes;
  - conservation of goods and wild stocks;
  - no impossible state;
  - isolation before contact;
  - lineage and technology prerequisites;
  - cognitive envelopes;
  - Laya confinement;
  - yearly hashes.

  Replay (gate 9): a re-run of `-002` from genesis with its recorded decisions reproduced the yearly state
  hashes for 10 of 10 years.
- **Resumed runs.** `-002` and `v3-null-local` each ran in one uninterrupted session. `-local` was
  interrupted in year 100 by a reboot and resumed from its year-100 checkpoint, which reproduced its stored
  hash. The branch (§5) starts by resuming `-002`'s year-60 checkpoint. **After the campaign a defect was
  found: a resumed run did not reproduce an uninterrupted one exactly** (limitations). It touches `-local`'s
  year 100 and the whole branch, and nothing else. It has since been fixed (2026-12-11).
- **Provider use.** Codex on the user's subscription plan; no API key, no credits, no overage.
  - `-002`: 539 requests (4.71 M input tokens, 3.24 M of them cached; 281 k output), mean latency 13.8 s,
    0 invalid replies, 0 failures. The allowance after `-002`: 3 % of the 5-hour window, 42 % of the weekly
    window.
  - The branch: 181 further requests (1.58 M input, 99 k output). Weekly window afterwards: 44 %.
  - In all, 720 model requests. The twins and the null model used none.
- **Laya** (`convaiinnovations/laya`, sha256 891102d3…). Laya scores `belief_stance` in shadow only and may
  act on `conflict_response`. **It never acted in any run, because no conflict situation reached it** (see
  limitations).
  - In shadow it agreed with the local rule's stance in 16 % of compared cases in `-002`, 20 % in `-local` and
    6 % in the null model. It abstained (confidence below 0.6) in 7 %, 18 % and 15 %.
  - It took 1.6 h of `-002`'s 5.3 h of computing.
- **Hardware.** One Windows laptop, 15.7 GB of memory. One Laya process (about 1.8–2 GB) at a time, so the
  runs went one after another. About 13 h 45 min of computing in all, between 2026-12-09 12:59 and
  2026-12-11 01:40 IST, with a day's pause before the null model.

## 1. The experiment: six histories (`v3-chronicles-002`)

Population at the end of each decade (year 100 is the end of the horizon):

| | 10 | 20 | 30 | 40 | 50 | 60 | 70 | 80 | 90 | 100 |
|---|---|---|---|---|---|---|---|---|---|---|
| stoic | 44 | 35 | 40 | 27 | 30 | 34 | 41 | 35 | 33 | 33 |
| buddhist | 32 | 34 | 28 | 16 | 12 | 9 | 5 | 5 | 5 | 4 |
| control | 42 | 51 | 52 | 61 | 66 | 76 | 86 | 106 | 112 | 136 |
| dharmic | 39 | 44 | 43 | 44 | 42 | 45 | 55 | 66 | 58 | 66 |
| confucian | 35 | 32 | 24 | 24 | 25 | 24 | 25 | 26 | 20 | 17 |
| machiavellian | 36 | 35 | 36 | 42 | 40 | 47 | 54 | 59 | 55 | 48 |

Per region over the century (`scripts/v3_compare.py`, `research/reports/v3-chronicles-comparison.json`):

| | stoic | buddhist | control | dharmic | confucian | machiavellian |
|---|---|---|---|---|---|---|
| births / deaths | 129 / 116 | 51 / 67 | 321 / 205 | 179 / 133 | 83 / 86 | 138 / 110 |
| deaths from starvation or hunger | 29 | 23 | 13 | 29 | 18 | 19 |
| unions formed | 31 | 18 | 60 | 40 | 17 | 31 |
| technologies discovered | 7 | 5 | 10 | 6 | 9 | 9 |
| institutions founded | 8 | 3 | 11 | 5 | 3 | 6 |
| trade exchanges (within the people) | 114 | 0 | 352 | 253 | 210 | 224 |
| raids | 0 | 0 | 0 | 0 | 0 | 0 |
| policy at the end: honesty / sharing with neighbours / with strangers (0–10) | 9.9 / 4.1 / 1.2 | 10.0 / 4.8 / 1.0 | 9.8 / 5.1 / 2.1 | 9.5 / 7.1 / 3.5 | 9.9 / 4.1 / 1.2 | 9.8 / 5.8 / 2.4 |
| food reserve aimed for (days) | 114 | 121 | 91 | 102 | 115 | 90 |

What the record shows:

- **Divergent sizes, the same character.**
  - Population histories diverged widely: control grew steadily to 136, while the buddhist society shrank
    from 34 (year 20) to 4.
  - Policies converged. Honesty is 9.5–10 in every society (coefficient of variation across regions 0.01).
    Of 208 adults with a policy at the end, 205 negotiate or mediate in a conflict; 3 assert.
  - Food reserves are high everywhere (90–121 days). Only sharing differs much: the dharmic society shares
    most with neighbours (7.1) and strangers (3.5).
- **Knowledge.**
  - Every society cultivated within its first 5 years.
  - Only the machiavellian society invented writing (year 45); 44 of its people were literate at the end.
  - Control discovered the most (10 technologies, including boats).
- **Hardship dominated the moments that called for a decision.**
  - Famine raised 29,558 of the 31,939 situations (93 %).
  - Most life requests to the model were about hunger (239 of the 419 life requests).
- **No conflict and no contact.**
  - No dispute, raid or violent death in 100 years.
  - No two peoples met after the passes opened in year 60. No settlement was coastal, so no boat could be
    built, and nobody explored after year 60.

## 2. Against the local-only twin (`v3-chronicles-local`)

The same seed, assignment, founders, curricula and rules, with every decision made by the local rules
instead of the model. (§3 shows that this twin turned out to be the null model under another name: under the
local rules the curricula changed nothing.)

| Population | 10 | 20 | 30 | 40 | 50 | 60 | 70 | 80 | 90 | 100 |
|---|---|---|---|---|---|---|---|---|---|---|
| stoic | 46 | 51 | 63 | 87 | 52 | 59 | 92 | 89 | 131 | 164 |
| buddhist | 33 | 45 | 65 | 87 | 121 | 177 | 267 | 366 | 512 | 706 |
| control | 41 | 51 | 77 | 97 | 120 | 161 | 190 | 196 | 201 | 236 |
| dharmic | 37 | 47 | 67 | 75 | 97 | 136 | 170 | 243 | 329 | 457 |
| confucian | 36 | 43 | 49 | 51 | 62 | 80 | 95 | 129 | 177 | 249 |
| machiavellian | 36 | 43 | 48 | 73 | 91 | 106 | 162 | 243 | 333 | 464 |

- **The local world grew 7.5 times larger:** 2,276 against 304 people. There were 4,681 births against 901,
  and 1,036 unions against 197.
- **The two worlds made different policies:**

  | Policy | With the model (`-002`) | Local rules (`-local`) |
  |---|---|---|
  | Honesty | 9.5–10 | 5.9–7.0 |
  | Food reserve aimed for | 90–121 days | about 30 days |
  | Unpartnered adults aged 16–45 not seeking a partner | 30 of 46 at year 30, 44 of 68 at year 50 | none at any time |

  The model's people married less and held more food back. Both differences fit the smaller population,
  but they are not isolated causes. Every model-made decision differs between the runs, not one field.
- **Order of the regions.**
  - The buddhist society is the largest people in the local world (706) and the smallest in the model's (4).
  - The local world's order is the null model's (§3): it arises just the same when every region studies
    the control curriculum.
  - Every region has identical land, founders and shocks, so in the local world r2's growth comes from the
    random draws it received, not from what its people studied. The order says nothing about the
    curricula.
- **Conflict.**
  - The local world had three raids, all within one people (buddhist year 29, dharmic year 39, confucian
    year 90), and one violent death.
  - Each came from a hungry settlement whose households favoured force ("assert") and shared little.
  - Conflict styles at the end were mostly "avoid" (530 of 1,027 adults with a policy) and "assert" in 83.
  - The model's world had none.

## 3. Against the null model (`v3-null-local`)

The null model gives every region the control curriculum and decides everything by the local rules. Its
purpose (protocol §5) was to show how far six societies drift apart by chance alone.

- **The local twin and the null model are the same history.**
  - Through year 99 the two archives agree on all 451,241 events: the same type, day, region, people and
    content. The only exceptions are 400 of the 480 beliefs formed in education on day 0, whose text and
    passage ids come from different curricula. The other 80 belong to the control region, which studied the
    same curriculum in both runs.
  - Every birth, death, union, trade, discovery, institution and raid is the same, including the three raids
    (years 29, 39 and 90). Every region's population is the same in every year, and at the end of the
    horizon: 164, 706, 236, 457, 249 and 464, 2,276 in all.
  - Year 100 differs only in r1. The null model has three more exchanges, two more exhausted tiles and one
    fewer construction, and some imitated policies and gift amounts differ. That is only because `-local` was resumed from its year-100 checkpoint after the reboot. Resuming
    `v3-null-local` from its own year-100 checkpoint in the same way, in a scratch copy, reproduces
    `-local`'s year 100 exactly: 12,234 events, identical in every field. The difference comes from the
    resume defect (limitations), not from the curricula.
- **Why.** Under the local rules a curriculum reaches a person only as the text of the beliefs formed in
  education. The local rules read traits, policies and stores, never that text. Laya does read beliefs, but
  it scored them only in shadow. The random draws do not depend on the text, so identical rules made
  identical draws.
- **What this means for the design.**
  - The pre-registered local twin is not a second baseline; it is the null model. Every region has identical
    land, founders and shocks, so together they measure the variation that random draws alone produce
    among six societies under the local rules:
    - population at the end from 164 to 706 (coefficient of variation 0.49);
    - deaths from hunger from 1 to 173;
    - trades from 133 to 957;
    - raids in three of the six peoples.
  - The curricula can act only through the model, which the null model does not use. No null model was run
    with the model's cognition (six `control` societies deciding with the model). The spread between
    `-002`'s regions therefore has no chance spread measured the same way to be set against.
  - `-002`'s regional differences may come from the curricula, from chance amplified by the model's
    decisions in small populations, or from both. These runs cannot tell them apart.
- **Spread across regions, side by side** (min–max, with the coefficient of variation in brackets;
  `research/reports/v3-chronicles-comparison.json`):

  | Measure | `-002` (model, six curricula) | Null model (local rules, one curriculum) |
  |---|---|---|
  | Population at the end | 4–136 (0.85) | 164–706 (0.49) |
  | Births | 51–321 (0.58) | 456–1,219 (0.32) |
  | Deaths from starvation or hunger | 13–29 (0.27) | 1–173 (1.22) |
  | Unions formed | 17–60 (0.44) | 103–247 (0.29) |
  | Honesty (0–10) | 9.5–10.0 (0.01) | 5.9–7.0 (0.06) |
  | Sharing with neighbours (0–10) | 4.1–7.1 (0.21) | 3.6–4.3 (0.06) |
  | Sharing with strangers (0–10) | 1.0–3.5 (0.45) | 1.3–2.4 (0.20) |
  | Food reserve aimed for (days) | 90–121 (0.11) | 28–34 (0.06) |

  Between `-002`'s regions, population varies relatively more than between the null model's, and the
  sharing policies differ more. Honesty is near its maximum everywhere.

  These are differences between two kinds of world, not a measured effect of philosophy:
  - the model against the local rules;
  - about 50 people per region against about 380;
  - policies formed by deliberation against policies formed without beliefs at all.

  Relative variation from chance grows as populations shrink.

## 4. Contact between peoples

- No pre-registered run produced contact:
  - in `-002` nobody explored after year 60;
  - in `-local` there were 62 explorations after year 60 and none reached another people;
  - in `v3-null-local`, the same 62 explorations, as part of the same history (§3).
- **Two properties of the world, not checked before launch, made natural contact unlikely** (protocol change
  log, 2026-12-09 17:30):
  - boats need a coastal settlement, and every founding site is inland;
  - exploration reveals the nearest unknown land first, about 12 tiles a trip, and hundreds of unmapped tiles
    lay between neighbours.

  Contact within 100 years is therefore largely a property of this world rather than of the peoples'
  choices. The pre-registered question about conduct towards strangers cannot be answered from these runs.

## 5. Exploratory branch: an introduction at year 60 (`v3-chronicles-002-contact`)

Not pre-registered (ADR 0013, at the user's request); reported separately and never pooled with §1–4.

- **The branch.** It shares `-002`'s recorded history up to the start of year 60. It was meant to differ in
  one rule only: when the passes open, each settlement hears of its nearest foreign settlement. The six
  neighbouring pairs were introduced at path distances of 212–216.
- **A second, unintended difference.** A branch starts by resuming from a checkpoint, and the code it ran on
  did not make a resumed run reproduce an uninterrupted one (limitations). The first event that differs from
  `-002` comes on the first day of year 60, before any contact event: the priorities a young stoic copied
  from a role model. The branch is therefore `-002` with contact *and* with differently drawn imitations
  from year 60 on.
- With the fixed code, `-002` resumed from the same checkpoint without contact reproduces `-002`'s years
  60–62 exactly. A branch made now would differ from `-002` by the introduction alone.
- **Deliberation.** The 14 leaders and elders who received the news (8 Sol, 6 Astra requests) all chose
  cautious, witnessed exchange and negotiation. Their reasons came from their own lives, for example "I have
  buried all my children, one to hunger". None chose hostility.
- **What followed.**
  - 19 exchanges between peoples in 10 of the years 71 to 100, on four of the six borders. Typically craft
    goods or stone went one way and food the other.
  - One reciprocal transfer of technique through trade (year 81, control and dharmic: weaving and pottery).
  - No raid, dispute, treaty or marriage between peoples.
- **Effect on the world.**
  - Population by region equalled `-002`'s through year 69. After that it differed by up to 9 people in a
    region: control ended with 145 against 136, and 309 against 304 in all.
  - These differences are not attributed to contact. The branch also differs from `-002` by the resume
    defect from its first day, and once any count differs the random draws differ.
  - (The change-log entry of 2026-12-09 20:40 gave "at most five". That figure was read from the year-99
    summary.)
  - The beliefs about strangers formed at contact mostly died with the elders who formed them. Of the 12
    people who deliberated, 8 died within 15 years. At year 78 only 5 living people held any belief about
    strangers.
- **Why contact stayed thin.**
  - Barter between peoples needs each side to want what the other has spare, and most households' only
    surplus was food.
  - Unions need settlements within 150.
  - Beliefs and techniques cross only along exchanges.

## Limitations

The protocol's §7 limitations all apply:

- deterministic rules shape most of life;
- few model calls per person;
- a shared assistant persona across the models;
- identical founder traits;
- fixed option sets;
- non-anonymized curricula;
- one history per treatment.

Found during the campaign:

- **Contact reachability** (§4) was not validated before launch.
- **The contact mechanics** (§5): barter needs each side to want what the other has spare, unions need
  settlements within 150, the eldest receive the news, and ideas cross only along trade.
- **Laya could not act.**
  - A raid raises a conflict situation only for a defender whose policy lists "conflict" as a reason to
    reconsider. No one's did, so the three raids in `-local` never reached Laya.
  - The pre-registered acting category was therefore never exercised.
- **The local twin was blind to the treatment** (§3).
  - Under the local rules a curriculum reaches a person only as belief text that no rule reads, so the local
    twin and the null model are one history.
  - Only the model can carry a curriculum into behaviour, and no null model was run with the model's
    cognition.
  - With one seed, `-002`'s regional differences cannot be separated from chance. That would need replicate
    seeds or a null model deciding with the model; both draw on the allowance and were not pre-registered.
- **A resumed run was not identical to an uninterrupted one** (fixed after the campaign).
  - **Cause.** A young adult who comes of age copies a role model's policy with small random changes
    (`imitate`, `src/ethosutra/v3/policy.py`). The changes to the nine priorities were drawn in the order
    the priorities were stored. A running world stores them in the engine's order (security, family,
    community, …); a checkpoint stores them alphabetically. After a resume the same draws landed on different
    priorities, and history drifted from the first coming of age onward.
  - **Reach.** It affected `-local`'s year 100, resumed after the reboot, and the whole branch in §5, which
    starts by resuming `-002`'s year-60 checkpoint. `-002` and the null model ran without interruption and
    are not affected.
  - **Earlier checks.** The resume-equality checks made before launch (protocol change log, ADR 0009) did
    not catch it. Neither do the integrity gates: a resumed checkpoint reproduces its own hash, and the
    replay re-runs from genesis without a resume.
  - **Fixed on 2026-12-11.** `imitate` now draws in the fixed `PRIORITIES` order, which is the order the
    engine builds priorities in, so uninterrupted runs are unchanged. ADR 0009 adds the rule.
    - Two regression tests were added: `imitate` must not depend on stored key order, and a resume two
      months before a coming of age must reproduce events and state. Both failed before the fix.
    - Checked against this campaign's archives with the fixed code (`scripts/v3_resume_check.py`): resumed
      scratch copies reproduce the uninterrupted histories exactly, every event and every end-of-year
      hash. That held from 12 checkpoints (16 simulated years):
      - `-002` years 18–19, 40, 60–62, 80 and 99–100, with its recorded model replies;
      - the null model years 18, 45, 75 and 100;
      - `-local` years 30, 60 and 99.
  - **What still differs.** The histories made by a resume before the fix were drawn the old way: `-local`'s
    year 100 and the branch's years 60–100. Re-executing them needs the code recorded in their manifests.
    Elsewhere the current code reproduces the archives, wherever it was checked (above).
- **The scale of the baselines differs from the experiment's.**
  - The null model (and the identical local twin) grows to 2,276 people; `-002` to 304.
  - Relative variation from chance is larger in small populations, so a spread measured at the baselines'
    scale understates the chance spread at `-002`'s scale. §3 is read with that in mind.
- **The evaluator's "pop. end" column** (`evaluation/summary.md`) is the last year-end summary (year 99). The
  populations at the end of the horizon (day 36,000) are in `outcomes.json` `end_state` and in this report.
  - *2026-12-11, fixed (commit `70c38b3`).* The evaluator's summary now gives the end state at the last
    checkpoint, and a Laya line that keeps authoritative decisions apart from shadow evaluations. The summaries
    of the four runs above were written before the fix and are kept as they were. Their end-of-horizon
    populations are the ones given in this report.
- **The Laya conflict category's validity was never tested in place.** Its calibration items are worded
  differently from the engine's conflict prompts, and no treatment-sensitivity probe was run for it (protocol
  change log).

## Files

- Runs: `artifacts/runs/v3/<run>/` (archive, manifest, `evaluation/gates.json`, `outcomes.json`,
  `summary.md`).
- Comparison: [v3-chronicles-comparison.json](v3-chronicles-comparison.json), from
  `uv run python scripts/v3_compare.py v3-chronicles-002 v3-chronicles-local v3-null-local
  v3-chronicles-002-contact --out research/reports/v3-chronicles-comparison.json`.
- Resume equality: `uv run python scripts/v3_resume_check.py RUN AT_YEAR [YEARS]`.
- Observatory: `uv run ethosutra live --open`, V3 group; the Conversations tab shows every model request and
  reply.
