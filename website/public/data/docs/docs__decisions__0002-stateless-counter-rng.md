# ADR 0002 — Stateless, counter-based randomness

Status: accepted (2026-12-07)

## Context

Matched worlds must receive identical environmental randomness (weather, shocks, terrain) regardless of
what their agents do. Conventional stateful generators drift as soon as two societies draw different
numbers of samples, and do not survive resume cleanly.

## Decision

All randomness derives from `core/rng.stream(seed, *namespace)` / `derive_int`, a hash of the seed and a
namespace path. There is no generator state to save or restore. The namespaces are:

- terrain: `("terrain", attempt)`;
- external shocks: `("external", "shocks", year, kind)`, with no society component, so every society
  gets the identical shock schedule;
- founders: `("population", count)`;
- in-society draws: `("society", slot, purpose, tick)`, where the slot is a seeded neutral index, never a
  treatment label;
- LLM sampling seeds: `("llm", purpose, slot, agent, tick, key, attempt)`.

Realised random outcomes are written into event payloads, so replay never re-draws.

## Consequences

- Shock schedules and terrain are bit-identical across societies and across resumes.
- Adding a new random decision cannot shift existing streams, provided it uses a fresh namespace.
- LLM sampling is *not* covered: GPU sampling is not bit-reproducible. Generated text is therefore logged
  and treated as recorded input (ADR 0004).
