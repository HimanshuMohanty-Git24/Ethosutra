// Everything Beyond the World states as a number is read here from website/public/data: run summaries, yearly
// policy aggregates, the people index and (on demand) one founder's recorded replies and studied passages.
import { useState } from 'react';
import { useInView } from '../../components/Bits';
import { runPath, useData, useDataMany, type ConversationsFile, type PeopleIndex, type Reply, type RunData, type YearsData } from '../../lib/data';
import { type Region, type RunId } from '../../lib/runs';

export const WORLD_RUNS: RunId[] = ['v3-chronicles-002', 'v3-null-hybrid', 'v3-chronicles-local', 'v3-null-local', 'v3-chronicles-002-contact'];
export const YEAR_RUNS: RunId[] = ['v3-chronicles-002', 'v3-null-hybrid', 'v3-chronicles-local', 'v3-null-local'];
export const REGIONS: Region[] = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'];
/** A founder of r3 who studied Flammarion's “The Earth” (the edge-of-the-sky plate). */
export const READER = 'r3-p0003';
/** A founder of r3 for whom the model was asked eight times (the other-minds exhibit). */
export const SPECIMEN = 'r3-p0012';

export interface BeyondBundle {
  run: Record<RunId, RunData>;
  years: Partial<Record<RunId, YearsData>>;
  people: { exp: PeopleIndex; hyb: PeopleIndex };
}

export function useBeyond(): { bundle: BeyondBundle | null; error: Error | undefined } {
  const paths = [
    ...WORLD_RUNS.map((r) => runPath(r, 'run.json')),
    ...YEAR_RUNS.map((r) => runPath(r, 'years.json')),
    runPath('v3-chronicles-002', 'people/index.json'),
    runPath('v3-null-hybrid', 'people/index.json'),
  ];
  const { data, error } = useDataMany<unknown>(paths);
  if (!data) return { bundle: null, error };
  const runs = data.slice(0, WORLD_RUNS.length) as RunData[];
  const years = data.slice(WORLD_RUNS.length, WORLD_RUNS.length + YEAR_RUNS.length) as YearsData[];
  const [exp, hyb] = data.slice(WORLD_RUNS.length + YEAR_RUNS.length) as PeopleIndex[];
  return {
    bundle: {
      run: Object.fromEntries(WORLD_RUNS.map((r, i) => [r, runs[i]])) as Record<RunId, RunData>,
      years: Object.fromEntries(YEAR_RUNS.map((r, i) => [r, years[i]])) as Partial<Record<RunId, YearsData>>,
      people: { exp: exp!, hyb: hyb! },
    },
    error,
  };
}

/** Value at the last yearly checkpoint (year 100). */
export const last = (xs: (number | null)[] | undefined): number | null => (xs && xs.length ? (xs[xs.length - 1] ?? null) : null);

/** Smallest and largest non-null regional value of a policy aggregate at year 100. */
export function regionRange(y: YearsData | undefined, key: 'honesty' | 'food_reserve_days' | 'not_seeking_partner' | 'share_strangers'): [number, number] | null {
  if (!y) return null;
  const vals = REGIONS.map((r) => last(y.regions[r][key])).filter((v): v is number => v != null);
  if (!vals.length) return null;
  return [Math.min(...vals), Math.max(...vals)];
}

/** One founder's replies in one world, loaded only when asked for (conversations files are about a megabyte). */
export function usePersonReplies(run: RunId, person: string, enabled: boolean): { replies: Reply[] | null; error: Error | undefined } {
  const { data, error } = useData<ConversationsFile>(enabled ? runPath(run, 'conversations.json') : null);
  return { replies: data ? data.replies.filter((r) => r.person === person).sort((a, b) => a.t - b.t) : null, error };
}

interface CurriculaFile {
  sources: { id: string; work: string; author: string; translator?: string; published?: number; treatment: string }[];
  passages: Record<string, { treatment: string; source: string; locator: string; words: number; text: string }>;
  assignments: Record<string, Record<string, Record<string, string[]>>>;
}

export interface StudiedPassage {
  id: string;
  source: string;
  work: string;
  author: string;
  translator: string | undefined;
  published: number | undefined;
  locator: string;
  text: string;
}

/** The passages one founder was assigned to study, and the curriculum's size. Loaded on demand (about half a megabyte). */
export function useStudied(run: RunId, region: Region, person: string, enabled: boolean): {
  passages: StudiedPassage[] | null;
  corpus: { sources: number; passages: number } | null;
  error: Error | undefined;
} {
  const { data, error } = useData<CurriculaFile>(enabled ? 'curricula/curricula.json' : null);
  if (!data) return { passages: null, corpus: null, error };
  const ids = data.assignments[run]?.[region]?.[person] ?? [];
  const src = new Map(data.sources.map((s) => [s.id, s]));
  const passages = ids
    .map((id) => {
      const p = data.passages[id];
      if (!p) return null;
      const s = src.get(p.source);
      return { id, source: p.source, work: s?.work ?? p.source, author: s?.author ?? '', translator: s?.translator, published: s?.published, locator: p.locator, text: p.text };
    })
    .filter((p): p is StudiedPassage => !!p);
  return { passages, corpus: { sources: data.sources.length, passages: Object.keys(data.passages).length }, error };
}

/** Like useInView, but stays true once the element has come near: data loaded for a section is kept when the reader
 * scrolls away, so the page does not shrink behind them. */
export function useSeen<T extends HTMLElement>(rootMargin: string) {
  const [ref, inView] = useInView<T>(rootMargin);
  const [seen, setSeen] = useState(false);
  if (inView && !seen) setSeen(true);
  return [ref, seen || inView] as const;
}
