# Reproducibility and research limitations

Ethosutra has two engines. **V3**, the living world (`src/ethosutra/v3`, ADR 0009–0013), made every Season One
history. **V2** (the seven-day universes A and A2) and the original V1 engine stay in the repository and keep
replaying exactly. This guide covers V3 first; the V2 section below is the guide as written for V2.

## Two kinds of reproduction

- **Exact replay of a recorded history.** Given a run's archive, the engine rebuilds the world from genesis and
  applies the recorded decisions in place of any model call. Every event and every yearly state hash must match.
  This needs no model, no provider and no network.
- **A fresh history.** Starting a new run from the same configuration and seed reproduces the world, the founders,
  the shocks and every local-rule draw exactly. But once a language model is asked anything, its sampled reply can
  differ, and the history diverges from there. Season One measured how much: region r3 had byte-identical inputs in
  two runs and ended with 136 people in one and 40 in the other (final report §4, C4). A fresh hybrid run is a new
  draw, not a copy. A run that uses only the local rules is reproduced exactly.

## V3: what is reproducible, and how

| Layer | Guarantee | Mechanism |
|---|---|---|
| World, founders, shock schedule | identical for a seed | stateless RNG keyed by (seed, process, residence region, day); integer state; `core/canonical.py` rejects floats |
| Local-rule dynamics | identical for a seed and the recorded decisions | every change is an engine event in a hash-chained archive; continuous quantities are exact piecewise-linear cells re-based at day boundaries |
| Adaptive time | identical to daily stepping | reference and adaptive modes must give identical yearly hashes (`tests/v3`) |
| A recorded history | exact replay from genesis | `ethosutra chronicles verify RUN --years N`: event chain and yearly state hashes, no model calls |
| Resume from a checkpoint | identical to an uninterrupted run | checkpoints plus recorded decisions; `scripts/v3_resume_check.py`. One defect (imitation draws in checkpoint key order) was fixed on 2026-12-11; two Season One histories made before the fix are kept as recorded (final report §2) |
| Model decisions | recorded, not regenerated | every reply is stored on arrival with its situation, prompt hash, tier and model; replay reads them |
| Laya | identified | pinned by Hugging Face revision and SHA-256; one forward pass per item; thread count fixed |
| Code | identified | each session's manifest records the commit and a fingerprint of every Python file of the package |
| Treatment neutrality | enforced | treatment labels never reach the engine, prompts or payloads (`test_treatment_labels_not_in_engine_state`) |

A V3 run lives in `artifacts/runs/v3/<run_id>/`: `archive.sqlite` (events, decisions, checkpoints, yearly hashes,
frames), the manifest, the configuration, and `evaluation/` (`gates.json`, `outcomes.json`, `summary.md`).

Useful commands (none of them calls a model):

```bash
uv run ethosutra chronicles evaluate RUN          # nine integrity gates, kept apart from descriptive outcomes
uv run ethosutra chronicles verify RUN --years 10 # replay from genesis with the recorded decisions
uv run ethosutra replay RUN                       # the observatory over a recorded run, read-only
```

Only `chronicles start`, `resume` and `branch` with a hybrid configuration send requests to a model provider.

## V3: research limitations

The Season One final report (§8) is the authoritative list. In short:

- **One history per treatment, one neutral world.** Differences between regions are single observations; the neutral
  world is one draw of chance, not its distribution.
- **Shared model disposition.** Every person speaks through the same assistant model, whose own dispositions colour
  every curriculum.
- **Simplified world.** Deterministic rules shape most of life; option sets are fixed; founder traits are identical.
- **The local rules never read belief text,** so without the model a curriculum changes nothing.
- **Contact was not reachable** in the pre-registered runs (inland founding sites, short exploration).
- **Laya never acted:** no conflict situation reached it.
- **Famine dominated** the situations that called for a decision (92–97 %).

---

## V2: what is reproducible, and how

*As written for the V2 engine (2026-12-07/08). The V2 universes and their replay tests are unchanged.*

| Layer | Guarantee | Mechanism |
| --- | --- | --- |
| World, founders, shocks | bit-identical for a seed, on any platform | stateless namespaced RNG; integer state ([ADR 0001](../decisions/0001-event-sourced-integer-engine.md), [ADR 0002](../decisions/0002-stateless-counter-rng.md)) |
| Engine dynamics given decisions | bit-identical | pure reducers; realised randomness is stored in events |
| A recorded run | exact replay and hash verification | `ethosutra verify RUN_DIR` rebuilds every society from its events |
| Re-simulation from recorded model outputs | exact | `RecordedProvider` feeds logged outputs back through the engine (tested) |
| Fresh LLM generation | **not** bit-reproducible on GPU | HF sampling is batch- and kernel-dependent; prompts, outputs and seeds are logged instead |
| Corpus | reproducible from sources | `scripts/build_corpus.py` with SHA-256 lock; manifest hashes |
| Code on Kaggle | exact | deterministic bundle; its SHA-256 is checked by the kernel before running |
| Model weights | identified | Hugging Face revision plus verified per-file SHA-256 (fetched), or Kaggle Models handle and version |

Every V2 run directory carries:
- `manifest.json` (seeds, config hash, git commit, physics hash, model provenance, usage, status);
- `config.yaml`;
- `environment.json`;
- `events.sqlite`;
- `state_hashes.json`;
- `final_state.json`;
- `checkpoints/`;
- `execution.log`;
- the reports;
- `checksums.sha256`.

## V2: research limitations (as of the V2 universes)

- **One founding generation.** The V2 engine has no births; V2 runs are not multigenerational (V3 added
  demography).
- **Scale.** Pilot societies have 3–10 founders over days to weeks of simulated time, on a 32 × 32 world.
- **Replication.** Early stages have a single matched replicate. Control-vs-control differences are the
  only noise estimate until repetitions are run.
- **The model is the culture's substrate.** All societies share one language model and its pretrained
  priors. Treatment effects are effects of *heritage text on this model's role-play*, not evidence about
  human societies.
- **Self-reports.** "Thoughts" and reasons are model-generated text, not verified internal reasoning.
- **Corpus.** Victorian-era translations, 150 passages per tradition, translator framing; see
  [corpus.md](../corpus.md).
- **Prompt sensitivity.** Results are conditional on the prompt version recorded in each manifest. A
  prompt change is a new condition, not a fix to old results.
- **Compute.** The free-tier budget bounds horizon and population. Stated horizons are what was actually
  run, never extrapolated.
