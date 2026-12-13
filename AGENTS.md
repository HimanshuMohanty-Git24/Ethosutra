# AGENTS.md — persistent instructions for coding agents working on Ethosutra

This file is the single source of project guidance for any coding agent (Claude, Codex, others).
`CLAUDE.md` only points here. The project was developed from a series of agent directives: `MasterPrompt.md`
(the original charter), `MasterPromptV2.md` (V2 universes, 2026-12-08), `MasterPromptV3.md` ("the living world",
2026-12-09, authoritative where they conflict) and `MasterPromptWebsite.md`. They are private engineering documents
kept in the research repository and are **not part of the public release**; code comments that cite "MasterPrompt §n"
refer to them, and the design they led to is documented in `docs/` (ADRs, model description) and `research/`. V2
code and runs are preserved and must keep replaying exactly. Current progress and resume instructions are in
`PROJECT_STATUS.md`. Pre-specified protocols (append-only after launch): `research/protocols/v3-chronicles.md`,
`research/protocols/v3-null-hybrid.md` (V3) and `research/protocols/v2-cli-cognition.md` (V2).

**Season One is closed (v1.0.0, 2026-12-13).** Its archives, protocols, recorded decisions and results are
immutable: never edit them, never "fix" a recorded number; a confirmed error gets a dated change-log entry. No new
experiment runs without the maintainer's explicit authorization and a pre-registered protocol.

## What Ethosutra is

An artificial-life research instrument: matched societies of LLM-driven individuals, each society
educated with a different philosophical curriculum (Dharmic/Bhagavad Gita, Buddhist, Stoic, Confucian,
Machiavellian, neutral control), living in identical, isolated, deterministic worlds. **We create the
world, not its destiny.** Never script outcomes.

## Non-negotiable rules

1. **Scientific neutrality.** Never add treatment-specific behaviour, coefficients, prompts, budgets or
   rules. Treatment labels must never reach the engine, perception, prompts or event payloads
   (enforced by `tests/reproducibility/test_runner_replay.py::test_treatment_labels_not_in_engine_state`).
   The only treatment-dependent input is the curriculum/heritage passage pool.
2. **State changes only through events.** V2: the engine (`simulation/engine.py`) reads state and *emits*
   events; only reducers (`events/reducers.py`) mutate `SocietyState`. Reducers are pure: no RNG, no
   wall clock. Randomness is realized in the engine and recorded in payloads. V3 (`v3/`, ADR 0009): every
   change is made by an engine event handler and recorded in the hash-chained archive. Continuously changing
   quantities are `LazyTable` cells, changed only by re-basing their rate at a day boundary. Resumes rebuild
   from a checkpoint plus recorded decisions. A new timer must check, when it fires, that it is still
   current. Adaptive and reference time modes must give identical yearly hashes (`tests/v3`).
3. **Determinism.** All randomness comes from `core/rng.stream(seed, ...namespace, tick)` (stateless).
   No floats in authoritative state (`core/canonical.py` rejects them). Iterate dicts/sets in sorted
   order whenever order can affect events. State must not depend on sink-assigned sequence numbers.
   V3 keys RNG streams by (process, residence region, day) so that, before contact, one region cannot move
   another region's random numbers.
4. **LLM output is untrusted.** It proposes actions (`actions/schemas.py`); `actions/validation.py`
   re-validates every step against authoritative state when it starts. Never execute generated code.
5. **Never fabricate** results, benchmarks, test output or historical events. Mark unsupported metrics as
   unsupported. Mock-policy output is engineering test data and must be labelled
   (`engineering_test_data: true`).
6. **Intelligence providers (V2).** Universes use locally installed CLI clients signed in to the user's
   own accounts (`gateway/`, ADR 0007). Never enable paid API billing, overages, credit purchases or paid
   fallbacks; never switch account, provider or model to get around a limit; never circumvent rate limits,
   extract tokens or use private endpoints; never give simulated individuals tools, files, network or
   approval-bypass flags. Use only providers whose `gateway/eligibility.py` record permits it (Antigravity
   is prohibited). A universe is one provider and one model for all societies; on provider loss it pauses.
   Allowance ceilings live in `configs/providers.yaml`; do not raise them without the user's approval.
   Never run two instances of a universe (run lock + live supervisor; use `experiment ensure|resume`).
   V3 (ADR 0010, 0011): external deliberation uses the Codex service levels in the run's config, assigned
   by a treatment-blind complexity score under equal per-society envelopes (pre-registered). Never change
   tiers, envelopes or the budget of a launched run. Laya is pinned by revision and SHA-256. It acts only in
   categories that passed the pre-specified rule in `v3/laya_eval.py` and that the protocol enables; a
   Laya-enabled run fails if Laya is unavailable.
7. **Compute budget (legacy Kaggle path).** Campaign cap: min(10 GPU-h, 50% of remaining quota). Check
   `kaggle quota` and the ledger (`artifacts/remote/jobs.jsonl`) before every submission. Never resubmit a
   running job; no retry loops. See `docs/legacy/kaggle.md`.
8. **Secrets.** Never print/commit credentials (`~/.kaggle/*`, `~/.codex/auth.json`, OpenCode/Gemini
   sign-in files, tokens). Kaggle username comes from `kaggle config view` at runtime; do not hard-code it.
9. **No publication** (public repos, datasets, notebooks) without explicit user approval. Kaggle
   artifacts are private. The public repository is produced only by `scripts/public_release.py` from a commit of
   the research repository (`docs/release/provenance.md`); never push the research history or its tags.

## Engineering workflow

- Python ≥ 3.11 (legacy Kaggle runtime is 3.13). `uv sync --extra analysis` to set up; after that use
  `uv run` (a plain `uv sync` removes optional extras you did not name).
- Dashboard frontend: `cd web; npm ci; npm run build` writes `src/ethosutra/live/static` (committed, so
  Python users need no Node.js). Rebuild and commit it with any change under `web/src`.
- Public website (`website/`, `website/README.md`): `npm run typecheck && npm run lint && npm test && npm run build`,
  then `npm run test:e2e` against the build. Its data under `website/public/data/` are exported read-only from the
  archives (`npm run data`); never edit them by hand. Deployment: `docs/guides/deployment.md`.
- Quality gates before each commit: `bash scripts/check.sh` (ruff check, ruff format --check, mypy --strict,
  pytest; `set -euo pipefail`). Never pipe it (`check.sh | tail` hides its exit status); redirect to a file and
  test the exit code before committing.
- Fix root causes; never weaken an assertion to make a test pass.
- Add a test for every invariant you rely on (property tests in `tests/property`).
- New event type ⇒ add to `EVENT_SCHEMAS`, a reducer, and replay coverage. Changing a payload's meaning ⇒
  bump its schema version and document the migration in `docs/simulation/event-schemas.md`.
- Record significant decisions as ADRs in `docs/decisions/` (numbered, short, with consequences).
- Keep docs honest: distinguish implemented / validated / experimental / planned.
- Update `PROJECT_STATUS.md` after meaningful progress (tests, blockers, remote job ids, resume steps).
- V3 runs: `uv run ethosutra chronicles start CONFIG [--detach]` (the supervisor waits out allowance windows),
  `status|pause|stop|resume RUN`, `verify RUN --years N` (replay from genesis with recorded decisions, no
  model calls), `evaluate RUN` (technical gates kept apart from descriptive outcomes), `probe` (one tiny
  request per service level). V3 runs live in `artifacts/runs/v3/<run_id>/`.

## Layout (implemented)

- `core/` canonical JSON + hashing, stateless RNG, logging
- `world/` config (all physical parameters), terrain generation, matched world payloads + shock schedules
- `simulation/` state model, rules helpers, observation model, engine (tick phases), agent routines
- `events/` event model/schema registry, reducers, sinks
- `actions/` schemas (shape) and validation (semantics, path finding)
- `agents/` matched founder generation
- `cognition/` perception, mock policy, policy protocol, LLM cognition (prompts/parsing)
- `institutions/` bounded institutional grammar
- `persistence/` SQLite event store, snapshots, replay
- `experiments/` validated config, lockstep runner (pauses, rollback, run lock, operator control),
  supervisor (unattended resume), provider factory
- `analytics/` derived statistics, metrics, exports, validation report, comparative observatory (gates,
  comparison, anonymized evidence packs)
- `inference/` provider protocol and pause taxonomy, per-reply response cache, providers (scripted,
  recorded, transformers — the last for the legacy Kaggle path)
- `gateway/` CLI intelligence providers (Codex, OpenCode, Antigravity readiness), eligibility records,
  strict reply schemas, registry (`configs/providers.yaml`)
- `live/` Ethosutra Live: read-only run views and the loopback HTTP/SSE service; `web/` its frontend
- `philosophy/` corpus, curricula, education
- `remote/` Kaggle packaging/submission/fetch (optional legacy)
- `cli/` Typer CLI (`ethosutra ...`; `cli/v3.py` holds `ethosutra chronicles ...`)
- `v3/` the V3 living world (ADR 0009–0012; `docs/simulation/v3-world.md`, `v3-cognition.md`):
  - `calendar` (CHRONOS clock), `lazy` (exact piecewise-linear cells), `engine` (adaptive and reference
    schedulers), `state`;
  - `atlas` (PRAKRITI), `demography` (JIVA), `economy` and `society` (SAMAAJ), `knowledge` (SMRITI, MAYA);
  - `policy` and `manas` (cognitive router and budgets), `laya` and `laya_eval` (local decision model and
    its evaluation);
  - `archive` (ITIHASA), `runner` (lock, control, checkpoints, resume), `views` (DRISHTI frames),
    `analysis` (gates, outcomes, replay check);
  - `live/v3api.py` serves the V3 observatory (`#/v3/<run_id>` in the frontend).
