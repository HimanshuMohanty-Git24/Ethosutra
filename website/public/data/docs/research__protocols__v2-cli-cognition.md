# Research protocol v2 — six civilizations on CLI intelligence providers (pre-specified, 2026-12-08)

Written before the first V2 universe was launched, so that the design, the gates and the analysis cannot be
tuned to results. It supersedes the Kaggle-specific parts of
[staged-validation.md](staged-validation.md) (Stages B–D were never run: the Kaggle campaign is now
optional legacy, see `docs/legacy/kaggle.md`); the gates of Stages B and C are carried over unchanged
below. Changes after launch are appended at the end with date and reason; nothing above that line is
edited.

## 1. Question and scope

Does the philosophical tradition in which founders are educated change how their societies develop when
every individual is driven by the same language model under identical rules, resources and cognition
budget? The study is **exploratory and descriptive**: one seed, one universe per provider, six
societies (one per locked treatment, including the control). No causal claim is made from a single
universe; differences are reported as observed differences with their noise floor unknown (a
control-vs-control universe is the planned follow-up, §9).

## 2. Universes and fairness

- A *universe* is one provider and one model for **all six societies** (`ExperimentConfig.universe`).
  Providers or models are never mixed across societies, never switched mid-run, and never replaced by
  another when one becomes unavailable: the universe pauses (§6).
- **Universe A**: Codex CLI (`codex exec`), model `gpt-5.6-luna`, reasoning effort `low`, the user's own
  ChatGPT plan allowance. Run id `universe-a-001`.
- **Universe C** (planned): OpenCode CLI, free model `opencode/deepseek-v4.1-flash-free`, once its free
  allowance is available; same seed and configuration otherwise.
- **Antigravity** is not used: its Additional Terms (item 6(b)) prohibit using the harness as an inference
  backend (`src/ethosutra/gateway/eligibility.py`).
- Identical for every society: world (same seed and map), founders (same generated population),
  physics, prompts (version `v2`), schemas, retrieval budgets, retry policy, neutral fallback, decision
  budget, routines, reflection schedule, education volume. Treatments are assigned to neutral ids
  (`society-1` … `society-6`) by a seeded permutation; the mapping is researcher-only and never reaches
  the engine, perception or prompts.
- Every agent request is an independent, tool-free context (isolation verified per reply; a reply that
  shows tool use is discarded and counted). Requests of one tick are gathered from every society and sent
  as one batch; replies are applied in a fixed order, so response speed is not an advantage.

## 3. Configuration of Universe A (`configs/experiments/universe-a-codex.yaml`)

| Item | Value |
| --- | --- |
| Societies | dharmic, buddhist, stoic, confucian, machiavellian, control (one each) |
| Founders per society | 5 (30 individuals) |
| Horizon | 7 simulated days (168 ticks) |
| Decision budget | at most 10 decisions per individual per simulated day, 2 decision rounds per tick, plans of up to 4 steps |
| Routines | enabled: an individual may adopt a declarative routine (1–4 validated actions, fixed condition vocabulary, capped repeats and hours) that the engine runs without new requests; never code |
| Education | 6 passages per founder from the society's curriculum (control: neutral general-knowledge passages) + one synthesis |
| Reflection | every 2 simulated days at 21:00 |
| Seed | 20261210 (world and population derived) |

## 4. Gates (must hold for the universe's results to be reported as valid)

Computed from the recorded history only (`ethosutra report RUN`, `ethosutra experiment evaluate RUN`).

**Machinery and autonomy** (Stage B thresholds, every society):
structured-decision valid rate ≥ 0.85; fallback rate ≤ 0.05; every individual makes decisions; rejected
plan steps ≤ 0.30 of requested; mean plan steps ≥ 1.5; need-safe agent-day rate ≥ 0.9; nobody never drank
or never ate; at least one message per founder; memories recorded and used in prompts; replay
verification passes; zero isolation violations.

**Philosophical grounding** (Stage C): education beliefs cite the studied passage; some founders qualify or
reject a teaching; belief revisions in at least 4 of 6 societies; synthesis statements distinct within a
society; identical prompts and rules across societies.

A run-time guard pauses the universe if more than 25 % of a simulated day's decisions are neutral
fallbacks (at least 20 decisions that day): pausing is preferred to filling a society with invented
behaviour. Deaths are not a gate.

## 5. Measurement

Deterministic, from events only: survival and needs, deaths and causes, resources gathered, stored and
shared, trade and gift networks, messages and their reach, cooperation and conflict events, norms and
institutions proposed, adopted and enforced, routines adopted and how they ended, belief formation,
revision and abandonment, inequality (Gini of holdings), spatial dispersion. Daily statistics are
recorded per society during the run; `analytics/observatory.py` computes the comparison.

## 6. Pauses, statuses and resumption

`ProviderPaused` (quota/allowance, sign-in, outage, budget guard, eligibility) stops the universe at the
last committed tick; replies that had already arrived are kept in `inference/responses.jsonl` and served
again when the tick is re-run, so a resumed run is identical to an uninterrupted one (tested). The
supervisor waits for the provider's reported reset time and re-reads the allowance before resuming; it
never retries around a limit and stops for anything that needs a person. Statuses: `running`,
`completed`, `paused`, `quota_exhausted`, `interrupted`, `failed`, `checkpointed`, `budget_exhausted`,
`invalidated`.

Allowance ceilings for Universe A (`configs/providers.yaml`): pause before the 5-hour window reaches 80 %
or the weekly window 60 %, and whenever purchased credits are present (no paid usage, ever).

## 7. Qualitative evaluation (external observer)

After the run, an external research observer (a Claude instance, not a simulated agent) reads evidence
packs generated by `ethosutra experiment evaluate`: per-society samples of decisions with their
reasoning, messages, routines, beliefs and revisions, keyed by neutral society ids **with the treatment
mapping withheld**. Because the engineering agent has seen the mapping, the blinded part is done by a
fresh observer instance given only the evidence packs (no repository, no manifest). It writes a blinded
assessment of each society (character, cooperation, conflict,
institutions, use of teachings) with event citations, and guesses each society's tradition with a
confidence. Only then is the mapping revealed and an unblinded comparison written. Every claim must cite
event ids; claims without evidence are not made. The deterministic analytics take precedence over the
qualitative reading wherever they disagree.

## 8. Known limitations (stated in advance)

- n = 1 universe per provider, one seed: no inference about treatment effects; descriptive only.
- The serving model behind a requested slug is not echoed by the client; the requested slug, client
  version and catalogue snapshot are recorded instead.
- The Codex client always declares its code-mode tools for this model (`tool_mode: code_mode_only`), about
  6.8k input tokens per request; the tools are unusable (sandbox read-only, code-mode host disabled) and
  every reply is checked for tool use. The client's own harness text differs from a plain model prompt; it
  is identical for every society.
- No sampling parameters (temperature, top-p, max tokens) are exposed by the clients; they are recorded
  as not applied.
- The routine condition vocabulary and the decision budget shape which behaviours are cheap; both are
  identical across societies.
- Demographics: the engine models ageing, health and death but no births or generational transmission
  (not implemented; outside a 7-day horizon in any case). No demographic finding is claimed.

## 9. Planned follow-ups

Universe C (OpenCode free model) on the same seed; a control-vs-control universe for the noise floor;
longer horizons when allowance permits.

---
Changes after launch (append only):

- 2026-12-08 13:54 UTC (Universe A, tick 0, after education and synthesis had completed and been
  committed): paused by the operator and restarted at 13:56 UTC on an updated gateway: a per-reply
  response cache (`inference/responses.jsonl`; a reply that arrived before a pause is reused on resume
  instead of being requested again), the allowance guard re-checked during long batches, and recovery of
  the request interval (x0.8 after 10 consecutive successes, never below the configured floor). Prompts,
  schemas, model, reasoning effort, seeds and experiment configuration are unchanged (the configuration
  hash is checked on resume); the manifest records both code fingerprints. At the same restart the Codex
  pacing floor in `configs/providers.yaml` was raised from 3 s to 24 s, because 3, 6 and 12 s intervals
  were throttled (HTTP 429) during education (3 of 213 requests). Pacing changes wall-clock time only; no
  agent sees it.
- 2026-12-08 (during day 0): live-view changes only (no effect on the simulation or on any request): the
  dashboard takes session usage from whichever file was written last, the gateway reports its request
  interval after every request, and the activity log marks a request as queued until it leaves the pacer.
  The gateway parts take effect when a new process starts.
- 2026-12-08 22:10 IST (Universe A at day 3, none of its analytics or evaluation computed yet; the
  engineering agent had seen only the live dashboard): the owner approved **Universe A2**, a replicate of
  Universe A on a second seed (`configs/experiments/universe-a2-codex.yaml`, seed 20261211; every other
  setting identical, checked field by field). It starts only after Universe A has finished, so the two never
  share the provider's request rate. Purpose: see whether between-society differences recur on a new world,
  new founders and a new treatment -> society mapping. Same gates (§4), measurement (§5) and blinded
  evaluation (§7, a fresh observer for A2's evidence packs). Still n = 2 seeds on one provider: descriptive
  only. The owner allows the campaign until the end of 2026-12-09; if A2 has not finished by then it is
  reported as incomplete, with the days it completed.
- Code provenance (checked 2026-12-08 23:10 IST). Universe A's resumed session ran commit 559cfbb plus
  work-in-progress files of the optional MCP server (manifest: `559cfbb-dirty`, fingerprint 441e7d41...);
  the simulation never imports that package. Universe A2 runs the commit recorded in its manifest (Python sources identical to b82a1d2), which differs
  from 559cfbb only in the finished MCP server, the supervisor's launch flags (no console window), the
  activity log (queued/sending times, request interval) and the live dashboard. Engine, cognition, prompts,
  schemas, parsing and the requests sent are identical. Until A2 has finished no source file changes.
- 2026-12-09 01:40 IST (Universe A completed at 01:31 IST; its analytics computed, no qualitative reading
  done yet). The runner recomputes the manifest's `git_commit` (with `-dirty` for uncommitted changes) at
  every manifest write, so Universe A's manifest now names a01dd35, the HEAD when it finished. The commit
  that actually ran is the one in the code-provenance entry above; the manifest's `code_fingerprints`
  (441e7d41...) is the authoritative record. The same applies to A2: commits made while it runs touch
  documentation only, so whichever commit its manifest ends with has the Python sources it ran. To be fixed
  after A2 (record the commit once per session).
- 2026-12-09 01:40 IST, exploratory addition to §7, recorded before any qualitative result: the evidence
  packs' belief lists paraphrase each curriculum, so a correct guess from the full packs may show only that
  founders restate what they read. A second fresh observer therefore gets **conduct-only** packs: the same
  packs with `beliefs` and `belief_revisions` removed (decisions with their reasoning, messages,
  institutions, routines, transfers and deaths are kept). The pre-registered full-pack observer is unchanged
  and remains the primary qualitative result; the conduct-only guesses are exploratory. The same is done for
  A2.
- 2026-12-09 01:45 IST, recurrence checks for A2, stated after Universe A's analysis and blinded reviews
  (research/reports/universe-a.md) and before any A2 analytics (A2 is in its education phase). Universe A's
  descriptive findings and the A2 result that would count as the finding recurring:
  (1) control accepts more of its 30 passages outright than any teaching society (A: 16 vs 0-6);
  (2) the machiavellian society sends the most messages (A: 20 vs 5-8);
  (3) the machiavellian society ends with the most unequal food holdings (A: gini 0.55 vs 0.16-0.33);
  (4) the machiavellian society is the only one to reject a passage outright (A: 1 rejection);
  (5) the dharmic society makes the most gifts (A: 4 vs 0-2);
  (6) a blinded full-pack observer names at least 5 of 6 conditions (A: 6 of 6);
  (7) a blinded conduct-only observer names at most 2 of 6 (A: 2 of 6, chance level).
  Each is reported as recurred or not; with two seeds none is a statistical test, and ties count as not
  recurring. The water-tile rejections (control and confucian in A) are a mechanics confound, not a finding,
  and are not checked.
- 2026-12-09 08:40 IST. Universe A2 completed at 07:18 IST (168 ticks, one session, code fingerprint
  584653ea..., identical to the sources of b82a1d2; its manifest's `git_commit` reads 9f527d0, the HEAD when
  it finished, which differs only in documentation and `scripts/`). **One §4 gate failed:** at least one
  message per founder, in two societies (0.8 each: 4 messages from 5 founders); every other gate passed. Per
  §4, A2's results are therefore not reported as valid: its figures are reported descriptively and marked as
  coming from a run that failed a gate, and the gate is not changed after the fact. The blinded evaluation
  (§7, both observers) is still done, as planned.
- 2026-12-09 08:45 IST (after A2 finished; no universe running, only the OpenCode smoke's supervisor
  waiting, which is engineering test data): the runner now records `git_commit` when a run is created and
  appends the commit of each resumed session to `git_commits`, instead of rewriting `git_commit` at every
  manifest write. Existing manifests are not changed. This changes the code fingerprint of later sessions (a
  resumed smoke records it in `code_fingerprints`).
