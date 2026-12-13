# Kaggle execution, checkpointing and recovery

How GPU work is run, paid for and recovered. Design rationale: [ADR 0005](../decisions/0005-kaggle-job-architecture.md),
amended by [ADR 0006](../decisions/0006-in-job-model-fetch.md) (in-job model fetch).

## Prerequisites

- Kaggle CLI authenticated (`kaggle config view` shows a username). Credentials are never printed or
  committed.
- `uv sync --extra analysis --extra corpus`.

## Budget rules (non-negotiable)

- The campaign cap is min(10 GPU-hours, 50 % of the remaining weekly quota) (MasterPrompt §31). Exceeding
  it needs the user's approval.
- `ethosutra remote submit` checks `kaggle quota` and the ledger before every push. It writes the ledger
  entry *before* pushing and passes a server-side timeout of wall budget + 600 s.
- `ethosutra remote quota` shows Kaggle's own counter next to the booked campaign total. If they disagree,
  trust the larger.
- Never resubmit a running or queued job. Never retry automatically.

## Job kinds

| Kind | Accelerator | Internet | Purpose |
| --- | --- | --- | --- |
| `fetch_model` | none (CPU) | on | download a pinned Hugging Face snapshot and verify every file into the kernel output |
| `benchmark` | T4 × 2 | off, or on with `fetch_specs` | throughput, attention variants and validity of candidate models on the real prompt workload |
| `simulate` | T4 × 2 | off, or on with `fetch_specs` | create or resume an experiment run in wall-clock chunks |
| `probe` | none (CPU) | off | list the mounted inputs and resolve model directories, to check a GPU job's attachments for free |

## Model weights

- Official Kaggle Models (`model_sources`, e.g. `qwen-lm/qwen-3/transformers/4b/1`) mount in seconds.
- Hugging Face models: list their pinned fetch spec under `payload.fetch_specs` and set `internet: true`.
  The job downloads and verifies the snapshot into local disk before loading, which takes about a minute.
  Do **not** attach a `fetch_model` kernel's output for this: reading 8 GB from it took 27 minutes in
  bench-001.
- Write a fetch spec with `uv run ethosutra remote model-spec <repo> --name <dir> --out configs/remote/fetch-<x>.yaml`.

## Typical flow

```bash
uv run ethosutra remote quota
uv run ethosutra remote submit val-001 --spec configs/remote/val-001.yaml --planned-hours 1.0 --yes
uv run ethosutra remote status val-001          # queued -> running -> complete | error
uv run ethosutra remote fetch val-001           # downloads outputs and books GPU hours in the ledger
```

`fetch` writes to `artifacts/remote/<job>/output/`. For `fetch_model` jobs always pass
`--pattern 'json$|log$'`, or the model weights (8 GB) are downloaded.

## Chunked simulations and resume

A simulate job stops itself at `wall_seconds − margin_seconds`, with a checkpoint (`status:
budget_exhausted`, `resumable: true`), verifies replay of every society, and saves `/kaggle/working/run`
as output. To continue:

1. Write a spec with a new job name, the same `config_file`, `resume: true`, and
   `kernel_sources: ["{user}/ethosutra-<previous-job>"]`. Keep the same `model_sources` and
   `fetch_specs`.
2. Submit it. The entry script finds the previous run by `run_id` among the attached inputs, copies it, and
   resumes. The stored config must match, except for operational fields (budget, description).
3. Every chunk writes `job_report.json`, `validation_report.json`, `experiment_report.md` and, for runs
   with two controls, `comparison.{json,md}`.

A run in a terminal state (`completed`, `failed`) is never resumed. The entry script refuses.

## If a session ends while a job is running

Everything needed is on disk:
- `artifacts/remote/jobs.jsonl` (ledger);
- `artifacts/remote/<job>/{job.json,kernel-metadata.json,entry.py}`;
- the "Kaggle jobs" table in `PROJECT_STATUS.md`.

Run `ethosutra remote status <job>`, then `fetch` once it is complete.

## Local dry runs

The entry script honours `ETHOSUTRA_KAGGLE_INPUT`, `ETHOSUTRA_KAGGLE_WORKING`, `ETHOSUTRA_CODE_DIR` and
`ETHOSUTRA_FETCH_DIR`, so a job can be rehearsed on CPU against a fake `/kaggle/input` tree (see
`tests/integration/test_kaggle_entry.py`, which also stubs the hub to test fetch verification).
