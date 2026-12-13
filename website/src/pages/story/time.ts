// Recorded time for the Century: the milestones of a run, derived in the browser from run.json and the people index.
// Nothing is invented. Every milestone carries the day (t) of the event it names; x = t / 360 places it on the same
// axis as the year-end population records (x = N is the end of year N, x = 0 is the founding day).

import type { PeopleIndex, RunData } from '../../lib/data';
import { REGIONS, type Region } from '../../lib/runs';
import { DAYS_PER_YEAR, techName, yearOf } from '../../lib/format';

export type MilestoneKind = 'origin' | 'people' | 'institution' | 'discovery' | 'writing' | 'branch' | 'bovi' | 'end';

export interface Milestone {
  /** position on the year axis (day / 360) */
  x: number;
  /** 1-based year of the event, as the archive counts it */
  year: number;
  kind: MilestoneKind;
  /** one-line caption */
  label: string;
  /** a second line, optional */
  detail?: string;
  region?: Region;
  seq?: number;
  /** shown as a named flag on the river (the rest appear in the ticker as the playhead passes) */
  major?: boolean;
}

export interface HardshipMark {
  x: number;
  year: number;
  kind: 'drought' | 'harsh winter' | 'epidemic';
  seq: number;
}

const at = (t: number) => t / DAYS_PER_YEAR;

/** Population per region, index 0..100 (0 = founders on day 0, 1..99 year-end summaries, 100 = day 36,000). */
export function stackRows(run: RunData): { year: number; values: Record<Region, number> }[] {
  return Array.from({ length: 101 }, (_, i) => ({
    year: i,
    values: Object.fromEntries(
      REGIONS.map((r) => [r, i === 0 ? 20 : i === 100 ? run.end.population[r] : (run.annual.summary[r].population[i - 1] ?? 0)]),
    ) as Record<Region, number>,
  }));
}

export function hardship(run: RunData): HardshipMark[] {
  const shocks: HardshipMark[] = run.shocks.map((s) => ({ x: at(s.t), year: s.year, kind: s.kind === 'harsh_winter' ? 'harsh winter' : 'drought', seq: s.seq }));
  const epi: HardshipMark[] = run.epidemics.map((e) => ({ x: at(e.t), year: e.year, kind: 'epidemic', seq: e.seq }));
  return [...shocks, ...epi].sort((a, b) => a.x - b.x);
}

/** The recorded milestones of a run, in time order. `people` adds the first birth, the first death, the last founder and
 * the twelve children of r3's Bovi (experiment only, where she had them). */
export function milestones(run: RunData, people?: PeopleIndex, opts: { bovi?: boolean; branchAt?: number | null } = {}): Milestone[] {
  const out: Milestone[] = [];
  const total = (i: number) => REGIONS.reduce((s, r) => s + (i === 100 ? run.end.population[r] : (run.annual.summary[r].population[i - 1] ?? 0)), 0);

  out.push({ x: 0, year: 1, kind: 'origin', label: 'Day 1 · twenty founders arrive in each of six regions', detail: '120 people, one seed, the same land six times', major: true });

  const y1 = run.institutions.filter((i) => i.year === 1);
  if (y1.length)
    out.push({
      x: at(Math.min(...y1.map((i) => i.t))),
      year: 1,
      kind: 'institution',
      label: `Year 1 · ${y1.length} common stores and councils are founded`,
      detail: new Set(y1.map((i) => i.region)).size === 6 ? 'Every region founds at least one in its first year' : `in ${new Set(y1.map((i) => i.region)).size} of six regions`,
    });

  if (people) {
    const rows = people.rows;
    const firstBirth = rows.filter((r) => r[4] > 0).sort((a, b) => a[4] - b[4])[0];
    if (firstBirth) out.push({ x: at(firstBirth[4]), year: yearOf(firstBirth[4]), kind: 'people', label: `Year ${yearOf(firstBirth[4])} · the first child, ${firstBirth[1]}, is born in ${firstBirth[0].slice(0, 2)}`, region: firstBirth[0].slice(0, 2) as Region });
    const firstDeath = rows.filter((r) => r[5] !== null).sort((a, b) => (a[5] ?? 0) - (b[5] ?? 0))[0];
    if (firstDeath && firstDeath[5] !== null)
      out.push({ x: at(firstDeath[5]), year: yearOf(firstDeath[5]), kind: 'people', label: `Year ${yearOf(firstDeath[5])} · the first death: ${firstDeath[1]}, a founder of ${firstDeath[0].slice(0, 2)}`, detail: people.causes[firstDeath[6] ?? 0], region: firstDeath[0].slice(0, 2) as Region });
    const founders = rows.filter((r) => r[3] === 0 && r[5] !== null).sort((a, b) => (b[5] ?? 0) - (a[5] ?? 0));
    const last = founders[0];
    if (last && last[5] !== null && founders.length === rows.filter((r) => r[3] === 0).length)
      out.push({ x: at(last[5]), year: yearOf(last[5]), kind: 'people', label: `Year ${yearOf(last[5])} · the last of the 120 founders dies`, detail: `${last[1]} of ${last[0].slice(0, 2)}, aged ${last[11]}`, region: last[0].slice(0, 2) as Region, major: true });
    if (opts.bovi) {
      const kids = rows.filter((r) => r[7] === 'r3-p0011' || r[8] === 'r3-p0011').sort((a, b) => a[4] - b[4]);
      if (kids.length) {
        out.push({ x: at(kids[0]![4]), year: yearOf(kids[0]![4]), kind: 'bovi', label: `Year ${yearOf(kids[0]![4])} · Bovi of r3 has her first child, ${kids[0]![1]}`, region: 'r3', major: true });
        const lastKid = kids[kids.length - 1]!;
        if (kids.length > 1) out.push({ x: at(lastKid[4]), year: yearOf(lastKid[4]), kind: 'bovi', label: `Year ${yearOf(lastKid[4])} · her ${kids.length === 12 ? 'twelfth' : `${kids.length}th`} and last child, ${lastKid[1]}`, region: 'r3' });
      }
      const bovi = rows.find((r) => r[0] === 'r3-p0011');
      if (bovi && bovi[5] !== null) out.push({ x: at(bovi[5]), year: yearOf(bovi[5]), kind: 'bovi', label: `Year ${yearOf(bovi[5])} · Bovi of r3 dies at ${bovi[11]}`, region: 'r3' });
    }
  }

  // the first time each technology was learned anywhere in this world
  const firstByTech = new Map<string, (typeof run.discoveries)[number]>();
  for (const d of [...run.discoveries].sort((a, b) => a.t - b.t)) if (!firstByTech.has(d.tech)) firstByTech.set(d.tech, d);
  const writingRegions = new Set(run.discoveries.filter((d) => d.tech === 'writing').map((d) => d.region)).size;
  for (const d of firstByTech.values()) {
    const writing = d.tech === 'writing';
    out.push({
      x: at(d.t),
      year: d.year,
      kind: writing ? 'writing' : 'discovery',
      label: `Year ${d.year} · ${writing ? `${d.name ?? 'a person'} of ${d.region} discovers writing` : `${techName(d.tech)} is learned first, in ${d.region}`}`,
      detail: writing ? (writingRegions === 1 ? 'The only region of this world to learn writing' : `${writingRegions} regions of this world learn writing`) : d.name ? `by ${d.name}` : undefined,
      region: d.region,
      seq: d.seq,
      major: writing,
    });
  }
  const firstText = [...run.texts].sort((a, b) => a.t - b.t)[0];
  if (firstText) out.push({ x: at(firstText.t), year: firstText.year, kind: 'writing', label: `Year ${firstText.year} · the first text is written, by ${firstText.name ?? 'a person'} of ${firstText.region}`, detail: `${run.texts.length} texts by the end`, region: firstText.region, seq: firstText.seq });

  if (opts.branchAt != null) out.push({ x: at(opts.branchAt), year: yearOf(opts.branchAt), kind: 'branch', label: `Year ${yearOf(opts.branchAt)} · an exploratory branch copies this world and opens the passes`, detail: 'A separate history; nothing in this river comes from it', major: true });

  out.push({ x: 100, year: 100, kind: 'end', label: `Day 36,000 · the century ends with ${total(100).toLocaleString('en-GB')} people alive`, major: true });
  return out.sort((a, b) => a.x - b.x);
}

/** Chapters of the Century with the span of recorded time each one covers (in x units). `world` names the run the
 * chapter's time refers to; 'before' marks the short universes that preceded the century. */
export interface ChapterTime {
  id: string;
  from: number;
  to: number;
  world: 'experiment' | 'neutral' | 'branch' | 'all' | 'before';
  note: string;
}
export const CHAPTER_TIME: ChapterTime[] = [
  { id: 'creation', from: 0, to: 0, world: 'experiment', note: 'The land and its founders' },
  { id: 'beliefs', from: 0, to: 0, world: 'before', note: 'Universes A and A2, seven simulated days each' },
  { id: 'life', from: 0, to: 20, world: 'experiment', note: 'The first generation' },
  { id: 'hardship', from: 8, to: 45, world: 'experiment', note: 'Most of the century’s deaths from hunger fall in these years' },
  { id: 'writing', from: 44, to: 60, world: 'experiment', note: 'Writing, in r6' },
  { id: 'contact', from: 59, to: 100, world: 'branch', note: 'The exploratory branch, copied from the experiment' },
  { id: 'later', from: 100, to: 100, world: 'experiment', note: 'The end state' },
  { id: 'parallel', from: 0, to: 100, world: 'neutral', note: 'The neutral world, the same century again' },
  { id: 'butterfly', from: 0, to: 73, world: 'experiment', note: 'Bovi of r3, from arrival to her death' },
  { id: 'intelligence', from: 0, to: 100, world: 'all', note: 'Four pre-registered worlds' },
  { id: 'learned', from: 100, to: 100, world: 'all', note: 'After the century' },
];
