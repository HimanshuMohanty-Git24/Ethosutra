# Creative decisions

The site is a museum of a finished experiment, not a product page. Every decision below serves one rule from the
brief: the visitor should be moved by the history and never misled by it.

## Concept: The Living Archive

- **A museum with rooms.** Fifteen destinations, numbered like galleries (0 and I–XIV), reached from the header or
  a directory ("Index"). The home page opens on the living world; the other rooms can be entered in any order.
- **Dark ground, gold accents, parchment for documents.** The dark surface lets the world and the data glow; the
  gold is used sparingly for what the archive itself says. Model replies and the contact chapter sit on parchment,
  so a visitor always knows when they are reading words written inside the world rather than our commentary.
- **Three typefaces with distinct jobs.** Fraunces (a variable serif with optical sizes and a soft axis) for the
  voice of the museum; Inter for reading and interface; IBM Plex Mono for identifiers, record numbers and times,
  which are always shown as they are recorded (`r3-p0011`, `#135030`, `day 36,000`).
- **Claim marks.** Every claim carries one of six marks: recorded ●, metric ◆, interpretation ◇, hypothesis △,
  artistic ✳, unsupported ⊘. The legend is on the Method page. The marks keep the narrative honest without
  burying it in caveats.
- **Evidence one click away.** Charts and key claims open an evidence drawer: the metric's definition, the runs, the
  time range, the source file, the limitations and the download. Drawers are deep-linkable (`#evidence-<id>`).

## The world

- **The ring is drawn as a disc.** The recorded topology is six 32×32 regions joined by six 12×5 mountain links in
  a closed ring. We lay it out as an annulus around an inner sea, with each region a sector (outer ridge outside,
  shore inside). The topology, terrain, elevation, rivers, settlements and people are recorded; the disc layout,
  the inner sea, the lighting and the terraced relief are display choices and are marked artistic ✳ on the page.
- **Terraced relief.** Each tile is a raised column whose height follows its recorded elevation. Columns read as
  terrain without inventing a smooth surface the simulation never had.
- **People as light.** People are drawn as soft points coloured by what they were recorded doing that month
  (food, materials, making, learning, home, travel, care). Settlements are hexagonal prisms with a glow scaled to
  their population. The palette for activities is chosen to read on the terrain, not as a data palette.
- **Contact routes are arcs.** The branch records which settlements met, not the path walked between them, so the
  routes are drawn as dashed arcs and labelled as such.
- **Software fallback.** Without WebGL (or with `?nowebgl=1`) the same world is drawn as a flat 2D canvas with the
  same picking, layers and data.

## Colour

- **Region palette** (on the dark surface `#101411`): r1 `#5b93d6`, r2 `#d27440`, r3 `#3aa287`, r4 `#c2932b`,
  r5 `#d9607f`, r6 `#9a88e6`. Validated with the dataviz palette validator: lightness band, chroma floor and every
  adjacent pair pass, including colour-vision-deficiency separation (ΔE ≥ 10.3) and normal vision (ΔE ≥ 17.1). Six
  hues cannot all be pairwise separable for every deficiency, so every region mark is also labelled directly with
  its id (r1…r6), and every chart has a table.
- **World palette:** experiment `#c0962f`, neutral world `#4f97d1`, local twin `#4fa36a`, local neutral `#a58bd6`
  (dashed 2 3), contact branch `#d06f4a` (dashed 7 4). The neutral world and the local neutral world collide for
  some deficiencies, so they also differ by dash pattern and are always named.
- **Colour follows the entity.** A region keeps its colour in every chart, map and card; the colour never encodes
  rank or curriculum.
- **The curricula are never coloured as good or bad.** No region is green for "thrived" or red for "collapsed".

## Motion

- Time is the main thing that moves. Every exhibit that plays the century (home dial, river of time, six lands,
  universes, Bovi's line, the voices) plays it once when it comes into view and stops for good as soon as the
  visitor touches its controls; scrubbing, stepping and speed are always available.
- `prefers-reduced-motion` and the site's own Motion switch replace camera flights with cuts, stop auto-rotation and
  autoplay, and open every time exhibit on its recorded end state. Rooms fade in on navigation (opacity only).
- The atlas plays time only from recorded monthly frames; it never interpolates people or settlements between them.

## Words

- Short sentences, concrete records, no superlatives about the agents. People are named by their recorded names and
  ids; regions by their id and the curriculum their founders read ("r3, the control region").
- We say "the language model" or "a language model through the Codex CLI", never a plan name or allowance.
- What the experiment does not show is said on the same page as what it does show.

## Social cards

Six 1200×630 Open Graph cards are rendered from the data by `scripts/social-cards.mjs` (fonts embedded), so the
numbers on them are the archive's numbers: the population lines, the end populations by region, the four worlds,
Bovi and the closing principle.

## Second edition: from journal to observatory (December 2026)

The first edition read like an elegant research journal: most rooms opened on the same left-aligned heading, a
short paragraph and an empty right half. The refinement kept the identity (palette, type, gold, claim marks,
evidence drawers) and changed what the first screen of each room is for: **the visualization is the protagonist,
and it is always the archive's own data.**

- **Home: a world at night.** The ring is textured with CC0 aerial photographs (Poly Haven) chosen per tile by the
  recorded terrain type, lit by a real photographed night sky (the Milky Way panorama is also the backdrop), with a
  reflective sea, trees only on recorded forest tiles, one house per recorded household and hearth light scaled to
  each settlement's population. A year dial plays the century for three worlds. A four-line opening plays once per
  visit and can be skipped. Bloom, tone mapping and vignette run only where the GPU can afford them.
- **Every room has its own composition.** The Century opens on a river of time (population by region, recorded
  milestones, a hardship lane, a playhead); Six Peoples on six shaded-relief portraits of the same valley; each
  people on its land, sticky beside its clock; Universes on a split screen of two ring worlds under one clock;
  Bovi on two genealogy discs at one scale (237 descendants, or none); the Hall of Individuals on a constellation of
  every life; a life page on a chart of the lives around it; Findings on three dot fields (304 · 278 · 2,276) and a
  15-cell grid; Method on a 5 × 6 design matrix; Architecture on the machine itself, with recorded decisions flowing
  through it; the Laboratory on a working bench.
- **Two new rooms.** *X · The Voices* shows every recorded model reply (1,260 distinct replies) across the century,
  by tier, with in-browser word counts whose method is shown, and the silence of the two rule-only worlds.
  *XII · Beyond the World* is an essay in images about the view from outside a made world: Brahman and māyā, the two
  birds of the Muṇḍaka Upaniṣad, Zhuangzi's butterfly, Plato's cave, Indra's net (drawn from the recorded contacts),
  Laplace's intelligence, Blake, Flammarion; then alignment in miniature, other minds and the watcher's duties.
  Each picture says where the analogy fits and where it breaks. Quotations come only from public-domain
  translations checked word for word (Müller, Giles, Jowett, Truscott & Emory, Welby); modern works are named, not
  quoted.
- **The hierarchy of minds is explicit.** Law below (the deterministic engine), rules between (31,400 of 31,939
  situations in the experiment), a voice rarely (539 replies through the Codex CLI at the luna, terra, sol and
  astra service levels), and Laya beside the path as a shadow evaluator that decided nothing.
- **Assets are real, free and credited.** Six CC0 aerial textures and two CC0 skies (Poly Haven), eight
  public-domain or CC0 artworks and photographs (Wikimedia Commons: Blake, Flammarion, Saenredam, Lu Zhi, NASA) and one CC0 print of Vishnu Anantaśayana (Cleveland Museum of Art). Licences were checked through each
  source's API; files are optimised WebP served from the site itself; credits are in `public/assets/credits.json`
  and `public/assets/*/CREDITS.json` and listed on the About page; only assets the site shows are shipped and credited. Photogrammetry models were
  rejected (100 k–17 M polygons each).
- **Every screen.** The type and spacing scale is in rem; above 1680 px wide the root grows with the viewport
  (about 20 px at 2560, 26 px at 3840), so a television shows the same composition, larger, instead of a small column.
- **What is drawn, not recorded, says so.** Sky, sea motion, textures, lighting, relief detail and curves between
  yearly records are labelled as rendering on the page ("How this world is drawn"); nothing between monthly frames is
  invented.

## After v1.0.0: the butterfly effect at region level (2026-12-13)

The Butterfly Effect room (`/bovi`), which told one founder's two lives, was retired; its address now redirects to
the parallel universes, and the rooms after it were renumbered (14 destinations, 0 and I–XIII; five social cards).
The record states the butterfly effect best at the level of a people: region r3 read word-for-word identical inputs
in two worlds and ended with 136 people in one and 40 in the other. Home, the century story's chapter IX, Finding D
and Beyond now show that pair, and no exhibit gives an individual's age, partnership or number of children as a
headline. Individual lives remain in the Hall of Individuals, as records. The mentions of Bovi's room above describe
the editions before this change.
