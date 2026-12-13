import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { usePageMeta } from '../components/Layout';
import { Caveat, ErrorState, Loading, ModelQuote, PageHero, Reveal, RunBadge, SectionTitle } from '../components/Bits';
import { Claim } from '../components/Claim';
import { Evidence, Cite } from '../components/Evidence';
import { BarRows, ChartFrame, DataTable, LegendItem, LineChart } from '../charts/core';
import { useData, runPath, sum, type ConversationsFile, type PeopleIndex, type Reply, type RunData, type YearsData } from '../lib/data';
import { CURRICULA, CURRICULUM_ORDER, REGION_COLOR, REGION_OF_CURRICULUM, REGIONS, RUN_BY_ID, type Curriculum, type Region, type RunId } from '../lib/runs';
import { fmt, techName } from '../lib/format';
import { DECADE_LABELS, POLICY_MEASURES, MEASURE_SHORT, YEARS_0_100, decades, deathsByCause, distinctTechs, fmtVal, popSeries, rangeBand, regionValues, total, useComparison, useContrasts, useRunsData, useYearsData, CAUSES, type MeasureKey } from './compare/data';
import { CauseLegend, DecadeColumns, StackBar, YearTracks } from './compare/charts';
import { STORIES } from './compare/stories';
import { CivStage } from './civilizations/CivStage';
import '../styles/pages/civilizations.css';

const EXP: RunId = 'v3-chronicles-002';
const HYB: RunId = 'v3-null-hybrid';
const LOC: RunId = 'v3-chronicles-local';
const BR: RunId = 'v3-chronicles-002-contact';
const RUN_IDS: RunId[] = [EXP, HYB, LOC, BR];
const NEUTRAL_GREY = 'rgba(241,235,221,0.62)';

interface CurriculaFile {
  sources: { id: string; treatment: string; stratum: string; work: string; author: string; translator: string; edition: string; published: number; license: string; urls: string[] }[];
  passages: Record<string, { treatment: string; source: string; locator: string; words: number; text: string }>;
  assignments: Record<string, Record<Region, Record<string, string[]>>>;
  treatments: Record<string, { strata: Record<string, { quota: number; eligible: number; selected: number }>; selected: number; mean_words: number }>;
  protocol: { pool_size: number; sampling: string };
}

const isCurriculum = (x: string | undefined): x is Curriculum => !!x && (CURRICULUM_ORDER as string[]).includes(x);

/** What each people read, as a phrase for the page title. Names the texts, never the people. */
const READ_PHRASE: Record<Curriculum, string> = {
  stoic: 'the Stoics',
  buddhist: 'the Buddha’s sayings and dialogues',
  control: 'astronomy',
  dharmic: 'the Gita',
  confucian: 'Confucius and Mencius',
  machiavellian: 'Machiavelli',
};
const lowerLead = (s: string) => s.replace(/^(The|Descriptive)\b/, (m) => m.toLowerCase());

function Passage({ p, sourceTitle }: { p: CurriculaFile['passages'][string]; sourceTitle: string }) {
  const [open, setOpen] = useState(false);
  const long = p.text.length > 520;
  const text = !long || open ? p.text : `${p.text.slice(0, 480).replace(/\s+\S*$/, '')} …`;
  return (
    <figure className="passage">
      <blockquote>
        {text.split(/\n+/).map((line, i) => (
          <p key={i}>{line}</p>
        ))}
      </blockquote>
      <figcaption>
        <span className="passage-src">{sourceTitle}</span> <span className="passage-loc">{p.locator}</span> · {p.words} words
        {long && (
          <button type="button" className="btn small ghost" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
            {open ? 'Shorter' : 'Read all'}
          </button>
        )}
      </figcaption>
    </figure>
  );
}

function Reading({ c, r, cur }: { c: Curriculum; r: Region; cur: CurriculaFile }) {
  const sources = cur.sources.filter((s) => s.treatment === c);
  const srcById = Object.fromEntries(cur.sources.map((s) => [s.id, s]));
  const t = cur.treatments[c];
  const bovi = cur.assignments[EXP]?.[r]?.[`${r}-p0011`] ?? [];
  return (
    <section className="parchment section reading" aria-labelledby="reading-title">
      <div className="wrap">
        <div className="split">
          <div>
            <p className="eyebrow">I · What they read</p>
            <h2 id="reading-title">
              Four passages each, from a pool of <em>{t?.selected ?? 150}</em>.
            </h2>
            <p className="muted">
              Every founder of region {r} studied four passages drawn from the {CURRICULA[c].adjective} pool on day 0. The pool was
              sampled systematically in document order from public-domain translations
              {t ? `, ${Object.keys(t.strata).length} strata, ${Math.round(t.mean_words)} words per passage on average` : ''}.
              The passages reached the world only through the education prompt.
            </p>
            <h3 className="reading-h">Sources</h3>
            <ul className="source-list">
              {sources.map((s) => (
                <li key={s.id}>
                  <span className="src-work">{s.work}</span>
                  <span className="src-meta">
                    {s.author ? `${s.author}. ` : ''}
                    {s.translator ? `Tr. ${s.translator}. ` : ''}
                    {s.edition ? `${s.edition}, ` : ''}
                    {s.published}. {s.license}
                  </span>
                </li>
              ))}
            </ul>
            {c === 'control' && (
              <p className="small muted">
                The control curriculum is descriptive astronomy of the same era as the other translations: a matched reading load
                with no moral teaching. It is not offered as an example of scientific education, and nothing here shows that it
                helped.
              </p>
            )}
          </div>
          <div>
            <p className="eyebrow plain">The four passages Bovi, founder 11, read in region {r}</p>
            {bovi.map((pid) => {
              const p = cur.passages[pid];
              if (!p) return null;
              const s = srcById[p.source];
              return <Passage key={pid} p={p} sourceTitle={s ? `${s.work}${s.translator ? ` (tr. ${s.translator})` : ''}` : p.source} />;
            })}
            <p className="micro reading-note">
              <Claim kind="recorded" compact /> Assignment recomputed from the run’s seed with the project’s own code; texts as stored in
              the corpus, unedited.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function FirstReflections({ r, conv }: { r: Region; conv: ConversationsFile }) {
  const ed = conv.replies.filter((x) => x.category === 'education' && x.region === r);
  const pick = ['p0001', 'p0011', 'p0020'].map((p) => ed.find((x) => x.person === `${r}-${p}`)).filter((x): x is Reply => !!x);
  const beliefs = ed.flatMap((x) => x.beliefs.slice(0, 1).map((b) => ({ ...b, who: x.name ?? x.person }))).slice(0, 5);
  return (
    <section className="wrap section" aria-labelledby="refl-title">
      <SectionTitle num="II" kicker="What the model wrote for them" id="refl-title">
        On the first day, each founder wrote a reflection and their first beliefs.
      </SectionTitle>
      <div className="split rev">
        <div>
          {pick.map((x) => (
            <ModelQuote key={x.id} id={x.id} who={`${x.name ?? x.person}, ${x.person}`} tier={x.tier} run={EXP} seq={x.seq}>
              {x.reflection}
            </ModelQuote>
          ))}
        </div>
        <div>
          <h3 className="h-small">First beliefs, as recorded</h3>
          <ul className="belief-list">
            {beliefs.map((b, i) => (
              <li key={i}>
                <span className="belief-text">“{b.text}”</span>
                <span className="belief-meta">
                  {b.who} · confidence {b.confidence} of 5
                </span>
              </li>
            ))}
          </ul>
          <Caveat title="Whose words these are">
            <p>
              Every reflection and belief here was written by one language model (gpt-5.6-luna, the Luna tier) when asked to decide for a
              simulated founder. The founders’ first reflections are close in theme whatever the curriculum: every person speaks
              through the same assistant model, and how far that shared voice flattens the curricula was not measured.
            </p>
          </Caveat>
        </div>
      </div>
    </section>
  );
}

function Founders({ r, idx }: { r: Region; idx: PeopleIndex }) {
  const rows = idx.rows.filter((x) => x[0].startsWith(`${r}-`) && x[10] & 1);
  const W = 100;
  return (
    <section className="wrap section tight" aria-labelledby="founders-title">
      <SectionTitle num="III" kicker="The founders" id="founders-title">
        Twenty people, the same in every region.
      </SectionTitle>
      <p className="muted small founders-intro">
        Each line is a founder’s life in this region of the experiment, from the founding (year 0) to death. The same twenty
        founders — same names, ages, traits and skills — began every region of every world.
      </p>
      <div className="fl-row fl-head mono micro faint" aria-hidden="true">
        <span className="fl-name">Founder</span>
        <span className="fl-meta">sex · age</span>
        <span className="fl-track">life in this region, year 0 to 100</span>
        <span className="fl-out">children · how the life ended</span>
      </div>
      <ol className="founder-lives" aria-label={`Founders of region ${r} in the experiment`}>
        {rows.map((x) => {
          const [id, name, sex, , birth, death, cause, , , children, , age] = x;
          const ageAtFounding = Math.floor(-birth / 360);
          const end = death === null ? 100 : Math.min(100, death / 360);
          return (
            <li key={id}>
              <Link to={`/people/experiment/${id}`} className="fl-row" style={{ ['--c' as string]: REGION_COLOR[r] }}>
                <span className="fl-name">
                  {name} <span className="faint mono">{id.slice(3)}</span>
                </span>
                <span className="fl-meta mono">
                  {sex === 0 ? 'f' : 'm'} · {ageAtFounding}
                </span>
                <span className="fl-track" aria-hidden="true">
                  <span className="fl-life" style={{ width: `${(100 * end) / W}%` }} />
                </span>
                <span className="fl-out small">
                  {children > 0 ? <b>{children}</b> : <span className="faint">0</span>}
                  <span className="faint"> · </span>
                  {death === null ? 'alive at the end' : `${idx.causes[cause ?? -1] ?? 'died'} at ${age}, year ${Math.floor(death / 360) + 1}`}
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
      <div className="fl-axis mono micro faint" aria-hidden="true">
        <span>year 0</span>
        <span>50</span>
        <span>100</span>
      </div>
    </section>
  );
}

function PopulationSection({ r, c, runs }: { r: Region; c: Curriculum; runs: Partial<Record<RunId, RunData>> }) {
  const exp = runs[EXP]!,
    neu = runs[HYB]!;
  const band = rangeBand(REGIONS.map((g) => popSeries(neu, g)));
  const e = popSeries(exp, r),
    n = popSeries(neu, r);
  const peak = Math.max(...e);
  const peakYear = e.indexOf(peak);
  return (
    <section className="wrap section tight" aria-labelledby="pop-title">
      <SectionTitle num="IV" kicker="A century" id="pop-title">
        From twenty to {fmt(exp.end.population[r])}.
      </SectionTitle>
      <ChartFrame
        title={`Population of region ${r}, year 0 to 100`}
        sub={`The ${CURRICULA[c].adjective} people of the experiment, beside the same region of the neutral world (control curriculum) and the range of all six neutral regions. Peak: ${peak} in year ${peakYear}.`}
        claim={<Claim kind="recorded" />}
        evidence={
          <Evidence
            spec={{
              id: `civ-${c}-population`,
              title: `Population of region ${r}`,
              claim: 'recorded',
              definition: 'Living people resident in the region: 20 founders at year 0, the year-end summaries for years 1–99, the end state at day 36,000 for year 100.',
              runs: [EXP, HYB],
              timeRange: 'Years 0–100',
              source: (
                <>
                  <code>annual.summary.{r}.population</code> and <code>end.population.{r}</code> in each run.json
                </>
              ),
              limitations: [
                'The neutral range is one draw of chance (six regions), not its distribution; a seventh region would fall outside it by chance with probability 2/7.',
                'Year-end summaries can differ from the same-day checkpoint by one or two people.',
              ],
              downloads: [{ label: 'run.json', path: runPath(EXP, 'run.json') }],
            }}
          />
        }
        legend={
          <>
            <LegendItem color={REGION_COLOR[r]} label={`002 ${r} · ${CURRICULA[c].adjective}`} />
            <LegendItem color={NEUTRAL_GREY} dash label={`HYB ${r} · control`} />
            <span className="item">
              <span className="band-sw" aria-hidden="true" /> range of the six neutral regions
            </span>
          </>
        }
        table={
          <DataTable
            rows={[0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]}
            columns={[
              { key: 'y', label: 'Year', value: (y) => y },
              { key: 'e', label: `002 ${r}`, value: (y) => fmt(e[y]) },
              { key: 'n', label: `HYB ${r}`, value: (y) => fmt(n[y]) },
              { key: 'lo', label: 'neutral min', value: (y) => fmt(band[y]?.[0]) },
              { key: 'hi', label: 'neutral max', value: (y) => fmt(band[y]?.[1]) },
            ]}
          />
        }
      >
        <LineChart
          label={`Population of region ${r} in the experiment and the neutral world`}
          x={YEARS_0_100}
          height={300}
          xTicks={[0, 20, 40, 60, 80, 100]}
          markers={[{ x: 60, label: 'passes open' }]}
          series={[
            { id: 'band', label: 'neutral range', color: 'rgba(241,235,221,0.9)', values: YEARS_0_100.map(() => null), band },
            { id: 'n', label: `HYB ${r}`, color: NEUTRAL_GREY, values: n, dash: '5 4', width: 1.5 },
            { id: 'e', label: `002 ${r}`, color: REGION_COLOR[r], values: e, width: 2.4 },
          ]}
        />
      </ChartFrame>
      <div className="outcome-strip">
        {RUN_IDS.map((w) => {
          const d = runs[w];
          const m = RUN_BY_ID[w];
          return (
            <div key={w} className={`os-cell${m.exploratory ? ' exploratory' : ''}`} style={{ ['--c' as string]: m.color }}>
              <RunBadge run={w} short />
              <span className="numeral">{d ? fmt(d.end.population[r]) : '—'}</span>
              <span className="small muted">
                {m.title}
                {m.curricula === 'control' ? ' (control here)' : ''}
              </span>
            </div>
          );
        })}
      </div>
      <p className="micro faint">
        Under local rules alone the curricula changed nothing — no rule reads belief text — so the local twin’s {fmt(runs[LOC]?.end.population[r])} is the
        same history as the local neutral world’s. The contact branch is exploratory and never a baseline.
      </p>
    </section>
  );
}

function LifeAndDeath({ r, runs }: { r: Region; runs: Partial<Record<RunId, RunData>> }) {
  const exp = runs[EXP]!,
    neu = runs[HYB]!;
  const bE = decades(exp.annual.births[r]),
    dE = decades(exp.annual.deaths[r]);
  const ce = deathsByCause(exp, r),
    cn = deathsByCause(neu, r);
  const causes = CAUSES.filter((k) => (ce[k] ?? 0) + (cn[k] ?? 0) > 0);
  const max = Math.max(sum(Object.values(ce)), sum(Object.values(cn)));
  return (
    <section className="wrap section tight" aria-labelledby="life-title">
      <SectionTitle num="V" kicker="Births, deaths and their causes" id="life-title">
        {fmt(total(exp, 'births', r))} born, {fmt(total(exp, 'deaths', r))} died.
      </SectionTitle>
      <div className="split even">
        <ChartFrame
          title="Births and deaths by decade"
          sub={`Region ${r} of the experiment. Hover a decade for the counts.`}
          claim={<Claim kind="recorded" compact />}
          legend={
            <>
              <LegendItem color={REGION_COLOR[r]} label="births" />
              <LegendItem color="var(--danger)" label="deaths" />
            </>
          }
          table={
            <DataTable
              rows={DECADE_LABELS.map((l, i) => ({ l, b: bE[i], d: dE[i] }))}
              columns={[
                { key: 'l', label: 'Years', value: (x) => x.l },
                { key: 'b', label: 'Births', value: (x) => x.b },
                { key: 'd', label: 'Deaths', value: (x) => x.d },
              ]}
            />
          }
        >
          <DecadeColumns a={bE} b={dE} labels={DECADE_LABELS} colorA={REGION_COLOR[r]} colorB="#d27a62" nameA="births" nameB="deaths" />
        </ChartFrame>
        <ChartFrame
          title="Causes of death over the century"
          sub={`Region ${r}: the experiment against the same region of the neutral world. Bar length is the number of deaths.`}
          claim={<Claim kind="recorded" compact />}
          evidence={
            <Evidence
              spec={{
                id: `civ-${r}-causes`,
                title: `Causes of death in region ${r}`,
                claim: 'recorded',
                definition: 'Count of person.died events in the region by recorded cause, years 1–100.',
                runs: [EXP, HYB],
                timeRange: 'Years 1–100',
                source: (
                  <>
                    <code>annual.deaths_by_cause.{r}</code> in run.json
                  </>
                ),
                limitations: ['Causes are the engine’s categories; “starvation” and “hunger” are separate recorded causes.'],
              }}
            />
          }
          table={
            <DataTable
              rows={causes as string[]}
              columns={[
                { key: 'c', label: 'Cause', value: (k) => k },
                { key: 'e', label: `002 ${r}`, value: (k) => ce[k] ?? 0 },
                { key: 'n', label: `HYB ${r}`, value: (k) => cn[k] ?? 0 },
              ]}
            />
          }
        >
          <div className="cause-bars">
            <div>
              <p className="cb-label mono micro">
                002 {r} · {fmt(sum(Object.values(ce)))}
              </p>
              <StackBar label={`Experiment ${r} deaths by cause`} max={max} parts={causes.map((k) => ({ key: k, value: ce[k] ?? 0 }))} />
            </div>
            <div>
              <p className="cb-label mono micro">
                HYB {r} · {fmt(sum(Object.values(cn)))}
              </p>
              <StackBar label={`Neutral ${r} deaths by cause`} max={max} parts={causes.map((k) => ({ key: k, value: cn[k] ?? 0 }))} />
            </div>
          </div>
          <CauseLegend causes={causes as string[]} />
        </ChartFrame>
      </div>
    </section>
  );
}

function Families({ r, runs, years }: { r: Region; runs: Partial<Record<RunId, RunData>>; years: Partial<Record<RunId, YearsData>> }) {
  const exp = runs[EXP]!,
    neu = runs[HYB]!;
  const lines = exp.lineages
    .filter((l) => l.founder.startsWith(`${r}-`))
    .sort((a, b) => b.descendants_living_at_end - a.descendants_living_at_end || b.descendants_born - a.descendants_born)
    .slice(0, 6);
  const yE = years[EXP]?.regions[r];
  const last = (yE?.alive.length ?? 101) - 1;
  const unp = yE?.unpartnered_16_45[last] ?? null;
  const ns = yE?.not_seeking_partner[last] ?? null;
  const alive = exp.end.population[r];
  return (
    <section className="wrap section tight" aria-labelledby="fam-title">
      <SectionTitle num="VI" kicker="Families" id="fam-title">
        {fmt(total(exp, 'unions', r))} unions; the largest family lines.
      </SectionTitle>
      <div className="split">
        <div className="stat-row">
          <div className="stat">
            <span className="numeral">{fmt(total(exp, 'unions', r))}</span>
            <span className="label">unions formed in the experiment (neutral world, same region: {fmt(total(neu, 'unions', r))})</span>
          </div>
          <div className="stat">
            <span className="numeral">{fmt(Math.max(...exp.annual.summary[r].max_generation, 0))}</span>
            <span className="label">deepest generation reached by year 99</span>
          </div>
          <div className="stat">
            <span className="numeral">{ns === null ? '—' : `${fmt(ns, ns % 1 ? 1 : 0)}%`}</span>
            <span className="label">
              of {unp ?? 0} unpartnered adults aged 16–45 not seeking a partner at the end
            </span>
          </div>
        </div>
        <ChartFrame
          title="The largest founder lines"
          sub={`Descendants of each founder alive at the end, out of ${fmt(alive)} people. Lines overlap: a child has two founder ancestors.`}
          claim={<Claim kind="metric" compact />}
          evidence={
            <Evidence
              spec={{
                id: `civ-${r}-lineages`,
                title: `Founder lines of region ${r}`,
                claim: 'metric',
                definition: 'For each founder: children, descendants ever born, and descendants alive at the end state, following every recorded parent link (a person has up to two parents).',
                runs: [EXP],
                timeRange: 'Day 0 to day 36,000',
                source: (
                  <>
                    <code>lineages</code> in run.json (the evidence script’s own computation)
                  </>
                ),
                limitations: ['Counts overlap between founders who share descendants; they do not sum to the population.'],
              }}
            />
          }
        >
          <BarRows
            max={Math.max(alive, ...lines.map((l) => l.descendants_living_at_end))}
            rows={lines.map((l) => ({
              key: l.founder,
              label: (
                <Link to={`/people/experiment/${l.founder}`}>
                  {l.name} <span className="faint mono">{l.founder.slice(3)}</span>
                </Link>
              ),
              value: l.descendants_living_at_end,
              color: REGION_COLOR[r],
              note: `${l.children} children · ${l.descendants_born} born`,
            }))}
          />
          {r === 'r3' && (
            <p className="small muted bovi-link">
              Bovi’s twelve children in this world, and none in the other: <Link to="/bovi">follow the butterfly effect →</Link>
            </p>
          )}
        </ChartFrame>
      </div>
    </section>
  );
}

function TradeAndInstitutions({ r, runs }: { r: Region; runs: Partial<Record<RunId, RunData>> }) {
  const exp = runs[EXP]!,
    neu = runs[HYB]!;
  const inst = exp.institutions.filter((i) => i.region === r);
  const tE = decades(exp.annual.trades[r]),
    tN = decades(neu.annual.trades[r]);
  return (
    <section className="section tight" aria-labelledby="inst-title">
      <div className="wrap">
        <SectionTitle num="VII" kicker="Trade and institutions" id="inst-title">
          {fmt(total(exp, 'trades', r))} trade exchanges; {inst.length} institutions.
        </SectionTitle>
        <ChartFrame
          title="Trade exchanges by decade"
          sub={`Within-people exchanges at the trade venue, region ${r}: the experiment against the neutral world (${fmt(total(neu, 'trades', r))} in all).`}
          claim={<Claim kind="recorded" compact />}
          legend={
            <>
              <LegendItem color={REGION_COLOR[r]} label={`002 ${r}`} />
              <LegendItem color={NEUTRAL_GREY} label={`HYB ${r}`} />
            </>
          }
          table={
            <DataTable
              rows={DECADE_LABELS.map((l, i) => ({ l, e: tE[i], n: tN[i] }))}
              columns={[
                { key: 'l', label: 'Years', value: (x) => x.l },
                { key: 'e', label: `002 ${r}`, value: (x) => x.e },
                { key: 'n', label: `HYB ${r}`, value: (x) => x.n },
              ]}
            />
          }
        >
          <DecadeColumns a={tE} b={tN} labels={DECADE_LABELS} colorA={REGION_COLOR[r]} colorB={NEUTRAL_GREY} nameA={`002 ${r}`} nameB={`HYB ${r}`} height={150} />
        </ChartFrame>
      </div>
      <div className="parchment register-wrap">
        <div className="wrap">
          <p className="eyebrow">The register of institutions</p>
          <p className="muted small register-intro">
            Names, purposes and provisions as recorded when each institution was founded. Most were proposed in a model reply
            (source <code>deliberation</code>); small circles came from the local rules.
          </p>
          <ol className="register">
            {inst.map((i) => (
              <li key={i.iid}>
                <div className="reg-head">
                  <span className="reg-year mono">year {i.year}</span>
                  <span className="reg-name">{i.name ?? i.iid}</span>
                  <Cite code="002" seq={i.seq} />
                </div>
                {i.purpose && <p className="reg-purpose">“{i.purpose}”</p>}
                <p className="reg-meta">
                  Founded by {i.founder_name ?? i.founder} · {i.members} members
                  {i.provisions && i.provisions.length > 0 ? ` · provisions: ${i.provisions.join(', ')}` : ''}
                  {i.leadership ? ` · leadership: ${i.leadership}` : ''}
                  {i.source ? ` · source: ${i.source}` : ''}
                  {i.dissolved ? ` · dissolved in year ${Math.floor(i.dissolved.t / 360) + 1}${i.dissolved.reason ? ` (${i.dissolved.reason})` : ''}` : ''}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

function Knowledge({ r, runs }: { r: Region; runs: Partial<Record<RunId, RunData>> }) {
  const exp = runs[EXP]!,
    neu = runs[HYB]!;
  const firsts = (d: RunData) =>
    d.discoveries
      .filter((x) => x.region === r && x.first_in_region)
      .map((x) => ({ year: x.year, label: techName(x.tech), title: `${techName(x.tech)}, year ${x.year}, by ${x.name ?? x.person}` }));
  const texts = exp.texts.filter((t) => t.region === r);
  const textsN = neu.texts.filter((t) => t.region === r);
  const writing = exp.discoveries.find((x) => x.region === r && x.tech === 'writing' && x.first_in_region);
  return (
    <section className="wrap section tight" aria-labelledby="tech-title">
      <SectionTitle num="VIII" kicker="Knowledge" id="tech-title">
        {distinctTechs(exp, r)} technologies discovered{texts.length ? `; ${texts.length} texts written` : ''}.
      </SectionTitle>
      <ChartFrame
        title="First discoveries, year by year"
        sub={`Each mark is a technology discovered for the first time by the people of region ${r}. Upper track: the experiment; lower: the same region of the neutral world.`}
        claim={<Claim kind="recorded" compact />}
        evidence={
          <Evidence
            spec={{
              id: `civ-${r}-discoveries`,
              title: `Discoveries in region ${r}`,
              claim: 'recorded',
              definition: 'tech.discovered events whose technology had not yet been discovered in the region.',
              runs: [EXP, HYB],
              timeRange: 'Years 1–100',
              source: (
                <>
                  <code>discoveries</code> in run.json
                </>
              ),
              limitations: ['Discoveries come from research projects that the rules start and pay for; no model reply chooses to invent a technology.'],
            }}
          />
        }
        table={
          <DataTable
            rows={[...firsts(exp).map((x) => ({ w: '002', ...x })), ...firsts(neu).map((x) => ({ w: 'HYB', ...x }))]}
            columns={[
              { key: 'w', label: 'World', value: (x) => x.w },
              { key: 'y', label: 'Year', value: (x) => x.year },
              { key: 't', label: 'Technology', value: (x) => x.label },
            ]}
          />
        }
      >
        <YearTracks
          tracks={[
            { name: `002 ${r}`, color: REGION_COLOR[r], items: firsts(exp) },
            { name: `HYB ${r}`, color: NEUTRAL_GREY, dash: true, items: firsts(neu) },
          ]}
        />
      </ChartFrame>
      <p className="small muted knowledge-note">
        {writing ? (
          <>
            Writing was invented here in year {writing.year} by {writing.name} <Cite code="002" seq={writing.seq} />, the only people of
            the experiment to do so; {texts.length} texts followed.
          </>
        ) : (
          <>No one of this people invented writing in the experiment.</>
        )}{' '}
        In the neutral world the same region wrote {textsN.length} text{textsN.length === 1 ? '' : 's'}. Writing is not a pre-registered
        measure; technologies discovered is, and it shows nothing outside the neutral range.
      </p>
    </section>
  );
}

function Policies({ r, years }: { r: Region; years: Partial<Record<RunId, YearsData>> }) {
  const yE = years[EXP],
    yN = years[HYB];
  if (!yE || !yN) return null;
  const keys = POLICY_MEASURES as ('honesty' | 'share_neighbors' | 'share_strangers' | 'food_reserve_days' | 'not_seeking_partner')[];
  return (
    <section className="wrap section tight" aria-labelledby="pol-title">
      <SectionTitle num="IX" kicker="Policies" id="pol-title">
        What their recorded policies aimed for, year by year.
      </SectionTitle>
      <p className="muted small policy-intro">
        Every person carries a declarative policy that the local rules read. Model replies can change it; the young copy a role
        model’s with small random changes. Lines are means over living adults of the region. Policy scores are the simulation’s own
        parameters — not measurements of real honesty or generosity.
      </p>
      <div className="policy-grid">
        {keys.map((k) => {
          const e = yE.regions[r][k];
          const n = yN.regions[r][k];
          const band = k === 'not_seeking_partner' ? undefined : rangeBand(REGIONS.map((g) => yN.regions[g][k] as number[]));
          const max = k === 'honesty' || k.startsWith('share') ? 10 : undefined;
          return (
            <ChartFrame
              key={k}
              title={k === 'not_seeking_partner' ? 'Not seeking a partner (%)' : MEASURE_SHORT[k as MeasureKey]}
              claim={<Claim kind="metric" compact />}
              table={
                <DataTable
                  rows={[0, 20, 40, 60, 80, 100]}
                  columns={[
                    { key: 'y', label: 'Year', value: (y) => y },
                    { key: 'e', label: `002 ${r}`, value: (y) => (e[y] === null || e[y] === undefined ? '—' : fmtVal(k as MeasureKey, e[y])) },
                    { key: 'n', label: `HYB ${r}`, value: (y) => (n[y] === null || n[y] === undefined ? '—' : fmtVal(k as MeasureKey, n[y])) },
                  ]}
                />
              }
            >
              <LineChart
                label={`${MEASURE_SHORT[k as MeasureKey]}, region ${r}, experiment and neutral world`}
                x={YEARS_0_100}
                height={170}
                yMax={max}
                endLabels={false}
                xTicks={[0, 50, 100]}
                yFormat={(v) => (k === 'not_seeking_partner' ? `${fmt(v)}%` : fmt(v, k === 'food_reserve_days' ? 0 : v % 1 ? 1 : 0))}
                series={[
                  ...(band && band.length === 101 && band.every((b) => Number.isFinite(b[0]))
                    ? [{ id: 'band', label: 'neutral range', color: 'rgba(241,235,221,0.9)', values: YEARS_0_100.map(() => null), band }]
                    : []),
                  { id: 'n', label: `HYB ${r}`, color: NEUTRAL_GREY, values: n, dash: '4 3', width: 1.4 },
                  { id: 'e', label: `002 ${r}`, color: REGION_COLOR[r], values: e },
                ]}
              />
            </ChartFrame>
          );
        })}
      </div>
      <p className="micro faint">
        Solid: the experiment, region {r}. Dashed: the neutral world, same region. Band: the six neutral regions’ range each year.
        For “not seeking a partner” the share rests on very few people (0–30 per region) and is undefined when no adult is
        unpartnered.
      </p>
    </section>
  );
}

function Stories({ c, r, conv }: { c: Curriculum; r: Region; conv: ConversationsFile }) {
  const byId = useMemo(() => new Map(conv.replies.map((x) => [x.id, x])), [conv]);
  return (
    <section className="section stories-section" aria-labelledby="stories-title">
      <div className="wrap">
        <SectionTitle num="X" kicker="From the historical archive" id="stories-title">
          Recorded lives of region {r}.
        </SectionTitle>
        <ol className="stories">
          {STORIES[c].map((s, i) => {
            const q = s.quote ? byId.get(s.quote) : undefined;
            return (
              <Reveal as="li" key={s.title} delay={i * 50}>
                <article className="story">
                  <h3>
                    {s.title} {s.kind && s.kind !== 'recorded' && <Claim kind={s.kind} compact />}
                  </h3>
                  <p className="story-body">{s.body}</p>
                  {q && q.reflection && (
                    <ModelQuote id={q.id} who={`${q.name ?? q.person}, ${q.person}, year ${q.year}`} tier={q.tier} run={EXP} seq={q.seq}>
                      {q.reflection}
                    </ModelQuote>
                  )}
                </article>
              </Reveal>
            );
          })}
        </ol>
        <p className="micro faint">
          Retold from <Link to="/archive">the historical archive</Link>, where every statement cites its event. Citations such as [002
          #1792] name an event in the experiment’s archive.
        </p>
      </div>
    </section>
  );
}

function Outcome({ r, c }: { r: Region; c: Curriculum }) {
  const { data: cmp } = useComparison();
  const { data: con } = useContrasts();
  if (!cmp || !con) return null;
  const keys = Object.keys(con.data.measures) as MeasureKey[];
  const row = (w: RunId) => regionValues(cmp, w, r);
  const e = row(EXP),
    n = row(HYB),
    l = row(LOC),
    b = row(BR);
  return (
    <section className="wrap section tight" aria-labelledby="out-title">
      <SectionTitle num="XI" kicker="The end of the century" id="out-title">
        Fifteen measures against the neutral world.
      </SectionTitle>
      <ChartFrame
        title={`Region ${r} on the fifteen pre-registered measures`}
        sub="Each value is the region’s at the end of the horizon (counts over the century; policies as means over living adults). Outside: whether the experiment’s value lies outside the range of the six neutral regions. Pair: experiment minus neutral, same region."
        claim={<Claim kind="metric" />}
        evidence={
          <Evidence
            spec={{
              id: `civ-${r}-measures`,
              title: `The fifteen measures for region ${r}`,
              claim: 'metric',
              definition: 'Per-region measures as computed by scripts/v3_compare.py; contrasts C2–C4 by scripts/v3_null_hybrid_compare.py.',
              runs: [EXP, HYB, LOC, BR],
              timeRange: 'Whole horizon; policies at day 36,000',
              source: (
                <>
                  <code>findings/comparison.json</code> and <code>findings/contrasts.json</code> (copied with their SHA-256 from the evidence pack)
                </>
              ),
              limitations: ['“Outside the range” is a descriptive comparison with one neutral world, not a significance test.', 'The local twin and the contact branch are context only; the branch is exploratory.'],
              downloads: [
                { label: 'comparison.json', path: 'findings/comparison.json' },
                { label: 'contrasts.json', path: 'findings/contrasts.json' },
              ],
            }}
          />
        }
      >
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Outcomes, scrollable">
          <table className="data-table outcome-table">
            <thead>
              <tr>
                <th scope="col">Measure</th>
                <th scope="col">002 {r}</th>
                <th scope="col">HYB {r}</th>
                <th scope="col">Neutral range</th>
                <th scope="col">Outside</th>
                <th scope="col">{r === 'r3' ? 'Pair' : 'Pair (vs r3 pair)'}</th>
                <th scope="col">LOC {r}</th>
                <th scope="col">BR {r} ✳</th>
              </tr>
            </thead>
            <tbody>
              {keys.map((k) => {
                const m = con.data.measures[k];
                const out = m.C3_outside.includes(r);
                const cand = m.C4_candidates.includes(r);
                const diff = m.C4_diff[r];
                return (
                  <tr key={k} className={cand ? 'cand' : out ? 'out' : undefined}>
                    <th scope="row" style={{ fontWeight: 400 }}>
                      {MEASURE_SHORT[k]}
                    </th>
                    <td>{fmtVal(k, e?.[k])}</td>
                    <td>{fmtVal(k, n?.[k])}</td>
                    <td>
                      {fmtVal(k, m.C2_range[0])}–{fmtVal(k, m.C2_range[1])}
                    </td>
                    <td>{cand ? 'yes · candidate' : out ? 'yes' : '—'}</td>
                    <td>
                      {diff === null || diff === undefined ? '—' : `${diff > 0 ? '+' : ''}${fmtVal(k, diff).replace(' %', '')}`}
                      {r !== 'r3' && <span className="faint"> (r3 ±{m.C4_r3_abs === null ? '—' : fmtVal(k, m.C4_r3_abs).replace(' %', '')})</span>}
                    </td>
                    <td>{fmtVal(k, l?.[k])}</td>
                    <td>{fmtVal(k, b?.[k])}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </ChartFrame>
      <p className="micro faint">
        A candidate (gold) lies outside the neutral range, on a measure where the experiment’s spread is wider, with a paired difference
        larger than the r3 pair’s (which measures the model’s sampling alone). {c === 'control' ? 'This is r3: its pair is the yardstick.' : ''} ✳ BR:
        exploratory contact branch, not pre-registered, never a baseline.
      </p>
    </section>
  );
}

function PeopleNav({ c }: { c: Curriculum }) {
  const i = CURRICULUM_ORDER.indexOf(c);
  const prev = CURRICULUM_ORDER[(i + 5) % 6]!,
    next = CURRICULUM_ORDER[(i + 1) % 6]!;
  return (
    <nav className="wrap people-nav" aria-label="Other peoples">
      <Link to={`/civilizations/${prev}`} className="pn prev" style={{ ['--c' as string]: REGION_COLOR[REGION_OF_CURRICULUM[prev]] }}>
        <span className="pn-dir mono micro">← {REGION_OF_CURRICULUM[prev]}</span>
        <span className="pn-name">{CURRICULA[prev].name}</span>
      </Link>
      <Link to="/civilizations" className="pn all">
        <span className="pn-dir mono micro">All six</span>
        <span className="pn-name">Six peoples</span>
      </Link>
      <Link to={`/civilizations/${next}`} className="pn next" style={{ ['--c' as string]: REGION_COLOR[REGION_OF_CURRICULUM[next]] }}>
        <span className="pn-dir mono micro">{REGION_OF_CURRICULUM[next]} →</span>
        <span className="pn-name">{CURRICULA[next].name}</span>
      </Link>
    </nav>
  );
}

export default function Civilization() {
  const { id } = useParams();
  const valid = isCurriculum(id);
  const c: Curriculum = valid ? id : 'control';
  const r = REGION_OF_CURRICULUM[c];
  const meta = CURRICULA[c];
  usePageMeta(
    valid ? `The ${meta.adjective} curriculum · region ${r}` : 'Unknown people',
    valid ? `The recorded century of region ${r} of Ethosutra, whose founders studied the ${meta.adjective} curriculum (${meta.sources}), beside the same region of the neutral world.` : undefined,
  );
  const runs = useRunsData(RUN_IDS);
  const years = useYearsData([EXP, HYB]);
  const { data: cur } = useData<CurriculaFile>(valid ? 'curricula/curricula.json' : null);
  const { data: conv } = useData<ConversationsFile>(valid ? runPath(EXP, 'conversations.json') : null);
  const { data: idx } = useData<PeopleIndex>(valid ? runPath(EXP, 'people/index.json') : null);

  if (!valid) {
    return (
      <div className="page">
        <PageHero eyebrow="III · Six Peoples" title="No such people in the archive." lead="The six peoples are named after the curriculum their founders studied." crumbs={[{ to: '/civilizations', label: 'Six Peoples' }, { label: 'Unknown' }]}>
          <div className="row">
            {CURRICULUM_ORDER.map((k) => (
              <Link key={k} className="btn small" to={`/civilizations/${k}`}>
                {CURRICULA[k].name}
              </Link>
            ))}
          </div>
        </PageHero>
      </div>
    );
  }

  return (
    <div className="page civ-page" style={{ ['--c' as string]: REGION_COLOR[r] }}>
      <CivStage
        r={r}
        runs={runs.byId}
        eyebrow={`Region ${r} · the ${meta.adjective} curriculum`}
        title={
          <>
            The people who read <em>{READ_PHRASE[c]}</em>.
          </>
        }
        lead={`Twenty founders in region ${r} studied ${lowerLead(meta.sources)}. This is their recorded century in the experiment, beside the same region of a world where everyone read the control curriculum.`}
        crumbs={
          <nav aria-label="Breadcrumb" className="breadcrumbs">
            <Link to="/">Ethosutra</Link>
            <span aria-hidden="true">/</span>
            <Link to="/civilizations">Six Peoples</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page">
              {r} · {meta.name}
            </span>
          </nav>
        }
      />

      {runs.error && (
        <div className="wrap">
          <ErrorState error={runs.error} what="the run summaries" />
        </div>
      )}
      {cur ? <Reading c={c} r={r} cur={cur} /> : <Loading label="Opening the curriculum" />}
      {conv && <FirstReflections r={r} conv={conv} />}
      {idx && <Founders r={r} idx={idx} />}
      {runs.byId ? (
        <>
          <PopulationSection r={r} c={c} runs={runs.byId} />
          <LifeAndDeath r={r} runs={runs.byId} />
          {years.byId && <Families r={r} runs={runs.byId} years={years.byId} />}
          <TradeAndInstitutions r={r} runs={runs.byId} />
          <Knowledge r={r} runs={runs.byId} />
          {years.byId && <Policies r={r} years={years.byId} />}
        </>
      ) : (
        !runs.error && <Loading />
      )}
      {conv && <Stories c={c} r={r} conv={conv} />}
      <Outcome r={r} c={c} />

      <section className="wrap section tight">
        <Caveat title="Limitations and uncertainty">
          <ul>
            <li>This is one history of one region. Six neutral regions on the same curriculum ended between 15 and 93 people.</li>
            <li>
              Region r3 had word-for-word identical inputs in the experiment and the neutral world and still ended with 136 and 40 — a
              gap of 96 people, wider than the whole neutral range. The model’s own sampling can move a society that far.
            </li>
            <li>Deterministic rules decide most of life; each person makes few model calls, and every one speaks through the same assistant model.</li>
            <li>Policies are copied from role models, so a region’s adults are not independent observations.</li>
            <li>The curricula were not anonymized to the model. Nothing here is a claim about real traditions or peoples.</li>
          </ul>
        </Caveat>
      </section>
      <PeopleNav c={c} />
    </div>
  );
}

