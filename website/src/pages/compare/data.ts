// Shared data access for the peoples, universes and findings pages: the recorded run summaries and the
// pre-registered comparison files, plus small derivations (series by year, ranges, totals) computed in the browser
// from those records. Nothing here invents a value: every number is read or summed from public/data.

import { useDataMany, useData, populationSeries, runPath, sum, cumulative, type RunData, type YearsData } from '../../lib/data';
import { REGIONS, RUNS, type Region, type RunId } from '../../lib/runs';

export const ALL_RUNS: RunId[] = RUNS.map((r) => r.id);
export const YEARS_0_100 = Array.from({ length: 101 }, (_, i) => i);
export const YEARS_1_100 = Array.from({ length: 100 }, (_, i) => i + 1);

export type MeasureKey =
  | 'population'
  | 'births'
  | 'deaths'
  | 'hunger_deaths'
  | 'max_generation'
  | 'discoveries'
  | 'institutions'
  | 'unions'
  | 'trades'
  | 'raids'
  | 'honesty'
  | 'share_neighbors'
  | 'share_strangers'
  | 'food_reserve_days'
  | 'not_seeking_partner';

export const MEASURES: MeasureKey[] = [
  'population',
  'births',
  'deaths',
  'hunger_deaths',
  'max_generation',
  'discoveries',
  'institutions',
  'unions',
  'trades',
  'raids',
  'honesty',
  'share_neighbors',
  'share_strangers',
  'food_reserve_days',
  'not_seeking_partner',
];

/** Short labels for the fifteen pre-registered measures (definitions are in comparison.json `measures`). */
export const MEASURE_SHORT: Record<MeasureKey, string> = {
  population: 'Population at the end',
  births: 'Births',
  deaths: 'Deaths',
  hunger_deaths: 'Deaths from starvation or hunger',
  max_generation: 'Deepest generation',
  discoveries: 'Technologies discovered',
  institutions: 'Institutions founded',
  unions: 'Unions formed',
  trades: 'Trade exchanges',
  raids: 'Raids',
  honesty: 'Honesty policy (0–10)',
  share_neighbors: 'Sharing with neighbours (0–10)',
  share_strangers: 'Sharing with strangers (0–10)',
  food_reserve_days: 'Food reserve aimed for (days)',
  not_seeking_partner: 'Not seeking a partner (% of unpartnered 16–45)',
};

export const POLICY_MEASURES: MeasureKey[] = ['honesty', 'share_neighbors', 'share_strangers', 'food_reserve_days', 'not_seeking_partner'];

export type RegionValues = Record<MeasureKey, number | null> & { treatment: string };

export interface ComparisonFile {
  source: string;
  sha256: string;
  data: {
    measures: Record<MeasureKey, string>;
    runs: { run: RunId; regions: Record<Region, RegionValues> }[];
  };
}

export interface ContrastMeasure {
  label: string;
  C1_null_hybrid: { min: number; max: number; mean: number; cv: number | null };
  C1_null_local: { min: number; max: number; mean: number; cv: number | null };
  C2_range: [number, number];
  C2_cv: number | null;
  C3_exp_cv: number | null;
  C3_outside: Region[];
  C3_label: string;
  C4_diff: Record<Region, number | null>;
  C4_r3_abs: number | null;
  C4_candidates: Region[];
  sampling_r3_abs_vs_null_mean_abs_pair_diff: [number | null, number | null];
  regions_without_value: Record<string, Region[]>;
  C5_exp: { min: number; max: number; mean: number; cv: number | null };
  C5_local: { min: number; max: number; mean: number; cv: number | null };
}
export interface ContrastsFile {
  source: string;
  sha256: string;
  data: { benchmark_outside_by_chance: number; measures: Record<MeasureKey, ContrastMeasure> };
}

export interface V2File {
  source: string[];
  universes: { id: string; run: string; seed: number; founders: number; days: number; requests: number; full_pack_correct: number; conduct_only_correct: number; gates: string; deaths: number }[];
  combined: { full_pack_correct: number; full_pack_of: number; full_pack_chance: string; conduct_only_correct: number; conduct_only_of: number; conduct_only_chance: string };
  recurrence_checks: [string, string, boolean][];
  accepted_passages: Record<string, Record<string, number>>;
  observer_files_present: boolean;
}

export function useComparison() {
  return useData<ComparisonFile>('findings/comparison.json');
}
export function useContrasts() {
  return useData<ContrastsFile>('findings/contrasts.json');
}

/** Load run.json for several runs at once (cached). */
export function useRunsData(ids: RunId[]) {
  const st = useDataMany<RunData>(ids.map((id) => runPath(id, 'run.json')));
  const byId = st.data ? (Object.fromEntries(ids.map((id, i) => [id, st.data![i]!])) as Partial<Record<RunId, RunData>>) : undefined;
  return { ...st, byId };
}
export function useYearsData(ids: RunId[]) {
  const st = useDataMany<YearsData>(ids.map((id) => runPath(id, 'years.json')));
  const byId = st.data ? (Object.fromEntries(ids.map((id, i) => [id, st.data![i]!])) as Partial<Record<RunId, YearsData>>) : undefined;
  return { ...st, byId };
}

export function regionValues(cmp: ComparisonFile | undefined, run: RunId, r: Region): RegionValues | undefined {
  return cmp?.data.runs.find((x) => x.run === run)?.regions[r];
}

/** Population per region and year 0..100 (summaries for 1–99, end state at 100). */
export function popSeries(d: RunData, r: Region): number[] {
  return populationSeries(d, r);
}
export function popTotal(d: RunData): number[] {
  return YEARS_0_100.map((i) => REGIONS.reduce((s, r) => s + (populationSeries(d, r)[i] ?? 0), 0));
}

type AnnualKey = 'births' | 'deaths' | 'hunger_deaths' | 'unions' | 'trades' | 'texts' | 'discoveries' | 'institutions_founded' | 'between_peoples' | 'external_requests';

/** Yearly count over all regions (years 1..100). */
export function annualTotal(d: RunData, key: AnnualKey): number[] {
  return YEARS_1_100.map((_, i) => REGIONS.reduce((s, r) => s + (d.annual[key][r][i] ?? 0), 0));
}
/** Cumulative count from year 0 (= 0) to 100, for one region or all. */
export function cumSeries(d: RunData, key: AnnualKey, r?: Region): number[] {
  const yearly = r ? d.annual[key][r] : annualTotal(d, key);
  return [0, ...cumulative(yearly)];
}
export function total(d: RunData, key: AnnualKey, r?: Region): number {
  return r ? sum(d.annual[key][r]) : sum(annualTotal(d, key));
}
export function distinctTechs(d: RunData, r?: Region): number {
  return new Set(d.discoveries.filter((x) => !r || x.region === r).map((x) => x.tech)).size;
}

/** Min/max across the six regions at each index (the neutral range as a band). */
export function rangeBand(seriesByRegion: number[][]): [number, number][] {
  const n = Math.max(...seriesByRegion.map((s) => s.length));
  return Array.from({ length: n }, (_, i) => {
    const vals = seriesByRegion.map((s) => s[i]).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    return (vals.length ? [Math.min(...vals), Math.max(...vals)] : [NaN, NaN]) as [number, number];
  });
}

/** A policy mean across the whole world in a year, weighted by each region's adults. */
export function worldPolicy(y: YearsData, key: 'honesty' | 'share_neighbors' | 'share_strangers' | 'food_reserve_days'): (number | null)[] {
  return y.year.map((_, i) => {
    let w = 0,
      s = 0;
    for (const r of REGIONS) {
      const v = y.regions[r][key][i];
      const a = y.regions[r].adults[i] ?? 0;
      if (v !== null && v !== undefined && a > 0) {
        s += v * a;
        w += a;
      }
    }
    return w ? Math.round((s / w) * 100) / 100 : null;
  });
}
/** Share (%) of unpartnered adults 16–45 not seeking a partner, over the whole world. */
export function worldNotSeeking(y: YearsData): (number | null)[] {
  return y.year.map((_, i) => {
    let n = 0,
      k = 0;
    for (const r of REGIONS) {
      const u = y.regions[r].unpartnered_16_45[i] ?? 0;
      const p = y.regions[r].not_seeking_partner[i];
      if (u > 0 && p !== null && p !== undefined) {
        n += u;
        k += (p / 100) * u;
      }
    }
    return n ? Math.round((1000 * k) / n) / 10 : null;
  });
}

/** Requests to the model by tier, summed over regions (external decisions only). */
export function requestsByTier(d: RunData): Record<'luna' | 'terra' | 'sol' | 'astra', number> {
  const out = { luna: 0, terra: 0, sol: 0, astra: 0 };
  for (const reg of Object.values(d.cognition.decisions_by_layer_tier))
    for (const [k, v] of Object.entries(reg)) {
      const m = /^external\/(\w+)$/.exec(k);
      if (m && m[1]! in out) out[m[1] as keyof typeof out] += v;
    }
  return out;
}
export function localDecisions(d: RunData): number {
  let n = 0;
  for (const reg of Object.values(d.cognition.decisions_by_layer_tier)) n += reg['local/None'] ?? 0;
  return n;
}
export function situationsShare(d: RunData, category = 'famine'): { n: number; of: number } {
  let n = 0,
    of = 0;
  for (const reg of Object.values(d.cognition.situations_by_category))
    for (const [k, v] of Object.entries(reg)) {
      of += v;
      if (k === category) n += v;
    }
  return { n, of };
}

export const CAUSES = ['infant illness', 'illness or accident', 'starvation', 'hunger', 'old age', 'epidemic disease', 'exposure', 'childbirth', 'violence'] as const;
/** Categorical colours for causes of death (a separate, validated identity set; always labelled). */
export const CAUSE_COLOR: Record<string, string> = {
  'infant illness': '#7aa6c8',
  'illness or accident': '#9a88e6',
  starvation: '#d27440',
  hunger: '#e3a25c',
  'old age': '#a7b3a0',
  'epidemic disease': '#d9607f',
  exposure: '#5c8fb0',
  childbirth: '#c9a36a',
  violence: '#f04e4e',
};
export function deathsByCause(d: RunData, r?: Region): Record<string, number> {
  const out: Record<string, number> = {};
  for (const reg of r ? [r] : REGIONS) for (const [c, ys] of Object.entries(d.annual.deaths_by_cause[reg])) out[c] = (out[c] ?? 0) + sum(ys);
  return out;
}
/** Sum a yearly array into decades: [1–10, 11–20, …, 91–100]. */
export function decades(yearly: number[]): number[] {
  return Array.from({ length: 10 }, (_, k) => sum(yearly.slice(k * 10, k * 10 + 10)));
}
export const DECADE_LABELS = Array.from({ length: 10 }, (_, k) => `${k * 10 + 1}–${k * 10 + 10}`);

export function fmtVal(k: MeasureKey, v: number | null | undefined): string {
  if (v === null || v === undefined) return '—';
  if (k === 'honesty' || k === 'share_neighbors' || k === 'share_strangers') return v.toFixed(2);
  if (k === 'food_reserve_days') return v.toFixed(1);
  if (k === 'not_seeking_partner') return `${v.toFixed(v % 1 ? 1 : 0)} %`;
  return v.toLocaleString('en-GB');
}
