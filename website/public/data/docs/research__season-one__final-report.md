# Ethosutra Season One — final report

Season One is the V3 Chronicles campaign: six societies of twenty founders living a century in one simulated
world, together with the runs that make it interpretable. This report closes it. It brings together the
pre-registered experiment, its two local-rule baselines, the AI-driven neutral world run for this close
(`v3-null-hybrid`) and the exploratory contact branch.

- **Status.** Not published. Nothing here leaves this machine without the user's approval.
- **Protocols.** [v3-chronicles.md](../protocols/v3-chronicles.md) (pre-registered 2026-12-09) and
  [v3-null-hybrid.md](../protocols/v3-null-hybrid.md) (pre-registered 2026-12-11, before its launch), each
  with its change log.
- **Earlier results report.** [v3-chronicles.md](../reports/v3-chronicles.md), unchanged except for dated
  corrections.
- **Companion documents in this folder:**
  - [research-summary.md](research-summary.md);
  - [historical-archive.md](historical-archive.md);
  - [timeline.md](timeline.md);
  - the generated [tables.md](tables.md) and [contrasts.md](contrasts.md);
  - the evidence pack ([README.md](README.md)).

**How to read it.** Every society is one history in one world; every difference between regions is a single
observation. No significance test is run, and one additional neutral world cannot establish that a
philosophy caused anything. Nothing here is a claim about real traditions or peoples. Final populations are the
end state at day 36,000 (the end of year 100), not the year-99 summary. Laya's authoritative decisions are kept
apart from its shadow evaluations throughout.

## Summary

1. **Every run is a valid record.** All nine integrity gates pass for all five runs. The AI-driven neutral world
   (`v3-null-hybrid`) ran its 100 years on 540 of its 600 requests, with no credits or paid use, and replays
   identically.
2. **The cognitive architecture shapes the worlds.** Under the model, the neutral world resembles the experiment
   in level:
   - 278 people at the end against 304, and 864 births against 901;
   - honesty near 10, and food reserves of 83–121 days;
   - many unpartnered young adults not seeking a partner (49 % and 26 % on average by region);
   - no raids.

   Under the local rules the same founders reach 2,276 people, with honesty near 6.5, reserves near 31 days,
   every unpartnered young adult seeking a partner, and three raids. These differences are associated with the
   architecture, not with any curriculum (§5.1).
3. **Chance under the model is large.** Six societies that all studied the control curriculum ended with 15 to
   93 people (coefficient of variation 0.60). `-002`'s six curricula ended with 4 to 136 (0.85). Two of `-002`'s
   regions lie outside the neutral range, against about 1.7 expected by chance, so by the pre-registered rule
   the population differences are compatible with chance. So are 13 of the 15 measures.
4. **The model's own sampling is a leading source of divergence.** Region r3 had byte-identical inputs in both
   runs. It ended with 136 people in `-002` and 40 in the neutral world: the largest paired difference of any
   region, and about 2.6 times the average difference between two neutral regions. The same holds for births,
   deaths, unions, trades and institutions.
5. **Two measures are "not reproduced by the neutral world"**: deaths and unions. In both, the regions outside
   the neutral range include r3, which studied the same control curriculum as the neutral world. The label
   therefore does not point to the curricula.
6. **Three candidate differences meet all three pre-registered conditions**, as hypotheses for replication
   only:
   - sharing with strangers is higher in `-002`'s dharmic (r4) and machiavellian (r6) societies;
   - in the stoic society (r1), none of the 7 unpartnered young adults had stopped seeking a partner, against
     14 of 20 in the neutral r1.

   The numbers are small, and policies are copied between people, so they are not independent observations.
7. **The world's mechanics impose the rest.** In every run:
   - famine raises 92–97 % of the situations;
   - no people meets another;
   - Laya never makes an authoritative decision.
8. **Unresolved.** Several patterns sit outside what the rules settle (§5.5):
   - writing arose in four neutral societies and in one of `-002`'s, with 262 texts against 57;
   - `-002` shares more with neighbours on average;
   - whether `-002`'s wider spread reflects its curricula at all.

   Separating curricula from chance needs replicate worlds (Season Two backlog §A).

## 1. What Season One is

**The question** (protocol §1). When the founders of six otherwise matched societies study different
philosophical curricula, and their descendants live under the same rules, do the societies' histories differ?
The study is exploratory and descriptive, and no outcome was predicted or preferred.

**The world.**
- Seed 20261213. Six regions in a ring around a central sea, each a copy of one land template with the same
  founding site.
- The passes and the sea between neighbours open at the start of year 60.
- The horizon is 100 years of 360 days.
- Droughts, harsh winters and the start of each epidemic are drawn for the whole world, so every region meets
  the same ones.

**The founders.** Twenty per region, generated identically in every region: the same names, sexes, ages,
traits and skills.

**The treatment.**
- Each founder studies four passages from one curriculum's pool. Regions r1 … r6 are stoic, buddhist, control,
  dharmic, confucian and machiavellian; `control` draws from a neutral pool.
- The engine sees region indices only. No treatment label reaches a rule, a prompt or a payload.

**Two cognitive architectures.**
- **Hybrid** (the experiment, the AI-driven neutral world and the branch).
  - Local rules decide most of life, parameterised by each person's declarative policy.
  - Life events raise situations, scored by category, stakes and novelty. Every founder's education on day 0
    goes to the model, and so do later situations scoring 45 or more, at most one per society per month.
  - The model is Codex on the user's subscription plan, at four service levels:

    | Level | Model | Reasoning effort | Cap per society |
    |---|---|---|---|
    | Luna | `gpt-5.6-luna` | low | envelopes only |
    | Terra | `gpt-5.6-terra` | low | 10 |
    | Sol | `gpt-5.6-sol` | medium | 5 |
    | Astra | `gpt-5.6-sol` | high | 1 |

  - Envelopes per society: 100 requests, made up of 20 for education, 10 reserved for contact and 70 for life.
    Unused requests never move between societies, so before contact each society's use is independent of the
    others'.
  - Laya (`convaiinnovations/laya`, pinned by SHA-256) may act on conflict responses and scores belief stances
    in shadow (§7).
- **Local rules only** (the local twin and the local null world). The same rules decide everything; Laya as
  above.

**How a curriculum can matter.**
- A curriculum enters only through the education prompt. The founders' replies become beliefs and remembered
  reflections, and only these carry it into later prompts.
- The local rules read traits, policies and stores, never belief text. Under the local rules the curricula
  therefore changed nothing: the local twin and the local null world are one history (earlier report §3).
- Under hybrid cognition a curriculum can act only through the model's replies. That is why the neutral world
  had to be run with the model.

**The runs.**

| Run | Curricula | Cognition | Role |
|---|---|---|---|
| `v3-chronicles-002` | six | hybrid | **the experiment**, pre-registered 2026-12-09 |
| `v3-null-hybrid` | control in every region | hybrid | **AI-driven neutral world**, pre-registered 2026-12-11 |
| `v3-chronicles-local` | six | local rules | pre-registered local twin |
| `v3-null-local` | control in every region | local rules | pre-registered chance baseline |
| `v3-chronicles-002-contact` | six | hybrid | exploratory branch from year 60, not pre-registered; carries the resume defect (§2) |

`v3-chronicles-001` was stopped at its first month boundary, before any life situation, after a code review
found defects in the world. The experiment was relaunched as `-002` with the same seed and design. Measured
details of every run, from [tables.md](tables.md):

| Run | Role | Years | People (start → end state) | Deepest generation | Events | Model requests by tier | Laya acting category: authoritative / abstained; shadow evaluations | Sessions | Gates |
|---|---|---|---|---|---|---|---|---|---|
| `v3-chronicles-002` | experiment: six curricula, hybrid cognition | 100 | 120 → 304 | 5 | 204,822 | 539 (luna 521, terra 18) | 0 / 0; 6,472 | 1 | all pass |
| `v3-null-hybrid` | neutral world: control everywhere, hybrid cognition | 100 | 120 → 278 | 6 | 221,581 | 540 (luna 523, terra 17) | 0 / 0; 6,701 | 2 | all pass |
| `v3-chronicles-local` | six curricula, local rules only | 100 | 120 → 2,276 | 6 | 463,475 | 0 (none) | 0 / 0; 5,921 | 2 | all pass |
| `v3-null-local` | neutral world: control everywhere, local rules only | 100 | 120 → 2,276 | 6 | 463,479 | 0 (none) | 0 / 0; 5,921 | 1 | all pass |
| `v3-chronicles-002-contact` | exploratory contact branch from year 60 (resume defect; not pre-registered) | 100 | 120 → 309 | 5 | 204,688 | 552 (astra 6, luna 520, sol 8, terra 18) | 0 / 0; 6,527 | 2 | all pass |

## 2. Integrity and provenance

**Gates.** Protocol §4 defines nine technical integrity gates:
- event chain;
- checkpoint hashes;
- conservation of goods and wild stocks;
- no impossible state;
- isolation before contact;
- lineage and technology prerequisites;
- cognitive envelopes;
- Laya confinement;
- replay of the yearly state hashes.

All nine pass for every run: `-002`, `v3-null-hybrid`, `-local`, `v3-null-local` and the branch. For
`v3-null-hybrid`, `chronicles verify --years 10` (2026-12-11, after the run) found the event chain intact over its
221,581 events, and 10 of 10 yearly state hashes identical on replay from genesis.

**Replay.** Before the neutral world was launched, `-002` was replayed from genesis for all 100 years with the
current code and its recorded decisions: the event chain held and 100 of 100 yearly state hashes were identical.

**The code each run ran on** (from the manifests; the fingerprint hashes every Python file of the package):

| Run | Session | Commit | Code fingerprint | Started at day |
|---|---|---|---|---|
| `v3-chronicles-002` | 1 | `eceafb6` | `6a15d37b…` | 0 |
| `v3-chronicles-local` | 1 | `ffa6928` | `2873b4cc…` | 0 |
| | 2 | `b2c5bf2` | `2873b4cc…` | 35,640 (year-100 checkpoint, after a reboot) |
| `v3-null-local` | 1 | `b2c5bf2` | `2873b4cc…` | 0 |
| `v3-chronicles-002-contact` | 1 (`-002`'s history) | `eceafb6` | `6a15d37b…` | 0 |
| | 2 (the branch) | `b7134c5` | `2873b4cc…` | 21,240 (year-60 checkpoint) |
| `v3-null-hybrid` | 1 | `70c38b3` | `39c80d6e…` | 0 |
| | 2 | `aab8eca` | `d97f82b1…` | 0 (restart from genesis, see below) |

**The resume defect, found and fixed during Season One.**
- **Cause.** When a young adult comes of age, they copy a role model's policy with small random changes. The
  changes were drawn in the order the policy's priorities were stored. A running world stores them in the
  engine's order and a checkpoint stores them alphabetically, so after a resume the same draws landed on
  different priorities and history drifted from the first coming of age onward.
- **Reach.** `-local`'s year 100 (resumed after a reboot) and the whole contact branch (which starts by
  resuming `-002`'s year-60 checkpoint). `-002` and `v3-null-local` ran without interruption and are not
  affected.
- **Why the gates missed it.** A resumed checkpoint reproduces its own hash, and the replay re-runs from
  genesis without resuming.
- **Fix** (2026-12-11, commit `9639250`; ADR 0009). The draws now follow one fixed order, the order in which
  the engine builds priorities, so uninterrupted runs are unchanged. Two regression tests were added, and both
  failed before the fix.
- **Check against the archives.** With the fixed code, resumed copies reproduced the uninterrupted histories
  exactly, every event and every end-of-year hash, from 12 checkpoints (16 simulated years) of `-002`, `-local`
  and `v3-null-local` (earlier report, limitations).
- The histories already made by a resume before the fix (`-local`'s year 100 and the branch) are kept as
  recorded. They are not regenerated.

**The neutral world's code.**
- Its first session ran on commit `70c38b3`, which pre-registered it. Under `src/ethosutra/v3` it differs from
  `-002`'s code in three changes:
  - the contact-introduction option, off by default (`config.py`, `society.py`);
  - run branching (`runner.py`);
  - the fixed draw order (`policy.py`) and the evaluator's summary text (`analysis.py`).

  None changes the world, the prompts, the routing or the budgets of a run without contact introduction. The
  fixed draw order changes nothing in a run that is never resumed from a checkpoint, and the neutral world never
  was. The 100-year replay above was made with this code.
- **Paused and resumed on day 0.** At 11:25 IST, during the education phase, the budget guard could not read
  the plan's usage limits (a network error) and paused the run rather than spend allowance blind.
  - At that moment 94 of the 120 education replies were stored. The guard checks before each batch is sent, so
    the other 26 calls had not been sent. (The protocol's change log first called them "interrupted"; its
    results entry corrects this.)
  - At 11:27 the allowance was read again without a model call: 5-hour window 2 %, weekly window 44 %, no
    credits. The same run was resumed moments later. No checkpoint existed yet, so it restarted from genesis. It reused
    the 94 stored replies, matched by situation and prompt hash, and sent the 26 remaining calls. No request was
    sent twice.
  - The design did not change, and the pause is recorded in the protocol's change log.
- **The second session's code.** It ran on commit `aab8eca`. Between the two sessions only the dashboard and
  the replay command changed (`cli/v2.py`, `live/server.py`, `live/v3api.py` and the built dashboard), and
  nothing under `src/ethosutra/v3`. Both fingerprints were recomputed from `git archive` of their commits and
  match the manifest.

**The built-in replicate.** Region r3 studied the control curriculum in both `-002` and the neutral world.
- Its 20 education prompts have identical hashes in the two runs, 20 of 20.
- In the other five regions none match (0 of 20 each), as expected, because their curricula differ.
- Region r3 therefore begins the two runs with identical inputs, and the r3 pair measures the model's own
  sampling.
- The founders' replies already differed. For example, Bovi received the same education prompt in both runs
  and replied differently (historical archive §10).

**Provider use.** Codex on the user's subscription plan. No API key, credits, overage, other provider, other
account or other model was used.
- `-002`: 539 requests, 0 invalid replies and 0 failures. Afterwards the 5-hour window stood at 3 % and the
  weekly window at 42 %.
- The branch: 181 further requests. Afterwards the weekly window stood at 44 %.
- The neutral world, from 10:48 to 11:25 IST and from 11:27 to 16:55 IST:
  - 540 requests (523 Luna and 17 Terra, no Sol or Astra), 0 invalid replies and 0 failures;
  - 4.71 M input tokens (2.98 M of them cached) and 277 k output tokens, with a mean latency of 13.8 s;
  - requests sent equal replies stored (540), so no request was lost or repeated;
  - every society used 90 of its 100 requests (all 20 for education and all 70 for life), leaving the contact
    reserve unused, and no service-level cap was reached (Terra at most 4 of 10 per society);
  - afterwards the 5-hour window stood at 1 % and the weekly window at 46 %, with no credits.
- For comparison, `-002` used the same mix (521 Luna and 18 Terra) and the same input volume (4.71 M tokens).
- The local twin and the local null world made no model requests.

## 3. Results by domain

Totals are over the six regions; ranges are the lowest and highest region. Full tables, including population by
decade for every region, are in [tables.md](tables.md). The local twin and the local null world are one history
(§1), so they are given once as "local". The branch is kept apart in brackets.

**Population trajectories.**
- `-002` ended with 304 people (4–136 by region) and the neutral world with 278 (15–93); local ended with 2,276
  (164–706). [Branch: 309.]
- Under the model, populations stayed small and diverged early. By year 10 the neutral regions held 32–47 people,
  and `-002`'s 32–44.
- **Collapses and recoveries happened without any curriculum difference.**
  - The neutral r3 fell from 49 (year 30) to 26 (year 50) in a famine and recovered to 40 (historical archive
    §10.2).
  - The neutral r5 and r6 declined over their second half, from 34 and 44 at year 50 to 15 and 16.
  - In `-002` the buddhist society fell from 34 to 4, below anything in the neutral world. The control society
    grew to 136, above anything in it.

**Births.** 901 in `-002` (51–321), 864 in the neutral world (83–242) and 4,681 local. [Branch: 905.]

**Mortality.**
- Deaths: 717 in `-002`, 706 in the neutral world and 2,525 local.
- By cause, `-002` and then the neutral world:
  - starvation 109 and 88, and hunger 22 and 15;
  - infant illness 221 and 212;
  - illness or accident 182 and 207;
  - epidemics 59 and 60;
  - old age 69 and 75;
  - violence 0 in both.
- Local: starvation 271, infant illness 1,192, and one violent death.
- Deaths from starvation or hunger per region: `-002` 13–29, the neutral world 6–27.

**Unions.**
- 197 unions in `-002` (17–60), 191 in the neutral world (21–49) and 1,036 local.
- Among unpartnered adults aged 16–45 at the end, the share not seeking a partner was:
  - 0–67 % by region in `-002`;
  - 14–70 % in the neutral world;
  - 0 everywhere in the local world.

**Food security.**
- Famine raised most of the situations that called for a decision:
  - 29,558 of 31,939 in `-002` (93 %);
  - 28,778 of 31,357 in the neutral world (92 %);
  - 54,158 of 56,037 in the local world (97 %).
- Hunger was the subject of 239 of `-002`'s 419 life requests to the model, and of 262 of the neutral world's
  420.
- The food reserve aimed for at the end: 90–121 days by region in `-002`, 83–118 in the neutral world, and
  28–34 in the local world.

**Policies at the end** (mean over living adults, range across regions):

| Policy | `-002` | `v3-null-hybrid` | Local |
|---|---|---|---|
| Honesty (0–10) | 9.5–10 | 9.8–10 | 5.9–7.0 |
| Sharing with neighbours (0–10) | 4.1–7.1 (mean 5.2) | 2.2–5.4 (mean 3.9) | 3.6–4.3 |
| Sharing with strangers (0–10) | 1.0–3.5 (mean 1.9) | 0.9–2.1 (mean 1.5) | 1.3–2.4 |
| Food reserve aimed for (days) | 90–121 | 83–118 | 28–34 |

**Cooperation.**
- Trade exchanges: 1,153 in `-002` (0–352; the buddhist society traded none), 1,570 in the neutral world
  (112–360) and about 2,374 local. [Branch: 1,181.]
- Policies on sharing are in the table above.

**Conflict.**
- No raid, dispute or violent death in either model-driven world in 100 years.
- The local world had three raids within peoples and one violent death (historical archive §12).
- No people met another in any pre-registered run, and in neither model-driven world did anyone explore after
  year 60.

**Institutions.** 36 founded in `-002` (3–11 by region), 41 in the neutral world (4–12) and 48 local. [Branch:
39.]

**Knowledge and technology.**
- Distinct technologies discovered: 12 in `-002`, 14 in the neutral world and 13 local.
- By region: 5–10 in `-002` (mean 7.7), 5–14 in the neutral world (mean 9.5).
- Every society of both model-driven worlds discovered cultivation within its first five years. Under the local
  rules it came in years 4–39, depending on the region.
- Writing arose in one `-002` society (r6, year 45) and in four neutral ones (r1, r5, r4 and r6, in years
  27–53).
- Texts written: 57 in `-002`, 262 in the neutral world and 47 local.

## 4. The pre-registered comparisons

The contrasts are computed by `scripts/v3_null_hybrid_compare.py` from the per-region measures, and every measure
is in [contrasts.md](contrasts.md). None was dropped.

**C1, architecture at a fixed curriculum** (`v3-null-hybrid` against `v3-null-local`, means per region):
- population at the end, 46 against 379;
- births, 144 against 780;
- unions, 32 against 173;
- honesty, 9.9 against 6.5;
- food reserve aimed for, 96 against 31 days;
- unpartnered young adults not seeking a partner, 49 % against 0 %;
- technologies, 9.5 against 7.2;
- trades, 262 against 396;
- raids, 0 against 0.5.

**C5, architecture at six curricula** (`-002` against `v3-chronicles-local`). The same pattern, already reported
in the earlier report §2:
- population at the end, 51 against 379;
- honesty, 9.8 against 6.5;
- food reserve aimed for, 105 against 31 days.

**C2, chance under hybrid cognition.** The six neutral regions, all on the control curriculum, range as follows:
- population at the end, 15–93 (coefficient of variation 0.60);
- births, 83–242 (0.40);
- deaths, 88–169 (0.26);
- unions, 21–49 (0.37);
- trades, 112–360 (0.36);
- technologies, 5–14 (0.36);
- food reserve aimed for, 83–118 days (0.12).

**C3, six curricula against one.** For each measure, the number of `-002`'s regions outside the neutral world's
range, against the benchmark of about 1.7 expected by chance:

| Measure | Neutral range (CV) | `-002` range (CV) | Outside | Label |
|---|---|---|---|---|
| population at the end | 15–93 (0.60) | 4–136 (0.85) | 2: r2, r3 | compatible with chance |
| births | 83–242 (0.40) | 51–321 (0.58) | 2: r2, r3 | compatible with chance |
| deaths | 88–169 (0.26) | 67–205 (0.37) | 3: r2, r3, r5 | not reproduced by the neutral world |
| deaths from starvation or hunger | 6–27 (0.50) | 13–29 (0.27) | 2: r1, r4 | compatible with chance |
| deepest generation | 3–6 (0.26) | 2–5 (0.28) | 1: r2 | compatible with chance |
| technologies discovered | 5–14 (0.36) | 5–10 (0.23) | 0 | compatible with chance |
| institutions founded | 4–12 (0.36) | 3–11 (0.47) | 2: r2, r5 | compatible with chance |
| unions formed | 21–49 (0.37) | 17–60 (0.44) | 3: r2, r3, r5 | not reproduced by the neutral world |
| trade exchanges | 112–360 (0.36) | 0–352 (0.58) | 1: r2 | compatible with chance |
| raids | 0–0 | 0–0 | 0 | compatible with chance |
| honesty | 9.76–10 (0.01) | 9.52–10 (0.01) | 1: r4 | compatible with chance |
| sharing with neighbours | 2.21–5.43 (0.29) | 4.05–7.14 (0.21) | 2: r4, r6 | compatible with chance |
| sharing with strangers | 0.88–2.14 (0.31) | 1.00–3.45 (0.45) | 2: r4, r6 | compatible with chance |
| food reserve aimed for | 82.5–117.9 (0.12) | 89.9–120.5 (0.11) | 1: r2 | compatible with chance |
| not seeking a partner (%) | 14.3–70 (0.40) | 0–66.7 (0.85) | 1: r1 | compatible with chance |

Across the 15 measures, 23 of `-002`'s region values lie outside the neutral range: 1.5 per measure, against
the benchmark of 1.7. For the last measure one region in each run had no unpartnered adult aged 16–45 (`-002`
r2, neutral r6).

**C4, paired regions** (`-002`[k] minus `v3-null-hybrid`[k]). The r3 pair had identical inputs and measures the
model's sampling alone. For comparison, the last column gives the mean absolute difference between two neutral
regions.

| Measure | r1 | r2 | r3 (sampling only) | r4 | r5 | r6 | Two neutral regions |
|---|---|---|---|---|---|---|---|
| population at the end | −60 | −41 | **+96** | −3 | +2 | +32 | 36.9 |
| births | −113 | −64 | **+181** | −15 | 0 | +48 | 75.5 |
| deaths | −53 | −23 | **+85** | −12 | −2 | +16 | 39.7 |
| unions formed | −16 | −6 | **+31** | −9 | −4 | +10 | 14.9 |
| trade exchanges | −165 | −112 | **+193** | −107 | −138 | −88 | 122.7 |
| institutions founded | −4 | −3 | **+5** | −2 | −1 | 0 | 2.9 |
| technologies discovered | −3 | 0 | +5 | −5 | −3 | −5 | 4.5 |
| sharing with neighbours | +0.59 | +2.54 | −0.13 | +2.89 | −1.37 | +2.71 | 1.56 |
| sharing with strangers | −0.22 | +0.12 | +0.42 | +1.31 | −0.69 | +1.45 | 0.63 |
| not seeking a partner (%) | −70 | — | +9.6 | −41 | +5.7 | — | 25.9 |

On six measures (bold), the r3 pair's difference is the largest of the six pairs. It exceeds the typical
difference between two neutral regions by 1.6–2.6 times.

## 5. Interpretation

The protocol's rules (§6) sort every finding into one of five kinds. None is a measured effect of philosophy.

### 5.1 Associated with the cognitive architecture

The two model-driven worlds resemble each other, and both differ from the two local-rules worlds, whatever the
curriculum (C1, C5).
- **Size.** About 300 people against 2,276, with about a fifth of the births and unions.
- **Policies.**
  - honesty near 10 against 6.5;
  - food reserves aimed for of 83–121 days against 28–34;
  - up to 70 % of a region's unpartnered young adults not seeking a partner, against none.
- **Conflict.** No raid, against three.
- **Hunger.** Deaths from starvation or hunger: 103–131 against 301.
- **Cultivation.** Every model-driven society discovered it within five years; under the local rules it took
  4–39 years.

These differences are associated with the cognitive architecture as a whole: the model, its prompts and the
routing together. The protocol attributes them to no single component.

### 5.2 Stochastic variation: chance and model sampling

- **Chance under the model** (C2). Six societies with the same founders, land, shocks and curriculum ended
  between 15 and 93 people.
  - One lost a third of its people in a famine and partly recovered.
  - Two declined over fifty years.
  - The spread is wider than under the local rules (coefficient of variation 0.60 against 0.49), at an eighth
    of the population.
- **The model's sampling alone** (C4, r3). Identical inputs, and the model's sampling as the only source of
  difference, produced the largest divergence of any pair:
  - 136 people against 40;
  - 321 births against 140;
  - 60 unions against 29.

  By the protocol's rule, the model's sampling alone is a large source of divergence. The two runs' replies
  in r3 differed from the first day. Historical archive §10.1 follows one founder whose reply on day 120
  differed in one field.
- **What this means for `-002`.** Its regions differ by curriculum and by sampling at once. A difference
  between two of its regions that is no larger than the r3 pair says nothing about the curricula.

### 5.3 Candidate philosophical differences

A region's value is a candidate only if it lies outside the neutral range, on a measure where `-002`'s spread is
the wider, and with a paired difference larger than r3's (protocol §6). Three values qualify. They are
hypotheses for replication, not established effects.

| Region | Measure | `-002` | Neutral, same region | Neutral range | r3 pair |
|---|---|---|---|---|---|
| r4 (dharmic) | sharing with strangers (0–10) | 3.45 (42 adults) | 2.14 | 0.88–2.14 | +0.42 |
| r6 (machiavellian) | sharing with strangers (0–10) | 2.39 (44 adults) | 0.94 | 0.88–2.14 | +0.42 |
| r1 (stoic) | unpartnered adults 16–45 not seeking a partner | 0 of 7 (0 %) | 14 of 20 (70 %) | 14–70 % | +9.6 points |

Reasons for caution:
- **Few observations.** The r1 value rests on seven people.
- **Imitation.** Policies pass from role models to the young with small changes, so the adults of one society
  are not independent observations.
- **Close to the edge.** r6's value (2.39) lies just above the top of the neutral range (2.14).
- **Never exercised.** Sharing with strangers is a stated policy only: no stranger was ever met.

With 90 region-measure pairs examined, some values meeting the three conditions are to be expected even if no
curriculum mattered. The protocol therefore treats them as hypotheses only.

### 5.4 Imposed by the world's mechanics

These patterns appear in every run, whatever the curriculum and the cognition. `v3-null-hybrid` shows each of them.

- **Famine dominates.** It raised:
  - 29,558 of the 31,939 situations in `-002` (93 %);
  - 28,778 of 31,357 in the neutral world (92 %);
  - 54,158 of 56,037 in each local-rules run (97 %).

  Most life requests to the model were about hunger: 239 of 419 in `-002` and 262 of 420 in the neutral world.
- **No natural contact.** No people met another in any pre-registered run, and in neither model-driven world did
  anyone explore after year 60. Every founding site is inland, so no boat could be built. Exploration reveals
  the nearest unknown land first, about 12 tiles a trip, and hundreds of unmapped tiles lay between neighbours. The pre-registered question about conduct towards strangers cannot
  be answered from these runs.
- **Laya never acted.** The model-driven worlds had no raid at all. In the local world a raid raises a conflict
  situation only for a defender whose policy lists "conflict" as a reason to reconsider, and no one's did. The
  acting category was never exercised (§7).

### 5.5 Unresolved

- **Whether `-002`'s wider spread reflects its curricula.** On population, births, deaths and unions, `-002`'s
  regions vary more than the neutral world's. But the neutral range is one draw of chance, and the r3 pair shows
  that the model's sampling alone moves a society further than that range allows. Deciding the question needs
  several neutral worlds or several seeds (Season Two backlog §A).
- **The two "not reproduced" measures** (deaths, unions). Their regions outside the range are r2, r3 and r5, and
  r3 shares the neutral world's curriculum.
- **Sharing with neighbours.** It is higher in `-002` on average (5.2 against 3.9), and higher in four of the six
  pairs by more than the r3 pair. The rules compare spread and regions outside the range, not levels, and by them
  the measure is compatible with chance. The difference in level is not settled.
- **Writing.** Writing arose in four neutral societies and in one of `-002`'s, with 262 texts against 57. It is
  not a pre-registered measure. Technologies discovered, which is one, shows nothing outside the neutral
  range.
- **The persona.** Every person speaks through the same assistant model. The founders' first reflections are
  close in theme whatever the curriculum (historical archive §1). How far the shared persona flattens the
  curricula was not measured.

## 6. The contact branch, apart

`v3-chronicles-002-contact` is exploratory: it was not pre-registered (ADR 0013, at the user's request) and is
never a baseline. It is reported here and in the earlier report (§5), and never pooled with the other runs.

- **What it is.** The branch shares `-002`'s recorded history up to the start of year 60. It was meant to differ
  in one rule only: when the passes open, each settlement hears of its nearest foreign settlement. The six
  neighbouring pairs were introduced at path distances of 212–216.
- **A second, unintended difference.** The branch starts by resuming a checkpoint, and it ran before the resume
  defect was fixed (§2). Its first event that differs from `-002` comes on the first day of year 60, before any
  contact event: the priorities a young stoic copied from a role model. The branch is therefore `-002` with
  contact *and* with differently drawn imitations from year 60 on.
- **With the fixed code.** `-002` resumed from the same checkpoint without contact reproduces `-002`'s years
  60–62 exactly, so a branch made now would differ by the introduction alone. None was made: a new branch would
  be a new experiment (Season Two backlog, item 14).
- **Deliberation.** Twelve leaders and elders were asked through the model how to receive the news, in 14
  requests (8 Sol, 6 Astra); Zamimi of r2 was asked three times. Every reply chose cautious, witnessed exchange
  and negotiation, and none chose hostility. Their
  reasons came from their own lives (historical archive §9).
- **What followed.**
  - 19 exchanges between peoples, in 10 of the years 71–100, on four of the six borders. Typically craft goods
    or stone went one way and food the other.
  - One reciprocal transfer of technique through trade (year 81, control and dharmic: weaving and pottery).
  - No raid, dispute, treaty or marriage between peoples.
- **Effect on the world.**
  - Population by region equalled `-002`'s through year 69 and differed afterwards by up to 9 people in a region.
    At the end of the horizon the branch had 309 people against 304; control had 145 against 136.
  - Over the century the branch had 905 births against 901, 1,181 trades against 1,153 and 39 institutions
    founded against 36.
  - None of this is attributed to contact. The branch differs from `-002` by the resume defect from its first
    day, and once any count differs the random draws differ.
- **Why contact stayed thin.**
  - Barter between peoples needs each side to want what the other has spare, and most households' only surplus
    was food.
  - Unions need settlements within 150.
  - Beliefs and techniques cross only along exchanges, and the beliefs about strangers mostly died with the
    elders who formed them: of the 12 people who deliberated, 8 died within 15 years.

## 7. Laya: authoritative decisions and shadow evaluations

Laya (`convaiinnovations/laya`, revision `55cf4c4…`, SHA-256 `891102d3…`) has two roles, and the records keep
them apart.

- **Authoritative.** Laya may decide a `conflict_response` situation in place of the local rule, only at
  confidence 0.6 or more, and at most twice per region per month. A record is authoritative when it is acting
  and not abstained.
- **Shadow.** Laya scores `belief_stance` (accept, qualify or reject a belief) at most once per region per
  month, and the score is never applied. Its accept rates had differed by curriculum beyond the noise band in
  the pre-launch evaluation, so the protocol kept it in shadow. A shadow evaluation below confidence 0.6 is
  recorded as abstained.

| Run | Authoritative decisions | Abstentions in the acting category | Shadow evaluations | Shadow abstentions | Shadow agreement with the local rule |
|---|---|---|---|---|---|
| `v3-chronicles-002` | 0 | 0 | 6,472 | 7.2 % | 16.0 % |
| `v3-null-hybrid` | 0 | 0 | 6,701 | 8.4 % | 15.3 % |
| `v3-chronicles-local` | 0 | 0 | 5,921 | 18.0 % | 19.5 % |
| `v3-null-local` | 0 | 0 | 5,921 | 15.2 % | 6.0 % |
| `v3-chronicles-002-contact` | 0 | 0 | 6,527 | 7.6 % | 15.3 % |

Agreement is counted over the shadow evaluations that did not abstain, as the evaluator's Laya gate counts it.

- **Laya made no authoritative decision in any run.** No conflict situation reached it (§5.4), so the
  pre-registered acting category was never exercised and nothing in any history was decided by Laya.
- **Its shadow scores did respond to the curricula.** `-local` and `v3-null-local` are the same history, event
  for event, apart from the text of the beliefs formed in education. Laya's shadow agreement with the local rule
  was 19.5 % in one and 6.0 % in the other. This is the only trace the curricula left in the local-rules runs,
  and it changed nothing, because shadow scores are never applied.
- **In the dashboard** (`ethosutra live`, or `ethosutra replay RUN`), the Cognition tab labels every Laya
  record *shadow*, *abstained* or *authoritative*.

## 8. Limitations

The protocol's own limitations (v3-chronicles §7) all apply:
- deterministic rules shape most of life;
- each person makes few model calls;
- every person speaks through the same assistant persona;
- founder traits are identical;
- option sets are fixed;
- the curricula are not anonymized;
- there is one history per treatment.

Found during Season One:
- **Contact was not reachable**, and this was not checked before launch (§5.4).
- **Laya could not act** (§7). The validity of its conflict category was never tested in place: its calibration
  items are worded differently from the engine's conflict prompts, and no treatment-sensitivity probe was run
  for it.
- **The local twin was blind to the treatment.** Under the local rules a curriculum is only belief text that no
  rule reads (§1).
- **The resume defect** (§2). It touches `-local`'s year 100 and the contact branch. It is fixed, but those two
  histories were drawn the old way, and re-executing them needs the code recorded in their manifests.
- **Scale.** The local-rules worlds grow to 2,276 people, while the hybrid worlds stay near 300. Relative
  variation from chance is larger in small populations, so only a neutral world under the same cognition is a
  fair baseline for `-002`.
- **One neutral world.** `v3-null-hybrid` gives one draw of the chance spread under hybrid cognition, not its
  distribution. Its six regions' range is the benchmark, and a seventh region would fall outside it by chance
  with probability 2/7.
- **No threshold for "model sampling".** The protocol says the report notes when r3's pair differs about as
  much as regions differ from each other, but it fixed no threshold. The numbers are reported (§4), and the
  judgement is stated as a judgement.
- **The neutral world restarted on day 0.** It was paused by the budget guard during the education phase and
  restarted from genesis, reusing its 94 stored replies (§2). The second session's code differed only in dashboard
  files.
- **Small denominators.** The share of unpartnered adults not seeking a partner rests on 0 to 30 people per
  region. Policy means are averaged over adults who copied one another, so they are not independent
  observations.

## 9. Reproduction

Everything below runs locally. Only `chronicles start`, `resume` and `branch` make model requests, and only
with a hybrid config. Any new run needs the user's authorization and the allowance.

```
uv sync
# Laya weights: %LOCALAPPDATA%\ethosutra\models\laya-55cf4c4 (revision 55cf4c4…, SHA-256 891102d3…)

# integrity of a finished run (no model calls)
uv run ethosutra chronicles evaluate RUN
uv run ethosutra chronicles verify RUN --years 10
uv run python scripts/v3_resume_check.py RUN AT_YEAR [YEARS]

# explore and replay (read-only)
uv run ethosutra replay RUN
uv run ethosutra live --open

# the Season One evidence, tables and comparisons
uv run python scripts/v3_chronicle_evidence.py v3-chronicles-002 v3-null-hybrid v3-chronicles-local \
    v3-null-local v3-chronicles-002-contact --out research/season-one/evidence
uv run python scripts/v3_compare.py v3-chronicles-002 v3-null-hybrid v3-chronicles-local v3-null-local \
    v3-chronicles-002-contact --out research/season-one/evidence/comparison.json
uv run python scripts/v3_null_hybrid_compare.py research/season-one/evidence/comparison.json \
    --out research/season-one/evidence/contrasts.json --md research/season-one/contrasts.md
uv run python scripts/v3_season_tables.py --comparison research/season-one/evidence/comparison.json \
    --out research/season-one/tables.md
uv run python scripts/v3_season_timeline.py --out research/season-one/timeline.md
uv run python scripts/v3_check_citations.py research/season-one/historical-archive.md
```

The run archives are not in Git (`artifacts/runs` is ignored). The Season One snapshot
(`scripts/season_one_snapshot.py`) keeps them, together with the source at the `season-one` tag, the Laya
weights and the environment. It was written to `<the Season One snapshot directory>` on this machine, outside the repository, with a
`SHA256SUMS` file covering every part; `RESTORE.md` there explains how to restore it. A copy on separate media
is the user's to make.

## 10. Files

- **Runs.** `artifacts/runs/v3/<run>/`: the archive, the manifest, `evaluation/gates.json`, `outcomes.json` and
  `summary.md`.
- **This folder.**
  - [tables.md](tables.md) and [contrasts.md](contrasts.md), generated;
  - [timeline.md](timeline.md), generated, with event citations;
  - [historical-archive.md](historical-archive.md), every story cited to recorded events;
  - `evidence/`: one JSON per run, `comparison.json` and `contrasts.json`, indexed with checksums in
    [README.md](README.md).
- **Citations.** Events are cited as `[CODE #seq]`. CODE is 002, HYB, LOC, NUL or BR, and `#seq` is the event's
  sequence number in that run's archive. `scripts/v3_check_citations.py` checks that every cited event exists
  and that every quoted reply occurs verbatim.
