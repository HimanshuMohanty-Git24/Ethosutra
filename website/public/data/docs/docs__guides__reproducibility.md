# Reproducibility and research limitations

## What is reproducible, and how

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

Every run directory carries:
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

## Research limitations (current)

- **One founding generation.** Births are not implemented; runs are not multigenerational.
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
