# ADR 0004 — Inference: Hugging Face Transformers on Kaggle 2×T4, recorded outputs

Status: accepted (2026-12-07) — **superseded for experiments (2026-12-08)**: Kaggle is an optional legacy path; V2 universes use CLI intelligence providers ([ADR 0007](0007-cli-intelligence-gateway.md), [docs/legacy/kaggle.md](../legacy/kaggle.md))

## Context

The only free accelerators are Kaggle's 2 × Tesla T4 (15 GB each, compute capability 7.5). Only fp16 is
native; bf16 is emulated, and there is no FlashAttention-2. The measured runtime image (`research/reports/kaggle-environment.md`) has Python
3.13, torch 2.11 + CUDA 13, transformers 5.20, and **no vLLM, llama.cpp or bitsandbytes**. Recent vLLM
releases no longer target Turing GPUs, and installing them would make every job depend on internet access
and a fragile build. The MasterPrompt warns against treating two GPUs as one memory space.

## Decision

- `TransformersProvider`: fp16, SDPA attention, one full model replica per T4 (data parallel, no tensor or
  pipeline split), and one shared work queue that both replicas pull batches from.
- All requests of a tick from all societies are generated together (event-driven batching across
  societies). Batches never mix sampling settings, are sorted by prompt length, and are capped by both row
  count and a KV-cache token budget (`max_batch_tokens`). A CUDA out-of-memory error halves the batch and
  lowers the row cap for the rest of the run.
- Qwen3 hybrid models run with thinking disabled through the chat template.
- **Sampling is not claimed to be reproducible on GPU.** Every prompt, raw output, parse result and token
  count goes to the run's inference log. `RecordedProvider` re-runs a simulation from those outputs, so
  replay and audit do not depend on regenerating text.
- vLLM stays an optional future provider (the `provider: vllm` config value is reserved) and is not a
  dependency.

## Consequences

- Throughput is limited by HF `generate` (no paged attention, no continuous batching). The benchmark
  (bench-001) measures this rather than assuming it. Prefix caching of the shared system prompt is a
  candidate optimisation if prefill dominates.
- 8B-class fp16 models do not fit one T4. Using one would need weight sharding or 4-bit quantisation, and
  neither is available offline.
