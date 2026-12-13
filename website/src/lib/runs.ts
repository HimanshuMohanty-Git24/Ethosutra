// Run and region identity. Every label here is a description of the recorded runs (final report §1),
// never a result. Colours identify regions (the land and founders of r1..r6), not curricula or rankings.

export type RunId =
  | 'v3-chronicles-002'
  | 'v3-null-hybrid'
  | 'v3-chronicles-local'
  | 'v3-null-local'
  | 'v3-chronicles-002-contact';

export type Region = 'r1' | 'r2' | 'r3' | 'r4' | 'r5' | 'r6';
export const REGIONS: Region[] = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'];

export type Curriculum = 'stoic' | 'buddhist' | 'control' | 'dharmic' | 'confucian' | 'machiavellian';

export interface RunMeta {
  id: RunId;
  code: '002' | 'HYB' | 'LOC' | 'NUL' | 'BR';
  slug: string;
  title: string;
  short: string;
  subtitle: string;
  curricula: 'six' | 'control';
  cognition: 'hybrid' | 'local';
  preregistered: boolean;
  exploratory: boolean;
  role: string;
  color: string;
  /** SVG stroke-dasharray: worlds are told apart by label and dash as well as colour. */
  dash: string;
  caveat?: string;
}

export const RUNS: RunMeta[] = [
  {
    id: 'v3-chronicles-002',
    code: '002',
    slug: 'experiment',
    title: 'The Experiment',
    short: 'Experiment',
    subtitle: 'Six curricula · hybrid AI cognition',
    curricula: 'six',
    cognition: 'hybrid',
    preregistered: true,
    exploratory: false,
    role: 'The pre-registered experiment (registered 2026-12-09). Each region studied a different curriculum.',
    color: '#c0962f',
    dash: 'none',
  },
  {
    id: 'v3-null-hybrid',
    code: 'HYB',
    slug: 'neutral',
    title: 'The Neutral World',
    short: 'Neutral',
    subtitle: 'Control curriculum everywhere · hybrid AI cognition',
    curricula: 'control',
    cognition: 'hybrid',
    preregistered: true,
    exploratory: false,
    role: 'The AI-driven neutral baseline (registered 2026-12-11, before launch). Every region studied the control curriculum.',
    color: '#4f97d1',
    dash: 'none',
  },
  {
    id: 'v3-chronicles-local',
    code: 'LOC',
    slug: 'local-twin',
    title: 'The Local Twin',
    short: 'Local twin',
    subtitle: 'Six curricula · local rules only',
    curricula: 'six',
    cognition: 'local',
    preregistered: true,
    exploratory: false,
    role: 'The pre-registered local-rules twin. No model requests; the local rules never read belief text.',
    color: '#4fa36a',
    dash: 'none',
    caveat: 'Its year 100 was resumed from a checkpoint before the resume defect was fixed.',
  },
  {
    id: 'v3-null-local',
    code: 'NUL',
    slug: 'local-neutral',
    title: 'The Local Neutral World',
    short: 'Local neutral',
    subtitle: 'Control everywhere · local rules only',
    curricula: 'control',
    cognition: 'local',
    preregistered: true,
    exploratory: false,
    role: 'The pre-registered local chance baseline. Identical to the local twin event for event through year 99, apart from day-0 belief text.',
    color: '#a58bd6',
    dash: '2 3',
  },
  {
    id: 'v3-chronicles-002-contact',
    code: 'BR',
    slug: 'contact',
    title: 'The Contact Branch',
    short: 'Contact branch',
    subtitle: 'Exploratory · neighbours introduced in year 60',
    curricula: 'six',
    cognition: 'hybrid',
    preregistered: false,
    exploratory: true,
    role: "An exploratory branch of the experiment from year 60 (ADR 0013), made at the creator's request. Never a baseline.",
    color: '#d06f4a',
    dash: '7 4',
    caveat:
      'Not pre-registered. It also carries the documented resume defect, so it differs from the experiment from the first day of year 60, before any contact event.',
  },
];

export const RUN_BY_ID: Record<RunId, RunMeta> = Object.fromEntries(RUNS.map((r) => [r.id, r])) as Record<RunId, RunMeta>;
export const RUN_BY_SLUG: Record<string, RunMeta> = Object.fromEntries(RUNS.map((r) => [r.slug, r]));
export const isRunId = (x: string | null | undefined): x is RunId => !!x && x in RUN_BY_ID;

export const REGION_COLOR: Record<Region, string> = {
  r1: '#5b93d6',
  r2: '#d27440',
  r3: '#3aa287',
  r4: '#c2932b',
  r5: '#d9607f',
  r6: '#9a88e6',
};
export const REGION_INDEX: Record<Region, number> = { r1: 0, r2: 1, r3: 2, r4: 3, r5: 4, r6: 5 };

/** The experiment's assignment of curricula to regions (manifest treatments_by_region). */
export const EXPERIMENT_CURRICULUM: Record<Region, Curriculum> = {
  r1: 'stoic',
  r2: 'buddhist',
  r3: 'control',
  r4: 'dharmic',
  r5: 'confucian',
  r6: 'machiavellian',
};
export const REGION_OF_CURRICULUM: Record<Curriculum, Region> = {
  stoic: 'r1',
  buddhist: 'r2',
  control: 'r3',
  dharmic: 'r4',
  confucian: 'r5',
  machiavellian: 'r6',
};

export interface CurriculumMeta {
  id: Curriculum;
  name: string;
  adjective: string;
  sources: string;
  glyph: string;
}

// Sources as recorded in corpora/manifests/corpus.json (public-domain translations).
export const CURRICULA: Record<Curriculum, CurriculumMeta> = {
  stoic: {
    id: 'stoic',
    name: 'Stoic',
    adjective: 'stoic',
    sources: 'Marcus Aurelius, Epictetus and Seneca (George Long, R. M. Gummere and Aubrey Stewart translations)',
    glyph: 'I',
  },
  buddhist: {
    id: 'buddhist',
    name: 'Buddhist',
    adjective: 'buddhist',
    sources: 'The Dhammapada (F. Max Müller) and the Dialogues of the Buddha (T. W. Rhys Davids)',
    glyph: 'II',
  },
  control: {
    id: 'control',
    name: 'Control',
    adjective: 'control',
    sources: 'Descriptive astronomy of the same era: Ball, Flammarion and Forbes',
    glyph: 'III',
  },
  dharmic: {
    id: 'dharmic',
    name: 'Dharmic',
    adjective: 'dharmic',
    sources: 'The Bhagavad Gita (Sir Edwin Arnold’s verse and Annie Besant’s prose translations)',
    glyph: 'IV',
  },
  confucian: {
    id: 'confucian',
    name: 'Confucian',
    adjective: 'confucian',
    sources: 'The Analects, Mencius, the Great Learning and the Doctrine of the Mean (James Legge)',
    glyph: 'V',
  },
  machiavellian: {
    id: 'machiavellian',
    name: 'Machiavellian',
    adjective: 'machiavellian',
    sources: 'The Prince (W. K. Marriott) and the Discourses on Livy (N. H. Thomson)',
    glyph: 'VI',
  },
};
export const CURRICULUM_ORDER: Curriculum[] = ['stoic', 'buddhist', 'control', 'dharmic', 'confucian', 'machiavellian'];

/** Label of a region in a given run: "r3 · control". */
export function regionLabel(run: RunMeta, r: Region): string {
  const c = run.curricula === 'control' ? 'control' : EXPERIMENT_CURRICULUM[r];
  return `${r} · ${c}`;
}
export function curriculumOf(run: RunMeta, r: Region): Curriculum {
  return run.curricula === 'control' ? 'control' : EXPERIMENT_CURRICULUM[r];
}

export const RUN_CODES: Record<string, RunId> = {
  '002': 'v3-chronicles-002',
  HYB: 'v3-null-hybrid',
  LOC: 'v3-chronicles-local',
  NUL: 'v3-null-local',
  BR: 'v3-chronicles-002-contact',
};
