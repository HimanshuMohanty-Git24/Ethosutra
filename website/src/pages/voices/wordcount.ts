// What the replies talked about, counted plainly. The method is shown on the page:
// 1. lower-case the text and keep runs of letters a-z (apostrophes split words);
// 2. drop words shorter than three letters and the common English words in STOPWORDS;
// 3. count each word at most once per reply, so a number means "replies that use the word".
// No stemming, no weighting, no model: the same text always gives the same counts.

import type { Reply } from '../../lib/data';
import type { Region } from '../../lib/runs';

export const STOPWORDS = new Set(
  `a about above after again against all almost also am an and any are as at be because been before being below between both but by can cannot could did do does doing down during each either else enough even ever every few for from further had has have having he her here hers herself him himself his how however i if in instead into is it its itself just least less let like made make many may me might more most much must my myself never no nor not now of off often on once one only or other others our ours ourselves out over own per rather same shall she should so some still such than that the their theirs them themselves then there these they this those though although through thus to too toward towards under until up upon us very was we were what when where whether which while who whom whose why will with within without would yet you your yours yourself yourselves across among around away back`.split(
    /\s+/,
  ),
);

export type TextSource = 'reflection' | 'beliefs' | 'both';

export function replyText(r: Reply, source: TextSource): string {
  const b = r.beliefs.map((x) => x.text).join(' ');
  return source === 'reflection' ? (r.reflection ?? '') : source === 'beliefs' ? b : `${r.reflection ?? ''} ${b}`;
}

export function tokens(text: string): string[] {
  const out: string[] = [];
  for (const w of text.toLowerCase().match(/[a-z]+/g) ?? []) if (w.length > 2 && !STOPWORDS.has(w)) out.push(w);
  return out;
}

/** Document frequency: in how many replies each word appears. */
export function docFreq(replies: Reply[], source: TextSource): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of replies) for (const w of new Set(tokens(replyText(r, source)))) m.set(w, (m.get(w) ?? 0) + 1);
  return m;
}

/** Pairs of adjacent kept words, counted once per reply. */
export function bigramFreq(replies: Reply[], source: TextSource): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of replies) {
    const t = tokens(replyText(r, source));
    const seen = new Set<string>();
    for (let i = 1; i < t.length; i++) seen.add(`${t[i - 1]} ${t[i]}`);
    for (const g of seen) m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

export function top(m: Map<string, number>, n: number): [string, number][] {
  return [...m.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, n);
}

export interface Distinct {
  word: string;
  here: number;
  rest: number;
  /** smoothed log ratio of the share of this region's replies using the word to the share of the other regions' */
  lift: number;
}

/**
 * Words used by one region's replies more than by the other five, within one world.
 * Score: log(((here + 0.5) / (n + 1)) / ((rest + 0.5) / (N − n + 1))), words used by at least `min` of the region's replies.
 */
export function distinctive(replies: Reply[], source: TextSource, min = 8): Record<Region, Distinct[]> {
  const byRegion = new Map<Region, Map<string, number>>();
  const n = new Map<Region, number>();
  const all = new Map<string, number>();
  for (const r of replies) {
    const m = byRegion.get(r.region) ?? new Map<string, number>();
    byRegion.set(r.region, m);
    n.set(r.region, (n.get(r.region) ?? 0) + 1);
    for (const w of new Set(tokens(replyText(r, source)))) {
      m.set(w, (m.get(w) ?? 0) + 1);
      all.set(w, (all.get(w) ?? 0) + 1);
    }
  }
  const N = replies.length;
  const out = {} as Record<Region, Distinct[]>;
  for (const [reg, m] of byRegion) {
    const nr = n.get(reg) ?? 0;
    const list: Distinct[] = [];
    for (const [w, c] of m) {
      if (c < min) continue;
      const rest = (all.get(w) ?? 0) - c;
      const lift = Math.log((c + 0.5) / (nr + 1) / ((rest + 0.5) / (N - nr + 1)));
      list.push({ word: w, here: c, rest, lift });
    }
    list.sort((a, b) => b.lift - a.lift || b.here - a.here);
    out[reg] = list;
  }
  return out;
}

/** Share of replies in each decade (years 1–10, 11–20, …) that use each word. */
export function byDecade(replies: Reply[], words: string[], source: TextSource): { n: number[]; share: Record<string, number[]> } {
  const n = new Array<number>(10).fill(0);
  const hits: Record<string, number[]> = Object.fromEntries(words.map((w) => [w, new Array<number>(10).fill(0)]));
  for (const r of replies) {
    const d = Math.min(9, Math.floor((r.year - 1) / 10));
    n[d]! += 1;
    const t = new Set(tokens(replyText(r, source)));
    for (const w of words) if (t.has(w)) hits[w]![d]! += 1;
  }
  const share = Object.fromEntries(words.map((w) => [w, hits[w]!.map((h, i) => (n[i] ? h / n[i]! : 0))]));
  return { n, share };
}
