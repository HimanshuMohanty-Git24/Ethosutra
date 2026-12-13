# Model benchmark (MasterPrompt §17, §29)

Measured on Kaggle, 2 × Tesla T4 (15 GB each), fp16, one model replica per GPU, transformers 5.20.2,
torch 2.11.0+cu130. Every candidate gets the identical seeded prompt set, built from the real prompt
templates (decision prompts captured from a mock-policy simulation, education prompts from every
treatment's corpus, reflection prompts), and identical sampling (temperature 0.7, top-p 0.9,
max_new_tokens 350). Benchmark outputs are engineering measurements, not simulation results.

Tables below are generated from each job's `job_report.json` by `scripts/bench_report.py`; numbers are
copied, never retyped.

## bench-001 (2026-12-07/08): one of three candidates measured

Spec `configs/remote/bench-001.yaml`, bundle commit 296f82a. Kaggle's GPU counter went from 0.01 h to
0.67 h; the ledger books 0.737 h (reported runtime 2352 s + 300 s session allowance).

What happened:

- **Qwen3-4B-Instruct-2507: not measured.** Its weights were attached as the output of the CPU fetch job.
  Reading them took 1640 s: the first tensor took 636 s, and the second replica then loaded in 5 s from
  the page cache. The model's time budget was gone before the sweep started. Remedy: the job now
  downloads the pinned, hash-verified snapshot itself ([ADR 0006](../../docs/decisions/0006-in-job-model-fetch.md)).
- **Qwen3-4B (Kaggle Models): CUDA out of memory in prefill** at the first sweep point (batch 4). The
  failed allocation (746 MiB) is the size of one full fp32 attention-score matrix (32 heads × ~2470² ×
  4 bytes), so SDPA was running its O(L²) math kernel rather than a fused one. The provider's OOM
  splitting should have recovered, but each retry ran inside the `except` block, where the traceback
  kept the failed attempt's activations alive. Every split down to one row failed too. The bug is fixed
  and covered by a regression test.
- **Qwen3-1.7B: measured.** Per sequence it was fastest at batch 8 (0.83 seq/s over both GPUs, about
  19 s per batch of 8). Batches of 16 and 24 were *slower* per sequence (0.57 seq/s), which also points
  to quadratic attention cost. Decision replies parsed 88.7 % of the time (63/71), with 1.24 plan steps
  on average. Education and reflection replies all parsed, but education stances were 44 accept and
  4 qualify, with no rejections.

bench-002 re-measures both 4B candidates with the fixes. It also probes which SDPA kernels run on the
T4, and times chunked prefill and prefix caching.

### Generated tables

Job `bench-001` — status **ok**, elapsed 2351.6 s; GPU: ['Tesla T4', 'Tesla T4']; torch 2.11.0+cu130.
Prompt set sizes: {'decision': 71, 'education': 48, 'reflection': 10}.

#### Qwen3-4B-Instruct-2507

- load 1640.64 s from `/kaggle/input/notebooks/{user}/ethosutra-fetch-qwen3-4b-2507/models/qwen3-4b-instruct-2507`, wall 1664.8 s; **no measurements** (skipped phases: ['throughput@4', 'throughput@8', 'throughput@12'])

#### Qwen3-4B

**error:** `OutOfMemoryError: CUDA out of memory. Tried to allocate 746.00 MiB. GPU 0 has a total capacity of 14.56 GiB of which 40.81 MiB is free. Including non-PyTorch memory, this process has 14.52 GiB memory in use. Of the allocated memory 14.04 GiB is allocated by PyTorch, and 363.97 MiB is reserved by PyTorch but unallocated. If reserved but unallocated memory is large try setting PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True to avoid fragmentation.  See documentation for Memory Management  (https://docs.pytorch.org/docs/stable/notes/cuda.html#optimizing-memory-usage-with-pytorch-cuda-alloc-conf)`

#### Qwen3-1.7B

- load 11.56 s on devices [0, 1], transformers 5.20.2, wall 439.6 s
- peak VRAM after run (GB per device): [12.82, 12.9]; OOM splits total: 0
- generation defaults: {'top_k': 20, 'min_p': None, 'repetition_penalty': None}; best batch size 8
- skipped phases: none

| batch | seqs | batches | sec | seq/s | prompt tok/s | gen tok/s | mean prompt | mean gen | truncated | OOM | peak VRAM GB |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 8 | 32 | 4 | 38.43 | 0.833 | 2010.5 | 63.1 | 2414.8 | 75.8 | 0 | 0 | [7.17, 6.87] |
| 16 | 64 | 4 | 112.98 | 0.566 | 1397.0 | 44.8 | 2466.1 | 79.1 | 0 | 0 | [10.91, 10.39] |
| 24 | 71 | 4 | 124.87 | 0.569 | 1405.2 | 44.2 | 2471.3 | 77.7 | 0 | 0 | [12.82, 12.9] |

| validity | n | parse ok | truncated | other |
| --- | --- | --- | --- | --- |
| decision | 71 | 0.887 | 1 | mean steps 1.24, mean/max gen tokens 82.8/350, 108.83 s |
| education | 48 | 1 | 0 | stances {'accept': 44, 'qualify': 4} |
| reflection | 10 | 1 | 0 | |

Decision action types: {'explore': 28, 'gather': 13, 'move_to': 12, 'talk': 10, 'eat': 5, 'drink': 3, 'sleep': 3, 'cultivate': 2, 'give': 1, 'build': 1}

Decision error kinds: {'plan step 1 (build) is malformed': 3, 'no JSON object found in the reply': 2, 'plan step 1 (explore) is malformed': 1, 'plan step 1 (work_on) is malformed': 1, 'plan step 1 is not a JSON object': 1}

Sample decision outputs (verbatim, truncated):

    {"thought": "I am at (16,16) on grassland with plenty of food. I should explore nearby areas to find water and potentially gather more food. I also need to check if others are nearby to see if I can share resources with them.", "goal": "Explore nearby areas for water and food, and check if others are nearby to share resources", "continue_current": true, "plan": [{"type":"explore","direction":"south","distance":1}]}
    {"thought": "I need to explore the area to find water and food, as I am not doing anything right now. I should start by moving to the nearest water source to ensure I can drink before nightfall.", "goal": "Find water and food to satisfy my needs and prepare for the night", "continue_current": true, "plan": [{"type":"move_to","x":14,"y":14}]}
    {"thought": "I need to sleep through the night, so I should first find a safe place to rest and ensure I have enough food and water to sustain me through the night.", "goal": "sleep through the night", "continue_current": true, "plan": [{"type":"move_to","x":16,"y":16},{"type":"drink"}]}

## bench-002 (2026-12-08): no measurement survived

Spec `configs/remote/bench-002.yaml`, commit db3fb67, bundle a1d4064f606f. Reported runtime 1065 s; the
ledger books 0.379 h. The in-job fetch worked: Qwen3-4B-Instruct-2507 downloaded in 35 s, verified
(12 files) in 25 s, and loaded on both GPUs in 35 s, against 1640 s from the attached kernel output in
bench-001. All three models then failed, and the report kept none of their measurements:

- **Qwen3-4B-Instruct-2507 and Qwen3-1.7B: `RuntimeError: Invalid backend`.** The attention phase
  timed six variants, two of which restricted SDPA to the memory-efficient kernel and so disabled
  the math fallback. "Invalid backend" can only arise with math disabled, so one of those two was
  selected (the 1.7B traceback runs through the prefix cache: `prefix_cache+efficient_only`). With a padding mask, transformers expands the key/value heads and that kernel
  runs. Without one (a one-row batch, or the shared-prefix forward of the prefix cache), transformers
  passes the 8 key/value heads to SDPA with `enable_gqa`. The efficient kernel rejects that, and no
  other kernel was allowed. The 2507 model failed in decision validity after about 11 minutes; the 1.7B
  model failed in education validity. Fix: restricting SDPA kernels now requires `math`, and no
  attention variant restricts kernels at all. With math enabled torch already prefers a fused kernel
  where one accepts the input; flash and cuDNN attention do not run on a T4 (sm 7.5).
- **Qwen3-4B: CUDA out of memory while loading** (7.37 GiB requested, 7.96 GiB already in use on GPU 0).
  After the 2507 model failed, the entry loop still held its provider, so its weights were never
  released. Fix: each model is released in a `finally` block before the next one loads.
- **Lost measurements.** `run_benchmark` returned its report only at the end, so each exception
  discarded every finished phase. Fix: results are filled in place, and `job_report.json` is rewritten
  after every phase together with per-phase timings.

All three are covered by regression tests that fail on the old code (`tests/unit/test_benchmark_robustness.py`).
A local CPU dry run of the generated entry script (tiny random Qwen3, attention phase on) then ran
every phase and wrote each to the report. bench-003 measures
Qwen3-4B-Instruct-2507 in full and Qwen3-4B for validity only: same architecture, so the same speed.
