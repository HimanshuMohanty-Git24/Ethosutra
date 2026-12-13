# Protocol V3 — Chronicles: six matched societies over a century

_Pre-registered 2026-12-09, before the Chronicles run (`v3-chronicles-001`) started. The V2 protocol
([v2-cli-cognition.md](v2-cli-cognition.md)) and its conclusions are unchanged. Changes after the start
are recorded in the change log at the end, with time and reason._

## 1. Question

When the founders of six otherwise matched societies study different philosophical curricula, and their
descendants live under the same physical rules, do the societies' multigenerational histories differ? If
they do, how do the differences appear in population, livelihood, sharing, institutions, conflict,
knowledge, belief lineage, and conduct towards strangers after contact?

This is exploratory and descriptive. **No outcome is predicted or preferred.** Extinction, no government,
little communication or no conflict are results, not failures. Each society is one history in one world.
Differences between regions are single observations and are not estimates of treatment effects.
Nothing here is a claim about real traditions, real peoples or the superiority of any philosophy.

## 2. Design

- **Treatments.** `dharmic`, `buddhist`, `stoic`, `confucian`, `machiavellian` and `control`, one per
  region. The only treatment-dependent input is each founder's curriculum: 4 passages drawn from the
  treatment's pool in the corpus. `control` draws from the neutral pool. Passages are not anonymized, as in
  V2. Treatment labels never reach the engine, prompts or payloads: the engine sees region indices only.
- **Assignment.** Treatments are sorted by `sha256("v3-chronicles-assignment:<seed>:<treatment>")`, giving
  region r1 … r6 = stoic, buddhist, control, dharmic, confucian, machiavellian for seed 20261213.
- **World.** A procedural atlas of six identical regions in a ring around a central sea. Every region is
  the same template with the same founding site. The links between neighbouring regions (mountain passes
  and coast) become passable only from the contact year. The seed is 20261213; all tuning used other seeds
  (20261209 and the test seeds).
- **Founders.** 20 per society, generated identically in every region: names, sexes, ages, traits and
  skills. Only the region tag differs.
- **Horizon and contact.** 100 simulated years. Passes and sea open at the start of year 60. Whether and
  when peoples meet depends on exploration, migration and seafaring by the agents. Contact is never forced.
- **Time (CHRONOS).** An integer day clock (360-day year). Continuous processes are exact
  piecewise-linear lazy integrals. Thresholds, deaths, conceptions, infections and completions are
  scheduled in closed form. The reference mode, which rebases daily and scans thresholds, produces
  identical state hashes (§4).

## 3. Cognition (MANAS) and budget

- **Local layer.** Household planning and production, sharing, exchange, unions, transmission,
  exploration, migration, institutions and conflict follow deterministic, treatment-neutral rules,
  parameterised by each person's **declarative policy**. Policies are bounded fields validated by a
  schema; they are never code.
- **Situations.** Life events raise situations scored by `category base + (stakes−50)/4 +
  (novelty−50)/5`. Categories: education, coming of age, decade, famine, bereavement, migration,
  institution, leadership, conflict, discovery, contact. External escalation is deterministic and the
  same for every society:
  - **education:** every founder on day 0 (Luna);
  - **life events:** score ≥ 45, at most one call per society per month, from a life envelope released
    in equal tenths per decade;
  - **contact:** a reserved per-society pool;
  - **service level by score:** Luna < 60 ≤ Terra < 75 ≤ Sol < 92 ≤ Astra, each capped per society;
  - **ties:** broken by the hash of the situation id.

  Everything else is decided locally.
- **Envelopes (equal for every society).** The external budget is 600 requests: 100 per society, made up
  of 20 education calls, 10 for contact and 70 for life events. Service-level caps per society are Terra
  10, Sol 5 and Astra 1; Luna is limited only by the envelopes. Unused calls are not moved between
  societies.
- **Models** (Codex, the user's plan, found by the bounded probe on 2026-12-09,
  `research/reports/v3-provider-probe.json`):

  | Level | Model | Reasoning effort |
  |---|---|---|
  | Luna | `gpt-5.6-luna` | low |
  | Terra | `gpt-5.6-terra` | low |
  | Sol | `gpt-5.6-sol` | medium |
  | Astra | `gpt-5.6-sol` | high |

  Concurrency is 2 and requests start at least 24 s apart. The allowance guard pauses at 80 % of the
  5-hour window and 60 % of the weekly window, and whenever purchased credits are present.
- **Model output.** Model output is untrusted. Beliefs, policies and institution charters are
  re-validated. An invalid output is recorded and replaced by the local decision.
- **Laya** (`convaiinnovations/laya`, revision 55cf4c4…, sha256 891102d3…): acts only on
  `conflict_response`, which passed the shadow evaluation (`research/reports/laya-evaluation.md`). It
  acts only at confidence ≥ 0.6, at most 2 acting calls per region per month. `belief_stance` is scored in
  **shadow only**, at most 1 per region per month, never acting, because its accept rates differed by
  treatment beyond the noise band (0.63–1.00). Other categories failed and are not used.
- **Provider loss.** On a provider pause, the run pauses and resumes from its last checkpoint. Recorded
  decisions are replayed and never asked again. A failed call made after the last checkpoint is asked again
  on resume. Allowance windows and outages are waited out by the supervisor (`chronicles start`). The run
  never switches model, provider or account to get round a limit.
- **Local-only condition** (pre-specified). If the external budget or the allowance cannot be had within
  72 hours of supervisor waiting, the run stops where it is and is reported as such. It is not continued
  on local cognition under the same name. The local-only twins in §6 are separate runs.

## 4. Technical integrity gates

A run is a valid record only if all of these pass (`ethosutra chronicles evaluate`, `verify`):

1. **Event chain.** Every stored event is hash-linked, and the chain verifies.
2. **Checkpoints.** Every checkpoint reproduces its stored state hash.
3. **Conservation.** At every checkpoint:
   - goods: stores + treasuries = discrete ledger + integrated inflows − outflows;
   - wild stocks: stock = initial + ledger − integrated extraction;
   - extraction equals production for each resource.
4. **No impossible state.** No store, stock or bodily reserve outside its bounds.
5. **Isolation before contact.** Before year 60 no one lives outside their region, holds a belief from
   another region, or knows a settlement of another region.
6. **Lineage and technology.** Parents exist and were born before their children; mothers are female; no
   one knows a technology without its prerequisites.
7. **Cognitive envelopes.** Total external calls ≤ 600, and no society exceeds its education, contact,
   life or service-level envelopes.
8. **Laya confinement.** No acting Laya decision outside `conflict_response`; no month above its caps.
9. **Replay.** A re-run from genesis with the recorded decisions reproduces the yearly state hashes, for
   at least the first 10 years.

Engineering readiness was established before launch. It is not part of the experiment.
- Unit and world tests (`tests/v3`):
  - adaptive = reference
  - determinism
  - conservation
  - isolation under changed curricula
  - matched starts
  - resume
  - tamper detection
  - lineage
  - pregnancies
  - prerequisites
  - materials
  - pathfinding that never enters water
  - no contact before the contact year
- A 25-year local Genesis verification.
- A 10-year reference-vs-adaptive comparison with the yearly hashes compared.
- A bounded genuine-inference smoke run.

## 5. Behavioural outcome measures (descriptive)

Per region, by year where meaningful, from `outcomes.json` and `summary.md`. Treatment labels are attached
only in the evaluation:

- **Demography.** Population, births, deaths by cause, mean adult age at death, generations reached,
  survival or extinction.
- **Livelihood and knowledge.**
  - livelihood: activity shares, farming and herding adoption;
  - technology: discoveries with years, knowers;
  - literacy and texts.
- **Sharing and exchange.** Food gifts, loans and repayments, institutional relief, barter and market
  exchange; after contact, exchange between peoples.
- **Institutions.** Founding, provisions, leadership, sanctions, inheritance, rejection and dissolution;
  leaders.
- **Conflict.** Disputes and how they were resolved, raids and violence.
- **Belief lineage.**
  - formation: beliefs formed, by source (education, reflection, local);
  - spread and loss: adoption by route, drift and loss;
  - structure: lineage depth, beliefs from other regions after contact.
- **Policies.** Distributions of policy fields by generation, which shows how sensitive policy is to
  beliefs.
- **Cognition.** Situations by category; decisions by layer and service level; invalid outputs. For Laya:
  agreement between shadow and local choices, and abstentions.
- **Contact.** First contacts (when, how, between whom); trade, unions and conflict between peoples.

Behavioural diversity is described by comparing these profiles across regions against two baselines:
- the **null model**: six regions with identical (control) curricula under local cognition, the variation
  expected from chance alone;
- the **local-only twin**: the same world and assignment with no external cognition.

The comparison is qualitative and descriptive. No significance tests are run on one history per region.

## 6. Runs

| Run | Purpose | Cognition | Cost |
|---|---|---|---|
| `v3-genesis-local` (seed 20261209, 25 years) | Readiness check | local | none |
| `v3-reference` / `v3-reference-adaptive` (10 years) | Time-aggregation check | local | none |
| `v3-smoke-external` (seed 20261211, 2 founders per society, 2 years, contact in year 1, budget ≤ 30) | Path check | external + Laya | ≤ 30 requests |
| **`v3-chronicles-001`** (seed 20261213, 100 years) | The experiment | external + Laya | ≤ 600 requests |
| `v3-chronicles-local` (same seed and assignment) | Local-only twin | local + Laya | none |
| `v3-null-local` (same seed, every region `control`) | Chance baseline | local + Laya | none |

If the full Chronicles run cannot finish within the allowance, the years reached are reported as such.
The run is never extrapolated, and no history is generated to fill the gap.

## 7. Known influences on outcomes (limitations)

- **Deterministic rules shape most of life.** These include production returns, demography,
  sharing thresholds and migration triggers. Philosophy can act only through policies, beliefs and the
  rare external deliberation. The rules were calibrated (on seed 20261209) for viable but fragile
  societies.
- **Cognitive abstraction.** Most individuals never consult a model. External calls (≤ 100 per society
  per century) concentrate on founders and high-stakes moments.
- **Model alignment.** Codex models share an assistant persona that may pull every society towards
  similar cooperative answers whatever the curriculum (seen in V2 and in the probe).
- **Personality distributions.** Founder traits are the same in every region. Children inherit traits
  with noise from shared processes, so trait drift can differ by chance.
- **Candidate generation.** Laya and local rules choose among fixed option sets that were written by the
  designers.
- **Curricula.** Passages are not anonymized. Names and vocabulary can tell a model which tradition it
  reads.
- **One world, one history per treatment.** Chance (shocks are shared by all regions, but demographic and
  behavioural randomness is drawn per region) can produce large differences. The null model estimates how
  large.

## Change log

- 2026-12-09: pre-registered before launch.
- 2026-12-09, before launch. The readiness checks found engine defects that make a resumed run differ from an
  uninterrupted one. None of them changed a rule, parameter, envelope or prompt of this design. Fixed (ADR
  0009):
  - (a) a crossing due on the checkpoint day is kept when the schedule is rebuilt, including the
    nutrition-band target;
  - (b) superseded fecundity and nursing timers are no-ops;
  - (c) cell versions come from one clock per table, so a stale crossing can never revive.

  After the fixes:
  - `v3-reference` and `v3-reference-adaptive` give identical yearly state hashes and event counts for all
    10 years;
  - resuming from years 4 and 5 reproduces year 6 exactly in both time modes.

  The gate checker (§4.4) now recognises a value that leaves its bounds on the checkpoint day itself, which
  that day's scheduled event settles. It had been reading a re-based cell.
- 2026-12-09, before launch. Chronicles and both local twins write a checkpoint every simulated year
  instead of every 5 years. This gives finer observatory state views and shorter re-execution on resume. A
  checkpoint does not change history (resume equality above). The genuine-inference smoke run is
  `v3-smoke-external`, engineering test data. Its contact year is 1, so that the contact path runs within
  its 2 years.
- 2026-12-09, before launch. Readiness with genuine inference (engineering test data, not results):
  - `v3-smoke-external` completed 2 years: 12 of 12 education calls were parsed, validated and applied; Laya
    made 77 shadow-only `belief_stance` evaluations within its caps; the chain verifies.
  - No life situation reached the external layer in those 2 years. The life path was therefore probed
    separately (`scripts/v3_life_probe.py`, `research/reports/v3-life-path-probe.json`). One situation per
    category was raised in a throwaway copy of the `v3-genesis-local` year-10 checkpoint and sent through the
    production router and caller: famine and coming of age went to Luna, institution and leadership to
    Terra, conflict to Sol and contact to Astra. All 6 replies were parsed, validated and applied.
  - The 18 calls moved the 5-hour window from 0 % to 2 % and left the weekly window at 40 %.
  - `v3-genesis-local` (25 years) completed and passes every gate.
- 2026-12-09 12:00 IST, after the first launch. **`v3-chronicles-001` stopped; the experiment is relaunched
  as `v3-chronicles-002` with the same seed and design.**
  - **Why.** An independent read of the code, made while `-001` was still on day 0 (its 120 education calls),
    found defects that make the world itself wrong:
    - restitution in disputes always flowed to the household with the smaller id, whoever was wronged;
    - pottery, writing and metallurgy could never be researched, because nothing gathered clay or ore for
      research. In the 25-year Genesis run no one ever started them.
  - **What was observed.** `-001` was stopped at the next month boundary, before any life situation. No
    outcome of `-001` was observed or used. Its archive is kept as recorded.
  - **Fixes** (behaviour; none uses a treatment label; regression tests in `tests/v3/test_v3_fixes.py`):
    - (1) the wronged household responds and receives restitution; raid spoils go to hungry households in
      turn;
    - (2) a household gathers the first missing material (wood, stone, clay, ore) of a research topic its
      working members cannot yet afford: the first such topic among its learning objectives, else the one
      closest to affordable. The value is scaled by its knowledge priority, and affordable topics do not
      block it. Mining can now be planned;
    - (3) only occasions that can lead to deliberation remain in `reconsider_when`: "decade" situations are
      now raised every tenth year for adults who chose that occasion; "contact" was removed (the group's
      speaker always deliberates on contact), and "bereavement" and "discovery" were removed (they score
      below the deliberation threshold, so choosing them had no effect). The default is famine;
    - (4) life prompts include the person's long-term goals. The policy guide describes `share_strangers` as
      goodwill towards other communities and `risk_tolerance` as willingness to leave for new land and take
      chances, which are their effects. `learning_objectives` offers only researchable technologies (skill
      names had no effect). The institution prompt explains each inheritance option;
    - (4a) an institution whose charter sets no inheritance law (`none`, as every locally formed institution
      does) no longer blocks the law of a later institution in its settlement.
  - **Fixes** (integrity):
    - (5) monthly regrowth takes cell versions from the table clock (resume rule c);
    - (6) every external reply is written the moment it arrives and reused after a pause, so nothing is
      re-sent;
    - (7) requests sent, retries included, are counted across sessions, and the caller refuses to exceed 600
      with that count (the run pauses). Routing reads only world state, so a resume routes as an
      uninterrupted run does;
    - (8) a failed call is recorded as an external request with a local fallback, so it counts against the
      envelopes and is replayed faithfully by `verify`;
    - (9) replay requires an identical prompt hash;
    - (10) situation ids are unique within a day;
    - (11) a recorded Laya decision is replayed only if the hash of its item matches. Temperatures outside
      the evaluated grid are rejected.
  - **Laya, as the enabling rule implies.**
    - Runs apply the refit temperature that the rule's calibration test used: 0.50 for `conflict_response`
      and `belief_stance`, recorded per decision. The shipped temperatures (about 1.76) gave
      `conflict_response` an ECE of 0.250.
    - The weights' SHA-256 is verified before the run starts.
    - Corrections to §3: no treatment-sensitivity probe was run for `conflict_response`, and the engine's
      conflict prompts are worded differently from the evaluation items. Both are limitations.
  - **Unchanged.** Treatments, region assignment, seed, founders, horizon, contact year, budget,
    envelopes, tiers, thresholds and caps. The education prompts changed (the policy guide), so the
    education replies of `-001` are not reused: `-002` asks all 120 again.
  - **Validation on the fixed code** (engineering test data, not results):
    - `v3-reference` and `v3-reference-adaptive` (10 years): identical yearly state hashes and event counts;
      all gates pass. Resuming from years 4 and 5 reproduces year 6 in both time modes, and a re-run from
      every checkpoint reproduces the recorded hashes;
    - `v3-genesis-local` (25 years): all gates pass. Population 120 to 339; each society grows from 20 to
      between 48 and 60. Research reaches pottery, masonry, writing and the wheel; pottery, masonry and
      weaving are learned; metallurgy is not reached within 25 years. A re-run from genesis on the final
      code is identical for all 25 years;
    - `v3-smoke-external-002` (genuine inference, 2 years): 12 of 12 education calls parsed, validated and
      applied. Each reply was stored on arrival and `requests_sent` is 12. Laya made 74 shadow
      `belief_stance` evaluations at temperature 0.50, each with its item hash. All gates pass, and a
      replay from genesis is identical. Its earlier run on the pre-fix code, `v3-smoke-external`, is kept;
    - `bash scripts/check.sh`: 229 tests pass, including one regression test per fix.
- 2026-12-09 17:30 IST, during `v3-chronicles-002` (year 80). **No contact, and why; an exploratory branch.**
  - **Observed.** The links opened at the start of year 60. By year 80 no two peoples had met, and nobody had
    explored since year 60. The run is not changed; no contact is its result for this question.
  - **Limitation, found now.** Two properties of the world, not checked before launch, make natural contact
    unlikely within the horizon. Contact by these means is therefore largely a property of the world, not
    only of the peoples' choices:
    - a boat can be built only in a coastal settlement, and no settlement was coastal (the founding site is
      inland), so no sea voyage was possible;
    - exploration reveals the nearest unknown tiles first (about 12 per trip), and the households closest to a
      foreign settlement still had about 716 unmapped tiles in the way.

    The readiness checks exercised the contact path only by raising contact situations directly.
  - **Exploratory branch, at the user's request (ADR 0013), not pre-registered.** `v3-chronicles-002-contact`
    shares `-002`'s recorded history up to the start of year 60 and differs only in
    `world.atlas.contact_introduction: nearest`. When the links open, each living settlement learns of its
    nearest foreign settlement (path distance; the same rule and the same news text for every people). This
    introduces all six neighbouring pairs of the ring. The rule was fixed before any post-contact outcome
    existed. Everything after it follows the ordinary rules. It starts after `-002` finishes. It is reported
    separately and is never pooled with the pre-registered comparison.
- 2026-12-09 20:40 IST, after `v3-chronicles-002` and its branch finished. **Results recorded; contact limitations.**
  - **`v3-chronicles-002` completed** at 18:16 IST: 100 years, population 120 to 304, 5 generations, 204,822 events;
    539 of 600 requests (0 invalid, 0 failed); Laya 6,472 shadow evaluations, 0 acting. No contact. All integrity
    gates pass, and `verify --years 10` is identical for 10 of 10 years.
  - **`v3-chronicles-002-contact` completed** at 20:28 IST (exploratory, ADR 0013): population 309, 552 requests
    (0 invalid, 0 failed), Laya 0 acting; all integrity gates pass.
    - At the start of year 60 all six neighbouring pairs were introduced (path distance 212 to 216). The 14
      contact situations (8 Sol, 6 Astra) all chose cautious, witnessed exchange and negotiation; none chose
      hostility.
    - 19 exchanges between peoples in 10 of the years 71 to 100, on four of the six borders. One
      reciprocal technology transfer through trade (year 81: weaving and pottery, control and dharmic). No raid,
      dispute, treaty or marriage between peoples.
    - Population by region stayed equal to `-002`'s through year 69 and then differed by at most five people
      per region (end: 309 against 304). Once any count differs the random draws differ, so these
      differences are not attributed to contact.
  - **Limitations of the contact mechanics, found from the branch.** They shape what contact can do in these
    worlds and apply to the pre-registered runs too:
    - between peoples, an exchange needs each side to want something the other has spare. Most households'
      only surplus was food, which few wanted, so no exchange happened until year 71;
    - a union needs settlements within 150; every introduced pair is farther apart, so marriage between peoples
      was impossible;
    - a contact situation goes to a settlement's leader or eldest member. Of the 12 people who deliberated, 8
      died within 15 years, and at year 78 only 5 living people held any belief about strangers;
    - beliefs and techniques pass between peoples only along exchanges.
  - **Next.** The pre-registered local twins run one at a time (memory): `v3-chronicles-local` from 20:34 IST,
    then `v3-null-local`.
- 2026-12-11 02:00 IST, after the twins finished. **Twin and null results; the local twin is the null model; a
  resume defect.**
  - **`v3-chronicles-local` completed** at 22:28 IST on 2026-12-10. A reboot interrupted it in year 100, and it
    was resumed from its year-100 checkpoint.
    - 100 years, population 120 to 2,276, 6 generations, 463,475 events, no model requests.
    - Laya 5,921 shadow evaluations, 0 acting. All integrity gates pass.
    - Three raids within peoples (years 29, 39 and 90); no contact.
  - **`v3-null-local` completed** at 01:40 IST on 2026-12-11, in one session.
    - Population 2,276, 6 generations, 463,479 events.
    - Laya 5,921 shadow evaluations, 0 acting. All integrity gates pass.
  - **The local twin and the null model are one history.**
    - Through year 99 the two archives agree on all 451,241 events except the text of 400 beliefs formed in
      education on day 0.
    - The local rules never read belief text, so under local cognition the curricula change nothing.
    - The comparison against two baselines (§5) therefore has one baseline, and it uses local cognition.
      `-002`'s regional differences cannot be separated from chance with these runs.
  - **Resume defect: a resumed run does not reproduce an uninterrupted one.** This contradicts the resume
    equality recorded before launch.
    - Cause: `imitate` draws the changes to a role model's priorities in the order they are stored. That is
      the engine's order in a running world and alphabetical order after a checkpoint is loaded.
    - Affected: `-local`'s year 100. Resuming `v3-null-local` from its own year-100 checkpoint in a scratch
      copy reproduces that year exactly.
    - Affected: `v3-chronicles-002-contact` from its first day. Its first difference from `-002` is an
      imitation at the start of year 60, before any contact event.
    - `-002` and `v3-null-local` are unaffected.
    - Not fixed yet: a fix changes the draws of uninterrupted runs too. Left for the user to decide.
  - **Correction to the entry of 2026-12-09 20:40.** It said the branch's regional populations differed
    from `-002`'s by at most five people. That figure was read from the year-99 summary. Over the whole
    horizon the largest difference is 9 (control, 145 against 136 at the end).
  - Results: `research/reports/v3-chronicles.md` and `research/reports/v3-chronicles-comparison.json`.
- 2026-12-11 09:50 IST. **Resume defect fixed; a correction.**
  - **Fix.** `imitate` draws the changes to a role model's priorities in the fixed `PRIORITIES` order (ADR
    0009, rule d). That is the order the engine builds priorities in, so an uninterrupted run is unchanged,
    and a resumed run now reproduces it.
  - **Tests.** Two regression tests in `tests/v3/test_v3_world.py`. Both failed before the fix.
    `bash scripts/check.sh`: 235 tests pass.
    - `imitate` does not depend on the stored key order.
    - A resume two months before a coming of age reproduces events and state.
  - **Checked on this campaign's archives** (`scripts/v3_resume_check.py`). With the fixed code, resumed
    scratch copies reproduce the uninterrupted histories exactly: every event and every end-of-year hash.
    That held from 12 checkpoints (16 simulated years):
    - `-002` years 18–19, 40, 60–62, 80 and 99–100, with recorded model replies replayed and no new calls;
    - `v3-null-local` years 18, 45, 75 and 100;
    - `v3-chronicles-local` years 30, 60 and 99.
  - **Correction to the entry of 2026-12-11 02:00.** It said that a fix would change the draws of
    uninterrupted runs too. It does not: the fixed code reproduces the uninterrupted histories of `-002`,
    `v3-null-local` and `v3-chronicles-local` (years 1–99). Two histories were made by a resume before the
    fix: `v3-chronicles-local` year 100 and `v3-chronicles-002-contact` years 60–100. Only these need the
    code recorded in their manifests to be re-executed.
  - **Not changed.** No run is repeated and no recorded result changes. The branch's comparison with `-002`
    still mixes contact with the old resume draws (report §5).
- 2026-12-11, before its launch. **A further baseline, `v3-null-hybrid`, at the user's request (Season One final
  campaign).** It is the Chronicles design with the control curriculum in every region and the same hybrid
  cognition. It measures the chance spread under the model, which `v3-null-local` could not (report §3).
  - Pre-registered separately, with its comparisons and interpretation rules:
    [v3-null-hybrid.md](v3-null-hybrid.md).
  - Nothing in this protocol or in its four runs changes.
