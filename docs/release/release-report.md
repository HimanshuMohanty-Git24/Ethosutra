# Release report — v1.0.0, Season One: Genesis

_2026-12-13._ This report covers the production audit, publication and deployment of Ethosutra's first public
release. The research itself (runs, archives, protocols, decisions, findings) was closed on 2026-12-11 and is not
changed by this release; nothing here re-runs or reinterprets it.

| | |
|---|---|
| Website | https://ethosutra.pages.dev |
| Repository | https://github.com/HimanshuMohanty-Git24/Ethosutra (private at release; to be made public by the owner) |
| Release | `v1.0.0` in the public repository |
| Article | [docs/article/medium-article.md](../article/medium-article.md) (for Medium; not yet published) |
| Licence | Apache-2.0, unchanged; per-material terms in [LICENSING.md](../../LICENSING.md) |

## 1. What the release contains

- The engine (`src/ethosutra`), configurations, tests and scripts.
- The recorded results of Season One: protocols, the final report, the research summary, the historical archive,
  tables, contrasts and the evidence pack (`research/`).
- **The Living Archive**, the website (`website/`, 18 rooms), with the datasets it reads.
- Documentation for a public audience (README, licensing, security, contributing, code of conduct, citation,
  changelog, data inventory, reproducibility, deployment, provenance) and the research article.

What it does not contain, and why, is listed in [docs/data.md](../data.md) and [provenance.md](provenance.md): the
run archives (SQLite, 5 files), raw provider logs, the private agent directives, model weights, credentials and
local machine data.

## 2. Public claims, checked against the evidence

Every number below was recomputed from the evidence pack (`research/season-one/evidence/`) or, read-only, from the
run archives, and matches the website, README, article and release notes.

| Claim | Value | Checked against |
|---|---|---|
| Populations and founders | 5 traditions and a control; 6 regions × 20 founders = 120 founders per world | evidence JSON (founders per run) |
| Duration and depth | 100 simulated years; up to 6 generations | evidence (max generation) |
| Archived event records | 1,558,045 across 5 archives, including shared and duplicated histories | archive row counts: 204,822 + 221,581 + 463,475 + 463,479 + 204,688 |
| External model requests | 1,260 distinct | replies 539 + 540 + 181 (branch, after year 60) |
| End-of-horizon populations | 304 (experiment), 278 (neutral world), 2,276 (local rules) | evidence `alive_at_end` |
| Pre-registered contrasts | 13 of 15 measures compatible with chance | `contrasts.json` (C3 labels) |
| Bovi | 12 children and 123 living descendants in one history, none in the other | person records, region r3 |
| Region r3 at the end | 136 vs 40 | evidence `alive_at_end` by region |
| Laya | 0 authoritative decisions (shadow scoring only) | run records |
| Contact branch | 19 exchanges between peoples | branch evidence |

The wording rules were also checked across every public text: end-of-horizon populations (not year 99), overlapping
archives never called independent, event records never called decisions or unique actions, and no implication that
every event came from a language model. No text claims that one philosophy is better, that philosophy was shown
irrelevant, that a tradition caused an outcome, that Bovi's decision alone caused the divergence, that the worlds
reproduce real societies, that Laya controlled outcomes, that the contact branch isolates the effect of contact, or
anything about consciousness or general intelligence.

## 3. Website audit

Full results: [website/docs/QA-REPORT.md](../../website/docs/QA-REPORT.md), section "Release audit — 2026-12-13".
In brief:

- **Function and layout.** 18 rooms × 6 screen sizes (1440×900, 1920×1080, 1024×768, 768×1024, 390×844, 360×800):
  no horizontal overflow after fixes at 1024 px and on phones.
- **Accessibility.** axe-core with WCAG 2.0–2.2 A/AA rules at desktop and phone sizes: no violation after fixing
  heading order, keyboard access to scrollable tables, names of diagram nodes, target spacing and text below 11 px.
  This is an automated audit plus keyboard and reduced-motion tests; no manual screen-reader session was run, so it
  is not a claim of full WCAG 2.2 conformance.
- **Performance.** Desktop layout shift fell from 0.20–0.60 to 0–0.16, and desktop Lighthouse performance rose on
  every measured room (for example the Reproduction Laboratory 57 → 100, Bovi 62 → 94). Phone load times are
  dominated by three.js, textures, fonts and recorded data and did not improve; reducing them would change the
  design, so they are reported, not changed.
- **Security.** A Content Security Policy with no `unsafe-eval` (the configuration validator is compiled at build
  time), framing, MIME-sniffing, referrer and permissions headers, and caching rules (`website/public/_headers`).
- **Search and sharing.** Per-room titles, descriptions and social cards, canonical links, `sitemap.xml`,
  `robots.txt` and JSON-LD; no analytics or tracking.
- **Tests.** Unit tests 26 of 26; end-to-end 199 passed and 53 skipped by design (tests for one screen class only);
  data consistency 1,132 of 1,132.

## 4. Python and continuous integration

| Where | Result |
|---|---|
| Research repository, full local environment (Windows, Python 3.11) | ruff, ruff format, mypy --strict and pytest: 239 passed |
| Clean environment as CI installs it (Python 3.13, `analysis` and `corpus` extras) | first run: 14 mypy errors and 1 test failure from optional dependencies; fixed (mypy overrides for optional extras; the legacy Kaggle test skips without torch); then 227 passed, 5 skipped |
| Fresh clone of the public repository | 227 passed, 5 skipped (tests needing torch, mcp or the Laya weights) |
| GitHub Actions on the public repository | Python 3.11 and 3.13 on Ubuntu, 3.11 on Windows, and the website job (typecheck, lint, unit tests, build, Pages limits): passed |

CI never runs a simulation or calls a model.

## 5. Security and privacy review

- **Recovery point.** Before any change the research repository was tagged `pre-release-2026-12-13` and bundled
  (all refs), and the bundle was verified. The Season One snapshot was not touched.
- **Archives unchanged.** After the release, the Season One snapshot still verifies (8 of 8 files). Of the 354 run
  files whose hashes the snapshot recorded, 353 still match byte for byte. The one difference is
  `v3-null-hybrid/archive.sqlite-shm`, SQLite's shared-memory index, which SQLite rewrites when an archive is opened,
  even read-only, as it was to recount the event records. That archive's database and write-ahead log match.
- **Final backup.** Bundles of both repositories (all refs, verified) and the release assets, with checksums, are kept
  outside the repositories.
- **Secret scanning** with gitleaks 8.30.1, locally: the full research history (78 commits, all refs) and the working
  tree: no leaks in tracked files. The exported public tree: no leaks. Nothing was sent to an external scanner.
- **Publication scope.** The research history contains material that is not for publication (the private agent
  directives, a subscription plan's name in documents, local backup paths). It was not rewritten. The public
  repository starts from a fresh history made by `scripts/public_release.py`, which:
  - excludes the four directive files;
  - redacts, in documents and data only, 11 occurrences in 8 files (the plan name and the snapshot path);
  - regenerates the research checksums and records the original and public hash of each changed file in
    `research/season-one/PUBLIC-COPY.md`;
  - audits the result for the local account name, home directory, Git e-mail address, home paths, the plan name,
    secret-like strings and personal e-mail addresses, and stops before writing if anything is found.
- **Identity.** Public commits use the maintainer's GitHub no-reply address.
- **Deployment credentials.** The Cloudflare login used for deployment is kept separate from other logins on the
  build machine and is limited to `account:read`, `user:read` and `pages:write`. The account was verified by its ID
  before anything was created. No credential, token or account identifier appears in the repository or the site.

## 6. Licensing

- Code, documentation and derived data: Apache-2.0, as before. [LICENSING.md](../../LICENSING.md) states the terms of
  each kind of material.
- The philosophical corpus: public-domain translations, not relicensed. Third-party images and textures: CC0 or
  public domain, credited on the About page. Fonts: SIL Open Font License 1.1; their licence texts ship with the site.
- Dependencies: no copyleft licence among the Python or website production dependencies. The site ships
  `/licenses/THIRD-PARTY-NOTICES.txt` (92 packages), generated from `package-lock.json` at build time.
- Laya's weights (Apache-2.0) are not redistributed; a run that enables Laya downloads them, pinned by revision and
  SHA-256.

## 7. Deployment

- **Host.** Cloudflare Pages, project `ethosutra`, production branch `main`, free plan; no Functions, KV, R2,
  analytics or other paid feature.
- **Method.** Direct Upload with Wrangler 4.173.1 from a clean clone of the public repository (see
  [docs/guides/deployment.md](../guides/deployment.md)). The site's address is committed in
  `website/src/lib/site-meta.json`, so canonical links and the sitemap need no dashboard setting.
- **An incident.** When run by an AI agent, Wrangler 4.17x turns the creation of a *new* Pages project into a Workers
  deployment. The first attempt did that: it edited the build clone and requested a Worker. The request was refused,
  because the login has no Workers permission, so nothing was deployed. The clone was restored, and the project was
  created on Pages with `--force`, as the release plan required.
- **Checks on the live site.**
  - All 16 rooms (one of them a people page, `/civilizations/stoic/`) return 200 with their own titles.
  - The three forms of life-page address return 200, served from the Hall of Individuals' entry.
  - Unknown addresses return 404 with the archive's own page.
  - `/about` and `/index.html` redirect (308) to their canonical forms.
  - Every page carries the security headers.
  - Hashed assets are immutable for a year; datasets revalidate after an hour.
  - In a browser, 42 route and policy tests pass against the live site with no console error and no policy
    violation.

## 8. Not verified

- Manual screen-reader testing and testing on physical phones and tablets.
- Lighthouse on the live edge (measured locally against the production build).
- The article's appearance on Medium (it is prepared, not published).

## 9. Left to the owner

1. **Make the repository public** when ready. Then set `site.repository` in `website/src/lib/site-meta.json`,
   export, push and redeploy, so the site's source paths become links.
2. **Publish the article** on Medium ([publication-notes.md](../article/publication-notes.md)), then add its URL to
   the README and the About page.
3. **Review Dependabot's pull requests** (one was open at release).
4. Confirm the creator's public profiles beyond GitHub. None other were confirmed, so the site and README name only
   the GitHub profile.

## 10. After the release

Changes to the website and documentation after v1.0.0, on `main`; the v1.0.0 tag and its release assets are
unchanged, and the research archives are untouched.

- **2026-12-13: analytics.** The published site now loads Cloudflare Web Analytics (cookieless page-view counts).
  The beacon loads only on `site.url` and only when `ETHOSUTRA_ANALYTICS_TOKEN` is given at build time; the token is
  not committed. The Content Security Policy allows its script and endpoint and nothing else from outside. Section
  3's "no analytics or tracking" describes v1.0.0.
- **2026-12-13: share card.** A new main social card (the rendered world behind the title), served as JPEG, and
  `og:image:alt` / `twitter:image:alt` on every page.
- **2026-12-13: article.** The Medium article was rewritten for a general reader from the same evidence (no number,
  quotation or limit changed), and its images are served from `/media/article/` so they can be pasted into Medium.
