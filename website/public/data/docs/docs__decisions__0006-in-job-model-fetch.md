# ADR 0006 — Hugging Face weights are fetched by the GPU job itself (amends ADR 0005)

Status: accepted (2026-12-08). Code: `infrastructure/kaggle/runner/entry.py` (`fetch_verified`,
`prefetch`), `src/ethosutra/remote/kaggle.py` (`resolve_payload`), `src/ethosutra/experiments/factory.py`
(`FETCHED_MODELS`).

## Context

[ADR 0005](0005-kaggle-job-architecture.md) kept internet off for GPU jobs. Hugging Face weights reached
them as the output of an earlier CPU `fetch_model` kernel, attached through `kernel_sources`.

bench-001 measured what that costs. Loading Qwen3-4B-Instruct-2507 (8.05 GB, fp16) from the attached
kernel output took **1640 s**, and the first tensor alone took 636 s. The second replica then loaded in
5 s from the page cache, so the time was spent reading the mount, not loading. Official Kaggle Models
mounts loaded in 12–22 s. The CPU fetch job had downloaded and verified the same 8 GB from the hub in
**50 s**. At 27 minutes per session, a chunked simulation would pay almost half a GPU-hour per chunk just
to read weights.

## Decision

- A `benchmark` or `simulate` job spec may list `fetch_specs`: `fetch_model` specs, with a pinned
  revision and a SHA-256 or git SHA-1 for every file. `resolve_payload` inlines them into the job at
  submission and refuses specs that are not pinned and fully hashed. It also refuses `fetch_specs`
  unless the job sets `internet: true`.
- Before any model loads, the job downloads each snapshot into local disk (`/tmp/ethosutra-models/<name>`)
  and verifies every file. Any mismatch deletes the weights and stops the job before it runs. Fetched
  weights are never written to `/kaggle/working`, so they never become job output.
- Model resolution searches fetched snapshots first, then `/kaggle/input`. The verification manifest is
  carried into the run's model provenance, as before.
- Internet is the only change: what runs is unchanged. The code is the verified bundle, agent output is
  never executed, and no other network call exists. CPU `fetch_model` jobs remain available.

## Consequences

- Model loading costs about a minute per session instead of 27, at the price of internet access in GPU
  kernels and a dependency on the hub being reachable. If the hub is down, the job fails at the fetch, and
  that failure is recorded in `job_report.json`.
- Provenance is unchanged: the same revision and per-file hashes are verified in every session.
- Models from official Kaggle Models mounts need neither internet nor a fetch.
