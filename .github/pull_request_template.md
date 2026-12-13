## What this changes

<!-- One or two sentences. Link the issue if there is one. -->

## Kind of change

- [ ] Engine, cognition or world rules (may change future histories — see below)
- [ ] Analysis, tooling or the dashboard
- [ ] Website
- [ ] Documentation
- [ ] Research record (protocol change-log entry, correction, new pre-registration)

## Checklist

- [ ] `bash scripts/check.sh` passes (ruff, ruff format, mypy --strict, pytest) — or the website gates
      (`npm run typecheck && npm run lint && npm test && npm run build`) for website changes.
- [ ] Nothing here is treatment-specific: no prompt, rule, parameter or budget depends on a curriculum
      ([AGENTS.md](../AGENTS.md), rule 1).
- [ ] State still changes only through recorded events; no floats in authoritative state; randomness comes from the
      stateless RNG.
- [ ] Recorded histories still replay: the V2 and V3 replay tests pass, and no recorded run, protocol, decision or
      result was edited (corrections go in a dated change-log entry).
- [ ] No credentials, local paths, account identifiers or private data are added.
- [ ] Documentation says what is implemented, validated, experimental or planned.
- [ ] This PR does not run, and does not make CI run, any simulation that calls a model provider.
