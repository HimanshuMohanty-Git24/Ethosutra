# ADR 0008 — Routines, unattended supervision and Ethosutra Live

Status: accepted (2026-12-08). Code: `simulation/routines.py`, `inference/cache.py`,
`experiments/runner.py`, `experiments/supervisor.py`, `live/`, `web/`.

## Context

A plan allowance buys a few hundred model requests per hour, so a week-long universe of 30 individuals
needs fewer requests per simulated day than the V1 decision schedule. It also runs for days with pauses
for allowance windows, and a researcher needs to watch it without touching the files.

## Decisions

1. **Agent-authored routines.** A decision reply may include a declarative routine: one to four ordinary
   action proposals repeated by the engine without new requests, at most 12 cycles or 72 hours, with up to
   three stop/interrupt conditions from a fixed vocabulary (need thresholds, carried amounts, day/night,
   someone in view). Never code. Each step is re-validated when it starts; a rejected step ends the
   routine; social input still triggers a decision. The vocabulary is identical for all societies, and the
   engine never writes a routine for an individual. Routine adoption and end are events, replayed like any
   other.
2. **Pause/resume is exact.** Replies are written to `inference/responses.jsonl` as they arrive (fsync per
   reply), keyed by request id and exact prompt. A pause discards the uncommitted tick and the re-run serves
   the recorded replies, so a resumed universe ends in the same state as an uninterrupted one and no reply
   is paid for twice (`tests/integration/test_v2_runtime.py` checks state hashes for pauses at three points).
3. **Supervisor.** `ethosutra experiment start` runs a detached supervisor that resumes after allowance
   pauses (waiting for the provider's reported reset and re-reading the allowance first) and after
   provider outages (15 min doubling to 2 h). It stops for anything that needs a person: operator pause or
   stop, a degraded day (more than 25 % neutral fallbacks), budget guards, sign-in, eligibility. A run lock
   (pid-checked) prevents two runners; a live supervisor (`live/supervisor.json`) prevents a second
   supervisor, including while the first is waiting. `experiment ensure` (used by
   `scripts/start-ethosutra.ps1`) starts or resumes only in the unattended-safe cases.
4. **Ethosutra Live.** A loopback-only stdlib HTTP service (`live/server.py`) with Server-Sent Events reads
   the run directory: the event store is opened read-only (`mode=ro`, WAL lets readers proceed while the
   runner commits) and state at any tick is reconstructed by folding recorded events from in-memory
   keyframes. Nothing is inferred and no provider is contacted, so live observation and replay are the same
   code. Controls only write `control.json`, which the runner honours at the next tick boundary; they need
   a same-origin loopback request carrying `X-Ethosutra-Control: 1`, and replay mode refuses them. The
   frontend (React, TypeScript, Vite, canvas map, SVG charts) builds into `live/static`, which is
   committed so Node.js is not needed to run it.

## Consequences

- Routines make cheap behaviours cheaper in requests; that shapes behaviour identically in every society and
  is stated as a limitation in the protocol.
- `responses.jsonl` grows with the run; it is part of the run's record and is checksummed with it.
- The dashboard can lag a running universe by one commit (per tick) plus the 2-second stream interval.
- Treatment names appear in the dashboard only in researcher mode and can be hidden (Blind); evidence packs
  for the blinded evaluation never contain them.
