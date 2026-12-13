import { Link } from 'react-router';
import { scaleLinear } from 'd3-scale';
import { usePageMeta } from '../components/Layout';
import { Caveat, ErrorState, Loading, Reveal, SectionTitle } from '../components/Bits';
import { Claim } from '../components/Claim';
import { Evidence } from '../components/Evidence';
import { ChartFrame, DataTable, LineChart } from '../charts/core';
import { destination } from '../lib/site';
import { CURRICULA, CURRICULUM_ORDER, REGION_COLOR, REGION_OF_CURRICULUM, REGIONS, RUN_BY_ID, type RunId } from '../lib/runs';
import { fmt } from '../lib/format';
import type { RunData } from '../lib/data';
import { YEARS_0_100, popSeries, rangeBand, useRunsData } from './compare/data';
import { SixLands } from './civilizations/SixLands';
import '../styles/pages/civilizations.css';

const WORLDS: RunId[] = ['v3-chronicles-002', 'v3-null-hybrid', 'v3-chronicles-local', 'v3-chronicles-002-contact'];

function TwinSpark({ a, b, color, max }: { a: number[]; b: number[]; color: string; max: number }) {
  const w = 150,
    h = 44;
  const x = scaleLinear().domain([0, a.length - 1]).range([2, w - 2]);
  const y = scaleLinear().domain([0, max]).range([h - 3, 3]);
  const d = (s: number[]) => s.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  return (
    <svg width={w} height={h} aria-hidden="true" className="twin-spark">
      <path d={d(b)} fill="none" stroke="rgba(241,235,221,0.45)" strokeWidth={1.2} strokeDasharray="3 2" />
      <path d={d(a)} fill="none" stroke={color} strokeWidth={1.8} strokeLinejoin="round" />
    </svg>
  );
}

function PeopleIndex({ runs }: { runs: Partial<Record<RunId, RunData>> }) {
  const exp = runs['v3-chronicles-002']!;
  const neu = runs['v3-null-hybrid']!;
  const max = Math.max(...REGIONS.flatMap((r) => [...popSeries(exp, r), ...popSeries(neu, r)]));
  return (
    <ol className="peoples-index">
      {CURRICULUM_ORDER.map((c, i) => {
        const r = REGION_OF_CURRICULUM[c];
        const meta = CURRICULA[c];
        return (
          <Reveal as="li" key={c} delay={i * 60}>
            <Link to={`/civilizations/${c}`} className="people-plate" style={{ ['--c' as string]: REGION_COLOR[r] }}>
              <span className="pp-glyph" aria-hidden="true">
                {meta.glyph}
              </span>
              <span className="pp-main">
                <span className="pp-region">
                  <span className="rdot" aria-hidden="true" /> region {r}
                </span>
                <span className="pp-name">
                  The <em>{meta.adjective}</em> curriculum
                </span>
                <span className="pp-src">{meta.sources}</span>
              </span>
              <span className="pp-ends" aria-label={`End population of region ${r}`}>
                {WORLDS.map((w) => {
                  const d = runs[w];
                  const m = RUN_BY_ID[w];
                  return (
                    <span key={w} className={`pp-end${m.exploratory ? ' exploratory' : ''}`}>
                      <span className="pp-end-code">{m.code}</span>
                      <span className="pp-end-n numeral">{d ? fmt(d.end.population[r]) : '—'}</span>
                      <span className="pp-end-name">{m.curricula === 'control' && c !== 'control' ? 'control here' : m.short}</span>
                    </span>
                  );
                })}
              </span>
              <span className="pp-spark">
                <TwinSpark a={popSeries(exp, r)} b={popSeries(neu, r)} color={REGION_COLOR[r]} max={max} />
                <span className="micro faint">year 0 → 100 · solid: experiment · dashed: neutral world, same region</span>
              </span>
              <span className="pp-go" aria-hidden="true">
                →
              </span>
            </Link>
          </Reveal>
        );
      })}
    </ol>
  );
}

function SmallMultiples({ runs }: { runs: Partial<Record<RunId, RunData>> }) {
  const exp = runs['v3-chronicles-002']!;
  const neu = runs['v3-null-hybrid']!;
  const band = rangeBand(REGIONS.map((r) => popSeries(neu, r)));
  const yMax = Math.max(...REGIONS.flatMap((r) => [...popSeries(exp, r), ...popSeries(neu, r)]));
  return (
    <ChartFrame
      title="Six populations, each beside the same region of the neutral world"
      sub="Population by residence from year 0 to the end state at day 36,000. The grey band is the range of all six neutral regions, every one of which studied the control curriculum."
      claim={<Claim kind="recorded" />}
      evidence={
        <Evidence
          spec={{
            id: 'peoples-population',
            title: 'Population of each region over the century',
            claim: 'recorded',
            definition: 'Living people resident in the region: year 0 is the 20 founders; years 1–99 are the recorded year-end summaries (year.summary events); year 100 is the end state at day 36,000 (last checkpoint).',
            runs: ['v3-chronicles-002', 'v3-null-hybrid'],
            timeRange: 'Day 0 to day 36,000 (years 0–100)',
            source: (
              <>
                <code>runs/&lt;run&gt;/run.json</code> → <code>annual.summary[r].population</code> and <code>end.population</code>
              </>
            ),
            limitations: [
              'One history per region. Differences of this size also arose between neutral regions that studied the same curriculum.',
              'A year-end summary may differ from the same-day checkpoint by one or two people (they are recorded at different moments of the day).',
            ],
            downloads: [
              { label: 'Experiment run.json', path: 'runs/v3-chronicles-002/run.json' },
              { label: 'Neutral run.json', path: 'runs/v3-null-hybrid/run.json' },
            ],
          }}
        />
      }
      table={
        <DataTable
          rows={REGIONS}
          caption="Population at years 0, 25, 50, 75 and 100 (end state)."
          columns={[
            { key: 'r', label: 'Region', value: (r) => `${r} · ${CURRICULA[CURRICULUM_ORDER[REGIONS.indexOf(r)]!].adjective}` },
            ...[0, 25, 50, 75, 100].flatMap((yr) => [
              { key: `e${yr}`, label: `002 y${yr}`, value: (r: (typeof REGIONS)[number]) => fmt(popSeries(exp, r)[yr]) },
              { key: `n${yr}`, label: `HYB y${yr}`, value: (r: (typeof REGIONS)[number]) => fmt(popSeries(neu, r)[yr]) },
            ]),
          ]}
        />
      }
    >
      <div className="multiples">
        {REGIONS.map((r, k) => {
          const c = CURRICULUM_ORDER[k]!;
          return (
            <div key={r} className="multiple">
              <p className="multiple-title">
                <span className="rdot" style={{ ['--c' as string]: REGION_COLOR[r] }} aria-hidden="true" /> <b>{r}</b> {CURRICULA[c].adjective}
              </p>
              <LineChart
                label={`Region ${r}: experiment (${CURRICULA[c].adjective}) and neutral world population, years 0–100`}
                x={YEARS_0_100}
                height={170}
                yMax={yMax}
                xTicks={[0, 50, 100]}
                endLabels={false}
                series={[
                  { id: 'band', label: 'neutral range', color: 'rgba(241,235,221,0.9)', values: YEARS_0_100.map(() => null), band },
                  { id: 'hyb', label: `HYB ${r} (control)`, color: 'rgba(241,235,221,0.6)', values: popSeries(neu, r), dash: '4 3', width: 1.4 },
                  { id: 'exp', label: `002 ${r} (${CURRICULA[c].adjective})`, color: REGION_COLOR[r], values: popSeries(exp, r) },
                ]}
              />
              <p className="multiple-end micro">
                <span>
                  002 <b>{fmt(exp.end.population[r])}</b>
                </span>
                <span>
                  HYB <b>{fmt(neu.end.population[r])}</b>
                </span>
              </p>
            </div>
          );
        })}
      </div>
    </ChartFrame>
  );
}

export default function Civilizations() {
  const d = destination('/civilizations')!;
  usePageMeta(d.title, d.description);
  const { byId, error, loading } = useRunsData(WORLDS);

  return (
    <div className="page civ-index">
      <nav aria-label="Breadcrumb" className="breadcrumbs wrap full civ-crumbs">
        <Link to="/">Ethosutra</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{d.title}</span>
      </nav>
      <SixLands runs={byId ?? {}} num={d.num} title={d.title} />
      {error && (
        <div className="wrap">
          <ErrorState error={error} what="the run summaries" />
        </div>
      )}

      <section className="wrap section tight" aria-labelledby="same-land">
        <h2 id="same-land" className="sr-only">
          Same land, different reading
        </h2>
        <div className="three-pillars">
          <div>
            <p className="eyebrow plain">Same land</p>
            <p>
              Every region is a copy of one 32 × 32 template — the same mountains, rivers, fertile plains and founding
              site. The same droughts, harsh winters and epidemics struck all six.
            </p>
          </div>
          <div>
            <p className="eyebrow plain">Same founders</p>
            <p>
              Founders p0001–p0020 are the same twenty people in every region of every world: the same names, sexes,
              ages, traits and skills. Bovi is founder 11 everywhere.
            </p>
          </div>
          <div>
            <p className="eyebrow plain">Different reading</p>
            <p>
              On day 0 each founder studied four passages from one curriculum’s pool and wrote a first reflection. A
              curriculum could reach the world only through what the language model wrote for them.
            </p>
          </div>
        </div>
        <p className="small muted note-neutral">
          <Claim kind="recorded" compact /> The labels below are the curricula of <b>the experiment</b> (
          <code>v3-chronicles-002</code>) and of the exploratory contact branch. In the neutral world (<code>v3-null-hybrid</code>)
          and the local neutral world (<code>v3-null-local</code>) every region studied the control curriculum. Under local rules
          alone the curricula changed nothing: no rule reads belief text.
        </p>
      </section>

      <section className="wrap full section tight" aria-labelledby="idx-title">
        <SectionTitle kicker="What each people read" id="idx-title">
          Six curricula, four worlds, one index.
        </SectionTitle>
        {loading && !byId && <Loading />}
        {byId && <PeopleIndex runs={byId} />}
        <p className="micro faint index-key">
          End population by world: <b>002</b> the experiment · <b>HYB</b> the neutral world (control curriculum in that region) ·{' '}
          <b>LOC</b> the local twin (local rules only) · <b>BR</b> the exploratory contact branch, never a baseline.
        </p>
      </section>

      {byId && (
        <section className="wrap full section tight" aria-labelledby="sm-title">
          <SectionTitle kicker="A century, six times" id="sm-title">
            Each people against a world where everyone read the same thing.
          </SectionTitle>
          <SmallMultiples runs={byId} />
        </section>
      )}

      <section className="wrap section tight">
        <div className="split">
          <Caveat title="How not to read these six histories">
            <p>
              Colours identify regions, not traditions, and the order is the region order r1–r6, not a ranking. Each people
              is a single history. Six societies that all studied the control curriculum ended with 15 to 93 people, and
              the region that read the same control curriculum in both model-driven worlds ended with 136 in one and 40 in
              the other. By the rules fixed before the run, the population differences between the curricula are
              compatible with chance.
            </p>
            <p>
              Nothing here describes real traditions, religions or peoples. These are artificial societies exposed to
              selected public-domain literature, whose every word was written by one language model.
            </p>
          </Caveat>
          <div className="prose">
            <p>
              Each page follows one region of the experiment through its century: what its founders read, what the model
              wrote for them on the first day, its families, food, trade, institutions and discoveries, its recorded
              policies, and how it compares with the same region of the neutral world.
            </p>
            <p>
              <Link to="/findings">Read the findings</Link> for what the comparison rules conclude, or{' '}
              <Link to="/universes">compare whole worlds</Link>.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}

