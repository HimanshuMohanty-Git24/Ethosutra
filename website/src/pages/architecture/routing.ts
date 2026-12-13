// The MANAS router as documented (ADR 0010, docs/simulation/v3-cognition.md) and the counters each run recorded.
// Category bases, fixed stakes/novelty features and tier thresholds are the values of src/ethosutra/v3/manas.py;
// recorded replies carry their own score and features, and the page checks the formula against them.
import type { Reply, RunData } from '../../lib/data';
import { REGIONS } from '../../lib/runs';

export const CATEGORIES = [
  { id: 'famine', label: 'Famine', base: 52, stakes: 70, novelty: 30, pool: 'life', trigger: 'The household’s food store runs out; asked of a person aged 16 or more whose policy lists famine as a reason to reconsider.' },
  { id: 'education', label: 'Education', base: 55, stakes: 60, novelty: 70, pool: 'education', trigger: 'Day 0, one per founder, in founder order: the founder studies their curriculum passages.' },
  { id: 'coming_of_age', label: 'Coming of age', base: 50, stakes: 45, novelty: 40, pool: 'life', trigger: 'The monthly step in which a person turns 16.' },
  { id: 'decade', label: 'Decade', base: 48, stakes: 50, novelty: 40, pool: 'life', trigger: 'The first day of years 11, 21, 31 …, for adults whose policy lists decade.' },
  { id: 'migration', label: 'Migration', base: 50, stakes: 50, novelty: 50, pool: 'life', trigger: 'The household has moved.' },
  { id: 'new_institution', label: 'New institution', base: 52, stakes: 40, novelty: 50, pool: 'life', trigger: 'An institution is founded in the settlement.' },
  { id: 'institution', label: 'Institution', base: 64, stakes: 60, novelty: 60, pool: 'life', trigger: 'An adult in no institution, with a strong wish to build one, considers proposing a charter.' },
  { id: 'leadership', label: 'Leadership', base: 62, stakes: 60, novelty: 50, pool: 'life', trigger: 'The person becomes leader of an institution.' },
  { id: 'conflict', label: 'Conflict', base: 66, stakes: 80, novelty: 60, pool: 'life', trigger: 'The settlement was raided; asked of the first adult resident whose policy lists conflict.' },
  { id: 'contact', label: 'Contact', base: 80, stakes: 75, novelty: 95, pool: 'contact', trigger: 'The settlement meets a settlement of another region; asked of its leader, always.' },
] as const;
export type CategoryId = (typeof CATEGORIES)[number]['id'];
export const CATEGORY_BY_ID = Object.fromEntries(CATEGORIES.map((c) => [c.id, c])) as Record<CategoryId, (typeof CATEGORIES)[number]>;
export const categoryLabel = (id: string) => (CATEGORY_BY_ID as Record<string, { label: string } | undefined>)[id]?.label ?? id.replace(/_/g, ' ');

export const TIER_MIN = [
  { tier: 'astra', min: 92 },
  { tier: 'sol', min: 75 },
  { tier: 'terra', min: 60 },
  { tier: 'luna', min: 45 },
] as const;

export type Tier = 'luna' | 'terra' | 'sol' | 'astra';
export const TIERS: Tier[] = ['luna', 'terra', 'sol', 'astra'];
/** Service levels as the final report tabulates them (§1): model, reasoning effort, threshold, cap per society. */
export const TIER_INFO: Record<Tier, { model: string; effort: string; min: number; cap: string; does: string }> = {
  luna: { model: 'gpt-5.6-luna', effort: 'low', min: 45, cap: 'envelope only', does: 'Education, coming of age, famine, migration, new institutions, decades.' },
  terra: { model: 'gpt-5.6-terra', effort: 'low', min: 60, cap: '10 per society', does: 'Institutions and leadership.' },
  sol: { model: 'gpt-5.6-sol', effort: 'medium', min: 75, cap: '5 per society', does: 'Conflict, and contact once astra is used.' },
  astra: { model: 'gpt-5.6-sol', effort: 'high', min: 92, cap: '1 per society', does: 'Meeting another people. The Sol model at high reasoning effort.' },
};
export const TIER_COLOR: Record<Tier, string> = { luna: '#9cc3e0', terra: '#9ccf98', sol: '#e7c36b', astra: '#e59a80' };

/** The router's score: category base + ⌊(stakes − 50) / 4⌋ + ⌊(novelty − 50) / 5⌋, clipped to 0..100. */
export function routerScore(base: number, stakes: number, novelty: number) {
  const ds = Math.floor((stakes - 50) / 4);
  const dn = Math.floor((novelty - 50) / 5);
  return { ds, dn, score: Math.max(0, Math.min(100, base + ds + dn)) };
}

export const extTier = (d: RunData, tier: string) => REGIONS.reduce((a, r) => a + (d.cognition.decisions_by_layer_tier[r]?.[`external/${tier}`] ?? 0), 0);
export const localCount = (d: RunData) => REGIONS.reduce((a, r) => a + (d.cognition.decisions_by_layer_tier[r]?.['local/None'] ?? 0), 0);
export const situationTotal = (d: RunData) => Object.values(d.annual.situations_by_category).reduce((a, xs) => a + xs.reduce((s, v) => s + v, 0), 0);
export const shadowCount = (d: RunData) => d.cognition.laya.belief_stance?.shadow ?? 0;
export const shadowAbstained = (d: RunData) => d.cognition.laya.belief_stance?.shadow_abstained ?? 0;

/** Situations raised in each year (index 0 = year 1), all categories. */
export function situationsByYear(d: RunData): number[] {
  const n = d.annual.years.length;
  const out = new Array<number>(n).fill(0);
  for (const xs of Object.values(d.annual.situations_by_category)) xs.forEach((v, i) => (out[i] = (out[i] ?? 0) + v));
  return out;
}
/** Model requests in each year (index 0 = year 1), all regions. */
export function requestsByYear(d: RunData): number[] {
  const n = d.annual.years.length;
  const out = new Array<number>(n).fill(0);
  for (const xs of Object.values(d.annual.external_requests)) xs.forEach((v, i) => (out[i] = (out[i] ?? 0) + v));
  return out;
}
/** Model replies per year and tier, from the verbatim replies (year 1 … 100). */
export function tiersByYear(replies: Reply[], years = 100): Record<Tier, number[]> {
  const out = Object.fromEntries(TIERS.map((t) => [t, new Array<number>(years).fill(0)])) as Record<Tier, number[]>;
  for (const r of replies) {
    const t = r.tier as Tier;
    if (out[t] && r.year >= 1 && r.year <= years) out[t][r.year - 1]! += 1;
  }
  return out;
}
