# ADR 0011 — Laya as a local decision provider, confined to validated categories

Status: accepted (2026-12-09). Code: `src/ethosutra/v3/laya.py`, `laya_eval.py`, `manas.py` (`LayaGate`),
`scripts/laya_eval.py`. Evidence: `research/reports/laya-evaluation.md` and `.json`.

## Context

The directive asks for Laya (`convaiinnovations/laya`, Apache-2.0), a non-autoregressive decision model: a
ModernBERT-large encoder with a head that scores the options of a choice question. It runs on our CPU
(2–2.8 GB per process) and produces no free text to parse. Its decisions can only be trusted where it has
been shown to be accurate and free of treatment-correlated bias.

## Decisions

1. **Own loader, pinned weights.** Laya is loaded with plain `torch` and `transformers`; the `laya` PyPI
   package is not used. The checkpoint revision is pinned, and `model.safetensors` is checked against a
   pinned SHA-256 before every load. Loading is refused on mismatch. Weights live outside the repository.
2. **Only the `choice` question type.** Each item has 2–8 options with unique keys. The individual's
   situation is written from their own perspective and contains only what they know. No treatment label
   reaches the model.
3. **A pre-specified enabling rule.** The rule was written in `laya_eval.py` before the first real-model run
   and has not been edited since. A category may act only if all four criteria hold on a synthetic,
   hand-written suite (at least 12 items per category):
   - accuracy ≥ 0.80;
   - order-consistency under option permutations ≥ 0.90;
   - held-out ECE ≤ 0.15 after one temperature refit;
   - p50 latency ≤ 1500 ms.

   `ambiguous` is never enabled.
4. **Result, and a stricter choice on top of the rule.** Two categories passed: `conflict_response` and
   `belief_stance`. The same evaluation also ran a treatment-sensitivity probe. A neutral individual heard
   one real curriculum passage and chose accept, qualify or reject; the treatment label never reached the
   model. The accept rate varied by source tradition from 0.633 to 1.000, a spread of 0.367. Letting
   `belief_stance` act would therefore let the provider, not the simulated people, favour some traditions'
   teachings.
   - Laya acts only on `conflict_response`.
   - `belief_stance` runs in **shadow**: Laya's answer is recorded next to the local decision and never
     applied.
   - All other categories stay local.

   No treatment-sensitivity probe was run for `conflict_response`; that is a limitation. The engine's
   conflict prompts are also worded differently from the suite's items. This choice is recorded in the
   Chronicles protocol before launch.
5. **Calibrated as evaluated.** The calibration criterion is met after one temperature refit, and runs
   apply that refit temperature: 0.50 for `conflict_response` and `belief_stance`
   (`laya_temperature_permille`; the grid's lower edge in both cases). The shipped temperatures (about
   1.76 for four options) are not used, so the 600-permille confidence threshold operates on the scale the
   rule certified. Each Laya decision records the temperature applied. The config rejects temperatures
   outside 0.50 to 5.00, the evaluated grid.
6. **Caps.**
   - Acting calls: at most 2 per region per month, with confidence ≥ 600 permille.
   - Shadow calls: at most 1 per region per month.
   - Acting and shadow calls use separate counters, so shadow scoring can never use up acting capacity.

   The integrity gate `laya_confined` checks after the run that Laya acted only in enabled categories and
   within these caps.
7. **Fail hard.** If a config enables Laya, the run checks before it starts that the pinned weights are
   present and that their SHA-256 matches; otherwise it refuses to start. It never quietly falls back. An
   empty category list means Laya acts on nothing. Laya results are recorded like any other decision, so
   replays never load the model. A record carries the hash of its item (instructions, options and state) and
   is replayed only when that hash matches; `chronicles verify` treats a mismatch as a failure.

## Consequences

- Laya's influence on a run is small and auditable: one category, capped, and shown per decision in
  DRISHTI and in `outcomes.json`.
- Re-running the evaluation with a different revision requires a new pin, a new evaluation report and a
  protocol change-log entry before any run uses it.
- Two Laya-enabled runs at once need about 5–6 GB of RAM, so local twins run one at a time beside
  Chronicles.
