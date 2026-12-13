# ETHOSUTRA — The Living Archive

The public website of Ethosutra Season One: a static museum of the completed experiment, with a 3D atlas of the
recorded worlds, the century told as a story, the six peoples, the parallel universes, the hall of individuals, the
findings with their evidence, the method, the architecture and a Reproduction Laboratory.

It is a static site. There is no backend and no account. The only outside request is Cloudflare Web Analytics'
cookieless page-view beacon, which loads only on the published address and only when a token is given at build time
(see Configuration). Every number on it comes from files under `public/data/`, which a read-only pipeline exports from the Season One
archives. Nothing here runs a simulation, contacts a model provider or changes the archives.

## Run it locally

Requires Node.js 20.19 or later (developed on Node 26).

```bash
cd website
npm ci
npm run dev          # http://localhost:5173
```

Production build and a local preview of it:

```bash
npm run build        # type-check, bundle to dist/, then write per-route HTML, 404.html and robots.txt
npm run preview      # http://localhost:4173
```

`dist/` is a plain static folder; any static file server can host it. Routes are client-side, so the host should
serve `404.html` (or `index.html`) for unknown paths. `npm run build` also writes an `index.html` for every route
so that direct links work on hosts without rewrites.

### Cloudflare Pages

Build settings: root directory `website`, build command `npm run build`, output directory `dist`, Node 22 (see
`.nvmrc`). Set `ETHOSUTRA_SITE_URL` (and `ETHOSUTRA_REPO_URL` once the repository is public) as build variables.
`public/` carries the two Pages files, copied into `dist/`:

- `_redirects` serves the app shell (status 200) for life pages, `/people/<run>/<id>` and `/people/<id>`, which have
  no file of their own. Every other unknown path gets `404.html` with status 404 (Pages turns off its single-page
  fallback when a top-level `404.html` exists).
- `_headers` sets a Content Security Policy (same origin only; inline styles allowed because React and the charts
  set `style` attributes; no `unsafe-eval`), `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`,
  `Permissions-Policy` and `Cross-Origin-Opener-Policy`, a year of immutable caching for the hashed files directly
  under `/assets/`, and an hour with revalidation for `/data/` and `assets/credits.json`.

To try both locally without an account: `npm run build && npx --yes wrangler pages dev dist --port 8788`.

The configuration form on the Reproduce page validates with code compiled from
`public/data/reproduction/config-schema.json` ahead of time (`src/pages/lab/config-validator.generated.js`), so the policy needs
no `unsafe-eval`. `npm run data` regenerates it with the data; after changing only the schema, run `npm run schema`.
A unit test fails if the compiled validator is stale.

## Configuration

The site's public address and repository URL are set in one place, `site.url` and `site.repository` in
`src/lib/site-meta.json`, and stay empty until they are known. The variables below override them for one build:

| Variable | Effect |
|---|---|
| `ETHOSUTRA_BASE` | Public base path, for hosting under a sub-path, e.g. `ETHOSUTRA_BASE=/ethosutra/ npm run build`. Default `/`. |
| `ETHOSUTRA_SITE_URL` | Absolute site URL, e.g. `https://example.org`. When set, the build emits canonical links, absolute Open Graph URLs and `sitemap.xml`. When unset, none of them are written. |
| `ETHOSUTRA_CHROMIUM` | Path to a Chromium executable for the screenshot, social-card and end-to-end scripts. When unset they use a Chromium from the Playwright cache, then Microsoft Edge. Nothing is downloaded. |
| `ETHOSUTRA_ANALYTICS_TOKEN` | Cloudflare Web Analytics token (from the site's JavaScript snippet in the Cloudflare dashboard). When set, pages served from `site.url` load the cookieless beacon; local servers, previews and copies hosted at another address never do. Not committed: a fork should use its own token or none. |
| `ETHOSUTRA_REPO_URL` | Public repository URL, once one exists. When set, source paths on the Architecture, Reproduce, Archive and About pages become links and commands use it for `git clone`. When unset, paths are shown as plain text. |
| `E2E_BASE_URL` | Run the end-to-end tests against a server you started (e.g. `http://localhost:5173`) instead of `npm run preview`. |

## Data

The site's data is committed under `public/data/` (about 42 MB: the atlas, five runs, monthly frames, people,
model replies, findings evidence, curricula, configuration schema and redacted research documents, each with its
source and run identity). To regenerate it from the archives (read-only; takes about ten minutes):

```bash
npm run data         # runs, from the repository root:
                     #   uv run python website/pipeline/export_site_data.py
                     #   uv run python website/pipeline/check_site_data.py
npm run data:check   # only the consistency checks (more than a thousand assertions against the reports)
```

The exporter opens every archive with SQLite `mode=ro`, never writes to `artifacts/`, never advances the engine and
never contacts a provider. Model replies are exported with their in-world fields only.

## Quality checks

```bash
npm run typecheck    # TypeScript, strict
npm run lint         # ESLint
npm test             # unit tests (geometry, data invariants) with Vitest
npm run build && npm run test:e2e   # Playwright, desktop 1440×900 and mobile 390×844
npm run cards        # re-render the seven Open Graph cards into public/og/
```

`npm test` goes through `scripts/test.mjs`, which normalises a lower-case Windows drive letter in the working
directory before starting Vitest (Vitest otherwise loads its runner twice and reports "failed to find the current
suite").

`node scripts/screenshots.mjs [outDir] [name ...]` captures a gallery of every room (desktop 1440×900 and mobile
390×844) from a running server (default `npm run preview` on port 4173) into `screenshots/` with an `index.html`;
names such as `home atlas` re-capture only those pages. The folder is not committed.
`node scripts/collage.mjs` then joins one shot per page into a labelled `screenshots/collage.png`.
`node scripts/perf.mjs [path ...]` measures frame times, long tasks and bytes per room with the machine's GPU
(against `npm run preview`, or set `SHOT_BASE`).

`node scripts/shot.mjs <path> <out.png> [width] [height] [scrollY|#selector] [waitMs]` takes a screenshot of a page
of a running server (default `http://localhost:5173`, override with `SHOT_BASE`). In Git Bash on Windows prefix it
with `MSYS_NO_PATHCONV=1` so the route is not rewritten as a file path.

## Structure

```
website/
  pipeline/            read-only exporter and consistency checks (Python, run from the repository root)
  public/data/         the exported datasets the site reads
  public/og/           Open Graph cards (rendered by scripts/social-cards.mjs; the main card's backdrop is
                       scripts/og-world.jpg, a render of the home page's world)
  public/media/article/  the Medium article's images, served so they can be pasted into Medium
  scripts/             postbuild (per-route HTML), social cards, screenshots, browser discovery, test runner
  src/
    components/        layout, evidence drawer, claim marks, shared bits
    charts/            line chart, bars, pyramid, sparkline, data table, chart frame
    three/             the ring world in WebGL (React Three Fiber) and its 2D canvas fallback
    lib/               data loading, run metadata, world geometry, formatting, site metadata
    pages/             one module per room; story/, people/, compare/, lab/ hold their parts
    styles/            tokens, base, components, page styles
  tests/e2e/           Playwright specs
  docs/                QA report, release checklist, creative decisions
```

## Accessibility and fallbacks

- Every chart has a table view and direct labels; colour is never the only encoding.
- The 3D world has a text equivalent (the inspector, the HUD and an `aria-label`), and a 2D canvas fallback when
  WebGL is unavailable. Add `?nowebgl=1` to any URL to force it.
- Motion follows `prefers-reduced-motion`; the "Motion" button in the footer turns it off for the site and is
  remembered.
- The atlas is keyboard operable: Space plays or pauses, arrows step a month, Shift+arrows a year.

## Licences

Code: Apache-2.0, as the rest of the repository. Fonts are self-hosted from Fontsource under the SIL Open Font
License 1.1: Fraunces (Undercase Type), Inter (Rasmus Andersson), IBM Plex Mono (IBM). Libraries: React, React
Router, three.js, React Three Fiber, drei, marked, Ajv and Vite (MIT); the d3 modules (ISC). Curriculum passages shown on the
site are public-domain translations, with their provenance in `public/data/curricula/`.

## What this site does not do

It does not publish itself. Nothing here deploys, uploads or creates a public repository; that needs the owner's
decision (see `docs/RELEASE-CHECKLIST.md`).
