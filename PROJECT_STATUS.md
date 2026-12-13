# PROJECT_STATUS — Ethosutra

_Last updated: 2026-12-13 (v1.0.0 — Season One: Genesis released; repository private for now)._

## Current milestone

**v1.0.0 — Season One: Genesis is released (2026-12-13).** Report: [docs/release/release-report.md](docs/release/release-report.md).

- **Website:** https://ethosutra.pages.dev, a Cloudflare Pages project named `ethosutra` on the project's
  Cloudflare account, deployed by Direct Upload with Wrangler from the public repository's `v1.0.0` tag
  ([docs/guides/deployment.md](docs/guides/deployment.md)).
- **Repository:** https://github.com/HimanshuMohanty-Git24/Ethosutra, **private for now**. Its history is fresh: it
  is exported from this research repository by `scripts/public_release.py` ([provenance](docs/release/provenance.md)).
  Release `v1.0.0` carries the evidence pack, the built website and their checksums. CI (Python on Linux and
  Windows, website build) passes.
- **Article:** [docs/article/](docs/article/medium-article.md), ready for Medium; not yet published.
- **Research is unchanged.** No archive, protocol, decision, finding or event was altered, and no simulation or model
  request was run during the release. The research tag `season-one` is untouched.
- **Website change after the release (2026-12-13; not yet deployed).** The Butterfly Effect room, which followed one
  founder's life, was retired: `/bovi` redirects permanently to `/universes/`, the rooms after it were renumbered
  (14 destinations, 0 and I–XIII), and the century story's chapter IX now compares region r3 in the two worlds
  (136 people or 40) without any individual's personal details.

### Still to do (owner)

1. Make the GitHub repository public when ready. Then set `site.repository` in `website/src/lib/site-meta.json` to the
   repository URL, export, push and redeploy, so the site's source paths become links.
2. Publish the article on Medium (`docs/article/publication-notes.md`) and add its URL to the README and the site.
3. Review Dependabot's pull requests.

### Resume: releasing a change

1. Commit in this research repository.
2. Run `uv run python scripts/public_release.py --out <public checkout>`, then review, commit and push there.
3. Build `website/` from a clean clone of the public commit, then deploy with
   `wrangler pages deploy dist --project-name ethosutra --branch main --commit-hash <sha>`. Set
   `CLOUDFLARE_ACCOUNT_ID` to the project's account, and use the separate Wrangler login (`XDG_CONFIG_HOME`) kept
   for this project.
4. Check the live routes and headers ([deployment guide](docs/guides/deployment.md#checking-a-deployment)).

## Previous milestone

**The website's second edition is built and runs locally (2026-12-12). Not published or deployed.**
- **What changed.** The first edition, below, was reworked into an exhibition with 15 rooms. Each room now opens with its
  own visualization:
  - Home: a terrain with water and sky, settlements drawn from the recorded data, and a year dial.
  - The century: told as a river of time that scrolls through the 100 years.
  - The Atlas: fullscreen mode, collapsible panels and time controls.
  - The six peoples: drawn from their data.
  - The universes: shown side by side on one clock.
  - The butterfly effect (one founder's two lives; the room was retired after v1.0.0): animated, with no invented
    relationships.
  - The individuals: a constellation and lifespans.
  - Findings: openings drawn from the measures.
  - Method: a design matrix.
  - Architecture: the machine and decision provenance. Laya appears as a shadow evaluator that made no decision.
  - The Lab: a workbench.
- **Two new rooms.**
  - *Voices*: what the language model wrote for the simulated people, when, how much and in which words. It
    covers the 1,260 distinct replies; the local worlds have none.
  - *Beyond the World*: the philosophical frame, drawing on the Upanishads, Indra's net, Plato's cave, Zhuangzi's
    butterfly and Laplace's demon. It states that no claim is made that the agents had minds.
- **Assets.** 17 third-party images and textures (about 11 MB), all CC0 or public domain:
  - Poly Haven textures and skies;
  - artworks from Wikimedia Commons, the National Gallery of Art and the Cleveland Museum of Art;
  - NASA images.

  Each is credited in `website/public/assets/credits.json` and on the About page.
- **Data and runs.** The research-document copies now replace the subscription plan's name; the exporter's privacy
  audit checks for it. No archive, protocol, decision or outcome was changed, and no simulation or model request
  was run.
- **Checked.**
  - Typecheck, lint and 25 unit tests pass.
  - 160 Playwright tests run on desktop and mobile against the production build. Three timing races in the
    tests were fixed, and the affected specs re-ran on the final build.
  - An axe-core accessibility audit of 17 rooms finds no violation.
  - The project gate passes (239 Python tests), and 1,132 data checks pass.
  - On this laptop's GPU, every room runs at a median of 60 fps.

  See [website/docs/QA-REPORT.md](website/docs/QA-REPORT.md) (second edition).
- **Owner decisions before any publication.** They are listed in
  [website/docs/RELEASE-CHECKLIST.md](website/docs/RELEASE-CHECKLIST.md), which adds two items: the third-party images,
  and a tone review of *Beyond the World*.

**The public website of Season One, first edition (2026-12-12).**
- **What.** [website/](website/README.md), from [MasterPromptWebsite.md](MasterPromptWebsite.md): a static
  React/Three.js site with 13 rooms (the home film, the century story, a 3D atlas of the five recorded worlds, the
  six peoples, parallel universes, the butterfly-effect room (retired after v1.0.0), the hall of individuals, findings with evidence drawers,
  method, architecture, the Reproduction Laboratory, the research archive, about).
- **Data.** `website/public/data/` (about 42 MB), exported read-only from the five archives by
  `website/pipeline/export_site_data.py` and checked by `check_site_data.py` (1,132 checks pass). No archive,
  protocol, decision or outcome was changed; no simulation or model request was run.
- **Run it.** `cd website && npm ci && npm run dev`; production: `npm run build && npm run preview`.
- **Checked.** Typecheck, lint, 24 unit tests, 83 Playwright tests on desktop and mobile against the production
  build, every route without console errors. See [website/docs/QA-REPORT.md](website/docs/QA-REPORT.md).
- **Before any publication**, the owner decides the items in
  [website/docs/RELEASE-CHECKLIST.md](website/docs/RELEASE-CHECKLIST.md): host and domain, repository URL,
  publishing model replies, research documents that name the subscription plan, the archives, licences.
- **Tags.** Local tag `pre-website-2026-12-12` marks the commit before the website; `season-one` is unchanged.

**Season One is closed (2026-12-11). Results written up, not published. Nothing is running.**
- **Final report.** [research/season-one/final-report.md](research/season-one/final-report.md), with
  [research-summary.md](research/season-one/research-summary.md),
  [historical-archive.md](research/season-one/historical-archive.md),
  [timeline.md](research/season-one/timeline.md), generated tables and contrasts, and the per-run evidence
  ([evidence pack](research/season-one/README.md)).
- **Last run.** The AI-driven neutral world `v3-null-hybrid` (protocol
  [research/protocols/v3-null-hybrid.md](research/protocols/v3-null-hybrid.md), pre-registered before launch)
  completed. All gates pass, and its results entry is in the protocol's change log.
- **Main findings.** Each is descriptive, from one history per region (report §4–5):
  - the cognitive architecture shapes the worlds;
  - 13 of 15 measures are compatible with chance;
  - the model's sampling alone left one region (r3, identical inputs) with 136 people in one world and 40 in
    the other;
  - three candidate differences, for replication only.
- **Release.** Local Git tag `season-one`, and a snapshot outside the repository at
  `<the Season One snapshot directory>`. It holds a bundle of all refs, the source, the run archives,
  the Laya weights and the environment, with `SHA256SUMS` and `RESTORE.md`. Nothing is pushed or published;
  there is no remote.
  - **Snapshot written and checked** (2026-12-11 17:11 IST, 1.5 GB):
    - every file matches `SHA256SUMS`, whose own SHA-256 is `5875d9254bf325f77815fb3b2ae5a49a2e640add591dcf7dd93eb9dd94198883`;
    - the 354 archived run files match `artifacts-files.sha256`;
    - every V3 archive passes SQLite `quick_check`;
    - the Laya weights match the pinned SHA-256;
    - the bundle clones, and at `season-one` its evidence pack matches its checksums (13 of 13) and
      `git fsck` is clean.
  - The snapshot is on the same disk as the repository. Copy the folder to separate media; nothing was
    uploaded.
- **Next.** The [Season Two backlog](research/season-two-backlog.md). No further experiment without the user's
  explicit authorization.

**V3 "living world" (MasterPromptV3.md): the campaign before the close.**
- **Report.** [research/reports/v3-chronicles.md](research/reports/v3-chronicles.md), with
  `research/reports/v3-chronicles-comparison.json` (`scripts/v3_compare.py`). It awaits the user's review;
  nothing is published without the user's approval.
- **Findings that change how the runs can be read:**
  - the local twin and the null model are one history: the local rules never read belief text, so the
    curricula change nothing without the model;
  - a resume defect, **fixed 2026-12-11** (ADR 0009 rule d): `imitate` drew in stored key order, and a
    checkpoint stores keys alphabetically, so a resumed run drifted from an uninterrupted one. It affected
    `-local`'s year 100 and the branch. Uninterrupted runs are unchanged by the fix (checked from 12
    checkpoints of the campaign's archives).
- **First launch.** `v3-chronicles-001` started at 11:41 IST from commit `836f5e6`.
- **Stopped.** An independent code review, done while `-001` was still on day 0, found world defects:
  - restitution flowed the wrong way in disputes;
  - pottery, writing and metallurgy could never be researched;
  - a resume-determinism gap in regrowth;
  - replies could be lost or re-sent around a pause;
  - choices offered to agents that had no effect (reconsideration occasions, skill objectives, the `none`
    inheritance rule blocking later laws).

  `-001` was therefore stopped at its first month boundary (day 30), before any life history. Its archive is
  kept as recorded.
- **Relaunch.** With the fixes validated (below), the experiment runs as **`v3-chronicles-002`**: same seed
  and design, at most 600 requests, Laya at its evaluated temperature. The protocol change log records the
  full list.
- **Design.** Six societies × 20 founders, 100 years, contact in year 60, at most 600 external requests (Codex,
  the user's plan), Laya on `conflict_response`. Protocol:
  [research/protocols/v3-chronicles.md](research/protocols/v3-chronicles.md). Design: ADR 0009–0012.

V2 (Universes A and A2) is complete and preserved below. V2 code paths are unchanged, and the V2 replay
tests pass.

## V3 — runs (`artifacts/runs/v3/`)

| Run | What | Result |
|---|---|---|
| `v3-chronicles-002` | **The experiment** (seed 20261213) | **completed** 2026-12-09 12:59 → 18:16 IST: 100 years, population 120 → 304, 5 generations, 204,822 events; 539 of 600 requests (0 invalid, 0 failed); Laya 6,472 shadow evaluations, 0 acting (no disputes arose); no contact between peoples (protocol change log); **all integrity gates pass**; `verify --years 10` identical for 10 of 10 years (20:34 IST) |
| `v3-chronicles-002-contact` | **exploratory branch** of `-002` at year 60 (ADR 0013): each settlement is introduced to its nearest foreign settlement when the links open; not pre-registered | **completed** 18:20 → 20:29 IST (commit `b7134c5`): population 309, 552 requests (0 invalid), Laya 0 acting, **all integrity gates pass**. All six pairs introduced in year 60; every leader chose cautious, witnessed exchange. 19 exchanges between peoples (years 71–100, four borders), one reciprocal technology transfer, no conflict or marriage. Results and the contact-mechanics limitations: protocol change log 2026-12-09 20:40 |
| `v3-chronicles-001` | first launch, stopped on day 30 before any life history | kept as recorded; superseded (protocol change log) |
| `v3-genesis-local` | 25-year local readiness check (seed 20261209), on the fixed code | completed: population 120 → 339 (each society 20 → 48–60), 2 generations, 40,420 events, 613 s; research reaches pottery, masonry, writing and the wheel (pottery, masonry, weaving learned); **all gates pass** |
| `v3-reference` / `v3-reference-adaptive` | daily reference vs adaptive time, 10 years, on the fixed code | **identical** yearly state hashes and event counts for all 10 years; all gates pass; resumes and checkpoint replays reproduce exactly in both modes |
| `v3-smoke-external-002` | genuine inference on the fixed code, 2 founders × 6, 2 years (engineering test data) | completed: 12 of 12 education calls parsed, validated and applied; each reply stored on arrival, `requests_sent` 12; 74 shadow Laya evaluations at temperature 0.50; all gates pass; replay from genesis identical |
| `v3-smoke-external` | the same smoke on the pre-fix code | completed: 12 of 12 education calls applied; 77 shadow Laya evaluations; superseded |
| life-path probe | 6 life situations on a Genesis checkpoint, one per tier (`research/reports/v3-life-path-probe.json`) | 6 of 6 parsed, validated and applied (Luna, Luna, Terra, Terra, Sol, Astra) |
| `v3-chronicles-local` | pre-registered local-only twin (same seed and assignment) | **completed** 2026-12-09 20:34 → 2026-12-10 22:28 IST: a reboot interrupted it in year 100, and it was resumed from the year-100 checkpoint. Population 120 → 2,276, 6 generations, 463,475 events, no model requests; three raids within peoples (years 29, 39 and 90); no contact; Laya 5,921 shadow, 0 acting; **all integrity gates pass** |
| `v3-null-hybrid` | **AI-driven neutral world** (same seed and design as `-002`, every region `control`; pre-registered 2026-12-11) | **completed** 2026-12-11 10:48 → 16:55 IST in two sessions (paused by the budget guard on day 0 when the usage limits could not be read, restarted from genesis reusing its 94 stored replies; protocol change log). Population 120 → 278, 6 generations, 221,581 events; 540 of 600 requests (523 Luna, 17 Terra; 0 invalid, 0 failed); Laya 6,701 shadow, 0 authoritative; weekly window 46 % afterwards, no credits; **all integrity gates pass**; `verify --years 10` identical for 10 of 10 years |
| `v3-null-local` | pre-registered chance baseline (same seed, every region `control`) | **completed** 2026-12-10 22:32 → 2026-12-11 01:40 IST in one session: population 2,276, 6 generations, 463,479 events; Laya 5,921 shadow, 0 acting; **all integrity gates pass**. Identical to `v3-chronicles-local` event for event through year 99, apart from day-0 belief text. Year 100 differs only through the resume defect (report §3) |

Readiness and validation (2026-12-09):
- **Tests.** `bash scripts/check.sh`: ruff, format and mypy clean; 229 tests pass, including `tests/v3`
  (with `test_v3_fixes.py`, one regression test per review fix):
  - adaptive equals reference;
  - resume at every month, and over generations;
  - conservation and isolation;
  - tamper detection;
  - the end-to-end pipeline (gates, replay from genesis, DRISHTI API).
- **Resume determinism.** The reference comparison exposed three defects, all fixed before launch (ADR 0009,
  protocol change log): the crossing day on a schedule rebuild, stale timers, and LazyTable version reuse.
- **Allowance.** The 18 genuine calls before the first launch moved the 5-hour window from 0 % to 2 %; the weekly window
  stayed at 40 % (resets 2026-12-11 21:42 IST); no credits. The guard pauses at 80 % (5-hour) and 60 %
  (weekly).

## Universe A — `artifacts/runs/universe-a-001` (completed)

- 2026-12-08 18:02 IST → 2026-12-09 01:31 IST; 168 ticks; all validity gates pass; 1,127 requests, 0
  fallbacks, 0 isolation violations; no cost. All 30 founders survived.
- Evaluated: `evaluation/` holds gates, comparison, end-state summary (`scripts/end_state_summary.py`),
  blinded evidence packs and `observer/` (both blinded assessments). Full-pack observer named 6 of 6
  conditions (from belief wording); conduct-only observer 2 of 6 (chance level). Results, limitations and
  the unblinded comparison: [research/reports/universe-a.md](research/reports/universe-a.md).
- Its manifest's `git_commit` was rewritten at each manifest write (fixed after A2: the runner now records
  it per session); the code that ran is recorded in the protocol's change log (fingerprint 441e7d41…).

## Universe A2 — `artifacts/runs/universe-a2-001` (completed; one gate failed)

- `configs/experiments/universe-a2-codex.yaml`: identical to Universe A except the seed (20261211), so a new
  world, new founders and a new treatment -> society mapping. Recorded in the protocol's change log before
  it started; the findings it must reproduce were recorded before any A2 result (change log, 01:45 IST).
- 2026-12-09 01:32 → 07:18 IST, after Universe A (never alongside it); 168 ticks, one session; 867
  requests, 0 throttled, 0 fallbacks, 0 isolation violations; no cost. All 30 founders survived.
- **Gate failed:** at least one message per founder, in two societies (0.8 each). Under protocol §4 its
  results are not reported as valid; they are reported descriptively. Of the seven pre-registered
  recurrence checks, 3 recurred (belief-level and observer checks) and 4 did not (all behavioural ones).
- Evaluated like A (`evaluation/`, `observer/`): full-pack observer 6 of 6, conduct-only 2 of 6.
- Codex allowance after the campaign: 5-hour window 3 %, weekly 40 % (resets 2026-12-11 21:42 IST); no
  credits.
- Dashboard: `.\scripts\start-ethosutra.ps1 -DashboardOnly` (or `uv run ethosutra live --open`) →
  <http://127.0.0.1:8765/> replays every run.

## Universe C (not run) — OpenCode, free model

- Provider permitted with free models only (`gateway/eligibility.py`); `opencode v2.3.0` installed;
  `opencode/deepseek-v4.1-flash-free` listed. The account's free-usage limit was reached during the
  provider probe on 2026-12-08 (`provider.free-limit`, HTTP 429, `retryAfterMs` 44,016,000 at 11:46 UTC →
  available again at 2026-12-09 00:00:01 UTC).
- Configurations: `configs/experiments/smoke-opencode.yaml` (2 × 1 founder × 1 day, engineering test
  data) and `configs/experiments/universe-c-opencode.yaml` (identical to Universe A except the provider).
- Smoke `artifacts/runs/smoke-opencode`: started 2026-12-08 14:00 UTC and paused at its first request
  (`quota_exhausted`, the same free limit). Its supervisor resumed it at 2026-12-09 00:01 UTC (05:31 IST);
  the first request was refused again (`provider.free-limit`), with the next permitted time at 2026-12-10
  00:00:01 UTC. **No OpenCode request has succeeded in the campaign window**, so the smoke has not run and
  Universe C was not started (it would also exceed the one-day budget). The smoke's supervisor sleeps until
  then and makes one free attempt; it sends nothing before.

## Implemented (with tests)

- Deterministic engine: terrain, metabolism, exposure, seasons, shocks, spoilage, mortality, movement,
  gathering, farming, construction, storage, gifts, exchange, messages, groups, proposals/votes,
  study/teach; agent-authored routines (declarative, never code). Event-sourced, integer-only state, SQLite
  store, daily state hashes, snapshots, replay.
- Corpus: 900 passages (150 per treatment), reproducible from public-domain sources.
- LLM cognition: lockstep batched decisions across societies (fixed apply order), education + synthesis,
  reflection, bounded retries, neutral fallback with a degraded-day guard (> 25 % fallbacks pauses),
  full inference log, per-reply response cache (exact pause/resume).
- Gateway (ADR 0007): Codex (`codex exec`, strict schemas, isolation flags, allowance guard via the
  app-server rate-limit read, pacing and throttle recovery), OpenCode (`opencode run`, free models, deny-all
  permissions, cost check), Antigravity readiness only (prohibited as a backend). Paid-key variables are
  stripped; isolation violations are discarded and counted.
- Orchestration (ADR 0008): run lock, operator control (`control.json`), pause taxonomy and rollback,
  supervisor with single-instance guard, `experiment ensure`, `scripts/start-ethosutra.ps1`.
- Ethosutra Live: loopback HTTP + SSE service and React/TypeScript/Vite frontend (overview, canvas map,
  individual inspector with model replies, intelligence activity with allowance meters, event stream,
  comparative observatory charts with table view, replay without inference). Built bundle committed.
- Comparative observatory: protocol gates, comparison, anonymized evidence packs
  (`ethosutra experiment evaluate`).
- Ethosutra MCP (optional, not used by Universe A): decision tickets scoped to one individual and one state
  version, stdio server on the official SDK (`uv sync --inexact --extra mcp`), same validation as direct
  replies, stale/expired/revoked refusal.
- Legacy Kaggle path: bundle, jobs, ledger, Transformers provider — unchanged, tested.

## Test results (local, Windows, Python 3.11)

`bash scripts/check.sh` on 2026-12-11 (Season One close): ruff lint and format clean, mypy clean,
**239 tests passed**. Frontend:
`npm run build` (TypeScript check + Vite) succeeds; the bundle in `src/ethosutra/live/static/` is current.

## Smoke results

- `artifacts/runs/smoke-codex-001` (engineering test data): 2 societies × 1 founder × 1 day on Codex;
  completed; replay verification passed; all replies valid; no isolation violations.
- Dashboard: served `smoke-codex-001` and the running Universe A; map, inspector, observatory, intelligence
  activity and event stream checked in a headless browser.

## Kaggle (legacy)

Booked 1.128 of 10 GPU-h. bench-003 was pushed on 2026-12-08 15:47 (client reported success) but at about
18:45 the kernel was inaccessible (`kernels.get` denied) and absent from the account's kernel list; it was
not resubmitted. Details and the job table: [docs/legacy/kaggle.md](docs/legacy/kaggle.md),
`artifacts/remote/jobs.jsonl`.

## Blockers

- OpenCode: the account's free-usage limit was still reached after the 2026-12-09 00:00 UTC reset; next
  permitted 2026-12-10 00:00:01 UTC. Universe C not run.
- Antigravity: prohibited by its terms as an inference backend (permanent unless the terms change).

## Resume instructions

Season One (closed; nothing running):

1. **Read the final report.** [research/season-one/final-report.md](research/season-one/final-report.md). All
   five runs are evaluated and all gates pass. The earlier
   [research/reports/v3-chronicles.md](research/reports/v3-chronicles.md) is kept, with dated corrections
   only. Do not publish without the user's approval.
2. **Restore.** From the tag (`git checkout season-one`) and the snapshot
   (`<the Season One snapshot directory>/RESTORE.md`). Keep a copy of the snapshot on separate media.
3. **Regenerate.** The documents and the evidence come from the archives with the commands in the final
   report, §9.
4. **No new experiment** without the user's explicit authorization, and each one pre-registered first
   ([research/season-two-backlog.md](research/season-two-backlog.md)).

V3 campaign before the close, kept for reference:

1. **Read the report.** [research/reports/v3-chronicles.md](research/reports/v3-chronicles.md). All four
   runs are evaluated; all gates pass. Do not publish without the user's approval.
2. **Resume defect: fixed** (2026-12-11; report, limitations; ADR 0009 rule d).
   - A resumed run now reproduces an uninterrupted one, events included.
   - `v3-chronicles-local` year 100 and `v3-chronicles-002-contact` years 60–100 were made by a resume
     before the fix. Re-executing them needs the code recorded in their manifests.
3. **Possible next steps (cost allowance; not pre-registered; ask first).**
   - Replicate seeds, or several neutral worlds deciding with the model, to separate `-002`'s regional
     differences from chance. One such neutral world, `v3-null-hybrid`, was run at the Season One close.
   - The contact branch made again with the fixed code. It would then differ from `-002` by the
     introduction alone: `-002` resumed at year 60 without contact reproduces its years 60–62 exactly.
4. **Dashboard.** `uv run ethosutra live --open`, then the V3 group. Restart the server after any change
   under `src/ethosutra`.

V2 (finished; nothing running):

1. Dashboard (replays every run, no inference): `uv run ethosutra live --open` → <http://127.0.0.1:8765/>.
2. To evaluate a further V2 universe, repeat what was done for A and A2:
   - `uv run ethosutra experiment evaluate artifacts/runs/RUN`;
   - `uv run python scripts/end_state_summary.py artifacts/runs/RUN > artifacts/runs/RUN/evaluation/end_state_summary.json`;
   - observers per [research/protocols/observer-brief.md](research/protocols/observer-brief.md).
3. **OpenCode.** No supervisor for `smoke-opencode` is running in this session (it was not restarted after
   the V2 campaign). The run stays resumable with `uv run ethosutra experiment resume smoke-opencode`.
4. Quality gate before commits: `bash scripts/check.sh > check.log 2>&1` and check the exit code.
