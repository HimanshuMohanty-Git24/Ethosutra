# V2 repository audit and cleanup (2026-12-08)

MasterPromptV2 asked for an audit, consolidation and removal of unnecessary legacy complexity while
preserving valuable work and historical data. Recovery point before any change: tag
`pre-v2-living-universe` (commit 31dbc9e, 69 tests passing).

## Retained unchanged (still the core of V2)

- Deterministic, event-sourced engine (`simulation/`, `events/`, `actions/`, `world/`, `agents/`,
  `institutions/`), integer state, stateless RNG, SQLite store, snapshots, replay and state hashes.
- Philosophical corpus and curricula (`corpora/`, `philosophy/`), reproducible build.
- LLM cognition (`cognition/`): perception, memory and belief retrieval, prompts, parsing, education,
  reflection, neutral fallback. Extended, not replaced.
- Analytics (`analytics/`): daily statistics, validation report, matched comparison.
- Legacy Kaggle tooling (`remote/`, `infrastructure/kaggle/`, `configs/remote/`,
  `inference/transformers_provider.py`) — working and tested; optional.

## Archived (moved, history kept with `git mv`)

| From | To | Why |
| --- | --- | --- |
| `configs/experiments/val-001.yaml`, `pilot-d-001.yaml` | `configs/legacy/kaggle/` | Kaggle/Transformers-only experiments; `configs/experiments/` now holds V2 universes and the mock smoke |
| `docs/guides/kaggle-execution.md` | `docs/legacy/kaggle-execution.md` | Kaggle is optional legacy ([kaggle.md](kaggle.md)) |

ADRs 0004–0006 stay in `docs/decisions/` (decision records are never moved); 0004 and 0005 are marked
superseded for experiments by ADR 0007.

## Removed

- An empty, untracked `benchmarks/` directory.
- The `.gitignore` entry for a never-created `explorer/dist/` (replaced by `web/dist/`).
- Outside the repository: the engineering agent's provider probe directory
  (`%LOCALAPPDATA%\ethosutra-probe`: an isolated OpenCode configuration and one probe reply).

Nothing under `artifacts/` (runs, Kaggle ledger, fetched job outputs) was modified or deleted. No remote
job was changed.

## Consolidated or added

- One provider assembly path for every provider (`experiments/factory.py` → `gateway/registry.py`).
- One pause taxonomy (`inference/base.py:ProviderPaused`) used by every provider, the runner and the
  supervisor.
- New: `gateway/`, `experiments/supervisor.py`, `inference/cache.py`, `simulation/routines.py`, `live/`,
  `web/`, `analytics/observatory.py`, `mcp_server/`, `cli/v2.py`, `scripts/start-ethosutra.ps1`,
  `research/protocols/v2-cli-cognition.md`, ADRs 0007–0008.

## Considered and kept

- `inference/transformers_provider.py` and the benchmark harness are large but tested and needed by the
  legacy path; removing them would destroy working capability for no gain.
- `research/protocols/staged-validation.md` is a pre-specified protocol and is not edited; protocol v2 states
  which of its parts it supersedes.
