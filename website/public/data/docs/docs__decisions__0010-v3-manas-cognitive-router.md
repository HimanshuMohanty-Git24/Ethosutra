# ADR 0010 — V3 MANAS: hybrid local and external cognition under a fixed request budget

Status: accepted (2026-12-09). Code: `src/ethosutra/v3/manas.py`, `policy.py`, `runner.py`,
`src/ethosutra/cli/v3.py`. Description: `docs/simulation/v3-cognition.md`. Protocol:
`research/protocols/v3-chronicles.md`.

## Context

A century with several hundred living people produces millions of choices. The only external intelligence
is the user's existing ChatGPT plan through the Codex CLI. A bounded probe (`research/reports/v3-provider-probe.json`)
showed about 7–8k prompt tokens per call from CLI overhead, and a weekly window that must also cover other
work. No paid API, credits or extra accounts may be used. The directive asks for mostly local cognition,
with external deliberation reserved for decisions that matter.

## Decisions

1. **Layers, cheapest first.**
   - Prakriti: physical processes in the engine.
   - Local policy: the household planner and rule-based social processes.
   - Laya: local typed decisions; see ADR 0011.
   - External deliberation: four service levels.

   The engine raises *situations*. The router scores each one from treatment-blind features: a category
   base plus (stakes−50)/4 plus (novelty−50)/5, clipped to 0..100. It then picks the shallowest layer that
   the score requires and the budget allows.
2. **Service levels.** luna `gpt-5.6-luna` (low effort, score ≥ 45), terra `gpt-5.6-terra` (low, ≥ 60), sol
   `gpt-5.6-sol` (medium, ≥ 75), astra `gpt-5.6-sol` (high, ≥ 92). Astra uses the same model as Sol at
   higher reasoning effort because the plan offers no larger model. Every founder's education uses Luna
   (pre-registered), so the treatments receive their curricula at the same service level.
3. **Equal envelopes.** The run budget is split equally by birth-society slot. For Chronicles (600
   requests, 6 societies, 20 founders) each society gets 100:
   - 20 education calls (one per founder);
   - 10 reserved for contact;
   - 70 for life situations. These are released by decade (a society cannot spend the century's budget in
     its first years), at most one per society per month.

   Per-society tier caps are equal shares of terra 60, sol 30 and astra 6. Ties are broken by a hash of the
   situation id. When a pool is empty the decision falls to the local layers. No society can borrow
   another's envelope.
4. **Policies, not actions.** External deliberation writes a bounded, declarative personal policy
   (priorities, sharing, risk, authority, conflict style, reconsideration triggers, plus free-text goals and
   commitments). The local layers then execute it for years. A policy is data, never code. Every reply is
   untrusted: it is parsed, validated against bounded schemas, and applied only through engine functions.
   Invalid output falls back to a local decision, which is recorded as such.
5. **Record and replay.**
   - Every routed decision is stored in the archive with its prompt hash and raw output (external, Laya or
     local).
   - A recorded decision is replayed only if its prompt hash equals the current prompt's.
   - Each external reply is also written the moment it arrives. A pause in the middle of a step (day-0
     education is 120 calls) never loses or re-sends a reply already received.
   - A failed or unparseable call stays recorded as an external request with a local fallback.
     `chronicles verify` replays it as a failure; a resume asks it again.
   - Routing reads only world state (situation scores, per-society tier caps, decisions routed so far), so
     a resume routes exactly as an uninterrupted run does.
   - The requests actually sent, retries included, are counted across sessions (`requests_sent`). The caller
     refuses to exceed the budget with that count: the run pauses as `budget_guard` instead of quietly
     routing locally.
6. **Provider limits are respected, never worked around.**
   - Calls are paced (24 s) with concurrency 2.
   - The guard pauses at the configured share of the weekly window.
   - After 3 failed batches the run pauses as `provider_unavailable`.
   - `chronicles start --detach` runs a supervisor. It resumes after the provider's reported reset
     (quota) or after a 15 min to 2 h back-off (outage, at most 6 tries), and stops for anything that needs
     a person.

   No account, model or provider switching. No raised ceilings.

## Consequences

- External requests are a scarce, pre-allocated resource. Their allocation is part of the pre-registered
  design, not tuned during a run.
- The policy vocabulary is identical for every society and names generic human concerns, but it still
  shapes what is cheap to express (a documented limitation).
- A run may take longer in wall-clock time than its CPU needs, because it waits for allowance windows.
  The supervisor makes this unattended.
