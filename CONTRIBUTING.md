# Contributing

Thank you for looking. Ethosutra is a research instrument, so a few rules matter more here than in most projects:
they are what makes a recorded history trustworthy. Read [AGENTS.md](AGENTS.md) first. Its rules apply to humans and
coding agents alike.

## Set up

```bash
uv sync --extra analysis --extra corpus          # Python 3.11+ via uv
bash scripts/check.sh > check.log 2>&1; echo $?  # ruff, ruff format --check, mypy --strict, pytest
cd website && npm ci                             # Node.js 22 (20.19+) for the website
npm run typecheck && npm run lint && npm test && npm run build
```

On Windows, run the gate from Git Bash. Never pipe `check.sh` (a pipe hides its exit status): redirect it to a file
and check the exit code.

## What would help

- **Analysis** of the published datasets ([docs/data.md](docs/data.md)), especially of the questions the final
  report leaves unresolved.
- **Replication**: new seeds and more neutral worlds are what Season One most needs. Local-rules runs cost nothing;
  hybrid runs use your own model allowance. Pre-register a protocol before you launch (see `research/protocols/`).
- **World mechanics** listed in the [Season Two backlog](research/season-two-backlog.md): reachable contact, a
  richer economy, conflict that can reach Laya.
- **The website**: accessibility, performance on low-end devices, translations.
- **Documentation**: anything that was hard to understand.

## Rules

1. **Neutrality.** Never add behaviour, prompts, parameters or budgets that depend on a treatment. If a change
   could affect one society differently from another, it is a design change and needs an ADR.
2. **Events only.** New behaviour means:
   - a new or extended event type in `EVENT_SCHEMAS`;
   - a pure reducer (V2) or an engine event handler (V3);
   - replay coverage;
   - regenerating `docs/simulation/event-schemas.md` (`uv run python scripts/gen_event_docs.py`).
3. **Physics changes** go through `world/config.py` (integers only). Regenerate
   `docs/simulation/physical-rules.md` (`uv run python scripts/gen_physics_docs.py`) and note the
   rationale.
4. **Prompt changes** bump `cognition.prompt_version`. Results from different prompt versions are
   different conditions.
5. **Recorded history is immutable.** Never edit a run archive, a recorded decision, a protocol's pre-registered
   text or a reported result. Corrections are dated change-log entries.
6. **Gates.** Run `bash scripts/check.sh` and check its exit status before committing: ruff, format,
   mypy --strict, pytest. For the website, the gates above and `npm run test:e2e` against the build.
7. **Honesty.** No fabricated results. Label mock or scripted output as engineering test data. Record
   failed and invalidated runs instead of deleting them. Distinguish what is implemented, validated, experimental
   and planned.
8. **Providers.** Use only providers whose eligibility record permits it, within your own plan's limits. Never
   enable paid API billing, buy credits, switch accounts to get around a limit, or give a simulated person tools,
   files or network access. CI must never call a model provider.
9. **Privacy.** Do not commit credentials, account identifiers, local paths or personal data.
10. **Decisions.** Record significant ones as numbered ADRs in `docs/decisions/` (context, decision,
    consequences).
11. **Compute (legacy).** Kaggle jobs follow [docs/legacy/kaggle-execution.md](docs/legacy/kaggle-execution.md)
    (optional legacy path, see [docs/legacy/kaggle.md](docs/legacy/kaggle.md)), within the campaign cap.

## Pull requests

Keep them focused, describe what changes and why, and fill in the checklist in the template. By contributing you
agree that your contribution is licensed under the repository's licence ([LICENSE](LICENSE),
[LICENSING.md](LICENSING.md)) and that you follow the [Code of Conduct](CODE_OF_CONDUCT.md).
