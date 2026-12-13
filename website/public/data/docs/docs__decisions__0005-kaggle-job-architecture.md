# ADR 0005 — Kaggle job architecture: private bundle, generated script kernels, ledger

Status: accepted (2026-12-07); the internet rule is amended by [ADR 0006](0006-in-job-model-fetch.md) — **superseded for experiments (2026-12-08)**: Kaggle is an optional legacy path; V2 universes use CLI intelligence providers ([ADR 0007](0007-cli-intelligence-gateway.md), [docs/legacy/kaggle.md](../legacy/kaggle.md))
(GPU jobs may fetch pinned, verified Hugging Face weights). Code: `src/ethosutra/remote/kaggle.py`,
`infrastructure/kaggle/runner/entry.py`.

## Context

GPU work must run on Kaggle within a hard campaign cap (min(10 GPU-h, 50 % of the remaining quota)),
without exposing code, data or credentials publicly. It must survive the end of a session, and every
remote result must trace back to an exact code version.

## Decision

- **Code bundle.** A deterministic zip (sorted entries, fixed timestamps) of `src/`, the processed corpus
  and manifest, configs and `pyproject.toml` is uploaded as the **private** dataset
  `<user>/ethosutra-bundle`. Its SHA-256 is embedded in every job, and the kernel refuses to run on a
  mismatch. The extension is `.ezip` so Kaggle does not auto-extract it.
- **Kernels.** Each job is a **private script kernel**. Its entry script is stdlib-only until the bundle is
  verified, and the job description is embedded as JSON. Internet is **off** for GPU jobs. Models come from
  Kaggle Models or from the output of an earlier CPU `fetch_model` kernel, which downloads a pinned
  Hugging Face revision and verifies every file against the hub's SHA-256/git-SHA-1. CPU jobs consume no
  GPU quota.
- **Budget guards.** Before each push the CLI checks `kaggle quota` and the local ledger against the cap.
  The ledger entry is written before the push. The push also sets a server-side timeout of wall budget
  + 600 s. Jobs never retry automatically.
- **Chunked runs.** A simulation stops at a wall-clock boundary with a checkpoint. The next kernel attaches
  the previous kernel's output (`kernel_sources`) and resumes. The stored config must match, except for
  operational fields (budget, description), which `config_hash` excludes. Every chunk verifies replay of
  all societies before exiting.
- Every job writes `job_report.json` (status, timings, errors, GPU info) even on failure, and exits 0 so
  Kaggle keeps its outputs.

## Consequences

- A crashed local session can recover from `artifacts/remote/jobs.jsonl` and PROJECT_STATUS.md.
- Results are traceable to the bundle hash and git commit.
- Kernel slugs are `ethosutra-<job>`. The account name never appears in committed files, because specs
  use `{user}`.
