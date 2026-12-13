// The experiment-config builder's model: only fields of ethosutra.v3.config.ExperimentV3Config, with the
// Season One presets transcribed from configs/experiments/*.yaml (shown verbatim beside the builder).

export const TREATMENTS = ['dharmic', 'buddhist', 'stoic', 'confucian', 'machiavellian', 'control'] as const;
export type Treatment = (typeof TREATMENTS)[number];

export interface TierSpec {
  model: string;
  reasoning_effort: string;
}

export interface BuilderConfig {
  run_id: string;
  profile: 'genesis' | 'chronicles' | 'eternity' | 'reference' | 'null' | 'test';
  seed: number;
  treatments: string[];
  founders_per_society: number;
  horizon_years: number;
  engineering_test_data: boolean;
  time_mode: 'adaptive' | 'reference';
  checkpoint_every_years: number;
  frame_every_days: number;
  cognition: {
    mode: 'external' | 'local_only' | 'mock';
    provider: string;
    tiers: Record<'luna' | 'terra' | 'sol' | 'astra', TierSpec>;
    external_budget: number;
    education_passages: number;
    contact_reserve_per_society: number;
    laya_enabled: boolean;
    laya_categories: string[];
    laya_shadow: boolean;
    laya_min_confidence_permille: number;
    laya_temperature_permille: Record<string, number>;
  };
  world: { atlas: { contact_year: number; contact_introduction: 'none' | 'nearest' } };
  notes: string;
}

export const SEASON_ONE_TIERS: BuilderConfig['cognition']['tiers'] = {
  luna: { model: 'gpt-5.6-luna', reasoning_effort: 'low' },
  terra: { model: 'gpt-5.6-terra', reasoning_effort: 'low' },
  sol: { model: 'gpt-5.6-sol', reasoning_effort: 'medium' },
  astra: { model: 'gpt-5.6-sol', reasoning_effort: 'high' },
};

const SIX = ['stoic', 'buddhist', 'control', 'dharmic', 'confucian', 'machiavellian'];
const CONTROL = ['control', 'control', 'control', 'control', 'control', 'control'];

const hybridCognition = (): BuilderConfig['cognition'] => ({
  mode: 'external',
  provider: 'codex',
  tiers: JSON.parse(JSON.stringify(SEASON_ONE_TIERS)),
  external_budget: 600,
  education_passages: 4,
  contact_reserve_per_society: 10,
  laya_enabled: true,
  laya_categories: ['conflict_response'],
  laya_shadow: true,
  laya_min_confidence_permille: 600,
  laya_temperature_permille: { conflict_response: 500, belief_stance: 500 },
});

const localCognition = (laya: boolean): BuilderConfig['cognition'] => ({
  ...hybridCognition(),
  mode: 'local_only',
  laya_enabled: laya,
  laya_categories: laya ? ['conflict_response'] : [],
});

function base(over: Partial<BuilderConfig>): BuilderConfig {
  return {
    run_id: 'my-run',
    profile: 'chronicles',
    seed: 20261213,
    treatments: [...SIX],
    founders_per_society: 20,
    horizon_years: 100,
    engineering_test_data: false,
    time_mode: 'adaptive',
    checkpoint_every_years: 1,
    frame_every_days: 30,
    cognition: localCognition(false),
    world: { atlas: { contact_year: 60, contact_introduction: 'none' } },
    notes: '',
    ...over,
  };
}

export interface Preset {
  id: string;
  label: string;
  file: string | null;
  blurb: string;
  config: BuilderConfig;
}

export const PRESETS: Preset[] = [
  {
    id: 'mine-local',
    label: 'A new local run',
    file: null,
    blurb: 'Your own world under the local rules: no model, no Laya weights needed. A fresh seed gives a new history.',
    config: base({ run_id: 'my-local-run', seed: 7, cognition: localCognition(false), notes: 'Local-rules run (no model requests).' }),
  },
  {
    id: 'chronicles',
    label: 'The Experiment (002)',
    file: 'v3-chronicles.yaml',
    blurb: 'Six curricula, hybrid cognition, 600 requests. Re-using its run_id would collide with the recorded run, so rename it.',
    config: base({ run_id: 'v3-chronicles-002', cognition: hybridCognition(), notes: 'Pre-registered.' }),
  },
  {
    id: 'null-hybrid',
    label: 'The Neutral World (HYB)',
    file: 'v3-null-hybrid.yaml',
    blurb: 'The control curriculum everywhere, the same hybrid cognition.',
    config: base({ run_id: 'v3-null-hybrid', profile: 'null', treatments: [...CONTROL], cognition: hybridCognition(), notes: 'Pre-registered AI-driven neutral baseline.' }),
  },
  {
    id: 'local',
    label: 'The Local Twin (LOC)',
    file: 'v3-chronicles-local.yaml',
    blurb: 'Six curricula, local rules only, Laya in shadow (needs the pinned weights).',
    config: base({ run_id: 'v3-chronicles-local', cognition: localCognition(true), notes: 'Pre-registered companion run. No provider is contacted.' }),
  },
  {
    id: 'null-local',
    label: 'The Local Neutral World (NUL)',
    file: 'v3-null-local.yaml',
    blurb: 'The control curriculum everywhere under the local rules.',
    config: base({ run_id: 'v3-null-local', profile: 'null', treatments: [...CONTROL], cognition: localCognition(true), notes: 'Pre-registered companion run. No provider is contacted.' }),
  },
  {
    id: 'genesis',
    label: 'Genesis, 25 years (engineering)',
    file: 'v3-genesis-local.yaml',
    blurb: 'The readiness check: a different seed, 25 years, local rules, engineering test data.',
    config: base({
      run_id: 'v3-genesis-local',
      profile: 'genesis',
      seed: 20261209,
      treatments: [...TREATMENTS],
      horizon_years: 25,
      engineering_test_data: true,
      checkpoint_every_years: 5,
      cognition: localCognition(false),
      notes: '',
    }),
  },
];

// ------------------------------------------------------------------------------------------ YAML

const PLAIN = /^[A-Za-z_][A-Za-z0-9_.\-/ ]*$/;
const RESERVED = /^(null|true|false|yes|no|on|off|y|n|~)$/i;

function scalar(v: unknown): string {
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (v === null || v === undefined) return 'null';
  const s = String(v);
  if (s === '' || RESERVED.test(s) || !PLAIN.test(s) || /\s$/.test(s) || /^\d/.test(s)) return JSON.stringify(s);
  return s;
}

function flow(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(scalar).join(', ')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.entries(o)
    .map(([k, x]) => `${k}: ${scalar(x)}`)
    .join(', ')}}`;
}

const isScalar = (v: unknown) => v === null || ['string', 'number', 'boolean'].includes(typeof v);

function fold(text: string, indent: string, width = 96): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (cur && (indent + cur + ' ' + w).length > width) {
      lines.push(indent + cur);
      cur = w;
    } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) lines.push(indent + cur);
  return lines;
}

function emit(obj: Record<string, unknown>, depth: number, out: string[]) {
  const pad = '  '.repeat(depth);
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    if (isScalar(v)) {
      if (typeof v === 'string' && v.length > 70) {
        out.push(`${pad}${k}: >`);
        out.push(...fold(v, pad + '  '));
      } else out.push(`${pad}${k}: ${scalar(v)}`);
    } else if (Array.isArray(v)) {
      out.push(`${pad}${k}: ${flow(v)}`);
    } else {
      const o = v as Record<string, unknown>;
      const entries = Object.values(o);
      if (depth >= 1 && entries.length > 0 && entries.length <= 3 && entries.every(isScalar)) out.push(`${pad}${k}: ${flow(o)}`);
      else if (entries.length === 0) out.push(`${pad}${k}: {}`);
      else {
        out.push(`${pad}${k}:`);
        emit(o, depth + 1, out);
      }
    }
  }
}

/** The config object the builder validates, with fields that equal the engine's defaults kept explicit. */
export function toConfigObject(c: BuilderConfig): Record<string, unknown> {
  const cog: Record<string, unknown> = { mode: c.cognition.mode };
  if (c.cognition.mode === 'external') {
    cog.provider = c.cognition.provider;
    cog.tiers = c.cognition.tiers;
    cog.external_budget = c.cognition.external_budget;
    cog.education_passages = c.cognition.education_passages;
    cog.contact_reserve_per_society = c.cognition.contact_reserve_per_society;
  }
  cog.laya_enabled = c.cognition.laya_enabled;
  if (c.cognition.laya_enabled) {
    cog.laya_categories = c.cognition.laya_categories;
    cog.laya_shadow = c.cognition.laya_shadow;
    if (c.cognition.mode === 'external') cog.laya_min_confidence_permille = c.cognition.laya_min_confidence_permille;
    cog.laya_temperature_permille = c.cognition.laya_temperature_permille;
  }
  const atlas: Record<string, unknown> = { contact_year: c.world.atlas.contact_year };
  if (c.world.atlas.contact_introduction !== 'none') atlas.contact_introduction = c.world.atlas.contact_introduction;
  const o: Record<string, unknown> = {
    run_id: c.run_id,
    profile: c.profile,
    seed: c.seed,
    treatments: c.treatments,
    founders_per_society: c.founders_per_society,
    horizon_years: c.horizon_years,
  };
  if (c.engineering_test_data) o.engineering_test_data = true;
  o.time_mode = c.time_mode;
  o.checkpoint_every_years = c.checkpoint_every_years;
  o.frame_every_days = c.frame_every_days;
  o.cognition = cog;
  o.world = { atlas };
  if (c.notes.trim()) o.notes = c.notes.trim();
  return o;
}

export function toYaml(c: BuilderConfig): string {
  const out: string[] = [
    '# Generated by the Ethosutra Reproduction Laboratory (a draft: review it before use).',
    '# Schema: ethosutra.v3.config.ExperimentV3Config. Save under configs/experiments/ and validate locally.',
  ];
  emit(toConfigObject(c), 0, out);
  return out.join('\n') + '\n';
}
