// The component map of the Architecture page. Every statement is taken from the implementation documents
// (docs/simulation/v3-world.md, docs/simulation/v3-cognition.md) and ADRs 0007, 0009-0013; file names are
// paths in the repository (src/ethosutra/v3/ unless a folder is given).

export type Band = 'world' | 'mind' | 'record';

export interface ArchNode {
  id: string;
  band: Band;
  kicker: string;
  title: string;
  /** A shorter title for the map, when the full one does not fit a node. */
  label?: string;
  /** The spec's name for the component, when it differs from the title. */
  aka?: string;
  x: number;
  y: number;
  w?: number;
  h?: number;
  summary: string;
  facts: string[];
  files: string[];
  /** Repository paths of documents; ADRs and reports open in the research archive. */
  docs: string[];
}

export interface ArchEdge {
  id: string;
  from: string;
  to: string;
  d: string;
  label: string;
  lx: number;
  ly: number;
  kind?: 'flow' | 'record';
}

const W = 170;
const H = 72;

export const NODE_W = W;
export const NODE_H = H;

export const BANDS: { id: Band; label: string; y: number; h: number }[] = [
  { id: 'world', label: 'The world', y: 40, h: 196 },
  { id: 'mind', label: 'Minds', y: 262, h: 228 },
  { id: 'record', label: 'The record', y: 512, h: 150 },
];

export const ADR = {
  engine: 'docs/decisions/0009-v3-living-world-engine.md',
  manas: 'docs/decisions/0010-v3-manas-cognitive-router.md',
  laya: 'docs/decisions/0011-v3-laya-local-decisions.md',
  drishti: 'docs/decisions/0012-v3-drishti-observatory.md',
  branch: 'docs/decisions/0013-v3-exploratory-contact-branch.md',
  gateway: 'docs/decisions/0007-cli-intelligence-gateway.md',
  events: 'docs/decisions/0001-event-sourced-integer-engine.md',
  rng: 'docs/decisions/0002-stateless-counter-rng.md',
  corpus: 'docs/decisions/0003-corpus-sources-and-sampling.md',
  report: 'research/season-one/final-report.md',
  laya_eval: 'research/reports/laya-evaluation.md',
  protocol: 'research/protocols/v3-chronicles.md',
  corpusDoc: 'docs/corpus.md',
} as const;

const WORLD_DOC = 'docs/simulation/v3-world.md';
const MIND_DOC = 'docs/simulation/v3-cognition.md';

export const NODES: ArchNode[] = [
  // ------------------------------------------------------------------ world
  {
    id: 'chronos',
    band: 'world',
    kicker: 'CHRONOS',
    title: 'Adaptive time',
    aka: 'Adaptive simulation time',
    x: 80,
    y: 64,
    summary:
      'Time is a whole number of days. Stocks and bodies change along exact piecewise-linear lines, so the engine computes in closed form the day a threshold is crossed and jumps from one event to the next instead of stepping through empty days.',
    facts: [
      'A 360-day year of twelve 30-day months and 6-day weeks; day 0 is year 1, spring, day 1. Ageing runs on the same clock, so faster wall-clock running never changes how fast people age.',
      'LazyTable cells store a value and a rate; crossings (a store running out, a body reserve falling) are scheduled analytically.',
      'Two schedulers: adaptive (event to event) and reference (every day). A test requires identical state hashes every month and an identical list of events.',
      'Season One: 100 years end at day 36,000.',
    ],
    files: ['calendar.py', 'lazy.py', 'engine.py (World._sched)'],
    docs: [WORLD_DOC + ' §1', ADR.engine],
  },
  {
    id: 'prakriti',
    band: 'world',
    kicker: 'PRAKRITI',
    title: 'Procedural atlas',
    aka: 'Procedural world',
    x: 264,
    y: 64,
    summary:
      'Six founding regions, each an identical copy of one procedurally generated 32 × 32 template with the same founding site, so every society starts on exactly matched land.',
    facts: [
      'Mountains on the outer edge, an inner sea, one pass to the east and west; six mountain links join the regions in a ring: 6,504 tiles in all.',
      'Before the contact year no path leaves a region. In Season One the passes opened in year 60, but no two peoples met in the pre-registered runs.',
      'Terrain classes, movement costs and resources (forage, game, fish, wood, stone, clay, soil) are generated from the seed.',
    ],
    files: ['atlas.py'],
    docs: [WORLD_DOC + ' §2'],
  },
  {
    id: 'jiva',
    band: 'world',
    kicker: 'JIVA',
    title: 'Biology & families',
    aka: 'Biological and demographic processes',
    x: 448,
    y: 64,
    summary:
      'Bodies, births and deaths. Mortality, fertility, nutrition, disease and labour capacity are integrated hazards on the same exact clock; kinship, fostering and inheritance follow from the records.',
    facts: [
      'Each society is founded by 20 people (founders_per_society).',
      'A body reserve absorbs hunger; when food runs out the hazard of death rises.',
      'Epidemics and environmental shocks come from external random streams: the same years and seasons in every region.',
    ],
    files: ['demography.py', 'engine.py'],
    docs: [WORLD_DOC + ' §3'],
  },
  {
    id: 'economy',
    band: 'world',
    kicker: 'SAMAAJ',
    title: 'Economy',
    aka: 'Economy and institutions',
    x: 632,
    y: 64,
    summary:
      'Households store, produce, share and build. Goods are integers in milli-units (1,000 = one adult-day ration) and a conservation ledger accounts for every unit.',
    facts: [
      'Foraging, hunting, fishing, farming, herding, crafts, tools, storage and spoilage, construction of structures.',
      'Sharing, loans and exchange inside a settlement; trade between settlements.',
      'The conservation gate checks the ledger in every run.',
    ],
    files: ['economy.py'],
    docs: [WORLD_DOC + ' §4'],
  },
  {
    id: 'society',
    band: 'world',
    kicker: 'SAMAAJ',
    title: 'Society & institutions',
    label: 'Society',
    aka: 'Economy and institutions',
    x: 816,
    y: 64,
    summary:
      'Unions, households splitting, migration, exploration and contact, institutions, conflict and trade between settlements: rule-based social processes that read people’s policies.',
    facts: [
      'An institution has a charter: a creed, provisions (relief, school, market, projects, disputes) and labour days.',
      'Raids happen only under conditions of the rules; the hybrid worlds recorded none.',
      'Rules never read which tradition a belief comes from.',
    ],
    files: ['society.py'],
    docs: [WORLD_DOC + ' §5'],
  },
  {
    id: 'smriti',
    band: 'world',
    kicker: 'SMRITI · MAYA',
    title: 'Knowledge & memory',
    aka: 'Memory and knowledge',
    x: 1000,
    y: 64,
    summary:
      'Technologies, skills, beliefs, memories and relationships, and the line between the objective world and what each household knows of it.',
    facts: [
      'A technology graph with research, teaching and copying from neighbours.',
      'Beliefs spread by parents, teachers, conversation, institutions, texts and ritual; adoption never depends on the tradition of the statement.',
      'Households plan from their own tile estimates; yields come from the objective stocks.',
    ],
    files: ['knowledge.py', 'society.transmission_month'],
    docs: [WORLD_DOC + ' §6'],
  },
  {
    id: 'engine',
    band: 'world',
    kicker: 'ENGINE',
    title: 'Deterministic engine: one integer world state, an event heap, keyed random streams',
    aka: 'Deterministic physical engine',
    x: 80,
    y: 158,
    w: 1090,
    h: 48,
    summary:
      'All authoritative state is integers; floats are rejected in canonical state. Every random draw comes from a fresh stream keyed by the seed, the process, region-local ids and the day, so one region’s history never changes another region’s random numbers, and no generator state has to be saved.',
    facts: [
      'One WorldParams object for every region; its hash is written into the run manifest.',
      'The engine reads the treatments only for their number; the only treatment-dependent input is the pool of curriculum passages each founder studies.',
      'People, households, settlements and institutions are visited in sorted id order wherever order can matter.',
    ],
    files: ['engine.py', 'state.py', 'config.py', 'src/ethosutra/core/rng.py', 'src/ethosutra/core/canonical.py'],
    docs: [WORLD_DOC + ' §7', ADR.engine, ADR.rng, ADR.events],
  },
  // ------------------------------------------------------------------ minds
  {
    id: 'education',
    band: 'mind',
    kicker: 'HERITAGE',
    title: 'Philosophical education',
    label: 'Education',
    x: 80,
    y: 300,
    summary:
      'On day 0 every founder studies passages from their region’s curriculum. The treatment selects the passage pool and nothing else; passages are identified by opaque ids.',
    facts: [
      'Six curricula of public-domain texts: dharmic, buddhist, stoic, confucian, machiavellian and a control curriculum.',
      'Season One: 4 passages per founder, 20 founders per society, 480 passages studied in all.',
      'In hybrid worlds education is a situation answered by the model at luna; in local worlds the first line of each passage becomes a belief.',
    ],
    files: ['runner.heritage_for', 'src/ethosutra/philosophy/corpus.py', 'corpora/manifests/corpus.json', 'manas.education_situations'],
    docs: [ADR.corpusDoc, ADR.corpus],
  },
  {
    id: 'person',
    band: 'mind',
    kicker: 'PERSON',
    title: 'Individual state',
    aka: 'Individual cognitive state',
    x: 264,
    y: 300,
    summary:
      'Each person carries five temperament traits, at most 12 beliefs with confidences, at most 40 memories and at most 40 relationships. Prompts are built from these records alone.',
    facts: [
      'A belief is a statement of at most 300 characters with its origin, author, sources and an optional parent belief it revises.',
      'Memories are written by events (births, deaths, unions, discoveries, migration, deliberation) and feed only the person’s later prompts.',
      'Beliefs not reinforced fade and are dropped below a confidence threshold.',
    ],
    files: ['state.py', 'knowledge.py', 'manas.temperament'],
    docs: [WORLD_DOC + ' §6.3–6.5', MIND_DOC + ' §6'],
  },
  {
    id: 'manas',
    band: 'mind',
    kicker: 'MANAS',
    title: 'Cognitive router',
    aka: 'Cognitive routing',
    x: 448,
    y: 300,
    summary:
      'The engine raises situations (education, famine, coming of age, institutions, leadership, conflict, contact, decades). MANAS scores each one, then sends it to a language model or resolves it locally, under fixed per-society envelopes.',
    facts: [
      'score = base(category) + ⌊(stakes − 50) / 4⌋ + ⌊(novelty − 50) / 5⌋, clipped to 0–100.',
      'Thresholds: luna 45, terra 60, sol 75, astra 92; a tier whose regional share is used falls to the next lower tier, then to local.',
      'Envelopes per society: 100 requests = 20 education + 10 contact + 70 life, life released decade by decade, at most one life call per month.',
      'Routing reads only world state, so a resumed run routes exactly as the original did.',
    ],
    files: ['manas.py (Router, score, Budget)'],
    docs: [MIND_DOC + ' §3–5', ADR.manas],
  },
  {
    id: 'local',
    band: 'mind',
    kicker: 'LOCAL',
    title: 'Local rules',
    aka: 'Local deterministic decision systems',
    x: 632,
    y: 300,
    summary:
      'Ordinary behaviour. The household planner turns the blended household policy into a week of work; social rules decide sharing, unions, migration, institutions and conflict; local_resolve answers every situation not sent out.',
    facts: [
      'Runs every week for every household, in every world.',
      'Season One’s local rules never read belief text: the local twin and the local neutral world were identical event for event through year 99.',
    ],
    files: ['economy.plan_household', 'society.py', 'manas.local_resolve'],
    docs: [MIND_DOC + ' §2', WORLD_DOC + ' §4.3'],
  },
  {
    id: 'laya',
    band: 'mind',
    kicker: 'LAYA',
    title: 'Local decision model',
    aka: 'Laya local decision provider',
    x: 816,
    y: 300,
    summary:
      'A pinned open model (convaiinnovations/laya, Apache-2.0) that answers typed multiple-choice questions inside two social rules. The router never sends it a situation.',
    facts: [
      'Acting category: dispute response, at confidence ≥ 0.6, at most twice per region per month. It made no authoritative decision in any Season One run.',
      'Shadow category: belief stance (accept, qualify, reject), at most once per region per month, never applied.',
      'Weights verified by size (842,609,210 bytes) and SHA-256 before every load; a Laya-enabled run refuses to start without them.',
    ],
    files: ['laya.py (LayaDecider)', 'manas.LayaGate', 'laya_eval.py'],
    docs: [MIND_DOC + ' §9', ADR.laya, ADR.laya_eval],
  },
  {
    id: 'gateway',
    band: 'mind',
    kicker: 'GATEWAY',
    title: 'External LLM gateway',
    label: 'LLM gateway',
    x: 448,
    y: 400,
    summary:
      'Situations routed outside are answered through a language model client the operator is already signed in to, in tool-free isolated contexts, paced and counted. A reply is a reflection, beliefs and optionally a new policy or an institution charter, re-validated before use.',
    facts: [
      'Season One used a language model through the Codex CLI (codex exec), the provider recorded as eligible and validated.',
      'Pacing 24 s, concurrency 2; the run pauses before the client’s limits and never retries around them.',
      'Pause kinds: quota exhausted, sign-in required, provider unavailable, prohibited, budget guard, cancelled. A supervisor resumes when the window resets.',
    ],
    files: ['runner.CodexCaller', 'src/ethosutra/gateway/codex.py', 'src/ethosutra/gateway/opencode.py', 'src/ethosutra/gateway/eligibility.py'],
    docs: [MIND_DOC + ' §7, §11', ADR.gateway],
  },
  {
    id: 'policy',
    band: 'mind',
    kicker: 'POLICY',
    title: 'Personal policies',
    aka: 'Declarative personal policies',
    x: 632,
    y: 400,
    summary:
      'Models never choose basic actions. They write durable, bounded personal policies: priorities from 0 to 10 for security, family, community, knowledge, craft, exploration and status, and reasons to reconsider. The engine carries them out day by day.',
    facts: [
      'The schema forbids unknown fields; invalid output is rejected and the local layer answers instead.',
      'Policies also come from trait defaults and, at coming of age, from imitating a role model with small seeded variation.',
      'A household acts on the blend of its adult members’ policies.',
    ],
    files: ['policy.py (PersonalPolicy, validate_policy, blend)', 'economy.household_policy'],
    docs: [MIND_DOC + ' §8'],
  },
  // ------------------------------------------------------------------ record
  {
    id: 'archive',
    band: 'record',
    kicker: 'ARCHIVE',
    title: 'Historical event storage',
    label: 'Event storage',
    x: 80,
    y: 540,
    summary:
      'One SQLite archive per run: a hash-chained event log, decision records keyed by situation id with prompt hashes, checkpoints, yearly state hashes and monthly frames.',
    facts: [
      'Tables: meta, events, decisions, checkpoints, hashes, frames.',
      'Frames are derived snapshots for display, never history.',
      'Season One: 1,558,045 events across five archives.',
    ],
    files: ['archive.py', 'artifacts/runs/v3/<run_id>/archive.sqlite'],
    docs: [ADR.engine, ADR.events],
  },
  {
    id: 'checkpoints',
    band: 'record',
    kicker: 'CHECKPOINT',
    title: 'Checkpoints & exact resume',
    label: 'Checkpoints',
    aka: 'Checkpoints',
    x: 264,
    y: 540,
    summary:
      'A checkpoint holds the complete canonical world state, its hash, the per-region hashes and the head of the event chain. A resume refuses to continue unless the loaded state reproduces its stored hash, then rebuilds the schedule from state alone.',
    facts: [
      'Season One wrote a checkpoint every simulated year and at every operator pause.',
      'A provider pause writes no checkpoint: the next session re-executes from the last one, replaying recorded decisions.',
      'A resume defect (policy variation drawn in storage order) touched -local’s year 100 and the contact branch; fixed in commit 9639250.',
    ],
    files: ['runner.ChroniclesRunner', 'engine.World.rebuild_schedule'],
    docs: [WORLD_DOC + ' §1.7–1.8', ADR.report],
  },
  {
    id: 'replay',
    band: 'record',
    kicker: 'REPLAY',
    title: 'Deterministic replay',
    label: 'Replay',
    x: 448,
    y: 540,
    summary:
      'Every model reply is stored with the hash of the prompt that produced it. A replay re-runs the world from genesis, serves each recorded reply when the rebuilt prompt hash matches, and refuses any unrecorded request.',
    facts: [
      'chronicles verify RUN --years N compares the yearly state hashes with the original run.',
      'Before the neutral world launched, -002 was replayed 100 of 100 years; the neutral world 10 of 10.',
      'Replays never contact a provider.',
    ],
    files: ['analysis.replay_check', 'Router._call', 'src/ethosutra/cli/v3.py'],
    docs: [MIND_DOC + ' §10'],
  },
  {
    id: 'evaluation',
    band: 'record',
    kicker: 'GATES',
    title: 'Integrity gates',
    x: 632,
    y: 540,
    summary:
      'chronicles evaluate recomputes the gates and outcomes from the archive: event chain, checkpoints, conservation, impossible states, isolation before contact, lineage and technology, cognitive envelopes and Laya confinement.',
    facts: ['All gates passed in all five Season One runs.', 'Results are written to RUN/evaluation by default (--out to change).'],
    files: ['analysis.py (evaluate_run, budget_checks)'],
    docs: [ADR.protocol, ADR.report],
  },
  {
    id: 'drishti',
    band: 'record',
    kicker: 'DRISHTI',
    title: 'Live observatory',
    x: 816,
    y: 540,
    summary:
      'A loopback-only HTTP and Server-Sent Events service with a web dashboard. It opens the archive read-only, makes no inference and contacts no provider. Every response says whether it is recorded, an interval or a derived frame.',
    facts: [
      'State views come from the latest checkpoint at or before the requested day, and say so.',
      'Replay mode refuses every control.',
    ],
    files: ['src/ethosutra/live/server.py', 'src/ethosutra/live/v3api.py', 'web/src/V3App.tsx'],
    docs: [ADR.drishti],
  },
  {
    id: 'website',
    band: 'record',
    kicker: 'THIS SITE',
    title: 'Public research archive',
    label: 'This website',
    x: 1000,
    y: 540,
    summary:
      'A pipeline reads the five archives read-only and exports the JSON behind this website; a second script checks it against the evidence pack. The site is static and runs nothing.',
    facts: ['1,132 consistency checks, all passing when the data was exported.', 'Every file is listed with its SHA-256 in the manifest.'],
    files: ['website/pipeline/export_site_data.py', 'website/pipeline/check_site_data.py'],
    docs: [],
  },
];

export const NODE_BY_ID: Record<string, ArchNode> = Object.fromEntries(NODES.map((n) => [n.id, n]));

const cx = (id: string) => {
  const n = NODE_BY_ID[id]!;
  return n.x + (n.w ?? W) / 2;
};

export const EDGES: ArchEdge[] = [
  { id: 'e-sit', from: 'engine', to: 'manas', d: `M${cx('manas')},206 V300`, label: 'situations', lx: cx('manas') + 8, ly: 256 },
  { id: 'e-act', from: 'local', to: 'engine', d: `M${cx('local')},300 V206`, label: 'work, unions, moves', lx: cx('local') + 8, ly: 256 },
  { id: 'e-ext', from: 'manas', to: 'gateway', d: `M${cx('manas')},372 V400`, label: 'external', lx: cx('manas') + 8, ly: 390 },
  { id: 'e-loc', from: 'manas', to: 'local', d: 'M618,336 H632', label: '', lx: 0, ly: 0 },
  { id: 'e-pol', from: 'gateway', to: 'policy', d: 'M618,436 H632', label: '', lx: 0, ly: 0 },
  { id: 'e-pol2', from: 'policy', to: 'local', d: `M${cx('policy') + 30},400 V372`, label: 'policies', lx: cx('policy') + 38, ly: 390 },
  { id: 'e-bel', from: 'gateway', to: 'person', d: 'M448,420 C400,420 380,400 380,372', label: 'beliefs, reflections', lx: 244, ly: 392 },
  { id: 'e-edu', from: 'education', to: 'person', d: 'M250,336 H264', label: '', lx: 0, ly: 0 },
  { id: 'e-edu2', from: 'education', to: 'manas', d: 'M165,300 C165,262 470,262 490,300', label: 'day-0 education', lx: 290, ly: 292 },
  { id: 'e-prompt', from: 'person', to: 'manas', d: 'M434,336 H448', label: '', lx: 0, ly: 0 },
  { id: 'e-laya', from: 'local', to: 'laya', d: 'M802,336 H816', label: '', lx: 0, ly: 0 },
  { id: 'e-arch', from: 'engine', to: 'archive', d: 'M80,182 H58 V576 H80', label: 'every event', lx: 64, ly: 253, kind: 'record' },
  { id: 'e-dec', from: 'gateway', to: 'archive', d: 'M470,472 C470,505 200,500 190,540', label: 'replies + prompt hashes', lx: 228, ly: 500, kind: 'record' },
  ...['checkpoints', 'replay', 'evaluation', 'drishti', 'website'].map((id) => ({
    id: `e-bus-${id}`,
    from: 'archive',
    to: id,
    d: `M${cx('archive')},612 V636 H${cx(id)} V612`,
    label: '',
    lx: 0,
    ly: 0,
    kind: 'record' as const,
  })),
];
