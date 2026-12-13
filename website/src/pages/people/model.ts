// The people archive as the pages use it: the run's index (every person ever born), family links derived from
// recorded parents, and helpers to describe recorded life events. Nothing here adds information to the record.

import { useMemo } from 'react';
import { useData, runPath, FLAG, type PeopleIndex, type PersonRow } from '../../lib/data';
import { RUN_BY_SLUG, type Region, type RunId, type RunMeta } from '../../lib/runs';
import { DAYS_PER_YEAR, yearOf } from '../../lib/format';

export interface Person {
  i: number;
  id: string;
  name: string;
  sex: 'f' | 'm';
  gen: number;
  birthT: number;
  deathT: number | null;
  cause: string | null;
  pa: string | null;
  pb: string | null;
  children: number;
  flags: number;
  age: number;
  region: Region;
  founder: boolean;
  alive: boolean;
}

export interface PeopleArchive {
  run: RunId;
  endT: number;
  causes: string[];
  people: Person[];
  byId: Map<string, Person>;
  kids: Map<string, string[]>;
}

export function regionOfId(id: string): Region {
  return id.slice(0, 2) as Region;
}

function toPerson(r: PersonRow, i: number, causes: string[]): Person {
  const [id, name, sex, gen, birthT, deathT, cause, pa, pb, children, flags, age] = r;
  return {
    i,
    id,
    name,
    sex: sex === 0 ? 'f' : 'm',
    gen,
    birthT,
    deathT,
    cause: cause === null ? null : (causes[cause] ?? null),
    pa,
    pb,
    children,
    flags,
    age,
    region: regionOfId(id),
    founder: (flags & FLAG.founder) !== 0,
    alive: deathT === null,
  };
}

export function buildArchive(ix: PeopleIndex): PeopleArchive {
  const people = ix.rows.map((r, i) => toPerson(r, i, ix.causes));
  const byId = new Map(people.map((p) => [p.id, p]));
  const kids = new Map<string, string[]>();
  for (const p of people)
    for (const par of [p.pa, p.pb])
      if (par) {
        const k = kids.get(par);
        if (k) k.push(p.id);
        else kids.set(par, [p.id]);
      }
  return { run: ix.run, endT: ix.end_t, causes: ix.causes, people, byId, kids };
}

export function usePeopleArchive(run: RunId | null) {
  const { data, loading, error } = useData<PeopleIndex>(run ? runPath(run, 'people/index.json') : null);
  const archive = useMemo(() => (data ? buildArchive(data) : undefined), [data]);
  return { archive, loading, error };
}

/** Every descendant of a person (each once, even when both parents descend from them). */
export function descendants(a: PeopleArchive, root: string): Set<string> {
  const seen = new Set<string>();
  const q = [root];
  while (q.length) {
    const x = q.shift()!;
    for (const k of a.kids.get(x) ?? [])
      if (!seen.has(k)) {
        seen.add(k);
        q.push(k);
      }
  }
  return seen;
}

/** Year of a simulated day, with founders' pre-archive birth days shown honestly. */
export function bornLabel(p: Person): string {
  if (p.birthT < 0) return `before the founding (aged ${Math.floor(-p.birthT / DAYS_PER_YEAR)} on day 0)`;
  return `year ${yearOf(p.birthT)}`;
}
export function diedLabel(p: Person): string {
  return p.deathT === null ? 'alive at the end (day 36,000)' : `year ${yearOf(p.deathT)}`;
}
export function lifeSpanShort(p: Person): string {
  const b = p.birthT < 0 ? 'founder' : `Y${yearOf(p.birthT)}`;
  const d = p.deathT === null ? 'alive' : `Y${yearOf(p.deathT)}`;
  return `${b} – ${d}`;
}

export const FLAG_LABELS: { key: keyof typeof FLAG; label: string; short: string }[] = [
  { key: 'founder', label: 'Founder', short: 'founder' },
  { key: 'leader', label: 'Institution leader', short: 'leader' },
  { key: 'discoverer', label: 'Discovered a technique', short: 'discoverer' },
  { key: 'writer', label: 'Wrote a text', short: 'writer' },
  { key: 'institution_founder', label: 'Founded an institution', short: 'institution founder' },
  { key: 'consulted_model', label: 'A model decided for them', short: 'model consulted' },
  { key: 'literate', label: 'Literate', short: 'literate' },
  { key: 'violent_death', label: 'Died by violence', short: 'violent death' },
  { key: 'alive_at_end', label: 'Alive at the end', short: 'alive at end' },
];

export function runFromSlug(slug: string | undefined): RunMeta | undefined {
  return RUN_BY_SLUG[slug ?? 'experiment'];
}

export function personPath(runSlug: string, id: string) {
  return `/people/${runSlug}/${id}`;
}
