import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { cumulative, populationSeries, sum, totalPopulation, type RunData } from '../data';
import { ageAt, dayOfYear, fmt, seasonOf, signed, stamp, yearOf } from '../format';
import { REGIONS, RUNS, curriculumOf, RUN_BY_ID } from '../runs';

const run = (id: string) => JSON.parse(readFileSync(join(import.meta.dirname, '../../../public/data/runs', id, 'run.json'), 'utf8')) as RunData;

it('simulated time: uses a 360-day year with day 36,000 ending year 100', () => {
  expect(yearOf(0)).toBe(1);
  expect(yearOf(359)).toBe(1);
  expect(yearOf(360)).toBe(2);
  expect(yearOf(35999)).toBe(100);
  expect(dayOfYear(120)).toBe(121);
  expect(seasonOf(0)).toBe('spring');
  expect(seasonOf(300)).toBe('winter');
  expect(stamp(16200)).toBe('Y046 · D001');
  expect(ageAt(-5878, 0)).toBe(16); // founder 11 on day 0
});
it('simulated time: formats numbers the British way', () => {
  expect(fmt(2276)).toBe('2,276');
  expect(fmt(null)).toBe('—');
  expect(signed(-3)).toBe('−3');
});

const expected: Record<string, number> = {
  'v3-chronicles-002': 304,
  'v3-null-hybrid': 278,
  'v3-chronicles-local': 2276,
  'v3-null-local': 2276,
  'v3-chronicles-002-contact': 309,
};
for (const [id, total] of Object.entries(expected)) {
  it(`recorded populations (cross-checked with the final report): ${id} ends with ${total} people at day 36,000`, () => {
    const d = run(id);
    expect(d.end.total).toBe(total);
    expect(totalPopulation(d)[100]).toBe(total);
    expect(totalPopulation(d)[0]).toBe(120);
  });
}
it('recorded populations (cross-checked with the final report): the experiment: r3 136 and r2 4; the neutral world: r3 40', () => {
  const e = run('v3-chronicles-002');
  const h = run('v3-null-hybrid');
  expect(populationSeries(e, 'r3').at(-1)).toBe(136);
  expect(populationSeries(e, 'r2').at(-1)).toBe(4);
  expect(populationSeries(h, 'r3').at(-1)).toBe(40);
});
it('recorded populations (cross-checked with the final report): births over the century match the report', () => {
  const births = (id: string) => sum(REGIONS.map((r) => sum(run(id).annual.births[r])));
  expect(births('v3-chronicles-002')).toBe(901);
  expect(births('v3-null-hybrid')).toBe(864);
  expect(births('v3-chronicles-local')).toBe(4681);
});
it('recorded populations (cross-checked with the final report): cumulative sums', () => {
  expect(cumulative([1, 2, 3])).toEqual([1, 3, 6]);
});

it('run identity: only the contact branch is exploratory, and neutral worlds read the control curriculum', () => {
  expect(RUNS.filter((r) => r.exploratory).map((r) => r.code)).toEqual(['BR']);
  expect(curriculumOf(RUN_BY_ID['v3-null-hybrid'], 'r1')).toBe('control');
  expect(curriculumOf(RUN_BY_ID['v3-chronicles-002'], 'r6')).toBe('machiavellian');
});
