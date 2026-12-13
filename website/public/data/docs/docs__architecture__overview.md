# System and cognitive architecture

## Components

```text
                 configs/experiments/*.yaml ──► ExperimentConfig (validated, hashed)
                                                      │
              ┌──────────────── ExperimentRunner (lockstep, budgets, checkpoints) ────────────────┐
              │                                                                                   │
   society-1 SocietySimulation   society-2 ...   society-N          CognitivePolicy (one per run) │
   (engine: phases, validation,  (identical world copies,           ├─ MockCognition (engineering)│
    events → pure reducers)       slot-keyed streams)               └─ LLMCognition               │
              │                                                        │  perception → retrieval  │
              │  DecisionRequests from ALL societies in a tick ───────►│  → prompt → provider     │
              │◄────────────── Decisions (validated plans) ────────────│  → parse/retry/fallback  │
              ▼                                                        ▼                          │
   SQLiteEventStore: events, state hashes, checkpoints, inference log, daily stats ◄──────────────┘
              │
   analytics/ (validation report, comparison, observatory)      live/ (read-only views, HTTP + SSE) ◄── web/
   cli/ (experiment, live, replay, verify, export, report)      remote/ (Kaggle, optional legacy)
```

The provider behind `LLMCognition` is chosen per universe: a CLI client through `gateway/` (Codex,
OpenCode) for V2 universes, or the legacy Transformers provider on Kaggle. A supervisor
(`experiments/supervisor.py`) runs the runner unattended and resumes it after allowance pauses.

| Package | Responsibility |
| --- | --- |
| `core/` | canonical JSON and hashing (floats rejected), stateless RNG, structured logging |
| `world/` | all physical parameters (integers), terrain generation, matched world payload, shock schedule |
| `simulation/` | state model, rules helpers, observation model, engine tick phases, agent-authored routines |
| `events/` | event registry (`EVENT_SCHEMAS`), pure reducers, sinks |
| `actions/` | action shapes (`schemas.py`) and semantic validation against state (`validation.py`) |
| `agents/` | matched founder generation |
| `memory/` | memory and belief retrieval (integer scores) |
| `cognition/` | perception, prompts, parsing, mock policy, LLM policy (education, decisions, reflection) |
| `philosophy/` | corpus loading, verification, anonymization, curricula |
| `inference/` | provider protocol, pause taxonomy (`ProviderPaused`), per-reply response cache; providers: scripted, mock, recorded, transformers (legacy GPU); benchmark harness |
| `gateway/` | CLI intelligence providers (Codex, OpenCode; Antigravity readiness only), eligibility records, strict reply schemas, allowance guard, pacing and throttling, activity log |
| `persistence/` | SQLite event store, snapshots, replay |
| `experiments/` | config, factory (one assembly path for every provider), runner (pauses, rollback, run lock, operator control), supervisor |
| `analytics/` | daily stats, validation report, matched comparison, observatory (protocol gates, comparison, anonymized evidence packs) |
| `live/` | Ethosutra Live: state at any tick from recorded events, loopback HTTP + SSE service, controls via `control.json` |
| `remote/` | Kaggle bundle, jobs, ledger, quota checks (optional legacy) |
| `cli/` | `ethosutra ...` |

## One tick

1. Every society runs its environment and physiology phases (engine; events only).
2. Every society lists its decision requests: idle agents, or agents with an inbox, within the per-tick
   and per-day caps.
3. The policy answers **all requests of all societies in one batch**, applied in a fixed order (response
   speed is no advantage). This is the only provider call per tick, apart from reflection. Individuals
   following a routine make no request while it runs.
4. Each decision is applied through the engine. Plans are validated step by step as each step starts.
5. Events are committed atomically per society and tick. Hashes are kept daily; checkpoints per
   configuration. If the provider pauses mid-tick, the uncommitted tick is discarded and re-run on resume,
   with the replies that had arrived served from `inference/responses.jsonl`.

Societies never share state. Lockstep exists only so that inference can be batched across them.

## Cognitive architecture (LLMCognition)

- **Perception** (`cognition/perception.py`) is local and partial:
  - own body, with coarse need labels, and inventory;
  - the tile underfoot, food next to the agent, and tiles in view;
  - remembered places;
  - people nearby;
  - inbox: messages, offers, proposals, invitations, rejections;
  - groups, time, season, weather.
- **Memory.** Episodic memories with importance 1–10 and references:
  - recorded by the engine for actions, failures and social exchanges;
  - recorded by cognition for education and reflection.

  Retrieval takes the top 10 by recency + importance + keyword relevance (integer scores).
- **Beliefs.** Statements with a status, an origin (education or reflection), sources (passage ids),
  evidence links and a revision history. The 3 most relevant appear in each decision prompt.
- **Education** (before day 1). Each founder:
  - reads 6 heritage passages;
  - for each, states an interpretation, a stance (accept, qualify or reject), a belief and a conviction;
  - then writes a synthesis that may only cite the founder's own beliefs.
- **Decision.** One JSON object (`thought`, `goal`, `continue_current`, `plan[1–4]`, optionally a
  `routine`), parsed strictly. A routine is a declarative cycle of 1–4 actions with conditions from a fixed
  vocabulary, run by the engine without new requests (never code; every step re-validated).
  - On a parse error: one retry with the error fed back.
  - After repeated failure: a neutral fallback (continue the current activity, or wait an hour), labelled
    `:fallback`.
  - The engine re-validates every step.
- **Reflection** (every N days at 21:00). From recent memories, the agent may:
  - form a belief, citing memory ids as evidence;
  - revise or abandon an existing belief, with a reason.
- **Neutrality.** There is one system prompt for all societies; the prompts never contain a treatment
  name or society label. Heritage text is quoted as information and never as instructions.
- **Audit.** Every request and attempt is logged: prompt (compressed), raw output, parse result, validity,
  tokens, latency, model. A run can be re-simulated exactly from this log.

## Inference

V2 universes ([ADR 0007](../decisions/0007-cli-intelligence-gateway.md)):
- `codex exec` or `opencode run` per request, in an empty, read-only working directory with a neutral
  instruction file, every optional client feature disabled, and the reply constrained by a strict schema;
- every reply checked for tool use (isolation violations are discarded and counted);
- bounded concurrency, a minimum interval between requests, cool-downs on throttling;
- an allowance guard (Codex: 5-hour and weekly windows, credits) that pauses the universe before a ceiling.

Legacy Kaggle path ([ADR 0004](../decisions/0004-inference-transformers-kaggle.md)): one fp16 replica per
T4 with a shared work queue, batches capped by rows and KV tokens, OOM splitting, an optional shared-prefix
KV cache, the Qwen3 chat template with thinking disabled.

## Observation

Ethosutra Live ([ADR 0008](../decisions/0008-routines-supervision-and-live.md)) opens the event store
read-only and reconstructs any tick from keyframes plus recorded events; it never contacts a provider.
Live observation and replay are the same views; controls only write `control.json`, honoured by the runner
at the next tick boundary.
