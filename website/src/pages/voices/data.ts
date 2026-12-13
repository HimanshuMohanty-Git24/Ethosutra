// The Voices: every recorded model reply of Season One, with the run records that put them in context.
// Nothing here is invented: replies come verbatim from runs/<run>/conversations.json, counts from run.json.

import { runPath, useDataMany, type ConversationsFile, type Reply, type RunData } from '../../lib/data';
import { RUN_BY_ID, type Region, type RunId } from '../../lib/runs';

/** Worlds whose decisions could reach a language model (and so have replies), in display order. */
export const VOICE_RUNS: RunId[] = ['v3-chronicles-002', 'v3-null-hybrid', 'v3-chronicles-002-contact'];
/** Worlds run on local rules only: no model was ever asked. */
export const SILENT_RUNS: RunId[] = ['v3-chronicles-local', 'v3-null-local'];
export const ALL_RUNS: RunId[] = [...VOICE_RUNS, ...SILENT_RUNS];

/** Service levels of the MANAS router (ADR 0010), shallowest first. */
export const TIERS = ['luna', 'terra', 'sol', 'astra'] as const;
export type Tier = (typeof TIERS)[number];
/** One-hue ordinal ramp (validated: monotone lightness, 4.4:1 at the dim end on #101411). Deeper tiers glow brighter. */
export const TIER_COLOR: Record<Tier, string> = { luna: '#8a7a52', terra: '#c2a468', sol: '#e2cc95', astra: '#fbf7ec' };
/** Minimum router score for each tier, from ADR 0010. */
export const TIER_THRESHOLD: Record<Tier, number> = { luna: 45, terra: 60, sol: 75, astra: 92 };

export const CATEGORY_ORDER = ['education', 'famine', 'coming_of_age', 'decade', 'institution', 'migration', 'leadership', 'contact'] as const;
export const CATEGORY_LABEL: Record<string, string> = {
  education: 'Education',
  famine: 'Famine',
  coming_of_age: 'Coming of age',
  decade: 'Decade review',
  institution: 'Institution',
  new_institution: 'New institution',
  migration: 'Migration',
  leadership: 'Leadership',
  contact: 'Contact',
};
export const CATEGORY_NOTE: Record<string, string> = {
  education: 'A founder reads the curriculum on the first day.',
  famine: 'A household runs short of food.',
  coming_of_age: 'A young person comes of age.',
  decade: 'A person looks back on ten years.',
  institution: 'A shared institution is founded or reformed.',
  migration: 'A household considers leaving.',
  leadership: 'A people chooses or changes a leader.',
  contact: 'Strangers arrive from a neighbouring people.',
};

export const yearOf = (t: number) => t / 360;

export interface VoiceWorld {
  run: RunId;
  replies: Reply[];
  data: RunData;
}

export interface VoicesBundle {
  worlds: Record<RunId, VoiceWorld>;
}

const CONV = VOICE_RUNS.map((r) => runPath(r, 'conversations.json'));
const RUNJ = ALL_RUNS.map((r) => runPath(r, 'run.json'));

/** Loads the three conversation files and the five run records. */
export function useVoices() {
  const conv = useDataMany<ConversationsFile>(CONV);
  const runs = useDataMany<RunData>(RUNJ);
  let bundle: VoicesBundle | undefined;
  if (conv.data && runs.data) {
    const worlds = {} as Record<RunId, VoiceWorld>;
    ALL_RUNS.forEach((run, i) => {
      const ci = VOICE_RUNS.indexOf(run);
      worlds[run] = { run, replies: ci >= 0 ? conv.data![ci]!.replies : [], data: runs.data![i]! };
    });
    bundle = { worlds };
  }
  return { bundle, error: conv.error ?? runs.error, loading: conv.loading || runs.loading };
}

/** Run-level decision totals by layer, summed over regions (run.json cognition.decisions_by_layer_tier). */
export function decisionTotals(d: RunData): { local: number; external: number; byTier: Record<string, number> } {
  let local = 0;
  let external = 0;
  const byTier: Record<string, number> = {};
  for (const reg of Object.values(d.cognition.decisions_by_layer_tier)) {
    for (const [k, v] of Object.entries(reg)) {
      const [layer, tier] = k.split('/');
      if (layer === 'external') {
        external += v;
        if (tier) byTier[tier] = (byTier[tier] ?? 0) + v;
      } else local += v;
    }
  }
  return { local, external, byTier };
}

/** Situations raised by the engine over the century, by category (run.json cognition.situations_by_category). */
export function situationTotals(d: RunData): { total: number; byCategory: Record<string, number> } {
  const byCategory: Record<string, number> = {};
  let total = 0;
  for (const reg of Object.values(d.cognition.situations_by_category)) {
    for (const [k, v] of Object.entries(reg)) {
      byCategory[k] = (byCategory[k] ?? 0) + v;
      total += v;
    }
  }
  return { total, byCategory };
}

/** Replies that belong to this world's own history (the contact branch inherits years 1–59 from the experiment). */
export const ownReplies = (w: VoiceWorld) => w.replies.filter((r) => r.branch_only !== false);

export function countBy<T>(xs: T[], key: (x: T) => string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const x of xs) {
    const k = key(x);
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

/** Replies per simulated year 1..100 (index 0 = year 1). */
export function perYear(replies: Reply[], filter?: (r: Reply) => boolean): number[] {
  const out = new Array<number>(100).fill(0);
  for (const r of replies) if (!filter || filter(r)) out[Math.min(99, Math.max(0, r.year - 1))]! += 1;
  return out;
}

export function personHref(run: RunId, person: string) {
  return `/people/${RUN_BY_ID[run].slug}/${person}`;
}

export const sumRec = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a + b, 0);

export const REGION_NAMES: Region[] = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'];

/** "n of d" as a percentage string. */
export function share(n: number, d: number, digits = 0) {
  if (!d) return '0 %';
  return `${((100 * n) / d).toFixed(digits)} %`;
}
