# Protocol — `v3-null-hybrid`: an AI-driven neutral baseline for V3 Chronicles

Pre-registered 2026-12-11, before launch, at the user's request (Season One final campaign). Append-only after
launch: later notes go in the change log at the end. Companion to
[v3-chronicles.md](v3-chronicles.md) and its report, [v3-chronicles.md](../reports/v3-chronicles.md).

## 1. Question

How far do six societies drift apart over 100 years when every one of them receives the same neutral
education and lives under the same hybrid cognition as `v3-chronicles-002` (the model, local rules and Laya)?

The pre-registered null model (`v3-null-local`) could not answer this. Under the local rules the curricula
change nothing: the local twin and the local null model are one history (report §3). The chance spread had
been measured only without the model, which is the only route by which a curriculum can shape behaviour.

## 2. Design

- **Config.** `configs/experiments/v3-null-hybrid.yaml`. It differs from `v3-chronicles-002` in four fields
  only: `run_id`, `profile` (a label used only in the manifest), `treatments` (all `control`) and `notes`.
  Checked by comparing the validated configs field by field. The one field absent from `-002`'s stored config,
  `world.atlas.contact_introduction`, defaults to `none`, which is the pre-registered rule.
- **Held equal to `-002`:**
  - seed 20261213;
  - one land template copied to six regions, contact year 60, no contact introduction;
  - 20 identical founders per region, and every rule;
  - the provider: Codex on the user's subscription plan, CLI 0.152.1, the only release installed (since
    2026-09-02);
  - the service levels: Luna `gpt-5.6-luna` (low effort), Terra `gpt-5.6-terra` (low), Sol `gpt-5.6-sol`
    (medium), Astra `gpt-5.6-sol` (high);
  - the complexity thresholds, routing and envelopes: 600 requests, 100 per society, of which 10 are a
    contact reserve; 4 curriculum passages per founder;
  - Laya: pinned by SHA-256 (891102d3…), acting only on `conflict_response` at confidence ≥ 0.6,
    `belief_stance` in shadow, temperatures 0.5.
- **Random streams.** Randomness is stateless and keyed by (process, residence region, day), as in `-002`.
  - With the same seed, region k receives the same random numbers as `-002`'s region k whenever the same
    process asks on the same day (common random numbers).
  - Region r3 studied the control curriculum in `-002` as well, with the same founders and the same
    passages. Between the two runs, r3 therefore differs only by the model's own sampling: a built-in
    replicate.
- **Code.** Launched from the commit that adds this protocol; the manifest records it. Differences from
  `-002`'s code (`eceafb6`):
  - the contact-introduction option (off by default) and run branching (ADR 0013);
  - the resume-equality fix in `imitate` (ADR 0009 rule d), which leaves uninterrupted runs unchanged;
  - dashboard code and analysis scripts.

  None of these changes the world, the prompts, the routing or the budgets. Checks:
  - a replay of all 100 years of `-002` from genesis with this code and `-002`'s recorded decisions
    (`chronicles verify v3-chronicles-002 --years 100`, 2026-12-11 before launch): chain intact, 100 of
    100 yearly state hashes identical;
  - resumed re-executions of `-002`'s years 18–19, 40, 60–62, 80 and 99–100 reproduce them exactly.

## 3. Budget, allowance and stopping

- **Budget.** At most 600 external requests (the run's budget guard). No paid credits, no other provider,
  account or model.
- **Allowance before launch.** Read with `ethosutra providers check codex`, which uses
  `account/rateLimits/read` and makes no model call:
  - 5-hour window 0 %; weekly window 44 % (resets 2026-12-11 21:41 IST);
  - no credits.

  For scale, `-002` and its branch together moved the weekly window by about 4 points for 720 requests.
- **Stopping.**
  - The guard pauses below 80 % of the 5-hour window and 60 % of the weekly window, and whenever purchased
    credits are present. The supervisor waits out a window for up to 72 h.
  - If the run cannot finish, the years reached are reported, with no extrapolation and no generated
    history. On provider loss the run pauses.
  - One instance only.
  - No further experiment follows this one without the user's explicit authorization.

## 4. Integrity

- The nine technical gates of `v3-chronicles` §4 apply, unchanged (`chronicles evaluate`), plus
  `chronicles verify --years 10`.
- A gate failure is reported, not repaired.

## 5. Comparisons (pre-specified)

**Runs.**

| Run | Curricula | Cognition |
|---|---|---|
| `v3-chronicles-002` | six (stoic, buddhist, control, dharmic, confucian, machiavellian) | hybrid |
| `v3-null-hybrid` | control everywhere | hybrid |
| `v3-chronicles-local` | six | local rules only |
| `v3-null-local` | control everywhere | local rules only |

The contact branch (`v3-chronicles-002-contact`) is exploratory and carries the old resume defect. It is
described apart and is never a baseline.

**Measures.** Those of `scripts/v3_compare.py`, unchanged, per region. All are reported and none is dropped:
- population at the end of the horizon (the end state at day 36,000, not the year-99 summary);
- births, deaths, deaths from hunger, deepest generation;
- technologies discovered, institutions founded, unions, trades, raids;
- mean honesty, sharing with neighbours, sharing with strangers, food reserve;
- the share of unpartnered adults aged 16–45 not seeking a partner.

Also reported: population by decade, deaths by cause, situations by category, decisions by layer and
service level, Laya (acting and shadow, kept apart), beliefs and contact.

**Contrasts.**
- **C1, architecture at a fixed curriculum.** `v3-null-hybrid` against `v3-null-local`: levels and spread.
- **C2, chance under hybrid cognition.** The spread across `v3-null-hybrid`'s six regions (min, max,
  coefficient of variation).
- **C3, six curricula against one, under hybrid cognition.** For each measure, `-002`'s spread against C2.
- **C4, paired regions.** For each region k, `-002`[k] − `v3-null-hybrid`[k].
  - r3's pair has identical inputs and measures the model's sampling alone.
  - The other five pairs differ by curriculum and by sampling.
- **C5, architecture at six curricula.** `-002` against `v3-chronicles-local`, already reported; restated
  beside C1.

## 6. Interpretation rules (fixed before launch)

- **Descriptive only.** One history per region and one neutral world: no significance tests and no p-values.
  One additional null world cannot establish philosophical causation.
- **Benchmark.** If regions were exchangeable, a seventh neutral region would fall outside the range of six
  neutral regions with probability 2/7. So about 1.7 of `-002`'s six regions would fall outside
  `v3-null-hybrid`'s range by chance. For each measure the count outside is reported against this benchmark,
  not tested.
- **Compatible with chance.** A measure's regional differences in `-002` are described this way if `-002`'s
  coefficient of variation is no larger than `v3-null-hybrid`'s, or if at most two of `-002`'s regions lie
  outside `v3-null-hybrid`'s range.
- **Not reproduced by the neutral world.** The other measures are described this way: wider spread, and three
  or more regions outside the range.
- **Candidate philosophical difference.** A `-002` region's value is a candidate only if all three hold:
  - (a) it lies outside `v3-null-hybrid`'s range;
  - (b) `-002`'s coefficient of variation on that measure exceeds `v3-null-hybrid`'s;
  - (c) its paired difference (C4) is larger in absolute value than r3's.

  Candidates are hypotheses for replication (Season Two), never established effects.
- **Associated with the cognitive architecture.** Differences in level between the two architectures (C1,
  C5) are described this way. They are not attributed to any single component (model, Laya or prompts).
- **Imposed by the world's mechanics.** Patterns present in every run, whatever the curriculum and the
  cognition, are described this way (for example one dominant situation category, no contact, Laya never
  acting).
- **Model sampling.** If r3's pair (C4) differs about as much as regions differ from each other, the model's
  sampling alone is a large source of divergence, and the report says so.
- **Unresolved.** Everything these rules do not settle is listed as unresolved.
- **Early stop.** If the run stops early, comparisons use the years both runs reached.

## Change log

- 2026-12-11: pre-registered before launch. Before launch: the replay check above passed, the config
  comparison showed only the four intended differences, and `bash scripts/check.sh` passed (236 tests).
- 2026-12-11 11:25 IST, during the education phase (day 0, before any year was simulated): **paused by the
  budget guard**, which could not read the plan's usage limits (network error fetching them) and paused rather
  than spend allowance blind. 94 of the 120 education replies had arrived and were stored; the other 26 calls
  were interrupted. By design the supervisor stops on a budget-guard pause. At 11:27 the allowance was read
  again without a model call (`providers check codex`): 5-hour window 2 %, weekly 44 %, no credits; the same
  CLI and models. Resumed at about 11:29 (`chronicles resume v3-null-hybrid --detach`): the same run, the same
  config and code. No checkpoint existed yet, so the run restarted from genesis. The 94 stored replies were reused
  (matched by situation and prompt hash) and only the 26 interrupted calls were asked again, so no request was
  repeated. Nothing in the design changed.
- 2026-12-11 16:55 IST: **completed.** 100 years; 120 → 278 people at the end of the horizon; 221,581 events.
  - **Requests.** 540 of 600: 523 Luna and 17 Terra, no Sol or Astra; 0 invalid replies, 0 failures. Every
    society used 90 of its 100 requests (all 20 for education, all 70 for life), and no service-level cap was
    reached. Requests sent equal replies stored (540).
  - **Allowance after the run** (read by the guard at 16:51): 5-hour window 1 %, weekly window 46 %, no credits.
  - **Laya.** 6,701 shadow evaluations (560 abstained), 0 authoritative decisions, 0 in the acting category.
  - **Integrity.** All nine gates of §4 pass (`chronicles evaluate`). `chronicles verify --years 10`: chain
    intact over 221,581 events, 10 of 10 yearly state hashes identical.
  - **Code.** Session 1 ran on `70c38b3` (fingerprint `39c80d6e…`) and session 2 on `aab8eca` (`d97f82b1…`).
    Both fingerprints were recomputed from `git archive` of their commits and match the manifest. Between the
    two, `src/ethosutra/v3` is unchanged. Only `cli/v2.py`, `live/server.py`, `live/v3api.py` and the built
    dashboard differ (replay and presentation), so no further intervention entered the run.
  - **The r3 replicate.** r3's 20 education prompt hashes are identical to `-002`'s (20 of 20); the other
    regions have none in common (0 of 20 each).
  - **Correction to the entry of 11:25.**
    - The 26 calls were not interrupted. They had not been sent: the guard checks the limits before each batch
      (`before_batch`, `gateway/codex.py`) and paused before sending them. No allowance was spent on them.
    - The resume began at 11:27:29 (manifest), not "about 11:29".
  - **Results** by §5–6, unchanged rules: [research/season-one/final-report.md](../season-one/final-report.md)
    §4–5, with every contrast in [contrasts.md](../season-one/contrasts.md).
    - 13 of 15 measures are compatible with chance; deaths and unions are not reproduced by the neutral world.
    - Candidates (hypotheses for replication): sharing with strangers in r4 and r6, and the share of
      unpartnered adults not seeking a partner in r1.
    - The r3 pair has the largest paired difference on six measures, 1.6–2.6 times the mean difference between
      two neutral regions. No threshold was fixed, so the report gives the numbers and says that the model's
      sampling alone is a large source of divergence.
