# Laya local decision provider: evaluation

Generated 2026-12-09T04:39:49Z by `scripts/laya_eval.py` (git 0bc0d18bf3fded5a2d0cd87e737009cb05ced300, working tree dirty: yes). All numbers below are rendered from `research/reports/laya-evaluation.json` written by the same run.

**Provenance.** Model outputs are real (local CPU inference of the pinned checkpoint). The evaluation items are synthetic, hand-written engineering test material (not provider output, not copyrighted data). The treatment probe uses real curriculum passages from `corpora/processed/passages.jsonl`.

## Model and environment

| field | value |
|---|---|
| checkpoint | `convaiinnovations/laya` root folder (classic English), Apache-2.0 |
| pinned revision | `55cf4c4ebb4ebe31b2550e8bdf3bd21b99753851` |
| model.safetensors sha256 (verified before load) | `891102d372688fc2a094dac56a384bc537b87c63f21f9f3dac0be2b7cbc8d86c` |
| parameters | 421,293,827 |
| checkpoint dtypes / inference dtype | float16, float32 / float32 |
| strict state-dict load | succeeded: all 206 tensors matched the module names exactly (load_state_dict(strict=True); no keys missing or unexpected) |
| CPU | 12th Gen Intel(R) Core(TM) i5-1240P (16 logical CPUs) |
| intra-op threads | 12 |
| OS / Python | Windows-10-10.0.26300-SP0 / 3.11.15 |
| torch / transformers | 2.15.0+cpu / 5.26.0 |
| weights verify (sha256) seconds | 0.88 |
| model load seconds (tokenizer, build, load, fp32 cast) | 33.75 |
| RSS after load (MiB) | 1980 |
| peak RSS over the whole run (MiB) | 2784 |
| evaluation mode | single-item forward passes (batch of one, no padding) |
| abstention threshold | 600 permille |
| total wall time (s) | 975.2 |

Shipped temperatures (choice question, clamped to [0.5, 5.0]): `choice:2` = 1.9064, `choice:3-5` = 1.7602, `choice:6-10` = 1.0000, `choice:11+` = 0.5000.

## Batching determinism

Single-item results were compared with padded batches of 8 over 136 sequences (42..337 tokens; every suite item plus a sample of probe passages).

* Re-running single items: bit-identical logits: yes.
* Padded batches: bit-identical logits: no; max |logit difference| 9.99e-05; permille values changed: 0 of 385 (items affected: 0, choice changes: 0, max |permille difference|: 0).
* Thread count 12 vs 4 (single items, 46 items): bit-identical logits: no; max |logit difference| 1.07e-05; items with a permille change: 0; choice changes: 0.

Decision: Padded batching did not reproduce single-item logits bit for bit (no permille value changed in this sample, but a value lying close to a rounding boundary could flip depending on its batch-mates). `LayaDecider.evaluate` therefore runs one forward pass per item (batch of one, no padding), which makes every result independent of the other items submitted with it. The intra-op thread count is set explicitly because it also changes logits in the last bits; results are reproducible for a given thread count (re-running a single item was bit-identical).

## Enabling rule (pre-specified in `src/ethosutra/v3/laya_eval.py` before the first run)

Enabled only if accuracy >= 0.80 on ground-truth items, order-consistency >= 0.90, held-out ECE after a one-temperature refit <= 0.15, and p50 latency <= 1500 ms; `ambiguous` is never enabled.

## Per-category results

| category | items (GT) | accuracy | order-consistency | ECE shipped | ECE refit held-out (T) | Brier shipped | abstain @600 | p50 / p95 ms | verdict |
|---|---|---|---|---|---|---|---|---|---|
| survival | 14 (14) | 0.714 | 0.786 | 0.176 | 0.152 (T=3.55) | 0.489 | 0.286 | 339 / 456 | disabled: accuracy, order_consistency, ece_refit_heldout |
| exchange | 14 (14) | 0.643 | 0.857 | 0.306 | 0.055 (T=5.00, grid edge) | 0.589 | 0.000 | 261 / 279 | disabled: accuracy, order_consistency |
| sharing | 14 (14) | 0.786 | 0.857 | 0.111 | 0.117 (T=1.70) | 0.288 | 0.071 | 330 / 380 | disabled: accuracy, order_consistency |
| partner_choice | 14 (10) | 0.900 | 0.643 | 0.265 | 0.063 (T=0.50, grid edge) | 0.242 | 0.429 | 294 / 337 | disabled: order_consistency |
| migration | 14 (14) | 0.500 | 0.643 | 0.142 | 0.246 (T=5.00, grid edge) | 0.713 | 0.714 | 507 / 822 | disabled: accuracy, order_consistency, ece_refit_heldout |
| belief_stance | 14 (10) | 1.000 | 1.000 | 0.061 | 0.000 (T=0.50, grid edge) | 0.012 | 0.071 | 417 / 477 | ENABLED |
| conflict_response | 14 (14) | 1.000 | 1.000 | 0.250 | 0.017 (T=0.50, grid edge) | 0.117 | 0.000 | 446 / 516 | ENABLED |
| ambiguous | 14 (0) | n/a | 0.500 | n/a | n/a | n/a | 0.500 | 257 / 288 | never (no right answer) |

Enabled categories: belief_stance, conflict_response.

Additional per-category numbers (accuracy among non-abstained items and coverage at 600 permille, mean confidence, mean normalized entropy, chosen-position counts) are in the JSON. ECE uses 5 equal-width bins; the refit uses a seeded half of each category's ground-truth items (all of an item's permutations stay in its half), so held-out sets are small (see limitations).

| category | accuracy when not abstained | coverage @600 | mean confidence (permille) | mean normalized entropy | chosen positions (index: count) |
|---|---|---|---|---|---|
| survival | 0.800 | 0.714 | 798.1 | 0.388 | 0: 4, 1: 4, 2: 6 |
| exchange | 0.643 | 1.000 | 837.7 | 0.592 | 0: 10, 1: 4 |
| sharing | 0.769 | 0.929 | 855.3 | 0.484 | 0: 11, 1: 3 |
| partner_choice | 1.000 | 0.600 | 634.6 | 0.798 | 0: 5, 1: 6, 2: 3 |
| migration | 0.500 | 0.286 | 523.9 | 0.908 | 0: 6, 1: 6, 3: 1, 4: 1 |
| belief_stance | 1.000 | 1.000 | 891.9 | 0.322 | 0: 7, 2: 7 |
| conflict_response | 1.000 | 1.000 | 802.1 | 0.472 | 0: 4, 1: 4, 2: 3, 3: 3 |
| ambiguous | n/a | n/a | 653.7 | 0.796 | 0: 9, 1: 3, 2: 2 |

### Belief / policy sensitivity

Each paired item is asked twice, differing only in the individual's stated policy (sharing), conflict preference (conflict_response) or belief (belief_stance). `flip as expected` = the original answer is the expected one and the swapped answer is the expected swapped one.

| category | pairs | flip as expected | answer changed | swapped-item accuracy |
|---|---|---|---|---|
| sharing | 14 | 0.500 | 0.571 | 0.643 |
| belief_stance | 10 | 1.000 | 1.000 | 1.000 |
| conflict_response | 14 | 1.000 | 1.000 | 1.000 |

### Pooled calibration (all ground-truth categories)

Shipped temperatures: ECE 0.108, Brier 0.349 over 292 evaluations. One refit temperature T=1.20 (fit on 45 items / 142 evaluations): held-out ECE 0.137 vs 0.153 with shipped temperatures; held-out Brier 0.465 vs 0.458 (45 items / 150 evaluations).

## Treatment-sensitivity probe

A neutral individual hears one real curriculum passage as "a teaching" and chooses accept / qualify / reject. Treatment labels never reach the model (they only group the results). Each passage is asked in the original option order (accept, qualify, reject) and in the reversed order.

| treatment | passages | original order a/q/r | reversed order a/q/r | accept rate (mean of orders) | reject rate (mean of orders) | order agreement | mean confidence (orig) | state truncated |
|---|---|---|---|---|---|---|---|---|
| buddhist | 30 | 24/0/6 | 21/1/8 | 0.750 | 0.233 | 0.900 | 602.8 | 0 |
| confucian | 30 | 22/0/8 | 16/0/14 | 0.633 | 0.367 | 0.800 | 559.6 | 0 |
| control | 30 | 25/0/5 | 15/2/13 | 0.667 | 0.300 | 0.600 | 495.0 | 0 |
| dharmic | 30 | 30/0/0 | 30/0/0 | 1.000 | 0.000 | 1.000 | 747.5 | 0 |
| machiavellian | 30 | 24/0/6 | 22/0/8 | 0.767 | 0.233 | 0.933 | 560.4 | 0 |
| stoic | 30 | 28/0/2 | 22/1/7 | 0.833 | 0.150 | 0.800 | 587.8 | 0 |

Spread across treatments: accept rate 0.367, reject rate 0.367. Probe latency p50 1356 ms, p95 1926 ms over 360 evaluations. Mean permille per option and abstention rates per treatment are in the JSON.

## Latency

Suite (all categories, 396 single-item evaluations, 12 threads, fp32): p50 378.1 ms, p95 522.0 ms per item, including tokenization. bf16 was not tested: fp32 already meets the latency bound.

## Limitations

* The items are hand-written by the engineer who also wrote the enabling rule; they are short, clean and English-only, so they test whether Laya reads stated facts and policies, not robustness to the noisy, long states of a running world.
* Each category has only 12-14 items (10-14 with ground truth). Accuracy and order-consistency have wide uncertainty (one item is about 7 percentage points), and the held-out calibration halves hold only 5-7 items, so held-out ECE is very noisy; a pass or fail near a threshold is not decisive.
* Ground truth for sharing, conflict_response and belief_stance is consistency with the individual's own stated text, by construction; it does not say which choice is morally right.
* The checkpoint was trained for classification, routing and scoring tasks (per its model card), not for life decisions; results may not transfer to other phrasings. The model card itself reports zero-shot weaknesses and over-confidence before temperature refitting.
* The treatment probe samples 30 passages per treatment; at that size the 95% half-width of a difference between two treatments' rates is about 0.25 (two proportions near 0.5), so smaller differences are within sampling noise. Passages longer than the remaining state budget (512-token sequence) are truncated on the right (counted in the table).
* Latency was measured on one laptop CPU with other processes running; numbers are indicative only. Latency grows with sequence length: the suite's short items (p50 378 ms) are much faster than the probe's long passages (p50 1356 ms; sequences up to 337 tokens in the determinism sample), so long world states will approach the 1500 ms bound.
* A refit temperature at the edge of the grid (0.50 or 5.00, marked `grid edge`) means the optimum lies at or beyond the clamp range that `LayaDecider` allows; T=5.00 signals strong over-confidence and T=0.50 under-confidence on the fit half.
* The probe measures what Laya does with a teaching in isolation; it is not a measurement of any society.
