import { useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { usePageMeta } from '../components/Layout';
import { Caveat, ErrorState, Loading, Reveal, RunBadge, SectionTitle } from '../components/Bits';
import { Claim } from '../components/Claim';
import { Evidence } from '../components/Evidence';
import { ChartFrame, DataTable, LegendItem, LineChart, type Series } from '../charts/core';
import { type RunData, type YearsData } from '../lib/data';
import { CURRICULA, REGION_COLOR, REGIONS, RUN_BY_ID, RUN_BY_SLUG, RUNS, type Curriculum, type Region, type RunId } from '../lib/runs';
import { fmt, techName } from '../lib/format';
import { destination } from '../lib/site';
import {
  ALL_RUNS,
  MEASURES,
  MEASURE_SHORT,
  YEARS_0_100,
  cumSeries,
  distinctTechs,
  fmtVal,
  localDecisions,
  popSeries,
  popTotal,
  regionValues,
  requestsByTier,
  situationsShare,
  total,
  useComparison,
  useRunsData,
  useYearsData,
  worldNotSeeking,
  worldPolicy,
} from './compare/data';
import { MirrorRow, StackBar, YearTracks } from './compare/charts';
import { LAST_MONTH, useClock, useClockInstance, type Clock } from './civilizations/clock';
import { useFrames } from './civilizations/frames';
import { useLand } from './civilizations/land';
import { ClockBar, useAutoplay } from './civilizations/Portrait';
import { Theatre, useTheatreFrames } from './universes/Theatre';
import '../styles/pages/universes.css';

const EXP: RunId = 'v3-chronicles-002';
const HYB: RunId = 'v3-null-hybrid';

type Pair = { a: RunId; b: RunId };

const PRESETS: { key: string; label: string; note: string; a: RunId; b: RunId }[] = [
  { key: 'pre', label: 'Experiment vs neutral', note: 'the pre-registered comparison', a: EXP, b: HYB },
  { key: 'arch', label: 'Hybrid vs local rules', note: 'the two neutral worlds: only cognition differs', a: HYB, b: 'v3-null-local' },
  { key: 'twin', label: 'Local twin vs local neutral', note: 'identical through year 99 except day-0 belief text', a: 'v3-chronicles-local', b: 'v3-null-local' },
  { key: 'br', label: 'Experiment vs contact branch', note: 'from year 60 · exploratory', a: EXP, b: 'v3-chronicles-002-contact' },
];

/** What a pair of worlds can and cannot tell, from the final report §1, §2, §4 and §6. */
function pairNote(a: RunId, b: RunId): { kind: 'pre' | 'arch' | 'twin' | 'br' | 'mixed' | 'same'; title: string; body: ReactNode } {
  const k = [RUN_BY_ID[a].code, RUN_BY_ID[b].code].sort().join('|');
  if (a === b) return { kind: 'same', title: 'The same world on both sides', body: 'Choose two different worlds to compare. Every line below will coincide.' };
  switch (k) {
    case '002|HYB':
      return {
        kind: 'pre',
        title: 'The pre-registered comparison',
        body: (
          <>
            Same seed, land, founders and cognition. Five regions read a different curriculum; region r3 read the control texts in
            both worlds, with word-for-word identical inputs — so its two histories show how far the model’s own sampling alone can
            carry a society (<Link to="/story#butterfly">the butterfly effect</Link>). Differences elsewhere are read against the six neutral regions,
            not against each other one by one.
          </>
        ),
      };
    case 'HYB|NUL':
      return {
        kind: 'arch',
        title: 'Architecture under one curriculum',
        body: 'Both worlds read only the control curriculum. They differ in cognition: model-driven choices at key moments against local rules everywhere. Everything that differs belongs to the whole architecture — prompts, option sets, caps, budget — not to any single decision.',
      };
    case '002|LOC':
      return {
        kind: 'arch',
        title: 'Architecture at six curricula',
        body: 'Same six curricula; the experiment’s model-driven choices against local rules alone. The local twin never read its curricula in any way that mattered: no local rule reads belief text.',
      };
    case 'LOC|NUL':
      return {
        kind: 'twin',
        title: 'One history, told twice',
        body: 'The only input difference is the text of the beliefs formed on day 0, which no local rule reads. Every yearly count is identical through year 99. The twin’s year 100 was resumed after a reboot, before the resume defect was fixed, so two trades differ in that last year; the end populations are equal.',
      };
    case '002|BR':
      return {
        kind: 'br',
        title: 'Exploratory: the contact branch',
        body: 'The branch shares the experiment’s recorded history up to the start of year 60. From then on it differs in two ways: settlements hear of their nearest foreign neighbour, and — unintentionally — the resume defect changes the priorities young adults copy from role models from its first day. No difference after year 60 is attributed to contact.',
      };
    default:
      return {
        kind: 'mixed',
        title: RUN_BY_ID[a].exploratory || RUN_BY_ID[b].exploratory ? 'Exploratory, and more than one difference' : 'More than one difference at once',
        body: 'These two worlds differ in more than one design choice (curricula, cognition or the branch’s introduction). Read the comparison as context only: no difference here can be assigned to one cause.',
      };
  }
}

/** First year in which any yearly count of the two worlds differs, in any region. */
function firstDivergence(a: RunData, b: RunData): number | null {
  const keys = ['births', 'deaths', 'unions', 'trades', 'discoveries', 'institutions_founded', 'texts', 'external_requests'] as const;
  for (let i = 0; i < 100; i++)
    for (const k of keys) for (const r of REGIONS) if ((a.annual[k][r][i] ?? 0) !== (b.annual[k][r][i] ?? 0)) return i + 1;
  return null;
}

const TIER_COLOR = { luna: '#7aa6c8', terra: '#c2932b', sol: '#d27440', astra: '#9a88e6' } as const;
const TIERS = ['luna', 'terra', 'sol', 'astra'] as const;

function slugOf(id: RunId) {
  return RUN_BY_ID[id].slug;
}
function idOf(slug: string | null, fallback: RunId): RunId {
  return (slug && RUN_BY_SLUG[slug]?.id) || fallback;
}

function WorldPicker({ side, value, onChange }: { side: 'A' | 'B'; value: RunId; onChange: (id: RunId) => void }) {
  return (
    <fieldset className={`world-picker side-${side.toLowerCase()}`}>
      <legend className="mono micro">World {side}</legend>
      <div className="wp-options">
        {RUNS.map((m) => (
          <button
            key={m.id}
            type="button"
            className={`wp-opt${m.exploratory ? ' exploratory' : ''}`}
            aria-pressed={value === m.id}
            onClick={() => onChange(m.id)}
            style={{ ['--c' as string]: m.color }}
            title={`${m.title} · ${m.subtitle}`}
          >
            <span className="wp-code mono">{m.code}</span>{' '}
            <span className="wp-name">{m.short}</span>
            <span className="sr-only">, {m.title}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function WorldCard({ id, d, side }: { id: RunId; d: RunData; side: 'A' | 'B' }) {
  const m = RUN_BY_ID[id];
  return (
    <article className={`world-card side-${side.toLowerCase()}${m.exploratory ? ' exploratory' : ''}`} style={{ ['--c' as string]: m.color }}>
      <p className="wc-side mono micro">World {side}</p>
      <RunBadge run={id} />
      <p className="wc-sub">{m.subtitle}</p>
      <p className="wc-pop">
        <span className="numeral">{fmt(d.end.total)}</span>
        <span className="wc-pop-label">people at the end of year 100, from 120 founders</span>
      </p>
      <dl className="wc-facts">
        <div>
          <dt>Curricula</dt>
          <dd>{m.curricula === 'six' ? 'six, one per region' : 'control in every region'}</dd>
        </div>
        <div>
          <dt>Cognition</dt>
          <dd>{m.cognition === 'hybrid' ? 'local rules + model at key moments' : 'local rules only'}</dd>
        </div>
        <div>
          <dt>Model requests</dt>
          <dd>{fmt(d.status.external_used)}</dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd>{m.exploratory ? 'exploratory, not pre-registered' : 'pre-registered'}</dd>
        </div>
      </dl>
      <p className="wc-role small muted">{m.role}</p>
      {m.caveat && <p className="wc-caveat micro">{m.caveat}</p>}
    </article>
  );
}

/** A chart of the same series in two worlds, sharing the page's year cursor. */
function TwinChart({
  title,
  label,
  a,
  b,
  pair,
  cursor,
  onCursor,
  height = 170,
  yFormat,
  yMax,
  markers,
  logLike,
  sub,
}: {
  title: ReactNode;
  label: string;
  a: (number | null)[];
  b: (number | null)[];
  pair: Pair;
  cursor: number | null;
  onCursor: (x: number | null) => void;
  height?: number;
  yFormat?: (v: number) => string;
  yMax?: number;
  markers?: { x: number; label: string }[];
  logLike?: boolean;
  sub?: ReactNode;
}) {
  const ma = RUN_BY_ID[pair.a],
    mb = RUN_BY_ID[pair.b];
  const series: Series[] = [
    { id: 'b', label: `${mb.code}`, color: mb.color, values: b, dash: mb.dash !== 'none' ? mb.dash : '5 3', width: 1.6 },
    { id: 'a', label: `${ma.code}`, color: ma.color, values: a, width: 2 },
  ];
  return (
    <div className="twin-chart">
      <p className="tc-title">{title}</p>
      {sub && <p className="tc-sub micro faint">{sub}</p>}
      <LineChart
        label={label}
        x={YEARS_0_100.slice(0, a.length)}
        series={series}
        height={height}
        cursor={cursor}
        onCursor={onCursor}
        yFormat={yFormat}
        yMax={yMax}
        markers={markers}
        endLabels={false}
        xTicks={[0, 25, 50, 75, 100]}
        logLike={logLike}
      />
    </div>
  );
}

function CursorReadout({ year, pair, runs }: { year: number; pair: Pair; runs: Partial<Record<RunId, RunData>> }) {
  const A = runs[pair.a]!,
    B = runs[pair.b]!;
  const ma = RUN_BY_ID[pair.a],
    mb = RUN_BY_ID[pair.b];
  const row = (d: RunData) => ({
    pop: popTotal(d)[year] ?? 0,
    births: cumSeries(d, 'births')[year] ?? 0,
    deaths: cumSeries(d, 'deaths')[year] ?? 0,
  });
  const ra = row(A),
    rb = row(B);
  return (
    <div className="cursor-readout" aria-live="polite">
      <span className="cr-year">
        <span className="mono micro faint">year</span> <span className="numeral">{year}</span>
      </span>
      <span className="cr-side" style={{ ['--c' as string]: ma.color }}>
        <b className="mono">{ma.code}</b> {fmt(ra.pop)} alive · {fmt(ra.births)} born · {fmt(ra.deaths)} died
      </span>
      <span className="cr-side" style={{ ['--c' as string]: mb.color }}>
        <b className="mono">{mb.code}</b> {fmt(rb.pop)} alive · {fmt(rb.births)} born · {fmt(rb.deaths)} died
      </span>
    </div>
  );
}

function Timeline({ pair, runs, years, diverge, clock }: { pair: Pair; runs: Partial<Record<RunId, RunData>>; years: Partial<Record<RunId, YearsData>> | undefined; diverge: number | null; clock: Clock }) {
  const [hover, setHover] = useState<number | null>(null);
  const pin = useClock(clock, (s) => (s.month >= LAST_MONTH ? 100 : Math.floor(s.month / 12)));
  const cursor = hover ?? pin;
  const A = runs[pair.a]!,
    B = runs[pair.b]!;
  const ma = RUN_BY_ID[pair.a],
    mb = RUN_BY_ID[pair.b];
  const pa = popTotal(A),
    pb = popTotal(B);
  const ratio = Math.max(...pa, 1) / Math.max(...pb, 1);
  const log = ratio > 3.5 || ratio < 1 / 3.5;
  const markers = [{ x: 60, label: 'passes open' }, ...(diverge !== null && diverge !== 60 && diverge > 1 ? [{ x: diverge, label: `first difference, year ${diverge}` }] : [])];
  const regionMax = Math.max(...REGIONS.flatMap((r) => [...popSeries(A, r), ...popSeries(B, r)]));
  const yA = years?.[pair.a],
    yB = years?.[pair.b];
  const cums = [
    ['births', 'Born, cumulative'],
    ['deaths', 'Died, cumulative'],
    ['unions', 'Unions formed'],
    ['trades', 'Trade exchanges'],
    ['discoveries', 'Discoveries'],
    ['texts', 'Texts written'],
  ] as const;
  const policies = [
    ['honesty', 'Honesty policy (0–10)'],
    ['share_neighbors', 'Sharing with neighbours (0–10)'],
    ['share_strangers', 'Sharing with strangers (0–10)'],
    ['food_reserve_days', 'Food reserve aimed for (days)'],
  ] as const;
  const common = { pair, cursor, onCursor: setHover };
  return (
    <section className="wrap section timeline-section" aria-labelledby="tl-title">
      <SectionTitle num="II" kicker="One clock for two worlds" id="tl-title">
        Every chart below shares the same year.
      </SectionTitle>
      <p className="muted tl-intro">
        Every chart follows the theatre’s clock; hover any chart to read another year. Solid: world A ({ma.short}). Dashed: world B ({mb.short}).
        {log ? ' The two worlds differ in size by more than three times, so population axes are square-root scaled.' : ''}
      </p>
      <div className="tl-sticky">
        <ClockBar clock={clock} slider={false} className="tl-clock" />
        <CursorReadout year={cursor} pair={pair} runs={runs} />
      </div>

      <ChartFrame
        title="Population of the whole world"
        sub={`Living people at the end of each year (year 100: the end state at day 36,000). ${diverge === null ? 'The two worlds never differ in a yearly count.' : `The first yearly count that differs comes in year ${diverge}.`}`}
        claim={<Claim kind="recorded" compact />}
        legend={
          <>
            <LegendItem color={ma.color} label={`A · ${ma.title}`} />
            <LegendItem color={mb.color} label={`B · ${mb.title}`} dash />
          </>
        }
        evidence={
          <Evidence
            spec={{
              id: 'universes-population',
              title: 'Population, two worlds',
              claim: 'recorded',
              definition: 'Living people per region at the end of each year, summed over regions; year 100 is the end state.',
              runs: [pair.a, pair.b],
              timeRange: 'Years 0–100',
              source: (
                <>
                  <code>annual.summary</code> and <code>end.population</code> in each run.json
                </>
              ),
              limitations: ['Two histories, not a controlled intervention, except where the inputs were identical.'],
            }}
          />
        }
        table={
          <DataTable
            rows={[0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]}
            columns={[
              { key: 'y', label: 'Year', value: (y) => y },
              { key: 'a', label: `A · ${ma.code}`, value: (y) => fmt(pa[y]), num: true },
              { key: 'b', label: `B · ${mb.code}`, value: (y) => fmt(pb[y]), num: true },
            ]}
          />
        }
      >
        <LineChart
          label={`Population of ${ma.title} and ${mb.title}, years 0 to 100`}
          x={YEARS_0_100}
          height={300}
          logLike={log}
          cursor={cursor}
          onCursor={setHover}
          markers={markers}
          series={[
            { id: 'b', label: mb.code, color: mb.color, values: pb, dash: mb.dash && mb.dash !== 'none' ? mb.dash : '6 4', width: 1.8 },
            { id: 'a', label: ma.code, color: ma.color, values: pa, width: 2.4 },
          ]}
        />
      </ChartFrame>

      <h3 className="tl-h">Six regions, side by side</h3>
      <div className="region-multiples">
        {REGIONS.map((r) => (
          <TwinChart
            key={r}
            {...common}
            title={
              <>
                <span className="rdot" style={{ background: REGION_COLOR[r] }} aria-hidden="true" /> {r}
                <span className="faint micro mono">
                  {' '}
                  {A.treatments[r]} · {B.treatments[r]}
                </span>
              </>
            }
            label={`Population of region ${r} in both worlds`}
            a={popSeries(A, r)}
            b={popSeries(B, r)}
            height={140}
            yMax={log ? undefined : regionMax}
            logLike={log}
          />
        ))}
      </div>

      <h3 className="tl-h">What accumulated</h3>
      <div className="cum-grid">
        {cums.map(([k, t]) => (
          <TwinChart key={k} {...common} title={t} label={`${t}, both worlds`} a={cumSeries(A, k)} b={cumSeries(B, k)} height={130} />
        ))}
      </div>

      {yA && yB && (
        <>
          <h3 className="tl-h">What their recorded policies aimed for</h3>
          <p className="micro faint tl-note">
            World means over living adults, weighted by each region’s adults. Policy scores are the simulation’s own parameters, not
            measurements of honesty or generosity.
          </p>
          <div className="cum-grid">
            {policies.map(([k, t]) => (
              <TwinChart
                key={k}
                {...common}
                title={t}
                label={`${t}, world mean, both worlds`}
                a={worldPolicy(yA, k)}
                b={worldPolicy(yB, k)}
                height={130}
                yMax={k === 'food_reserve_days' ? undefined : 10}
                yFormat={(v) => fmt(v, k === 'food_reserve_days' ? 0 : 1)}
              />
            ))}
            <TwinChart
              {...common}
              title="Not seeking a partner (%)"
              sub="of unpartnered adults aged 16–45"
              label="Share not seeking a partner, both worlds"
              a={worldNotSeeking(yA)}
              b={worldNotSeeking(yB)}
              height={130}
              yMax={100}
              yFormat={(v) => `${fmt(v)}%`}
            />
          </div>
        </>
      )}
    </section>
  );
}

function ParallelRegion({ pair, runs }: { pair: Pair; runs: Partial<Record<RunId, RunData>> }) {
  const [r, setR] = useState<Region>('r3');
  const [hover, setHover] = useState<number | null>(null);
  const A = runs[pair.a]!,
    B = runs[pair.b]!;
  const ma = RUN_BY_ID[pair.a],
    mb = RUN_BY_ID[pair.b];
  const ta = A.treatments[r],
    tb = B.treatments[r];
  const sameInputs = ta === tb && ma.cognition === mb.cognition && !ma.exploratory && !mb.exploratory && ma.code !== mb.code;
  const r3pair = r === 'r3' && [ma.code, mb.code].sort().join('|') === '002|HYB';
  const firsts = (d: RunData) =>
    d.discoveries
      .filter((x) => x.region === r && x.first_in_region)
      .map((x) => ({ year: x.year, label: techName(x.tech), title: `${techName(x.tech)}, year ${x.year}` }));
  const rows: { label: string; a: number; b: number }[] = [
    { label: 'Living at the end', a: A.end.population[r], b: B.end.population[r] },
    { label: 'Born', a: total(A, 'births', r), b: total(B, 'births', r) },
    { label: 'Died', a: total(A, 'deaths', r), b: total(B, 'deaths', r) },
    { label: 'Died of starvation or hunger', a: total(A, 'hunger_deaths', r), b: total(B, 'hunger_deaths', r) },
    { label: 'Unions', a: total(A, 'unions', r), b: total(B, 'unions', r) },
    { label: 'Trade exchanges', a: total(A, 'trades', r), b: total(B, 'trades', r) },
    { label: 'Institutions founded', a: total(A, 'institutions_founded', r), b: total(B, 'institutions_founded', r) },
    { label: 'Technologies known', a: distinctTechs(A, r), b: distinctTechs(B, r) },
    { label: 'Texts written', a: total(A, 'texts', r), b: total(B, 'texts', r) },
    { label: 'Requests to the model', a: total(A, 'external_requests', r), b: total(B, 'external_requests', r) },
  ];
  const curName = (t: string) => (t in CURRICULA ? CURRICULA[t as Curriculum].name : t);
  return (
    <section className="section parallel-section" aria-labelledby="pr-title">
      <div className="wrap">
        <SectionTitle num="III" kicker="One region, two histories" id="pr-title">
          The same land and the same twenty founders, twice.
        </SectionTitle>
        <div className="seg region-seg" role="group" aria-label="Region">
          {REGIONS.map((g) => (
            <button key={g} type="button" aria-pressed={g === r} onClick={() => setR(g)} style={{ ['--c' as string]: REGION_COLOR[g] }}>
              <span className="rdot" style={{ background: REGION_COLOR[g] }} aria-hidden="true" /> {g}
            </button>
          ))}
        </div>
        <div className="parallel" style={{ ['--ca' as string]: ma.color, ['--cb' as string]: mb.color, ['--cr' as string]: REGION_COLOR[r] }}>
          <div className="pl-head a">
            <span className="mono micro">A · {ma.code}</span>
            <span className="pl-cur">read {curName(ta).toLowerCase() === 'control' ? 'the control texts' : `the ${curName(ta)} curriculum`}</span>
          </div>
          <div className="pl-head mid">
            <span className="pl-region numeral">{r}</span>
          </div>
          <div className="pl-head b">
            <span className="mono micro">B · {mb.code}</span>
            <span className="pl-cur">read {curName(tb).toLowerCase() === 'control' ? 'the control texts' : `the ${curName(tb)} curriculum`}</span>
          </div>
        </div>
        <div className="mirror-table" role="table" aria-label={`Region ${r}: world A against world B`}>
          {rows.map((x) => (
            <MirrorRow key={x.label} label={x.label} a={x.a} b={x.b} colorA={ma.color} colorB={mb.color} max={Math.max(1, x.a, x.b)} dashB row />
          ))}
        </div>
        <div className="split pr-charts">
          <TwinChart
            pair={pair}
            cursor={hover}
            onCursor={setHover}
            title={`Population of ${r}, year by year`}
            label={`Population of region ${r} in both worlds`}
            a={popSeries(A, r)}
            b={popSeries(B, r)}
            height={220}
            markers={[{ x: 60, label: 'passes open' }]}
          />
          <div className="twin-chart">
            <p className="tc-title">First discoveries</p>
            <YearTracks
              tracks={[
                { name: `A ${ma.code}`, color: ma.color, items: firsts(A) },
                { name: `B ${mb.code}`, color: mb.color, dash: true, items: firsts(B) },
              ]}
            />
            <p className="micro faint">Upper track: world A; lower: world B. Each mark is a technology first discovered in the region.</p>
          </div>
        </div>
        {r3pair ? (
          <aside className="pr-note">
            <Claim kind="recorded" compact />
            <p>
              <b>Identical inputs, different centuries.</b> Region r3 read the control texts in both worlds; its twenty education prompts
              have identical hashes in the two runs, 20 of 20. It ended with {fmt(A.end.population.r3)} and {fmt(B.end.population.r3)} people.
              The only source of difference was the model’s own sampling and what followed from it. <Link to="/findings#d">Finding D →</Link>
            </p>
          </aside>
        ) : (
          <Caveat title="Not a controlled intervention">
            <p>
              These are two recorded histories of one region, not an experiment on it.{' '}
              {sameInputs
                ? 'The region’s own inputs match, but the rest of the world differs, and every model reply is a fresh draw.'
                : 'The region differs in its curriculum, its cognition or its branch, the rest of the world differs too, and every model reply is a fresh draw.'}{' '}
              Under hybrid cognition the same inputs alone gave region r3 136 and 40 people.
            </p>
          </Caveat>
        )}
      </div>
    </section>
  );
}

function Cognition({ pair, runs }: { pair: Pair; runs: Partial<Record<RunId, RunData>> }) {
  const sides = [pair.a, pair.b].map((id) => {
    const d = runs[id]!;
    const t = requestsByTier(d);
    const fam = situationsShare(d, 'famine');
    const laya: Record<string, number> = d.cognition.laya.belief_stance ?? {};
    return { id, d, m: RUN_BY_ID[id], t, fam, laya, local: localDecisions(d), ext: d.status.external_used };
  });
  const maxExt = Math.max(1, ...sides.map((s) => s.ext));
  return (
    <section className="wrap section" aria-labelledby="cog-title">
      <SectionTitle num="IV" kicker="Minds" id="cog-title">
        Who decided, and how often.
      </SectionTitle>
      <p className="muted cog-intro">
        Deterministic local rules decide most of life in every world. In the hybrid worlds a language model is asked at key moments —
        education, coming of age, institutions, famines, migration, leadership and a review each decade — within a cap of 600 requests per world. Laya, a small local model, ran only
        in shadow: it scored beliefs but never decided anything.
      </p>
      <div className="cog-pair">
        {sides.map((s, i) => (
          <article key={s.id} className={`cog-card side-${i ? 'b' : 'a'}`} style={{ ['--c' as string]: s.m.color }}>
            <p className="wc-side mono micro">World {i ? 'B' : 'A'}</p>
            <RunBadge run={s.id} short />
            <p className="cog-big">
              <span className="numeral">{fmt(s.ext)}</span>
              <span className="small muted">requests to the language model</span>
            </p>
            {s.ext > 0 ? (
              <>
                <StackBar label={`Requests by tier, ${s.m.code}`} max={maxExt} height={12} parts={TIERS.map((k) => ({ key: k, value: s.t[k], color: TIER_COLOR[k] }))} />
                <p className="cog-tiers micro mono">
                  {TIERS.filter((k) => s.t[k] > 0).map((k) => (
                    <span key={k}>
                      <span className="tier-sw" style={{ background: TIER_COLOR[k] }} aria-hidden="true" />
                      {k} {fmt(s.t[k])}
                    </span>
                  ))}
                </p>
              </>
            ) : (
              <p className="small muted">None: every choice was made by the local rules.</p>
            )}
            <dl className="cog-facts">
              <div>
                <dt>Decisions by local rules</dt>
                <dd className="tabular">{fmt(s.local)}</dd>
              </div>
              <div>
                <dt>Decision situations that were famines</dt>
                <dd className="tabular">
                  {fmt(s.fam.n)} of {fmt(s.fam.of)} · {fmt((100 * s.fam.n) / Math.max(1, s.fam.of), 1)} %
                </dd>
              </div>
              <div>
                <dt>Laya shadow evaluations</dt>
                <dd className="tabular">
                  {fmt(s.laya.shadow ?? 0)} <span className="faint">({fmt(s.laya.shadow_abstained ?? 0)} abstained)</span>
                </dd>
              </div>
              <div>
                <dt>Laya authoritative decisions</dt>
                <dd className="tabular">0</dd>
              </div>
            </dl>
          </article>
        ))}
      </div>
      <p className="micro faint">
        Tiers are service levels of one model family (luna, terra, sol; astra is sol at high effort). Laya’s shadow scores were never
        applied; no conflict situation reached it, so it made no authoritative decision in any world.{' '}
        <span className="mono">cognition</span> in each run.json.
      </p>
    </section>
  );
}

function EndTable({ pair }: { pair: Pair }) {
  const { data: cmp } = useComparison();
  if (!cmp) return null;
  const ma = RUN_BY_ID[pair.a],
    mb = RUN_BY_ID[pair.b];
  return (
    <section className="wrap section tight" aria-labelledby="end-title">
      <SectionTitle num="V" kicker="The end of the century" id="end-title">
        Fifteen measures, region by region.
      </SectionTitle>
      <ChartFrame
        title={`${ma.code} against ${mb.code}, every pre-registered measure`}
        sub="Each cell: world A / world B for one region. Counts over the century; policies as means over living adults at the end."
        claim={<Claim kind="metric" />}
        evidence={
          <Evidence
            spec={{
              id: 'universes-measures',
              title: 'The fifteen measures, by region and world',
              claim: 'metric',
              definition: 'Per-region measures computed by scripts/v3_compare.py over the whole horizon; policies at day 36,000.',
              runs: [pair.a, pair.b],
              timeRange: 'Years 1–100',
              source: <code>findings/comparison.json</code>,
              limitations: ['Values are recorded; a gap between two worlds is not by itself evidence of an effect.'],
              downloads: [{ label: 'comparison.json', path: 'findings/comparison.json' }],
            }}
          />
        }
      >
        <div className="table-wrap" tabIndex={0} role="region" aria-label="End states, scrollable">
          <table className="data-table end-table">
            <thead>
              <tr>
                <th scope="col">Measure</th>
                {REGIONS.map((r) => (
                  <th key={r} scope="col">
                    <span className="rdot" style={{ background: REGION_COLOR[r] }} aria-hidden="true" /> {r}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {MEASURES.map((k) => (
                <tr key={k}>
                  <th scope="row">{MEASURE_SHORT[k]}</th>
                  {REGIONS.map((r) => {
                    const va = regionValues(cmp, pair.a, r)?.[k] ?? null;
                    const vb = regionValues(cmp, pair.b, r)?.[k] ?? null;
                    const same = va === vb;
                    return (
                      <td key={r} className={same ? 'same' : undefined}>
                        <span className="ea">{fmtVal(k, va)}</span>
                        <span className="faint"> / </span>
                        <span className="eb">{fmtVal(k, vb)}</span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ChartFrame>
      <p className="micro faint">Greyed cells: the same value in both worlds.</p>
    </section>
  );
}

export default function Universes() {
  usePageMeta('Parallel Universes', 'Compare any two of the five completed Ethosutra worlds side by side: population, births, deaths, unions, trade, discoveries, policies and cognition, on one shared clock.');
  const [params, setParams] = useSearchParams();
  const a = idOf(params.get('a'), EXP);
  const b = idOf(params.get('b'), HYB);
  const pair: Pair = { a, b };
  const runs = useRunsData(ALL_RUNS);
  const years = useYearsData(ALL_RUNS);
  const dest = destination('/universes');
  const clock = useClockInstance(720, 3);
  const { tpl } = useLand();
  const { ensure, version } = useFrames([a, b]);
  useTheatreFrames(clock, ensure);
  const stageRef = useRef<HTMLDivElement>(null);
  useAutoplay(clock, stageRef, !!tpl && !!runs.byId);
  const set = (na: RunId, nb: RunId) => setParams({ a: slugOf(na), b: slugOf(nb) }, { replace: true, preventScrollReset: true });
  // Router updates render in a transition, so on this heavy page a quick second click can still see the previous
  // pair: read the pair from the address bar at click time.
  const current = (): Pair => {
    const q = new URLSearchParams(window.location.search);
    return { a: idOf(q.get('a'), EXP), b: idOf(q.get('b'), HYB) };
  };
  const note = pairNote(a, b);
  const diverge = useMemo(() => (runs.byId && a !== b ? firstDivergence(runs.byId[a]!, runs.byId[b]!) : null), [runs.byId, a, b]);
  const anyExploratory = RUN_BY_ID[a].exploratory || RUN_BY_ID[b].exploratory;
  const activePreset = PRESETS.find((p) => (p.a === a && p.b === b) || (p.a === b && p.b === a))?.key;

  return (
    <div className={`page universes-page${anyExploratory ? ' has-exploratory' : ''}`} style={{ ['--ca' as string]: RUN_BY_ID[a].color, ['--cb' as string]: RUN_BY_ID[b].color }}>
      <section className="universe-stage" aria-labelledby="uv-title">
        <div className="uv-head wrap full">
          <div className="uv-title">
            <nav aria-label="Breadcrumb" className="breadcrumbs">
              <Link to="/">Ethosutra</Link>
              <span aria-hidden="true">/</span>
              <span aria-current="page">Parallel Universes</span>
            </nav>
            <p className="eyebrow">{dest?.num ?? 'IV'} · Parallel Universes</p>
            <h1 id="uv-title">
              Two worlds, <em>one beginning.</em>
            </h1>
          </div>
          <div className="uv-intro">
            <p className="uv-lead">
              Five worlds were completed. All began from the same land, the same 120 founders and the same seed. Pick two, press play, and
              watch one beginning become two centuries.
            </p>
            <div className="presets" role="group" aria-label="Suggested comparisons">
              {PRESETS.map((p) => (
                <button key={p.key} type="button" className="preset" aria-pressed={activePreset === p.key} onClick={() => set(p.a, p.b)}>
                  <span className="preset-label">{p.label}</span>
                  <span className="preset-note micro">{p.note}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="wrap full" ref={stageRef}>
          <Theatre
            tpl={tpl}
            a={a}
            b={b}
            A={runs.byId?.[a]}
            B={runs.byId?.[b]}
            clock={clock}
            version={version}
            diverge={diverge}
            pickerA={<WorldPicker side="A" value={a} onChange={(id) => set(id, current().b)} />}
            pickerB={<WorldPicker side="B" value={b} onChange={(id) => set(current().a, id)} />}
            swap={
              <button
                type="button"
                className="swap btn small ghost"
                onClick={() => {
                  const c = current();
                  set(c.b, c.a);
                }}
                aria-label="Swap worlds A and B"
              >
                ⇄
              </button>
            }
            clockBar={<ClockBar clock={clock} label="Year" className="uv-clock" />}
          />
          <aside className={`pair-note kind-${note.kind}`}>
            <p className="pair-title">
              {note.kind === 'br' || anyExploratory ? <Claim kind="interpretation" compact label="exploratory" /> : <Claim kind="interpretation" compact />} {note.title}
            </p>
            <p className="pair-body">{note.body}</p>
          </aside>
          <p className="render-note micro uv-render">
            <Claim kind="recorded" compact /> Settlements (glow sized by their recorded people), people at work (dots coloured by
            activity), regional populations, open passes and first meetings are each world’s monthly frames and records. The relief,
            glow and arcs are drawn: every region is the same recorded land, and the path of a meeting is not recorded.
          </p>
        </div>
      </section>

      {runs.error && (
        <div className="wrap">
          <ErrorState error={runs.error} what="the run summaries" />
        </div>
      )}
      {!runs.byId ? (
        !runs.error && <Loading label="Opening five worlds" />
      ) : (
        <>
          <section className="wrap section worlds-section" aria-labelledby="w-title">
            <SectionTitle num="I" kicker="The two worlds" id="w-title">
              {diverge === null ? (a === b ? 'One world, twice.' : 'Two worlds that never parted.') : diverge <= 1 ? 'They part in the first year.' : `They part in year ${diverge}.`}
            </SectionTitle>
            <div className="worlds">
              <Reveal>
                <WorldCard id={a} d={runs.byId[a]!} side="A" />
              </Reveal>
              <div className="fork" aria-hidden="true">
                <svg viewBox="0 0 60 200" preserveAspectRatio="none">
                  <path d="M30 0 V70 C30 110 6 120 6 200" stroke="var(--ca)" strokeWidth="1.6" fill="none" />
                  <path d="M30 70 C30 110 54 120 54 200" stroke="var(--cb)" strokeWidth="1.6" strokeDasharray="5 4" fill="none" />
                  <circle cx="30" cy="70" r="4" fill="var(--gold)" />
                </svg>
                <span className="fork-label mono micro">{diverge === null ? 'no yearly difference' : (
                    <>
                      first difference
                      <br />
                      year {diverge}
                    </>
                  )}</span>
              </div>
              <Reveal delay={80}>
                <WorldCard id={b} d={runs.byId[b]!} side="B" />
              </Reveal>
            </div>
            <div className="mirror-table end-mirror">
              <div className="mt-head">
                <span style={{ color: RUN_BY_ID[a].color }}>A · {RUN_BY_ID[a].code}</span>
                <span />
                <span style={{ color: RUN_BY_ID[b].color }}>B · {RUN_BY_ID[b].code}</span>
              </div>
              {(
                [
                  ['Living at the end', (d: RunData) => d.end.total],
                  ['Born', (d: RunData) => total(d, 'births')],
                  ['Died', (d: RunData) => total(d, 'deaths')],
                  ['Unions', (d: RunData) => total(d, 'unions')],
                  ['Trade exchanges', (d: RunData) => total(d, 'trades')],
                  ['Institutions founded', (d: RunData) => total(d, 'institutions_founded')],
                  ['Distinct technologies', (d: RunData) => distinctTechs(d)],
                  ['Texts written', (d: RunData) => total(d, 'texts')],
                  ['Raids', (d: RunData) => d.raids.length],
                  ['Exchanges between peoples', (d: RunData) => d.contact.exchanges_between_peoples.length],
                ] as [string, (d: RunData) => number][]
              ).map(([label, f]) => {
                const va = f(runs.byId![a]!),
                  vb = f(runs.byId![b]!);
                return <MirrorRow key={label} label={label} a={va} b={vb} colorA={RUN_BY_ID[a].color} colorB={RUN_BY_ID[b].color} max={Math.max(1, va, vb)} dashB />;
              })}
            </div>
            <p className="micro faint">
              <Claim kind="recorded" compact /> Counts over the whole century from each run.json; bars are scaled row by row, so compare A with
              B, not one row with another.
            </p>
          </section>

          <Timeline pair={pair} runs={runs.byId} years={years.byId} diverge={diverge} clock={clock} />
          <ParallelRegion pair={pair} runs={runs.byId} />
          <Cognition pair={pair} runs={runs.byId} />
          <EndTable pair={pair} />

          <section className="wrap section tight">
            <Caveat title="What comparing two worlds cannot show">
              <ul>
                <li>Each world is one history. A gap between two worlds is not, by itself, an effect of what differs between them.</li>
                <li>
                  The pre-registered contrasts compare the experiment with the range of the six neutral regions, not with one region at a time;
                  they are on <Link to="/findings">the findings page</Link>.
                </li>
                <li>The local-rules worlds grow to 2,276 people and the hybrid worlds stay near 300; chance moves small populations further.</li>
                <li>The contact branch is exploratory and carries the resume defect; it is never a baseline.</li>
              </ul>
            </Caveat>
          </section>
        </>
      )}
    </div>
  );
}
