# ADR 0001 — Event-sourced, integer-only simulation engine

Status: accepted (2026-12-07)

## Context

Ethosutra must let a reader verify that a society's history was produced by the rules, not edited after
the fact; runs must resume exactly after a Kaggle session ends; and the six societies must be comparable
step by step (MasterPrompt §§ 9, 12, 27).

## Decision

- All state changes are **events**. The engine reads state and emits events; pure reducers
  (`events/reducers.py`) are the only code that mutates `SocietyState`. Reducers use no RNG and no clock.
- Authoritative state holds **integers only** (fixed-point physics); `core/canonical.py` rejects floats so
  hashes are platform-independent.
- Events and daily state hashes are committed atomically per tick to SQLite; gzip snapshots are verified
  against the replayed hash. `persistence/snapshot.replay_society(verify_hashes=True)` rebuilds any society
  from its events and checks every recorded hash.
- Societies run in lockstep, each in its own state and event stream, with no shared mutable state.

## Consequences

- Any run can be replayed and audited; analyses read events, not ad-hoc logs.
- Resume after an interruption is exact (state rebuilt from events, then checked against the hash).
- Every new behaviour costs an event schema plus a reducer plus replay coverage. This overhead is accepted.
- Floats appear only in derived analytics, never in state.
