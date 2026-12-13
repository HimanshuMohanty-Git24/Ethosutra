# QA report

Website for Ethosutra Season One, checked locally (Windows 11, Node 26, Chromium via Playwright; the software
renderer for tests, the laptop's own GPU for performance and the screenshot gallery). Nothing was deployed or
published. The second edition (the creative refinement of 2026-12-12) is reported first; the first edition's report
follows unchanged below it.

## Second edition

| Check | Result |
|---|---|
| TypeScript (`npm run typecheck`, strict) | clean |
| ESLint (`npm run lint`) | clean |
| Unit tests (`npm test`) | 25 of 25 pass |
| End-to-end (`npm run test:e2e`, production build) | 178 tests on desktop 1440×900 and mobile 390×844. 18 are skipped by design: the accessibility audit and the desktop-navigation test run on desktop only. Two full runs each failed only on a timing race in a test (Beyond in the first; the Atlas keyboard test, on both screens, in the second), with 159 and 158 passing. All three races are fixed (below), and the affected specs re-ran on the final build: Atlas, Home and accessibility 45 of 45, meaning 8 of 8 |
| Accessibility (`tests/e2e/a11y.spec.ts`, axe-core WCAG 2.1 A/AA) | 17 rooms, desktop: no violation at any level |
| Data consistency (`npm run data:check`) | 1,132 checks pass |
| Python pipeline (`ruff check`, `ruff format --check`) | clean |
| Project gate (`bash scripts/check.sh`) | passes: ruff, ruff format, mypy, 239 Python tests |
| Production build | builds; 21 route entries, `404.html`, `robots.txt` |

**Performance on this laptop** (Intel Iris Xe, Chromium with the GPU, production build, `node scripts/perf.mjs`:
6 s of frames while scrolling the first three screens of each room at 1440×900; measured before the accessibility
fixes, which changed markup and colours only). Every room holds a median of
60 fps with a 95th-percentile frame of 17 ms. The only long task is one of 52 ms on Universes. The heaviest first
load is Home (5.95 MB including three.js, textures and the night sky, ready in about 3 s), then the Atlas (5.8 MB);
the other rooms load 0.4 to 2.9 MB. Three.js and React Three Fiber load only on Home and the Atlas; every page
chunk is 6 to 58 kB compressed.

**New tests.** `home.spec.ts` (the opening and its skip, the year dial, the no-WebGL ring, reduced motion),
`story.spec.ts` (the river of time scrubs, plays and switches world; reduced motion shows the whole century),
`findings.spec.ts` (dot fields, the 15-cell grid, every drawer), `machinery.spec.ts` (the machine, decision
provenance, flows, the design matrix and resume figure), `meaning.spec.ts` (Voices and Beyond: counts, the reading
room, credited images, Indra's net from the record, the non-claim to minds), `a11y.spec.ts` (axe on 17 rooms), plus
new cases in `atlas`, `people` and `compare`.

**Verified while building** (each against `public/data` or the docs): end populations 304 / 278 / 2,276 / 2,276 / 309;
13 of 15 measures compatible with chance; Bovi's 12 children, 237 descendants and 123 of 136 alive, and none in the
neutral world; the router's 31,939 situations, 31,400 answered by rules and 539 by the model in the experiment;
1,260 distinct model replies (539 + 540 + 181 written only in the contact branch); service levels luna, terra and
sol, and astra as sol at high effort for scores of 92 and above (ADR 0010); Laya as a ModernBERT-large option scorer
that made no authoritative decision in any run; identical physics in all five worlds (the `world_params` hashes
differ only by the contact setting). Quotations on Beyond were checked word for word against the public-domain
translations they name.

**Fixed during the second edition's QA.**
- The research-document copies named the subscription plan; the exporter now replaces the name (and its privacy
  audit checks for it). Six documents and their index were regenerated; manifest checksums updated.
- The footer and the Hall of Individuals said the simulated people "were not conscious"; they now say the project
  makes no claim that they were, which matches the essay on Beyond.
- The release checklist called the local policies "Laya"; Laya is the shadow evaluator.
- The navigation test expected 13 directory links and pressed Tab before the page had loaded; it now counts the
  destinations from the metadata and waits for the heading.
- Gallery shots of Home caught the once-per-visit opening; the script now skips it except for one dedicated shot.
- Unused packages added for the campaign (an animation library, two d3 modules) were removed.
- Home's century dial plays once by itself shortly after load. If the visitor grabbed the dial first, the autoplay
  could still take over a moment later; it now stands down once the dial has been touched. A test raced the same
  autoplay under load and now takes over from it deterministically.
- While the world's first month was still loading, the Atlas badge read "0 alive"; it now shows "…" until the recorded
  frame arrives. Its keyboard test had pressed a key before the page was listening, and now waits for the recorded
  120 founders.
- Downloaded assets the site never shows (an engraving, a third sky, two textures and a spare HDR file, 4.4 MB) were
  removed with their credits, so the About page credits exactly what the site uses.
- An axe-core audit of every room (WCAG 2.1 A and AA) found problems on most pages. All are fixed, and the audit now
  runs in the suite.
  - Contrast:
    - faded provenance cards on Architecture, now outlined rather than faded;
    - the luna tier label and the lighter decade cells on Voices;
    - the `PS>` prompt in the Lab;
    - small captions in the Hall of Individuals.
  - Names:
    - controls whose spoken name did not begin with their visible text (the Atlas time buttons, the Findings
      cells);
    - diagram blocks whose hidden labels replaced their visible text;
    - the logo.
  - Structure:
    - tabs that also claimed to be pressed buttons (Atlas);
    - tables and grids without rows (the Universes mirror, the Voices rhythm grid and word table);
    - an image role on a ring that holds controls (Voices);
    - Bovi's neutral disc;
    - the Lab's shell switch, now outside the tab row.
  - Keyboard: scrollable tables, code blocks and policy histories (Archive, life pages) can now be reached and
    scrolled from the keyboard, with a visible focus ring.
- On phones, Bovi's sticky clock was translucent, and the counters behind it showed through; it is now opaque.
- The full end-to-end run had one failure, the Beyond test on mobile. Under load, the scripted fast scroll passed
  the section of Bovi's replies, which loads only when it comes near the screen, between two frames. The test now
  scrolls to that section, as a reader would. The section also now says when the replies cannot be loaded, where
  before it kept saying it was still reading them.

**Known limitations (second edition).**
- Firefox and Safari are still untested; frame rates were measured on this laptop only, not on phones.
- In the software renderer used by the tests, animated exhibits advance slowly, so test screenshots catch early
  years; the gallery is captured with the GPU.
- Canvas drawings (dot fields, constellation, rhythm marks) are not readable by screen readers; each has a text
  alternative or a table.
- The full-quality home scene at 3840×2160 was viewed with the GPU only; in software rendering it is checked at
  `?quality=low`.
- The research documents still describe the allowance guard's thresholds and a few dated usage readings; this is an
  owner decision in `RELEASE-CHECKLIST.md`.

# First edition

## Summary

| Check | Result |
|---|---|
| TypeScript (`npm run typecheck`, strict) | clean |
| ESLint (`npm run lint`) | clean |
| Unit tests (`npm test`) | 24 of 24 pass: ring-world geometry and picking, mask decoding, time and number formats, run totals, markdown sanitising, command and config builders, schema validation |
| End-to-end (`npm run test:e2e`, production build) | 83 pass, 1 skipped (the desktop-nav test on mobile), on desktop 1440×900 and mobile 390×844 |
| Data consistency (`npm run data:check`) | 1,132 checks pass against the run archives, the evidence pack and the final report |
| Python pipeline (`ruff check`, `ruff format --check`) | clean |
| Project gate (`bash scripts/check.sh`) | all gates pass (239 pytest tests); the Python project is unchanged |
| Production build | builds; 19 route entries, `404.html`, `robots.txt` |

## What the browser tests cover

- **Every route** (13 rooms, two people pages, two person URLs, an unknown route): loads, has a heading and a
  title, scrolls through every lazy section, and logs no console error or warning other than three.js's
  `THREE.Clock` deprecation notice, which comes from inside React Three Fiber.
- **Navigation:** skip link, the museum directory (13 links, Escape closes it, links navigate), primary navigation,
  the Motion switch persisting across reloads.
- **Atlas:** a deep link to the contact branch at month 1000 (year 84), switching universes, stepping and playing
  time, jumping to the next event, the fertility layer, the flat map, the events panel, Space and Shift+Arrow
  shortcuts, and an error message when the atlas data is missing.
- **Fallbacks:** `?nowebgl=1` on the home page and the atlas (the 3D button is disabled), reduced motion.
- **Evidence:** a drawer opens from its button and closes with Escape; `#evidence-story-population` opens one
  directly; every finding on the Findings page has a drawer.
- **People and Bovi:** searching "Bovi" finds six (the regions have identical founders) and opens r3's; her page
  states 237 descendants; the genealogy draws a node for each descendant and links to their pages; an unknown
  person shows a not-found view.
- **Comparisons:** Universes presets, swap and the shared year slider keep the pair in the URL; a contact-branch
  deep link says it is exploratory; a people page shows its end population; an unknown people shows a not-found page.
- **Laboratory:** the config builder previews YAML, validates against the real schema (an out-of-range value is
  reported, then cleared), copy buttons put text on the clipboard; the archive renders documents without any
  `<script>`.

## Data verification

Beyond the 1,132 pipeline checks, figures introduced by the page builders were re-derived independently:

- Bovi (r3-p0011): 12 children, 237 descendants, 123 alive at the end; r3 has 136 people at day 36,000.
- Laya shadow agreement 16.0 / 15.3 / 19.5 / 6.0 / 15.3 % matches the final report §7 table.
- The candidate differences (r4 and r6 on sharing with strangers, r1 on not seeking a partner) match
  `contrasts.json` (`C4_candidates`), with the values quoted on the page.
- The per-people stories match the historical archive passage by passage, with the same record numbers.
- Social-card numbers: the experiment's regions sum to 304 and the neutral world's to 278.
- Model names shown (`gpt-5.6-luna`, `-terra`, `-sol`) are the ones recorded in the run data.
- Every CLI command and flag in the Reproduction Laboratory exists in the project's CLI or in uv
  (`--extra analysis`, `--extra corpus` match `pyproject.toml`).

## Issues found and fixed during QA

- The story claimed the local worlds never invented writing; they did, in r1 in year 16. Corrected.
- Bovi's two lives: the text said the first 120 days were identical; only the first inputs were. Reworded.
- The home hero said all 120 people were taught philosophy; one society read a neutral text. Reworded.
- Parchment sections rendered ivory text on a light ground. Fixed in the base styles.
- The HUD showed the last monthly frame (day 35,970) as the end; it now shows the recorded end state (day 36,000)
  and the atlas explains the difference.
- Universes: swapping or changing a world right after another change could act on the previous pair (router
  updates render in a transition). The controls now read the pair from the address bar.
- Finding E had no evidence drawer. Added.
- Page heroes lost their side gutter (a padding shorthand). Fixed once in the base styles; page overrides removed.
- Charts labelled the year axis ambiguously; tooltips now read "End of year N".
- Camera moves were animated under reduced motion; they are now cuts.
- Every page preloaded three.js and React Three Fiber (about 335 kB compressed) because Rollup pulled React into
  the 3D chunk. React now has its own chunk; pages without a 3D world load about 112 kB compressed up front.
- drei's HTML labels caused React unmount errors on the atlas; replaced by canvas sprites.
- Unit tests failed on Windows when the working directory had a lower-case drive letter; `npm test` now
  normalises it.

## Known limitations

- **Browsers.** Tested in Chromium only, with a software WebGL renderer. Firefox and Safari were not tested, and
  frame rates on real GPUs and phones were not measured.
- **No automated accessibility audit** (axe or Lighthouse) was run, because neither is installed. Keyboard paths,
  dialogs, labels, reduced motion and the WebGL fallback are covered by the tests above.
- **Data size.** The site serves about 42 MB of data, loaded on demand: a person page in the local twin's r2 loads
  a 1.8 MB file, and the atlas loads monthly frames by decade.
- **Lifespan chart** on the People page is a canvas and is not readable by screen readers; the list below it is
  the accessible equivalent.
- **Genealogy on narrow screens** opens centred on Bovi, so the generation labels start out of view.
- **Typed-in figures.** The Laya agreement percentages come from the final report, not from exported data, and
  the Findings B headline numbers are fixed text (both verified above).
- **Library notice.** React Three Fiber logs a `THREE.Clock` deprecation warning from inside the library.
- **Research documents** in the Archive describe themselves as unpublished, because they were written before any
  publication decision. See `RELEASE-CHECKLIST.md`.

## Project gate

`bash scripts/check.sh > check.log 2>&1` (ruff, ruff format, mypy, pytest over the Python project) ends with
`239 passed, 6 warnings` and `all gates passed`. The warnings are library deprecation notices from the inference
tests. Apart from a new entry in `PROJECT_STATUS.md`, no tracked file outside `website/` was changed, so Ethosutra Live (`web/`) and the
engine are as they were at the `pre-website-2026-12-12` tag.

## Release audit — 2026-12-13

A production audit before the public release: function, layout at six screen sizes, accessibility, performance,
static hosting on Cloudflare Pages, search metadata and the accuracy of the visible copy. Everything was checked
locally, against `npm run preview` and against `npx wrangler pages dev dist` (Cloudflare's own local emulation of
Pages, which applies `_headers` and `_redirects`; no account was used). Nothing was deployed.

| Check | Result |
|---|---|
| TypeScript (`npm run typecheck`) | clean |
| ESLint (`npm run lint`) | clean |
| Unit tests (`npm test`) | 26 of 26 pass (one new: the compiled configuration validator matches the exported schema) |
| End-to-end (`npm run test:e2e`) | 252 tests: 199 pass, 53 skipped by design (tests that apply to one screen class only). The first full run found a defect this audit had introduced (below); after the fix, the failed tests were re-run and pass |
| Data consistency (`npm run data:check`) | 1,132 checks pass, 0 fail |
| Compiled validator (`node scripts/compile-schema.mjs --check`) | current |
| Production build | 329 files, 58 MB; the largest file is 1.71 MiB (within the Pages limits of 20,000 files and 25 MiB a file); no source maps |
| Layout crawl, 18 rooms × 6 screens (1440×900, 1920×1080, 1024×768, 768×1024, 390×844, 360×800) | no horizontal overflow on any of the 108 page loads; no console error except the expected 404 status of the unknown-path page |
| axe-core, WCAG 2.0, 2.1 and 2.2 A/AA, 18 rooms at 1440×900 and 390×844 | no violation after the fixes below |

### Defects found and fixed

**Hosting and security**
- Under a strict Content Security Policy (no `unsafe-eval`) the Reproduction Laboratory failed. Ajv compiled the
  configuration schema with `new Function` in the browser, so the page threw an `EvalError` and showed React Router's
  bare error screen, with 6 console errors and the page 241 px too wide. The schema is now compiled at build
  time into a standalone validator, `src/pages/lab/config-validator.generated.js`, made by
  `scripts/compile-schema.mjs`. `npm run data` regenerates it and `npm run schema` rebuilds it alone. The page
  warns, and a unit test fails, if the validator is stale. With the policy applied the page now loads with no
  errors.
- A room that fails to load now shows the museum's own error room (`RoomError`), with the header, the footer and a
  reload button, instead of React Router's default screen. A stale-deployment chunk error is named as such.
- `public/_headers` and `public/_redirects` were added for Cloudflare Pages (below).
- `/assets/credits.json` sits under `/assets/` but has no content hash, so it would have been cached as immutable.
  It is now revalidated hourly.

**Layout**
- The footer showed while a room's code was still loading, then jumped down the page. This was the largest layout
  shift on every desktop page: CLS 0.196 to 0.600 before. Two changes fix it. `#main` now holds at least one
  screen of height, and the placeholder for the Century's river has the height the chart will draw at, measured at
  five widths.
- At 1024 px the two-column heads of the six peoples and of each people pushed the century clock (538 px at its
  narrowest) out of its column, and the pages ran 79 px and 71 px too wide. Where a column is narrower than the
  clock, a container query now folds the clock's slider onto its own row, as it already did on a phone.
- On phones:

  | Page | Too wide at 390 / 360 px | Cause |
  |---|---|---|
  | A life (`/people/…`) | 352 / 381 px | wide table forced its column open |
  | Findings | 56 / 87 px | wide table forced its column open |
  | Voices | 25 / 55 px | a screen-reader-only label in a table caption was positioned outside the table's scroller |
  | Beyond | 3 px at 360 | a claim badge that could not wrap |
  | Bovi | 14 px at 360 | chart end labels ran past the edge |

  The tables now scroll inside their own frames. The scrollers are positioned. Claim badges wrap below 560 px.
  The chart's label margin fits the longest label below 760 px; this also fixes a label cut off by 6 px on the
  Century at 768 px.
- Text below 11 px: 23 rules set HTML labels between 9.6 and 10.9 px. They now use the site's 11 px micro size
  (`--fs-micro`). This covers the Atlas table headings and timeline years, chart cards, claim tags and people tags.

**Accessibility** (axe-core with the WCAG 2.2 rules, at desktop and phone sizes; the suite's own audit covers 2.1 on
desktop)
- Heading order: the Atlas inspector jumped from the page heading to an `h4`, and the Laboratory's two harness
  columns used `h4` under an `h2`. Both are now `h3`, styled as before.
- Scrollable tables (14 of them) could not be reached from the keyboard at phone widths. Each is now a named,
  focusable region, as the Person page's table already was.
- On a phone, the Machine diagram's gateway and policy blocks lost their names, because their only text was hidden
  with `display: none`. That text is now hidden visually but stays readable to assistive technology.
- WCAG 2.2 target spacing: the Archive's contents list placed its links 19.6 px apart. They are now 24 px apart.
- The policy table headers on a life page failed contrast on a phone. This came from the overflow above: the table
  ran out of its parchment panel onto the dark page. It is resolved by that fix.
- The `<noscript>` text linked to a JSON index with a broken relative path. It is now a short summary of verified
  facts: the world, the five worlds and their end populations, the event records with their caveat, the 1,260 model
  requests, 13 of 15 measures, Bovi, Laya and the 19 exchanges. It links to the research summary and the final
  report, and its links honour `ETHOSUTRA_BASE`.

**Licences**
- The built site bundles OFL fonts and MIT, ISC, BSD, Apache-2.0 and Zlib packages, but minified bundles drop
  licence comments. The site now ships the three font licence texts (`/licenses/*-OFL.txt`) and
  `/licenses/THIRD-PARTY-NOTICES.txt`, generated at build time from `package-lock.json` by
  `scripts/third-party-notices.mjs` (92 production packages). The About page links to both.
- Source-file links pointed at the `season-one` ref of the research repository. They now point at the `v1.0.0`
  tag of the public repository, and appear only when `ETHOSUTRA_REPO_URL` is set at build time.

**A defect introduced and fixed during the audit**
- The first version of the per-route p**Tried and withdrawn: per-route preloads**
- The audit first made each route's HTML preload its room's scripts and stylesheet. Two problems followed. A host
  that answers an address with another room's entry (`vite preview` answers `/atlas` without the slash with the
  home entry; Pages answers a life page with the Hall's entry) left the preloaded stylesheet unused, so Chromium
  logged a warning and 44 end-to-end tests failed. And on a phone, People shifted by 0.219 as its room drew before
  its fonts. Lighthouse showed no consistent gain from the preloads, so they were removed. The failed tests were
  re-run and pass.

on every page); it now exists (180 × 180, from the
  favicon).
- JSON-LD: a `WebSite` record on the home page and a `Dataset` record on the Archive. Their `url` is set only when
  `ETHOSUTRA_SITE_URL` is.
- With `ETHOSUTRA_SITE_URL` set, the build checked against `https://example.invalid` gave:
  - canonical links, `og:url` and the sitemap all use the trailing-slash form Pages serves, so they no longer point
    at a 308 redirect;
  - client-side navigation updates the canonical link and `og:url`;
  - a life page's canonical is its own address;
  - the sitemap has 21 addresses;
  - 21 unique titles and descriptions.

  The final build has no site URL and emits none of these.
- `404.html` has its own title ("Not in the archive — Ethosutra") and description, and no canonical link.
- A Findings social card was added, so there are now seven (`npm run cards`). The overview card now names the 120
  founders in six matched regions.

**Copy**
- The principle read "We create the world, not its destiny" in the metadata and "created" everywhere else; it now
  reads "We created the world, not its destiny." everywhere.
- The Laboratory said Claude Code reads "the directives", which are not part of the public repository. It now names
  `CLAUDE.md`, `AGENTS.md` and `PROJECT_STATUS.md`.
- The visible copy was swept against the verified facts:
  - 100 years; 6 regions × 20 founders;
  - 1,558,045 archived event records in 5 archives, which include shared and duplicate histories;
  - 1,260 distinct model requests (539 + 540 + 181);
  - end populations 304 / 278 / 2,276 / 2,276, and 309 in the branch;
  - 13 of 15 measures compatible with chance;
  - r3 136 vs 40;
  - Bovi's 12 children and 123 of 136 descendants alive in one history, none in the other;
  - Laya's 0 authoritative decisions;
  - 19 exchanges.

  No page claims significance, causation, consciousness or a general law.

### Lighthouse, before and after

Lighthouse 13.8.0, headless Chromium with the software renderer (SwiftShader), against `npm run preview`.
Desktop uses the desktop preset; mobile uses Lighthouse's default emulation, a mid-range phone on slow 4G with
4× CPU slowdown. Scores are single runs, so a few points either way is noise. TBT on Home and the Atlas is
pessimistic, because the 3D scene renders in software here.

| Room | Screen | Performance | Accessibility | LCP (s) | CLS | TBT (ms) |
|---|---|---|---|---|---|---|
| Home | desktop | 39 (40) → **58** | 100 (100) → **100** | 1.1 (1.0) → **1.2** | 0.46 (0.46) → **0.00** | 3020 (1894) → **2204** |
| Home | mobile | 49 (40) → **41** | 100 (100) → **100** | 4.8 (6.4) → **6.5** | 0.00 (0.00) → **0.00** | 6779 (5325) → **5501** |
| The Century | desktop | 56 → **77** | 100 → **100** | 0.9 → **0.9** | 0.60 → **0.08** | 469 → **488** |
| The Century | mobile | 74 → **79** | 100 → **100** | 4.6 → **4.6** | 0.00 → **0.00** | 382 → **271** |
| World Atlas | desktop | 57 → **66** | 99 → **100** | 0.9 → **1.3** | 0.20 → **0.00** | 2681 → **1886** |
| World Atlas | mobile | 48 → **47** | 99 → **100** | 5.3 → **6.3** | 0.00 → **0.00** | 6774 → **6315** |
| Bovi | desktop | 62 → **94** | 100 → **100** | 1.8 → **1.7** | 0.20 → **0.00** | 512 → **38** |
| Bovi | mobile | 66 → **67** | 100 → **100** | 9.1 → **9.2** | 0.00 → **0.00** | 373 → **338** |
| Hall of Individuals | desktop | 67 (73) → **92** | 100 (100) → **100** | 0.8 (0.8) → **0.8** | 0.40 (0.46) → **0.10** | 318 (204) → **179** |
| Hall of Individuals | mobile | 64 (50) → **56** | 100 (100) → **100** | 4.0 (4.1) → **4.1** | 0.00 (0.60) → **0.22** | 1161 (581) → **843** |
| Findings | desktop | 48 → **78** | 100 → **100** | 1.1 → **1.0** | 0.57 → **0.16** | 926 → **318** |
| Findings | mobile | 54 → **57** | 100 → **100** | 5.0 → **4.9** | 0.00 → **0.01** | 1814 → **1405** |
| The Voices | desktop | 61 (71) → **75** | 100 (100) → **100** | 1.6 (1.6) → **1.6** | 0.22 (0.22) → **0.03** | 518 (311) → **459** |
| The Voices | mobile | 46 (33) → **34** | 100 (100) → **100** | 8.5 (8.6) → **8.7** | 0.00 (0.36) → **0.26** | 2955 (1282) → **2044** |
| Reproduction Laboratory | desktop | 57 → **100** | 99 → **100** | 0.9 → **0.8** | 0.46 → **0.00** | 524 → **0** |
| Reproduction Laboratory | mobile | 66 → **85** | 99 → **100** | 4.3 → **4.2** | 0.00 → **0.00** | 807 → **101** |

Before → **after**. The first "before" figure was measured at the start of the audit. For three rooms it differed
from later runs, so the pre-audit build was measured again later the same day, at the trailing-slash addresses
Pages serves; those figures are in parentheses. Single runs vary: on a phone, the Hall of Individuals' layout shift
measured 0 in one run of the final code and 0.22 in another, and the Voices hero still shifts by about 0.26. Both
are below their re-measured pre-audit values (0.60 and 0.36). Load times on phones did not improve: Home and the
Atlas are dominated by three.js, textures and fonts, and Bovi and the Voices by recorded data. Reducing those would
change the design, so they are reported, not changed.

### Cloudflare Pages

`public/_redirects`: `/people/:run/:id` and `/people/:id`, with and without the trailing slash, serve the app shell
(`/people/`) with status 200.

`public/_headers`:
- Content Security Policy: `default-src 'self'`, `script-src 'self'`, `style-src 'self' 'unsafe-inline'`,
  `img-src 'self' data: blob:`, `font-src 'self'`, `connect-src 'self' data: blob:`, `worker-src 'self' blob:`,
  `media-src 'self'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'none'`, `frame-ancestors 'none'`.
- Other security headers: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
  `Referrer-Policy: strict-origin-when-cross-origin`, a `Permissions-Policy` that denies the camera, microphone,
  location, payment, USB and topics, and `Cross-Origin-Opener-Policy: same-origin`.
- Caching:
  - hashed files directly under `/assets/`: a year, immutable;
  - `/data/*` and `/assets/credits.json`: an hour, then revalidated;
  - everything else: the Pages default, which revalidates.

`wrangler pages dev dist` (wrangler 4.173.1) returned:

| Request | Response |
|---|---|
| `/` | 200 |
| `/people/v3-chronicles-002/r3-p0011`, `/people/experiment/r3-p0011`, `/people/r3-p0011`, with or without the slash | 200, the app shell, titled Hall of Individuals |
| `/civilizations/control` | 308 to `/civilizations/control/`, then 200 |
| `/about` | 308 to `/about/` |
| `/index.html` | 308 to `/` |
| `/no-such-page`, `/civilizations/nope` | 404, served from `404.html` |
| `/robots.txt`, `/favicon.svg`, `/apple-touch-icon.png`, `/og/findings.png` | 200 |
| `/sitemap.xml` | 404, as expected without `ETHOSUTRA_SITE_URL` |

Every response carried the policy and the security headers. With the policy enforced, Chromium loaded these with no
violation and no console error: `/`, `/atlas`, `/bovi`, `/people`, `/reproduce`, `/?nowebgl=1`, a life page,
`/civilizations/control`, `/archive` and `/findings`. The new `hosting.spec.ts` repeats the check for 19 rooms
under `npm run preview` by adding the header from `public/_headers`.

### Performance notes

- three.js loads only on Home and the Atlas. Rooms are lazy chunks, and the Hall of Individuals' list is windowed.
- The 3D scenes render on demand and dispose of their resources on unmount. After ten cycles of
  Atlas → Individuals → Home → Universes → Findings:
  - 21 WebGL contexts were created and 20 released, so one stays live;
  - the heap after garbage collection went from 35.2 to 38.1 MB, then levelled off;
  - there were no console errors.
- The heaviest first loads are Home and the Atlas (about 3.3 MB on a phone, 4.6 MB on a desktop, including three.js,
  textures and fonts). Bovi loads two model-reply files of about 230 kB compressed each, and the curricula (208 kB).

### New tests

- `hosting.spec.ts`:
  - 19 rooms, including `?nowebgl=1`, under the production policy, with no violation and no console error;
  - the Laboratory validates without generating code;
  - the error room;
  - the `<noscript>` summary.
- `layout.spec.ts`:
  - seven rooms fit a phone screen;
  - three rooms fit 1024×768 and 768×1024, with no chart label past the edge;
  - axe checks for keyboard-reachable tables and named Machine nodes on a phone;
  - WCAG 2.2 target spacing in the Archive's contents.
- The `meaning.spec.ts` principle line, and a unit test that the compiled validator is current.

### Not fixed, or not verified

- **Small text and targets.**
  - Micro labels are 11 px by design (`--fs-micro`).
  - Some SVG axis and tick labels and em-scaled markers still compute to 9.4–10.9 px: citation markers, run badges
    and legend codes.
  - On phones, some targets are smaller than 24 × 24 px: Bovi's family-tree dots (10 × 10), the kin strip on a life
    page (5 px tall), the Atlas region chips (19 px tall), and navigation links 18–23 px tall. axe's `target-size`
    rule, which allows enough spacing instead, passes on every room, but these remain small.
- **Mobile loading** under Lighthouse's slow-4G emulation is slow: LCP 4–9 s. This comes from fonts, textures and
  data, not from code. No assets were cut, because that would change the design.
- **Accessibility scope.** The audit is automated (axe), plus the suite's keyboard and reduced-motion tests and a
  `?nowebgl=1` pass. No manual screen-reader session was run. This is not a claim of full WCAG conformance.
- **Not deployed.** Behaviour on the live Cloudflare edge was not verified; it was only emulated with wrangler.
- **Inline styles.** The policy allows `'unsafe-inline'` for styles, because React and the charts set `style`
  attributes. Scripts are same-origin only.
