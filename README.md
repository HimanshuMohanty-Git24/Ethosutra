<p align="center">
  <img src="docs/media/banner.webp" alt="The Ethosutra website's home page: a dark terrain under a night sky, with the six recorded settlements lit in their civilization colours and the title ETHOSUTRA — The Living Archive." width="100%">
</p>

<h1 align="center">Ethosutra</h1>

<p align="center"><em>Different beliefs. Different worlds?</em></p>

<p align="center">
  Ethosutra is an open-source computational artificial life experiment investigating how philosophical education,
  cognitive architecture and chance shape the development of simulated societies across generations.
</p>

<p align="center">
  <a href="https://ethosutra.pages.dev"><b>Website</b></a> ·
  <a href="https://youtu.be/g3MJiLTsFnc"><b>Documentary</b></a> ·
  <a href="docs/article/medium-article.md"><b>Research article</b></a> ·
  <a href="research/season-one/final-report.md"><b>Findings</b></a> ·
  <a href="#quickstart"><b>Quickstart</b></a> ·
  <a href="#citation"><b>Citation</b></a>
</p>

<p align="center">
  <a href="LICENSE"><img alt="Licence: Apache-2.0" src="https://img.shields.io/badge/licence-Apache--2.0-b8a06a"></a>
  <img alt="Python 3.11+" src="https://img.shields.io/badge/python-3.11%2B-5a6b7a">
  <img alt="Season One: Genesis" src="https://img.shields.io/badge/release-Season%20One%3A%20Genesis-3d3428">
</p>

---

Six groups of twenty people were founded in six identical valleys of one simulated world. Each group studied a
different philosophical curriculum: **Stoic, Buddhist, Dharmic (the Bhagavad Gita), Confucian, Machiavellian**, or a
neutral control of descriptive astronomy. Then they lived for a hundred years: they farmed, stored food, married,
raised children, founded institutions, invented writing, starved in droughts and grew old. Their children inherited
their policies, with small changes.

The question was whether the six histories would differ, and why. The answer Season One gives is more interesting
than the one it set out to find: **how the people decided mattered far more than what they had studied, and chance
mattered more than either.**

## Watch the documentary

<p align="center">
  <a href="https://youtu.be/g3MJiLTsFnc"><img src="docs/media/documentary.webp" alt="Ethosutra, the documentary on YouTube: six villages in a ring, each joined by a gold thread to one AI core, beside the words 120 AI agents, 100 years, one simulated world." width="80%"></a>
  <br><sub><b><a href="https://youtu.be/g3MJiLTsFnc">Ethosutra on YouTube</a></b> (11 min). Season One for a general audience: King Lavana's sixty
  years in an hour and a half, the same village run twice, and one AI interpreting every book.</sub>
</p>

## Season One at a glance

<table>
  <tr>
    <td align="center"><b>100</b><br><sub>simulated years</sub></td>
    <td align="center"><b>5 + 1</b><br><sub>philosophical traditions and a neutral control</sub></td>
    <td align="center"><b>6 × 20</b><br><sub>founding populations: 120 founders per world</sub></td>
    <td align="center"><b>6</b><br><sub>generations at most</sub></td>
  </tr>
  <tr>
    <td align="center"><b>5</b><br><sub>recorded histories of one world</sub></td>
    <td align="center"><b>1.55 M+</b><br><sub>archived event records (1,558,045, shared and duplicate histories included)</sub></td>
    <td align="center"><b>1,260</b><br><sub>external model requests, on an existing subscription</sub></td>
    <td align="center"><b>0</b><br><sub>inference credits purchased</sub></td>
  </tr>
</table>

**Hybrid cognition, briefly.** Calling a language model for every action of every person for a century does not
scale, and would not be reproducible. In Ethosutra a deterministic world engine runs daily life from each person's
*declarative policy* (how much food to keep in reserve, how much to share, whether to seek a partner, how to meet
conflict). Life events raise *situations*; the important ones go to a language model, which reads the person's
memories, beliefs and circumstances and writes a new policy. Every reply is validated against the world's state
before it takes effect, and every change is recorded as an event, so a century can be replayed exactly without
asking the model again.

## A look inside

<table>
  <tr>
    <td width="33%"><img src="docs/media/screenshots/home.webp" alt="Home page: the terrain of the recorded world at dusk with the year dial."><br><sub><b>The Living Archive.</b> The world as recorded, with a year dial.</sub></td>
    <td width="33%"><img src="docs/media/screenshots/atlas.webp" alt="World Atlas: a 3D ring of six regions around a central sea, with settlements, fields and a timeline."><br><sub><b>World Atlas.</b> The five histories in 3D, month by month.</sub></td>
    <td width="33%"><img src="docs/media/screenshots/story.webp" alt="The Century: a river of time showing the six populations across one hundred years."><br><sub><b>The Century.</b> A hundred years told as a river of time.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/media/screenshots/universes.webp" alt="Parallel Universes: the experiment and the neutral world side by side on one clock."><br><sub><b>Parallel Universes.</b> Two worlds from identical inputs.</sub></td>
    <td><img src="docs/media/screenshots/people.webp" alt="Hall of Individuals: a constellation of every person who lived, filterable by people and generation."><br><sub><b>Hall of Individuals.</b> Every person, searchable.</sub></td>
    <td><img src="docs/media/screenshots/findings.webp" alt="Findings: the pre-registered comparisons with evidence drawers."><br><sub><b>Findings.</b> Each claim opens onto its evidence.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/media/screenshots/voices.webp" alt="The Voices: what the language model wrote for the simulated people."><br><sub><b>The Voices.</b> 1,260 replies, when and in which words.</sub></td>
    <td><img src="docs/media/screenshots/reproduce.webp" alt="Reproduction Laboratory: a configuration workbench that generates YAML and coding-harness prompts."><br><sub><b>Reproduction Laboratory.</b> Configure, validate, run your own world.</sub></td>
    <td></td>
  </tr>
</table>

<sub>Real browser screenshots of the released website. More, including mobile: <a href="docs/media/screenshots/README.md">docs/media/screenshots</a>.</sub>

## What Season One found

Every finding below is descriptive: each society is **one history**, and no significance test was run. The
authoritative statement, with every limitation, is the [final report](research/season-one/final-report.md); a
two-page version is the [research summary](research/season-one/research-summary.md).

**1. Different philosophies were expressed, but reproducible differences in behaviour were not shown.** The founders'
first reflections differ in wording by curriculum, and in the earlier seven-day universes an observer who read the
beliefs could name every curriculum, but an observer shown only conduct did no better than chance. In Season One, by
the rules fixed before the run, **13 of 15 measures are compatible with chance**. Three candidate differences remain,
as hypotheses for replication only.

**2. The cognitive architecture shaped the worlds far more than any curriculum.** The same 120 founders, under the
same rules and shocks:

| | Hybrid cognition (model + local rules) | Local rules only |
|---|---|---|
| People alive at the end of year 100 | 304 (experiment), 278 (neutral world) | 2,276 |
| Food reserve aimed for | 83–121 days | 28–34 days |
| Honesty policy (0–10) | about 10 | about 6.5 |
| Unpartnered young adults not seeking a partner | up to 70 % of a region | none |
| Raids | none | three, within peoples |

Under the model, people were careful, honest and often stopped seeking a partner; their worlds stayed small. A larger
population is not a better civilization, and these differences belong to the architecture as a whole (model, prompts
and routing), not to any one component.

<p align="center">
  <img src="docs/article/figures/04-population-century.png" alt="Population of each of the six regions over one hundred years in the experiment and in the neutral world." width="92%">
  <br><sub>Population by region over the century, under hybrid cognition. Data: <code>research/season-one/evidence/</code>.</sub>
</p>

**3. Chance is large.** In the AI-driven neutral world, all six regions studied the *same* curriculum; they ended
with 15 to 93 people. One region (r3) received word-for-word identical inputs in two worlds and ended with **136
people in one and 40 in the other**: the model's own sampling, and nothing else, made that difference.

**4. Small differences compound.** In the two r3 histories the model's replies differed from the first day, as a
sampled model's do. Each reply set a policy that the rules then carried out for years and that children copied, so
small differences grew, over a century, into a gap of **96 people**. Many replies differed; this is a
recorded case of path dependence, not a controlled experiment on any one decision.

<p align="center">
  <img src="docs/article/figures/07-philosophy-or-chance.png" alt="For each measure, the experiment's six regions plotted against the range spanned by the six neutral regions; most fall inside it." width="92%">
  <br><sub>Philosophy or chance? The experiment's regions against the neutral world's range. Data: <code>research/season-one/evidence/contrasts.json</code>.</sub>
</p>

**5. Contact, tried once, stayed thin.** No people met another in any pre-registered run: every founding site is
inland and exploration never reached a neighbour. An exploratory branch (not pre-registered) introduced neighbours to
each other in year 60. Every leader asked chose cautious, witnessed exchange; **19 exchanges between peoples**
followed, on four of six borders, with one reciprocal transfer of technique and no conflict or marriage. It does not
isolate the effect of contact: the branch also differs from the experiment through a resume defect.

**6. The world's design set several outcomes.** Famine raised 92–97 % of the situations that called for a decision.
Laya, a small local decision model allowed to decide conflicts, made **zero authoritative decisions**, because no
conflict ever reached it; it only ran in shadow.

## Architecture

```mermaid
flowchart LR
  subgraph WORLD["Deterministic world engine (local, exact)"]
    direction TB
    CH["CHRONOS<br/>adaptive time on an integer day clock"]
    ENV["World systems<br/>atlas · demography · economy · society · knowledge"]
    IND["Individuals and households<br/>needs · memories · beliefs · relationships"]
    POL["Personal policies<br/>declarative; inherited with variation"]
    LOC["Local rules<br/>decide daily life from the policies"]
    CH --> ENV --> IND
    POL --> LOC
    IND --> LOC
  end

  subgraph MIND["Cognition (MANAS router)"]
    direction TB
    SIT["Situations<br/>scored by category, stakes, novelty"]
    EXT["External reasoning: a language model<br/>through the Codex CLI · tiers Luna, Terra, Sol, Astra<br/>equal request envelopes per society"]
    LAYA["Laya, local decision model<br/>shadow evaluation only in Season One<br/>0 authoritative decisions"]
  end

  VAL["Deterministic validation<br/>strict schema · re-checked against state"]
  ARC[("ITIHASA archive<br/>hash-chained events · decisions<br/>checkpoints · yearly state hashes")]
  REP["Replay and verification<br/>recorded decisions · no model calls"]
  OBS["DRISHTI local observatory<br/>and the public website"]

  IND -- "life events" --> SIT
  SIT -- "education on day 0; later, score ≥ 45<br/>(at most one per society per month)" --> EXT
  SIT -. "belief stance, scored in shadow" .-> LAYA
  EXT -- "proposed policy" --> VAL
  VAL -- "accepted" --> POL
  LOC -- "every change is an event" --> ARC
  LAYA -. "recorded, never applied" .-> ARC
  ARC --> REP
  ARC --> OBS
```

- **External reasoning is the only part that calls a language model**, and it only ever proposes a declarative
  policy. It never runs code, never acts directly and never sees another society. Everything else, including every
  birth, harvest, trade and death, is decided by local rules.
- **Treatment labels never reach the engine, the prompts or the events.** A curriculum enters only through the text
  of the education prompt (enforced by a test).
- **Laya's role is explicit**: it could have decided conflict responses at high confidence, but no conflict reached
  it, so in Season One it only scored belief stances in shadow, and those scores were never applied.

Design records: [ADR 0009](docs/decisions/0009-v3-living-world-engine.md) (engine),
[0010](docs/decisions/0010-v3-manas-cognitive-router.md) (router),
[0011](docs/decisions/0011-v3-laya-local-decisions.md) (Laya),
[0012](docs/decisions/0012-v3-drishti-observatory.md) (observatory),
[0013](docs/decisions/0013-v3-exploratory-contact-branch.md) (contact branch). Model description:
[docs/simulation/v3-world.md](docs/simulation/v3-world.md), [v3-cognition.md](docs/simulation/v3-cognition.md).

## Quickstart

Tested on Windows 11 and Linux (CI). You need [uv](https://docs.astral.sh/uv/) for Python 3.11+ and, for the website,
Node.js 22 (20.19+ works).

```bash
git clone https://github.com/HimanshuMohanty-Git24/Ethosutra.git
cd Ethosutra
uv sync --extra analysis --extra corpus
bash scripts/check.sh > check.log 2>&1; echo "gate exit: $?"     # ruff, mypy --strict, pytest
```

### A. Explore the recorded history (no inference)

```bash
cd website && npm ci && npm run dev        # the full website locally, at http://localhost:5173
```

The website reads only the datasets committed under `website/public/data/`. The evidence behind every number is in
[research/season-one/](research/season-one/README.md): per-run JSON, the comparison and the contrasts, the cited
[historical archive](research/season-one/historical-archive.md) and the generated [timeline](research/season-one/timeline.md).
The SQLite run archives themselves are not in this release ([docs/data.md](docs/data.md)), so the archive-replay
commands (`chronicles verify`, `replay`) need an archive of your own.

### B. Run a new world with local rules only (no inference)

```bash
uv run ethosutra chronicles start configs/experiments/v3-genesis-local.yaml --detach   # 25 years, all six peoples
uv run ethosutra chronicles status v3-genesis-local
uv run ethosutra chronicles evaluate v3-genesis-local                                    # integrity gates + outcomes
uv run ethosutra replay v3-genesis-local --open                                          # the local observatory
```

It sends nothing to any model. Under the local rules the curricula change nothing (no rule reads belief text), so
this reproduces the world, not the philosophical intervention. A run with the same seed reproduces exactly.

### C. Run a hybrid world with an eligible model provider (uses your allowance)

```bash
uv run ethosutra providers list                       # eligibility records; no network
uv run ethosutra providers check                      # sign-in and allowance of your installed client; no prompt
uv run ethosutra chronicles probe --tiers luna        # ONE tiny request: consumes allowance
uv run ethosutra chronicles start configs/experiments/v3-smoke-external.yaml --detach   # ≤ 30 requests, 2 years
```

Hybrid runs use your own signed-in [Codex CLI](https://developers.openai.com/codex/cli) within its plan's limits.
Ethosutra pauses before the limits, never buys credits, never switches account, provider or model, and never gives a
simulated person tools, files or network. OpenCode is supported with free models; Google Antigravity is not used as
a model backend because its terms do not permit it ([ADR 0007](docs/decisions/0007-cli-intelligence-gateway.md)).
The full Season One design (`configs/experiments/v3-chronicles.yaml`) allows up to 600 requests per world.

`v3-smoke-external` and every config with `laya_enabled: true` also need Laya, the local decision model: install
the `inference` extra (PyTorch, a large download) and fetch its pinned weights, which are checked against their
SHA-256 (they go to a per-user data folder, or to `ETHOSUTRA_LAYA_DIR`):

```bash
uv sync --extra analysis --extra corpus --extra inference
uv run python -c "from ethosutra.v3.laya import LayaDecider; print(LayaDecider.ensure_weights())"
```

**Which commands consume external inference?** Only `chronicles probe`, and `chronicles start`, `resume` and `branch`
with a hybrid (`mode: external`) configuration. Everything else is local.

## Bring your own coding harness

Ethosutra was built with AI coding assistants, and it is meant to be extended with them: Claude Code, Codex,
OpenCode, Antigravity or any other. [AGENTS.md](AGENTS.md) is written for them; `CLAUDE.md` points to it.

A coding assistant that edits this repository is **not** the same thing as an inference provider that drives
simulated people. The second is governed by eligibility records and allowance guards; the first is your own tool.
Keep them apart:

```text
You are working in the Ethosutra repository. Read AGENTS.md and follow its rules, above all: no treatment-specific
behaviour, state changes only through recorded events, no floats or unseeded randomness in authoritative state, and
never edit a recorded run, protocol or result. My task: <describe it>. Before you finish, run
`bash scripts/check.sh > check.log 2>&1`, check its exit status, and report the result. Do not run any command that
sends requests to a model provider (`chronicles probe`, or `chronicles start/resume/branch` with a hybrid config)
unless I explicitly ask you to.
```

The website's **Reproduction Laboratory** builds a prompt like this for your chosen task, configuration and
assistant, alongside a validated YAML configuration.

## Repository map

```text
Ethosutra/
├── src/ethosutra/          the Python package
│   ├── v3/                 the living world: CHRONOS, atlas, demography, economy, society, knowledge,
│   │                       MANAS router, Laya, ITIHASA archive, runner, DRISHTI views, analysis
│   ├── gateway/            CLI intelligence providers, eligibility records, strict reply schemas
│   ├── core/  events/  simulation/  actions/  cognition/  …   the V1/V2 engine (still replays exactly)
│   ├── live/               the local dashboard service (loopback only) and its built frontend
│   └── cli/                `ethosutra …` commands
├── web/                    Ethosutra Live dashboard frontend (React, Vite)
├── website/                The Living Archive: the public website (React, three.js), its data pipeline and tests
├── configs/experiments/    every run's configuration, Season One included
├── corpora/                the 900-passage public-domain curriculum corpus and its provenance
├── research/
│   ├── season-one/         final report, summary, historical archive, timeline, tables, evidence pack
│   ├── protocols/          pre-registered protocols with append-only change logs
│   └── reports/            earlier reports (V2 universes, Laya evaluation, V3)
├── docs/                   architecture decisions (ADRs), model description, guides, data, release, article
├── scripts/                quality gate, evidence and report generators, public export
└── tests/                  unit, property, integration, replay and V3 tests
```

Where to start: [docs/architecture/overview.md](docs/architecture/overview.md), then
[docs/simulation/v3-world.md](docs/simulation/v3-world.md) and `src/ethosutra/v3/engine.py`. For the research, start
with the [final report](research/season-one/final-report.md).

## Reproducibility

- **Seeds and configurations.** Every run is a YAML file under `configs/experiments/` with its seed; all randomness
  comes from a stateless RNG keyed by seed, process, region and day.
- **Recorded model decisions.** Every reply is stored when it arrives, with its situation, prompt hash, tier and model.
- **Event sourcing.** Every change of state is an event in a hash-chained archive; authoritative state is integer-only.
- **State hashes and checkpoints.** Yearly state hashes and yearly checkpoints (a pause writes one at the next
  month boundary); a resumed run must equal an
  uninterrupted one.
- **Replay verification.** `chronicles verify` rebuilds a history from genesis with the recorded decisions and
  compares every yearly hash, with no model calls.
- **Provenance.** Each session's manifest records the commit and a fingerprint of the code; Laya is pinned by
  revision and SHA-256; the model and reasoning effort of every request are recorded.
- **Protocols.** The experiment and the neutral world were [pre-registered](research/protocols/) before launch; their
  change logs are append-only.

**Exact replay is not the same as a fresh run.** Replaying a recorded history reproduces it exactly. Running the same
configuration again reproduces the world and every local-rule draw, but the language model's replies are new samples,
and the history diverges. See [docs/guides/reproducibility.md](docs/guides/reproducibility.md).

## Limitations

Season One is exploratory computational artificial-life research. Its limitations are part of what it found.

- **Limited replication.** One history per curriculum and one neutral world: a single draw of chance, not its
  distribution.
- **Shared model disposition.** Every person speaks through the same assistant model. Even a Machiavellian
  founder's first reflection rejects conquest.
- **A simplified world.** Biology, economy and society are reduced to deterministic rules with fixed options and
  identical founder traits. It is not a model of real human civilization or of any real tradition.
- **The local philosophical intervention was ineffective.** The local rules never read belief text, so the local-rules
  twin could not express a curriculum at all.
- **Contact was not reachable** in the pre-registered runs, and this was not checked before launch.
- **A resume defect** (fixed during the season) touched the last year of one local history and the whole contact
  branch; those histories are kept as recorded.
- **Laya's authoritative path was never exercised.**

## Contributing

Contributions are welcome: analysis of the published data, replication on new seeds, better world mechanics,
accessibility, documentation, translations of the website. Read [CONTRIBUTING.md](CONTRIBUTING.md) and
[AGENTS.md](AGENTS.md) first; the neutrality, event-sourcing and honesty rules apply to everyone. Questions about the
findings are best opened as a *research question* issue. Ideas the project has already identified are listed in the
[Season Two backlog](research/season-two-backlog.md); there is no fixed schedule for a second season.

## Citation

If you use Ethosutra, its data or its findings, please cite it ([CITATION.cff](CITATION.cff)). Ethosutra has not
been peer-reviewed.

> Hima (HimaBuilds). *Ethosutra — Season One: Genesis* (version 1.0.0) [Software and data]. 2026.
> https://github.com/HimanshuMohanty-Git24/Ethosutra

```bibtex
@misc{ethosutra2026,
  author       = {{Hima (HimaBuilds)}},
  title        = {Ethosutra --- Season One: Genesis},
  year         = {2026},
  howpublished = {\url{https://github.com/HimanshuMohanty-Git24/Ethosutra}},
  note         = {Version 1.0.0. Open-source artificial life experiment; not peer-reviewed}
}
```

## Credits and licence

Created by **Hima** ([HimaBuilds](https://github.com/HimanshuMohanty-Git24)).

Built on Python, [uv](https://github.com/astral-sh/uv), NumPy, Pydantic, Typer, Polars, PyArrow, DuckDB and NetworkX;
the website on React, React Router, [three.js](https://threejs.org/), React Three Fiber and drei, d3, marked, Ajv and
Vite, tested with Playwright and axe-core. Curriculum texts are public-domain translations from Project Gutenberg and
Wikisource. Textures and skies from Poly Haven; artworks and photographs from Wikimedia Commons, the National Gallery
of Art, the Cleveland Museum of Art and NASA, all CC0 or public domain. Fonts: Fraunces, Inter and IBM Plex Mono
(SIL OFL 1.1). Laya is published by convaiinnovations (Apache-2.0). Model replies were generated through the Codex
CLI.

Code is licensed under [Apache-2.0](LICENSE); what applies to texts, data, images and fonts is in
[LICENSING.md](LICENSING.md).

---

<p align="center">
  <em>Different beliefs. Different worlds?</em><br><br>
  <b>We created the world, not its destiny.</b>
</p>
