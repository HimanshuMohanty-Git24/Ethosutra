# ADR 0007 — CLI intelligence gateway: Codex, OpenCode, Antigravity

Status: accepted (2026-12-08). Code: `src/ethosutra/gateway/`. Supersedes, for experiments, the Kaggle
inference path of ADRs 0004–0006 (kept as optional legacy, see [docs/legacy/kaggle.md](../legacy/kaggle.md)).

## Context

MasterPromptV2 replaces self-hosted GPU inference with locally installed AI clients signed in to the
user's own accounts: Codex CLI, Antigravity and OpenCode. The engine must stay deterministic and
provider-agnostic; every simulated individual must get an independent, tool-free context; no money may be
spent; a provider that becomes unavailable must pause its universe, never be swapped for another.

## Decision

1. **One gateway, one adapter per client.** `gateway/base.py` holds the shared machinery: process
   launching with a cleaned environment (paid-API key variables are removed), streaming JSONL parsing,
   process-tree kill on timeout or cancel, bounded concurrency, pacing (a minimum interval between request
   starts), throttle cool-downs, usage accounting and a live activity log for the dashboard. Adapters:
   `codex.py` (`codex exec`), `opencode.py` (`opencode run`), `antigravity.py` (readiness only).
2. **Eligibility is recorded, not assumed** (`gateway/eligibility.py`; CLI support alone is not
   permission). Decisions of 2026-12-08, from the published terms:
   - **Codex — permitted, bounded.** `codex exec` is the documented non-interactive mode of the official
     client, used with the user's own ChatGPT plan inside its included 5-hour and weekly limits.
     Conditions enforced in code: no API key; standard tier (`fast_mode` disabled); pause before the
     5-hour window reaches 80 % or the weekly window 60 %, and whenever purchased credits exist (the client
     could spend them); never use a rate-limit reset credit or retry around a limit; session request cap.
   - **OpenCode — permitted, bounded.** `opencode run` is the official non-interactive command. Free models
     (`opencode/*-free`) only; a reply reporting non-zero cost pauses the universe; the free-usage limit
     (HTTP 429 with `retryAfterMs`) pauses until the server's retry time.
   - **Antigravity — prohibited.** Its Additional Terms, item 6(b), prohibit "repurposing the Antigravity
     harness to act as a raw model proxy for an external agent loop or inference backend". Generating the
     decisions of simulated individuals is treated as that use. Readiness checks only; no prompt is sent.
   The residual uncertainty of each reading is recorded beside it. A change of terms requires updating the
   record before further use.
3. **Isolation per request.** Codex: `--ephemeral --ignore-user-config --ignore-rules --strict-config`,
   read-only sandbox in an empty working directory outside the repository, web search off, a neutral
   `model_instructions_file`, every optional feature and instruction block that the client allows to be
   disabled is disabled, and the reply is constrained by `--output-schema` (strict JSON schemas whose
   property order puts reasoning before the plan). OpenCode: private XDG configuration with deny-all
   permissions, `--standalone --archived`. Every reply is checked for tool events; a reply that used a tool
   is discarded and counted as an isolation violation.
4. **Pause, never switch.** Allowance exhaustion, sign-in problems, outages, eligibility blocks and budget
   guards raise `ProviderPaused` (with the replies that had already arrived). The runner rolls back to the
   last committed tick, records the pause and stops with `quota_exhausted` or `paused`. A universe is one
   provider and one model for all of its societies (`ExperimentConfig.universe`); nothing substitutes
   another provider or model.
5. **Throttling is not exhaustion.** HTTP 429 while the allowance snapshot is below the ceilings is a
   throughput limit: the gateway waits (60 s × 3^k), doubles its request interval and recovers it after a
   run of successes. It never treats this as permission to exceed the allowance.

## Consequences

- No GPU, no paid API, no Kaggle quota is needed for experiments; throughput is bounded by the plan
  allowance (Universe A: about 150 requests per hour at the throttle-adjusted pace).
- The Codex client declares its code-mode tools for the chosen model (about 6.8k input tokens per request).
  They are unusable here and replies are checked, but the harness text differs from a bare model prompt;
  it is identical for every society. Sampling parameters are not exposed and are recorded as not applied.
- The serving model behind a requested slug is not echoed by the client; the requested slug, client
  version and catalogue snapshot are recorded in the manifest instead.
- Adding a provider requires an adapter, an eligibility record with its basis, and tests of its stream
  parsing, isolation flags and pause classification (`tests/unit/test_gateway.py`).
