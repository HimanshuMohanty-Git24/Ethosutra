# Kaggle execution — optional legacy path

Since MasterPromptV2 (2026-12-08), Ethosutra universes are driven by CLI intelligence providers
([ADR 0007](../decisions/0007-cli-intelligence-gateway.md)). The Kaggle path (self-hosted Hugging Face
models on 2×T4 GPUs) is kept working and tested, but is no longer used for experiments. Nothing was
deleted: code, configurations, the job ledger and every fetched artifact are preserved.

## What remains, and where

| Item | Location |
| --- | --- |
| Packaging, submission, status, fetch, ledger (`ethosutra remote ...`) | `src/ethosutra/remote/` |
| Kernel entry script and smoke test | `infrastructure/kaggle/` |
| Job specifications (bench-001…003, fetch, probe, val-001) | `configs/remote/` |
| Kaggle-only experiment configurations (Stage B+C validation, Stage D pilot) | `configs/legacy/kaggle/` (moved from `configs/experiments/` on 2026-12-08) |
| Transformers provider (data-parallel replicas, KV-budget batching, OOM recovery, prefix cache) | `src/ethosutra/inference/transformers_provider.py` |
| Execution guide (budget rules, checkpointing, recovery) | [kaggle-execution.md](kaggle-execution.md) |
| Design records | ADRs [0004](../decisions/0004-inference-transformers-kaggle.md), [0005](../decisions/0005-kaggle-job-architecture.md), [0006](../decisions/0006-in-job-model-fetch.md) |
| Benchmark report | `research/reports/model-benchmark.md` |
| Job ledger and per-job outputs (local, gitignored) | `artifacts/remote/jobs.jsonl`, `artifacts/remote/<job>/` |

## State at retirement (2026-12-08)

- GPU hours booked: 1.128 of the 10 h campaign cap (smoke-001 0.01, bench-001 0.737, bench-002 0.379).
- bench-003 (benchmark pass 3) was pushed on 2026-12-08 15:47 local; the client reported "Kernel version 1
  successfully pushed", but at about 18:45 local the kernel was not accessible (`kernels.get` denied) and was absent
  from the account's kernel list. It was not resubmitted. Its GPU time, if any, is unknown and not booked.
- No Stage B–E experiment was run on Kaggle.

## Using it again

The rules in [kaggle-execution.md](kaggle-execution.md) still apply: check `kaggle quota` and the ledger
before every submission, never resubmit a running job, no retry loops, private artifacts only. The CLI is
`ethosutra remote --help`; the inference extra is `uv sync --extra inference`.
