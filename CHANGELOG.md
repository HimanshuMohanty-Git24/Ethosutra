# Changelog

All notable changes to Ethosutra. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and
versions follow [Semantic Versioning](https://semver.org/) from 1.0.0 on. Research runs are records, not releases:
they are listed where they happened and are never changed afterwards.

## [Unreleased]

### Website

- Cloudflare Web Analytics (cookieless page-view counts) on the published site. The beacon loads only on `site.url`
  and only when `ETHOSUTRA_ANALYTICS_TOKEN` is given at build time; the Content Security Policy allows exactly its
  script and endpoint. The About page and the security notes say so.
- A new share card for the home page and the rooms that use it: the rendered world behind the title, served as JPEG;
  every page now names its card in `og:image:alt` and `twitter:image:alt`.
- The Medium article's images are served from `/media/article/`, so they can be pasted into Medium.
- The Butterfly Effect room, which followed one founder's life, was retired: `/bovi` redirects permanently (301) to
  `/universes/`, and its social card is gone. The butterfly effect is now shown at region level (r3 ended with 136
  people in one world and 40 in the other) on Home, in the century story's chapter IX, in Finding D and in Beyond.

### Documentation

- The Medium article was rewritten for a general reader (same facts, numbers and limits), and
  `docs/article/build_html.py` now writes a Medium-style draft page with a one-click copy for pasting into Medium.
- The Medium article was rewritten again as a broad essay on the experiment (time, culture, chance, the observer's
  seat and the simulation question), with no individual's personal life at its centre; its figures and limits are
  unchanged, and `publication-notes.md` and `references.md` record the sources of every new line.
- The README banner and screenshots, and the article's three site screenshots, were recaptured from the current
  site; the two screenshots of the retired room were removed.

## [1.0.0] — 2026-12-13 — Season One: Genesis

The first public release: the engine, the recorded results of Season One, and the public website, The Living
Archive, at https://ethosutra.pages.dev. Release report: [docs/release/release-report.md](docs/release/release-report.md).

### Research (recorded 2026-12-09 → 2026-12-11; unchanged in this release)

- Five V3 histories of one simulated world over 100 years, six founding populations of 20 (120 founders per world):
  the pre-registered experiment `v3-chronicles-002` (six curricula, hybrid cognition), its local-rules twin, the
  local null world, the AI-driven neutral world `v3-null-hybrid`, and an exploratory contact branch.
- 1,558,045 archived event records across the five archives (the branch shares its first 60 years with the
  experiment, and the two local-rules histories are near-identical), and 1,260 distinct external model requests.
- Final report, research summary, historical archive with every story cited to recorded events, generated tables,
  pre-registered contrasts and per-run evidence: [research/season-one/](research/season-one/README.md).
- Findings, all descriptive and from one history per region: the cognitive architecture shaped the worlds far more
  than any curriculum (about 300 people under hybrid cognition against 2,276 under local rules); 13 of 15 measures
  are compatible with chance under the pre-specified rules; the model's own sampling alone moved one region to 136
  people in one world and 40 in the other.

### Added in the release campaign (2026-12-12 → 2026-12-13)

- **The Living Archive**, the public website (`website/`): 18 rooms including a 3D atlas of the recorded worlds, the
  century as an interactive story, parallel universes, Bovi's two lives, the hall of individuals, the recorded
  voices, findings with evidence drawers, method and architecture, and a Reproduction Laboratory that generates
  configurations and coding-harness prompts.
- Production audit of the website: functionality, responsive layout at six viewports, accessibility, performance,
  security headers and static-hosting rules for Cloudflare Pages (see `website/docs/QA-REPORT.md`). The site ships
  the font licence texts and the licence notices of every bundled package.
- Repository documentation for a public audience: README, [LICENSING.md](LICENSING.md), [SECURITY.md](SECURITY.md),
  [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md), [CITATION.cff](CITATION.cff), [docs/data.md](docs/data.md), deployment
  and release-provenance guides, issue and pull-request templates, Dependabot.
- Continuous integration for the Python gates (ruff, mypy --strict, pytest) on Linux and Windows and for the
  website (typecheck, lint, unit tests, production build). CI never runs a simulation that calls a model.
- `scripts/public_release.py`: the public tree is built from the research repository by a script that excludes the
  private agent directives, redacts the subscription plan's name and local paths in documents, and audits the
  result before anything is written.
- The research article package (`docs/article/`).

### Changed

- The website exporter's privacy check reads the local account name at run time instead of naming it.
- `docs/guides/reproducibility.md` describes the V3 engine as well as the V2 engine.

### Not included

- The SQLite run archives (about 1.5 GB), the Laya weights, and the private agent directives
  ([docs/release/provenance.md](docs/release/provenance.md)).

## Development history before 1.0.0

These states were never released; they are summarised here from the research repository's history.

- **2026-12-11 — Season One closed.** The AI-driven neutral world was pre-registered and run; final report and
  evidence pack written. A resume defect (imitation draws in checkpoint key order) was found and fixed; the two
  histories it touched are kept as recorded and documented.
- **2026-12-09 — V3, the living world.** Event-driven engine on an integer day clock with exact adaptive time
  (CHRONOS), births, ageing, households, farming, technology and institutions, the MANAS cognitive router with
  equal per-society request envelopes, Laya as a confined local decision model, and the DRISHTI observatory. The
  first launch (`v3-chronicles-001`) was stopped at day 30 after an independent review found world defects; the
  experiment ran as `v3-chronicles-002`.
- **2026-12-08 — V2, seven-day universes.** CLI intelligence gateway (Codex, OpenCode), agent-authored routines,
  supervisor and pause-safe runner, the Ethosutra Live dashboard and comparative observatory. Universe A and its
  replicate A2 ran 168 ticks each; A2 failed one validity gate and is reported descriptively.
- **2026-12-07 — Foundation.** Deterministic, event-sourced integer engine, stateless namespaced RNG, the
  900-passage public-domain corpus, LLM cognition and a Kaggle GPU inference path (later kept as optional legacy).

[1.0.0]: https://github.com/HimanshuMohanty-Git24/Ethosutra/releases/tag/v1.0.0
