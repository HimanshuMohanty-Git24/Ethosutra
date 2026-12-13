import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { usePageMeta } from '../components/Layout';
import { Caveat, ModelQuote, Reveal, useInView } from '../components/Bits';
import { Claim } from '../components/Claim';
import { Cite, Evidence } from '../components/Evidence';
import { BarRows, ChartFrame, DataTable, LegendItem, LineChart, Pyramid } from '../charts/core';
import { populationSeries, runPath, sum, totalPopulation, useData, type AtlasData, type ConversationsFile, type PeopleIndex, type RunData, type YearsData } from '../lib/data';
import { EXPERIMENT_CURRICULUM, REGION_COLOR, REGIONS, RUN_BY_ID, type Region, type RunId } from '../lib/runs';
import { cap, fmt, pct, techName } from '../lib/format';
import { destination } from '../lib/site';
import { BigNumber, ChildrenBloom, ContactRing, DeathsByDecade, RegionTemplates, TechMatrix, UnitRow, WritingTimeline } from './story/visuals';
import { RiverOfTime } from './story/River';
import { Chronometer, ScrollDraw, TimeRail, useScrollTime } from './story/Rail';
import { CHAPTER_TIME } from './story/time';
import '../styles/pages/story.css';

const EXP: RunId = 'v3-chronicles-002';
const HYB: RunId = 'v3-null-hybrid';
const LOC: RunId = 'v3-chronicles-local';
const NUL: RunId = 'v3-null-local';
const BR: RunId = 'v3-chronicles-002-contact';
const LABELS_EXP = EXPERIMENT_CURRICULUM as Record<Region, string>;
const LABELS_HYB = Object.fromEntries(REGIONS.map((r) => [r, 'control'])) as Record<Region, string>;
const YEARS = Array.from({ length: 101 }, (_, i) => i);

const CHAPTERS = [
  { id: 'creation', num: 'I', title: 'Creation' },
  { id: 'beliefs', num: 'II', title: 'Different beliefs' },
  { id: 'life', num: 'III', title: 'Life begins' },
  { id: 'hardship', num: 'IV', title: 'A century of hardship' },
  { id: 'writing', num: 'V', title: 'The invention of writing' },
  { id: 'contact', num: 'VI', title: 'The age of contact' },
  { id: 'later', num: 'VII', title: 'One hundred years later' },
  { id: 'parallel', num: 'VIII', title: 'The parallel universe' },
  { id: 'butterfly', num: 'IX', title: 'The butterfly effect' },
  { id: 'intelligence', num: 'X', title: 'A different kind of intelligence' },
  { id: 'learned', num: 'XI', title: 'What we learned' },
];

function Chapter({ id, num, title, kicker, children, tone = 'dark' }: { id: string; num: string; title: ReactNode; kicker: string; children: ReactNode; tone?: 'dark' | 'parchment' }) {
  return (
    <section id={id} className={`chapter ${tone === 'parchment' ? 'parchment' : ''}`} aria-labelledby={`${id}-title`} data-chapter={id}>
      <div className="wrap">
        <header className="chapter-head">
          <span className="chapter-num" aria-hidden="true">
            {num}
          </span>
          <div>
            <p className="eyebrow">
              Chapter {num} · {kicker}
            </p>
            <h2 id={`${id}-title`}>{title}</h2>
            <ChapterTime id={id} />
          </div>
        </header>
        {children}
      </div>
    </section>
  );
}

/** Loads a dataset only once its section approaches the viewport. */
function useLazy<T>(path: string) {
  const [ref, inView] = useInView<HTMLDivElement>('600px');
  const [want, setWant] = useState(false);
  useEffect(() => {
    if (inView) setWant(true);
  }, [inView]);
  const d = useData<T>(want ? path : null);
  return [ref, d.data] as const;
}

function ChapterTime({ id }: { id: string }) {
  const c = CHAPTER_TIME.find((k) => k.id === id);
  if (!c) return null;
  const span =
    c.world === 'before'
      ? 'Before day 1'
      : c.from === c.to
        ? c.from === 0
          ? 'Day 1'
          : 'Day 36,000'
        : `${c.from === 0 ? 'Day 1' : `Year ${c.from + 1}`} to ${c.to === 100 ? 'day 36,000' : `year ${c.to}`}`;
  return (
    <p className="chapter-time">
      {span} · {c.note}
    </p>
  );
}

function regionSeries(run: RunData, labels: Record<Region, string>) {
  return REGIONS.map((r) => ({ id: r, label: `${r} ${labels[r]}`, color: REGION_COLOR[r], values: populationSeries(run, r) }));
}

const popTable = (run: RunData, labels: Record<Region, string>) => (
  <DataTable
    rows={REGIONS}
    columns={[
      { key: 'r', label: 'Region', value: (r: Region) => `${r} · ${labels[r]}` },
      { key: 'y25', label: 'Year 25', value: (r: Region) => fmt(populationSeries(run, r)[25]) },
      { key: 'y50', label: 'Year 50', value: (r: Region) => fmt(populationSeries(run, r)[50]) },
      { key: 'y75', label: 'Year 75', value: (r: Region) => fmt(populationSeries(run, r)[75]) },
      { key: 'end', label: 'End (day 36,000)', value: (r: Region) => fmt(run.end.population[r]) },
    ]}
    caption="Years 25–75 are recorded year-end summaries; the last column is the end state at day 36,000."
  />
);

export default function Story() {
  const d = destination('/story')!;
  usePageMeta(d.title, d.description);
  const st = useScrollTime();

  const { data: atlas } = useData<AtlasData>('world/atlas.json');
  const { data: exp } = useData<RunData>(runPath(EXP, 'run.json'));
  const { data: hyb } = useData<RunData>(exp ? runPath(HYB, 'run.json') : null);
  const [refLoc, loc] = useLazy<RunData>(runPath(LOC, 'run.json'));
  const { data: nul } = useData<RunData>(loc ? runPath(NUL, 'run.json') : null);
  const { data: hybX } = useData<RunData>(loc ? runPath(HYB, 'run.json') : null);
  const [refBr, br] = useLazy<RunData>(runPath(BR, 'run.json'));
  const [refWriting, hybW] = useLazy<RunData>(runPath(HYB, 'run.json'));
  const { data: locW } = useData<RunData>(hybW ? runPath(LOC, 'run.json') : null);
  const { data: nulW } = useData<RunData>(hybW ? runPath(NUL, 'run.json') : null);
  const { data: brW } = useData<RunData>(hybW ? runPath(BR, 'run.json') : null);
  const [refYears, years] = useLazy<YearsData>(runPath(EXP, 'years.json'));
  const { data: people } = useData<PeopleIndex>(exp ? runPath(EXP, 'people/index.json') : null);
  const [refConv, convExp] = useLazy<ConversationsFile>(runPath(EXP, 'conversations.json'));
  const { data: convHyb } = useData<ConversationsFile>(convExp ? runPath(HYB, 'conversations.json') : null);
  const { data: v2 } = useData<V2>('findings/v2.json');
  const { data: comparison } = useData<{ data: { runs: { run: RunId; regions: Record<Region, Record<string, number | null>> }[] } }>('findings/comparison.json');

  const names = useMemo(() => new Map(people?.rows.map((r) => [r[0], r[1]]) ?? []), [people]);
  const firstBirth = useMemo(() => people?.rows.filter((r) => r[4] > 0).sort((a, b) => a[4] - b[4])[0], [people]);
  const firstDeath = useMemo(() => people?.rows.filter((r) => r[5] !== null).sort((a, b) => (a[5] ?? 0) - (b[5] ?? 0))[0], [people]);
  const bovi = useMemo(() => {
    const pick = (c?: ConversationsFile) => c?.replies.find((r) => r.person === 'r3-p0011' && r.t === 120);
    return { exp: pick(convExp), hyb: pick(convHyb) };
  }, [convExp, convHyb]);

  const policyRows = useMemo(() => {
    if (!comparison) return [];
    return ([EXP, HYB, LOC, NUL] as RunId[]).map((id) => {
      const run = comparison.data.runs.find((r) => r.run === id);
      const mean = (k: string) => {
        const v = REGIONS.map((r) => run?.regions[r]?.[k]).filter((x): x is number => typeof x === 'number');
        return v.length ? sum(v) / v.length : null;
      };
      const total = (k: string) => sum(REGIONS.map((r) => (run?.regions[r]?.[k] as number | null) ?? 0));
      return { id, honesty: mean('honesty'), reserve: mean('food_reserve_days'), strangers: mean('share_strangers'), notSeeking: mean('not_seeking_partner'), raids: total('raids'), births: total('births') };
    });
  }, [comparison]);

  return (
    <div className="page story">
      <header className="century-hero">
        <div className="wrap full ch-head">
          <div className="ch-title">
            <p className="eyebrow">
              {d.num} · {d.title}
            </p>
            <h1>
              The century, <em>as it was recorded.</em>
            </h1>
          </div>
          <p className="ch-lead">
            One hundred simulated years, from twenty founders in each of six regions to day 36,000. The river is the
            recorded population: its width is the number of people alive. Press play, or drag through time.
          </p>
        </div>
        <div className="wrap full ch-river">
          {exp ? <RiverOfTime exp={exp} hyb={hyb} people={people} labels={LABELS_EXP} hybLabels={LABELS_HYB} /> : <div className="ph river-ph" />}
        </div>
        <nav className="wrap full ch-toc" aria-label="Chapters of the century">
          <ol className="story-toc">
            {CHAPTERS.map((c) => (
              <li key={c.id}>
                <a href={`#${c.id}`}>
                  <span>{c.num}</span> {c.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>
      </header>

      <div className="story-body">
        <TimeRail st={st} chapters={CHAPTERS} totals={exp ? totalPopulation(exp) : undefined} />
        <Chronometer st={st} chapters={CHAPTERS} />
        <div className="story-chapters">
          {/* I ------------------------------------------------------------------ */}
          <Chapter id="creation" num="I" kicker="Creation" title={<>One world, copied six times.</>}>
            <div className="split">
              <div className="prose">
                <p className="lead">
                  The Ethosutra world is a ring of six regions around an inner sea, separated by mountains. Each region is
                  the same 32 × 32 map: the same ridges, forests, river, fertile plain and shore.
                </p>
                <p>
                  On the first day, twenty founders arrived at the same site in each region — 120 people in all, with the
                  same traits and the same stores. One seed, <code>20261213</code>, drives every world in this archive, and
                  every world runs under the same rules.
                </p>
                <p>
                  Only one thing differed between the regions of the experiment: what the founders read before their first
                  harvest. Five regions studied a philosophical tradition; the sixth studied descriptive astronomy as a
                  control.
                </p>
                <p className="small">
                  <Claim kind="recorded" /> The maps are drawn tile by tile from the world rebuilt from its seed and checked
                  against the hash recorded in every run.
                </p>
              </div>
              <div>{atlas ? <RegionTemplates atlas={atlas} labels={LABELS_EXP} /> : <div className="ph" />}</div>
            </div>
          </Chapter>

          {/* II ----------------------------------------------------------------- */}
          <Chapter id="beliefs" num="II" kicker="Different beliefs" title={<>Before the century: could anyone tell the traditions apart?</>} tone="parchment">
            <div className="split">
              <div className="prose">
                <p className="lead">
                  Season One began with a shorter experiment. In two seven-day universes, A and A2, thirty founders in six
                  societies studied the same six curricula.
                </p>
                <p>
                  Afterwards, an observer model tried to name each society’s curriculum. Given the full evidence — including
                  what people said they believed — it named all twelve correctly. Given only what people did, it named four.
                </p>
                <p>
                  So the curricula showed clearly in what people <em>said</em>, and much less in what they <em>did</em>. Four
                  of twelve could happen by chance about one time in seven.
                </p>
              </div>
              <div className="v2-figure">
                {v2 ? (
                  <>
                    <div className="v2-row">
                      <p className="v2-label">
                        Full evidence, including stated beliefs <b>{v2.combined.full_pack_correct} of {v2.combined.full_pack_of}</b>
                      </p>
                      <UnitRow k={v2.combined.full_pack_correct} n={v2.combined.full_pack_of} color="#5d5546" label={`${v2.combined.full_pack_correct} of ${v2.combined.full_pack_of} societies named correctly from full evidence`} />
                      <p className="micro">Chance of doing this well by guessing: {v2.combined.full_pack_chance}.</p>
                    </div>
                    <div className="v2-row">
                      <p className="v2-label">
                        Conduct only <b>{v2.combined.conduct_only_correct} of 12</b>
                      </p>
                      <UnitRow k={v2.combined.conduct_only_correct} n={12} color="#5d5546" label={`${v2.combined.conduct_only_correct} of 12 societies named correctly from conduct alone`} />
                      <p className="micro">Chance: {v2.combined.conduct_only_chance}. The filled squares are a count; they do not mark particular societies.</p>
                    </div>
                    <Caveat title="Read this with care">
                      <p>
                        Universe A2 failed its messaging gate in two societies (0.8 messages per founder), so its results are
                        descriptive only. The conduct-only assessment was exploratory. Two universes of seven days are a small
                        sample.
                      </p>
                    </Caveat>
                    <Evidence
                      spec={{
                        id: 'v2-observers',
                        title: 'Observer identification in universes A and A2',
                        claim: 'metric',
                        definition: 'An observer model names each society’s curriculum from an evidence pack: the full pack (conduct and stated beliefs) or conduct only.',
                        runs: [],
                        timeRange: '7 simulated days each (universe-a-001, universe-a2-001)',
                        source: <>research/reports/universe-a.md and universe-a2.md; observer files present: {String(v2.observer_files_present)}</>,
                        limitations: ['A2 failed its messaging gate in two societies; descriptive only.', 'Conduct-only scoring was exploratory.', 'Six societies per universe.'],
                        downloads: [{ label: 'v2.json', path: 'findings/v2.json' }],
                      }}
                    />
                  </>
                ) : (
                  <div className="ph" />
                )}
              </div>
            </div>
          </Chapter>

          {/* III ---------------------------------------------------------------- */}
          <Chapter id="life" num="III" kicker="Life begins" title={<>Then the long experiment began: a hundred years of ordinary life.</>}>
            <div>
              <div className="split">
                <div className="prose">
                  <p className="lead">
                    Version three gave the world bodies and time. People are born, grow up, pair, have children, fall ill,
                    go hungry and die. A year has 360 days; the century ends on day 36,000.
                  </p>
                  <p>
                    Most of life runs on local rules: where to forage, what to farm, when to rest. When a situation is
                    scored as important — a famine, a founding, a coming of age — it is sent to a language model, which
                    replies in the person’s voice and may change their beliefs and policies. Children copy a role model’s
                    policy when they come of age, with small random changes.
                  </p>
                </div>
                <div className="firsts">
                  {firstBirth && (
                    <div className="first-card">
                      <p className="eyebrow plain">The first child</p>
                      <p className="fc-name">
                        <Link to={`/people/experiment/${firstBirth[0]}`}>{firstBirth[1]}</Link>
                      </p>
                      <p className="small muted">
                        Born on day {fmt(firstBirth[4])} in {firstBirth[0].slice(0, 2)} to {names.get(firstBirth[7] ?? '') ?? firstBirth[7]} and{' '}
                        {names.get(firstBirth[8] ?? '') ?? firstBirth[8]}; lived to {fmt(firstBirth[11])}.
                      </p>
                    </div>
                  )}
                  {firstDeath && people && (
                    <div className="first-card">
                      <p className="eyebrow plain">The first death</p>
                      <p className="fc-name">
                        <Link to={`/people/experiment/${firstDeath[0]}`}>{firstDeath[1]}</Link>
                      </p>
                      <p className="small muted">
                        A founder of {firstDeath[0].slice(0, 2)}, on day {fmt(firstDeath[5])} at {fmt(firstDeath[11])}: {people.causes[firstDeath[6] ?? 0]}.
                      </p>
                    </div>
                  )}
                  {exp && (
                    <div className="first-card">
                      <p className="eyebrow plain">Over the century</p>
                      <div className="fc-stats">
                        <BigNumber value={sum(REGIONS.map((r) => sum(exp.annual.births[r])))} label="births" />
                        <BigNumber value={sum(REGIONS.map((r) => sum(exp.annual.deaths[r])))} label="deaths" />
                        <BigNumber value={exp.unions_total} label="unions" />
                      </div>
                      <p className="micro faint">The experiment, all regions · recorded events</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
            <div ref={refYears} className="pyramids">
              {years && (
                <>
                  <p className="eyebrow plain">The experiment’s people by age, all regions</p>
                  <div className="pyr-row">
                    {[0, 25, 50, 75, 100].map((y) => {
                      const f = Array.from({ length: 21 }, (_, b) => sum(REGIONS.map((r) => years.regions[r].pyr_f[y]?.[b] ?? 0)));
                      const m = Array.from({ length: 21 }, (_, b) => sum(REGIONS.map((r) => years.regions[r].pyr_m[y]?.[b] ?? 0)));
                      return (
                        <figure key={y}>
                          <Pyramid f={f} m={m} color="var(--gold-2)" label={`Age pyramid of the experiment at year ${y}`} maxBin={40} />
                          <figcaption>
                            Year {y} · {fmt(sum(f) + sum(m))}
                          </figcaption>
                        </figure>
                      );
                    })}
                  </div>
                  <p className="micro faint">5-year age bands, women left, men right · yearly checkpoints (year 0 is day 1).</p>
                </>
              )}
            </div>
          </Chapter>

          {/* IV ----------------------------------------------------------------- */}
          <Chapter id="hardship" num="IV" kicker="A century of hardship" title={<>Hunger set the rhythm of the century.</>}>
            {exp && (
              <>
                <ChartFrame
                  title="Population of each region of the experiment"
                  sub="Year 0 is the twenty founders; years 1–99 are recorded year-end summaries; year 100 is the end state at day 36,000."
                  table={popTable(exp, LABELS_EXP)}
                  claim={<Claim kind="recorded" compact />}
                  evidence={
                    <Evidence
                      spec={{
                        id: 'story-population',
                        title: 'Population by region, the experiment',
                        claim: 'recorded',
                        definition: 'Living people resident in the region: founders at year 0, the year.summary event for years 1–99, and the last checkpoint (day 36,000) for year 100.',
                        runs: [EXP],
                        timeRange: 'Day 0 to day 36,000',
                        source: 'events of type year.summary and the final checkpoint in the run archive',
                        limitations: ['A year-end summary can differ by one or two people from a checkpoint on the same day (different moments of the day).'],
                        downloads: [{ label: 'run.json', path: runPath(EXP, 'run.json') }],
                      }}
                    />
                  }
                  card={[
                    { k: 'Metric', v: 'people alive' },
                    { k: 'Run', v: '002' },
                    { k: 'Source', v: 'year.summary, checkpoint' },
                  ]}
                >
                  <ScrollDraw>
                    <LineChart label="Population of each region of the experiment by year" x={YEARS} series={regionSeries(exp, LABELS_EXP)} height={320} xTicks={[0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]} />
                  </ScrollDraw>
                </ChartFrame>
                <div className="split even hardship-grid">
                  <div>
                    <h3 className="mini-title">How people died, decade by decade</h3>
                    <DeathsByDecade run={exp} causes={[]} />
                    <p className="small muted">
                      Infant illness was the commonest cause of death across the century (221 of 717). Starvation peaked in the
                      third and fourth decades, and famine raised 29,558 of the 31,939 situations that called for a decision in
                      the experiment (93 %).
                    </p>
                  </div>
                  <div>
                    <h3 className="mini-title">Technologies first learned in each region</h3>
                    <TechMatrix run={exp} labels={LABELS_EXP} />
                    <p className="small muted">
                      Every region learned cultivation within its first five years. Writing (white) appeared once, in r6.
                      Harsh winters, droughts and {fmt(exp.epidemics.length)} epidemics struck the whole world alike.
                    </p>
                  </div>
                </div>
              </>
            )}
          </Chapter>

          {/* V ------------------------------------------------------------------ */}
          <Chapter id="writing" num="V" kicker="The invention of writing" title={<>Writing appeared once in the experiment — and four times in the neutral world.</>}>
            <div ref={refWriting}>
              <div className="split">
                <div className="prose">
                  {exp && (
                    <p className="lead">
                      In year 45, Busos of r6 — the region that read Machiavelli — discovered writing{' '}
                      <Cite code="002" seq={exp.discoveries.find((x) => x.tech === 'writing')?.seq} />.{' '}
                      {exp.texts.every((t) => t.region === 'r6')
                        ? `All ${fmt(exp.texts.length)} of the experiment’s texts were written there.`
                        : `The region went on to write ${fmt(exp.texts.filter((t) => t.region === 'r6').length)} of the experiment’s ${fmt(exp.texts.length)} texts.`}
                    </p>
                  )}
                  <p>
                    It is tempting to read the invention as a trait of that tradition. The other worlds advise against it. In
                    the neutral world, where every region studied astronomy, writing arose in four regions — the first in r1,
                    in year 27 — and its people wrote {hybW ? fmt(hybW.texts.length) : '…'} texts. In both local-rules worlds,
                    whose rules never read belief text, writing appeared earliest of all: in r1, in year 16.
                  </p>
                  <Caveat>
                    <p>
                      This does not show that a curriculum caused or prevented writing. Writing was not a pre-registered
                      measure; technologies discovered, which is, shows nothing outside the neutral range.
                    </p>
                  </Caveat>
                </div>
                <div>
                  {exp && hybW && locW && nulW && brW ? (
                    <ChartFrame title="When writing first appeared" sub="Each dot is a region (numbered), placed at the year it first discovered writing." claim={<Claim kind="recorded" compact />}>
                      <WritingTimeline runs={{ [EXP]: exp, [HYB]: hybW, [LOC]: locW, [NUL]: nulW, [BR]: brW }} />
                    </ChartFrame>
                  ) : (
                    <div className="ph" />
                  )}
                </div>
              </div>
            </div>
          </Chapter>

          {/* VI ----------------------------------------------------------------- */}
          <Chapter id="contact" num="VI" kicker="The age of contact" title={<>No people ever met another — until we opened the passes.</>} tone="parchment">
            <div ref={refBr}>
              <div className="split">
                <div className="prose">
                  <p className="lead">In every pre-registered world, the six peoples lived and died without meeting.</p>
                  <p>
                    Every founding site lies inland, so no boat was ever built. Exploration reveals the nearest unknown land
                    first, about twelve tiles a trip, and hundreds of unmapped tiles lay between neighbours. In neither
                    model-driven world did anyone explore after year 60. The question the experiment had registered — how
                    people treat strangers — could not be answered.
                  </p>
                  <p>
                    So, at the creator’s request, an <strong>exploratory branch</strong> copied the experiment at the start
                    of year 60 and changed one rule: when the passes opened, each settlement heard of its nearest foreign
                    neighbour. Six pairs were introduced <Cite code="BR" seq={135031} />–<Cite code="BR" seq={135037} />.
                  </p>
                  {br && (
                    <>
                      <p>
                        Twelve leaders and elders deliberated through the model; every reply chose cautious, witnessed exchange.
                        Then, between years 71 and 100, {fmt(br.contact.exchanges_between_peoples.length)} exchanges crossed four of
                        the six borders — usually craft goods or stone one way, food the other.
                      </p>
                      {br.contact.technique_between_peoples.length === 2 && (
                        <div className="exchange-card">
                          <p className="eyebrow plain">Year 81 · a reciprocal exchange of technique</p>
                          <p>
                            <b>{br.contact.technique_between_peoples[0]!.learner_name}</b> of r4 learned{' '}
                            {techName(br.contact.technique_between_peoples[0]!.tech)} from <b>{br.contact.technique_between_peoples[0]!.from_name}</b> of r3,
                            who in turn learned {techName(br.contact.technique_between_peoples[1]!.tech)}{' '}
                            <Cite code="BR" seq={br.contact.technique_between_peoples[0]!.seq} /> <Cite code="BR" seq={br.contact.technique_between_peoples[1]!.seq} />.
                          </p>
                        </div>
                      )}
                      <p>No raid, dispute, treaty or marriage ever crossed a border.</p>
                    </>
                  )}
                </div>
                <div>
                  {br ? <ContactRing run={br} labels={LABELS_EXP} /> : <div className="ph" />}
                  <Caveat title="An exploratory branch, with a known defect">
                    <p>
                      The branch was not pre-registered and is never a baseline. It also resumed from a checkpoint before a
                      resume defect was fixed: when young adults copied a role model’s priorities, the random changes landed on
                      different priorities after a resume. So the branch differs from the experiment from the first day of
                      year 60, before any contact. Nothing in it is attributed to contact.
                    </p>
                  </Caveat>
                </div>
              </div>
            </div>
          </Chapter>

          {/* VII ---------------------------------------------------------------- */}
          <Chapter id="later" num="VII" kicker="One hundred years later" title={<>Six populations at the end of the century.</>}>
            {exp && (
              <div className="finals">
                {REGIONS.map((r) => (
                  <Link key={r} to={`/civilizations/${EXPERIMENT_CURRICULUM[r]}`} className="final" style={{ ['--c' as string]: REGION_COLOR[r] }}>
                    <span className="final-region">{r}</span>
                    <span className="numeral">{fmt(exp.end.population[r])}</span>
                    <span className="final-name">{cap(EXPERIMENT_CURRICULUM[r])}</span>
                    <span className="final-meta">
                      {fmt(sum(exp.annual.births[r]))} born · {fmt(sum(exp.annual.deaths[r]))} died · deepest generation {exp.annual.summary[r].max_generation.at(-1)}
                    </span>
                    <span className="final-go">Their history →</span>
                  </Link>
                ))}
              </div>
            )}
            <p className="prose muted">
              From twenty each, the experiment’s regions ended between 4 and 136 people: 304 in all at day 36,000. Each
              history can be followed person by person in the <Link to="/people">Hall of Individuals</Link>, or year by year
              in the <Link to="/atlas">atlas</Link>.
            </p>
          </Chapter>

          {/* VIII --------------------------------------------------------------- */}
          <Chapter id="parallel" num="VIII" kicker="The parallel universe" title={<>The same world again, where every region read astronomy.</>}>
            <div className="split">
              <div className="prose">
                <p className="lead">
                  To tell philosophy from chance, the world was run again with the same founders, the same seed and the same
                  model — but every region studied the control curriculum.
                </p>
                <p>
                  If the curricula made the difference, six identical societies should end up alike. They did not. The
                  neutral world’s regions ended between 15 and 93 people, 278 in all. By the rules fixed before the run, the
                  experiment’s population differences are compatible with chance — and so are 13 of the 15 measures
                  compared.
                </p>
                <p>
                  Region r3 studied the same curriculum in both worlds, word for word. It ended with 136 people in one and 40
                  in the other: the largest difference of any region.
                </p>
              </div>
              <div>
                {exp && hyb ? (
                  <ChartFrame
                    title="End population by region, experiment and neutral world"
                    sub="The grey band is the neutral world’s range across its six identical regions."
                    claim={<Claim kind="recorded" compact />}
                    legend={
                      <>
                        <LegendItem color="var(--text-2)" label="experiment (solid)" />
                        <LegendItem color="var(--text-2)" label="neutral world (hatched)" dash />
                      </>
                    }
                  >
                    <BarRows
                      range={[Math.min(...REGIONS.map((r) => hyb.end.population[r])), Math.max(...REGIONS.map((r) => hyb.end.population[r]))]}
                      rangeLabel="Range of the neutral world’s six regions (15–93)"
                      rows={REGIONS.flatMap((r) => [
                        { key: `${r}-e`, label: <span className="rtag"><b>{r}</b> <i>{EXPERIMENT_CURRICULUM[r]}</i></span>, value: exp.end.population[r], color: REGION_COLOR[r] },
                        { key: `${r}-h`, label: <span className="rtag"><i>neutral · control</i></span>, value: hyb.end.population[r], color: REGION_COLOR[r], dash: true },
                      ])}
                    />
                  </ChartFrame>
                ) : (
                  <div className="ph" />
                )}
              </div>
            </div>
          </Chapter>

          {/* IX ----------------------------------------------------------------- */}
          <Chapter id="butterfly" num="IX" kicker="The butterfly effect" title={<>Bovi, twice.</>} tone="parchment">
            <div ref={refConv}>
              <p className="lead prose">
                Bovi was one of r3’s twenty founders. She was sixteen on the first day. In both worlds she read the same four
                passages of astronomy, so the model’s first inputs were word for word the same; its replies were worded
                differently from the first day, as a sampled model’s are. On day 120 it was asked about founding her community’s first
                institution, and its reply also restated her own aims. This time the difference mattered.
              </p>
              <div className="twin-lives">
                <div className="life">
                  <p className="eyebrow plain">
                    <span className="dot" style={{ background: RUN_BY_ID[EXP].color }} /> The experiment · day 120
                  </p>
                  {bovi.exp ? (
                    <ModelQuote id={bovi.exp.id} who="Bovi, r3" tier={bovi.exp.tier} run={EXP} seq={bovi.exp.seq}>
                      {bovi.exp.reflection}
                    </ModelQuote>
                  ) : (
                    <div className="ph short" />
                  )}
                  <p className="policy-line">
                    Seeks a partner: <b>{String(bovi.exp?.policy.seek_partner ?? '…')}</b>
                  </p>
                  <ChildrenBloom n={12} color={REGION_COLOR.r3} label="Twelve children" />
                  <p className="life-outcome">
                    <b>Twelve children</b> with two partners. 237 descendants were born, and 123 of the 136 people alive at the
                    end descend from her.
                  </p>
                </div>
                <div className="life">
                  <p className="eyebrow plain">
                    <span className="dot" style={{ background: RUN_BY_ID[HYB].color }} /> The neutral world · day 120
                  </p>
                  {bovi.hyb ? (
                    <ModelQuote id={bovi.hyb.id} who="Bovi, r3" tier={bovi.hyb.tier} run={HYB} seq={bovi.hyb.seq}>
                      {bovi.hyb.reflection}
                    </ModelQuote>
                  ) : (
                    <div className="ph short" />
                  )}
                  <p className="policy-line">
                    Seeks a partner: <b>{String(bovi.hyb?.policy.seek_partner ?? '…')}</b>
                  </p>
                  <ChildrenBloom n={0} color={REGION_COLOR.r3} label="No children" />
                  <p className="life-outcome">
                    <b>No children.</b> She learned numeracy in year 17, never formed a union, and died at 92 in year 77. Her
                    region ended with 40 people.
                  </p>
                </div>
              </div>
              <Caveat title="Path dependence, not a single cause">
                <p>
                  Identical beginnings met the model’s randomness and drew two different answers. One answer did not by itself
                  decide r3’s fate: from that day the two histories drew different random numbers everywhere. What the pair
                  shows is how far one world can drift from another when nothing in its inputs has changed.
                </p>
              </Caveat>
              <Link to="/bovi" className="btn">
                Follow both lives in full <span className="arrow">→</span>
              </Link>
            </div>
          </Chapter>

          {/* X ------------------------------------------------------------------ */}
          <Chapter id="intelligence" num="X" kicker="A different kind of intelligence" title={<>Without the model, the same founders became 2,276.</>}>
            <div ref={refLoc}>
              {exp && hybX && loc && nul && (
                <ChartFrame
                  title="Total population of the four pre-registered worlds"
                  sub="Square-root scale, so that both kinds of world stay readable. The two local worlds are identical through year 99 except for day-0 belief text, which the local rules never read."
                  claim={<Claim kind="recorded" compact />}
                  legend={
                    <>
                      {([EXP, HYB, LOC, NUL] as RunId[]).map((id) => (
                        <LegendItem key={id} color={RUN_BY_ID[id].color} dash={RUN_BY_ID[id].dash !== 'none'} label={`${RUN_BY_ID[id].code} ${RUN_BY_ID[id].title}`} />
                      ))}
                    </>
                  }
                >
                  <ScrollDraw>
                  <LineChart
                    label="Total population of the experiment, the neutral world, the local twin and the local neutral world by year"
                    x={YEARS}
                    height={320}
                    logLike
                    series={([EXP, HYB, LOC, NUL] as RunId[]).map((id) => {
                      const run = { [EXP]: exp, [HYB]: hybX, [LOC]: loc, [NUL]: nul }[id]!;
                      return { id, label: RUN_BY_ID[id].code, color: RUN_BY_ID[id].color, dash: RUN_BY_ID[id].dash, values: totalPopulation(run) };
                    })}
                    xTicks={[0, 20, 40, 60, 80, 100]}
                  />
                  </ScrollDraw>
                </ChartFrame>
              )}
              <div className="intelligence-grid">
                <div className="prose">
                  <p className="lead">The largest difference in Season One was not between curricula. It was between ways of deciding.</p>
                  <p>
                    With the model deciding scored situations, people were honest, kept three to four months of food in
                    reserve and often stopped seeking a partner; they never raided. With local rules alone, people kept about a
                    month of food, all sought partners, and raided three times.
                  </p>
                </div>
                {policyRows.length > 0 && (
                  <DataTable
                    rows={policyRows}
                    columns={[
                      { key: 'w', label: 'World', value: (r) => `${RUN_BY_ID[r.id].code} · ${RUN_BY_ID[r.id].short}` },
                      { key: 'h', label: 'Honesty', value: (r) => fmt(r.honesty, 1) },
                      { key: 'f', label: 'Food reserve (days)', value: (r) => fmt(r.reserve) },
                      { key: 'n', label: 'Not seeking partner', value: (r) => pct(r.notSeeking) },
                      { key: 'b', label: 'Births', value: (r) => fmt(r.births) },
                      { key: 'r', label: 'Raids', value: (r) => fmt(r.raids) },
                    ]}
                    caption="Policy values are means over regions of each region’s mean (living people 16+, last checkpoint), as in comparison.json; ‘not seeking partner’ is among unpartnered adults 16–45, where any exist."
                  />
                )}
              </div>
            </div>
          </Chapter>

          {/* XI ----------------------------------------------------------------- */}
          <Chapter id="learned" num="XI" kicker="What we learned" title={<>Four forces, in order of what the record can show.</>}>
            <div className="lessons">
              <Reveal className="lesson">
                <span className="lesson-num">1</span>
                <h3>Cognitive architecture</h3>
                <p>How decisions were made shaped these worlds far more than any curriculum: about 300 people with the model, 2,276 without it.</p>
                <Claim kind="metric" />
              </Reveal>
              <Reveal className="lesson" delay={80}>
                <span className="lesson-num">2</span>
                <h3>Chance</h3>
                <p>Six identical neutral societies ended with 15 to 93 people. One reply on day 120 can decide a family line.</p>
                <Claim kind="metric" />
              </Reveal>
              <Reveal className="lesson" delay={160}>
                <span className="lesson-num">3</span>
                <h3>Philosophical education</h3>
                <p>
                  Visible in what people said; hard to see in what they did. Three candidate differences remain — sharing with
                  strangers in r4 and r6, partner-seeking in r1 — as hypotheses for replication only.
                </p>
                <Claim kind="hypothesis" />
              </Reveal>
              <Reveal className="lesson" delay={240}>
                <span className="lesson-num">4</span>
                <h3>The world’s mechanics</h3>
                <p>Famine raised 92–97 % of the situations that needed a decision; no people met another; Laya never had a conflict to decide.</p>
                <Claim kind="recorded" />
              </Reveal>
            </div>
            <div className="not-shown">
              <p className="eyebrow plain">What Season One does not show</p>
              <ul>
                <li>
                  <Claim kind="unsupported" compact /> That philosophy is irrelevant, or that any tradition is better than another.
                </li>
                <li>
                  <Claim kind="unsupported" compact /> That a curriculum caused a region’s growth or decline.
                </li>
                <li>
                  <Claim kind="unsupported" compact /> That the simulated people were conscious, or that the world reproduces real civilizations.
                </li>
              </ul>
              <p className="small muted">
                Each society is one history. There are no significance tests, and the work is not peer-reviewed. Read the{' '}
                <Link to="/findings">findings</Link> and the <Link to="/methodology">method</Link> for the full account.
              </p>
            </div>
            <p className="story-end display">
              We created the world,
              <br />
              <em>not its destiny.</em>
            </p>
          </Chapter>
        </div>
      </div>
    </div>
  );
}

interface V2 {
  universes: { id: string; gates: string; full_pack_correct: number; conduct_only_correct: number }[];
  combined: { full_pack_correct: number; full_pack_of: number; full_pack_chance: string; conduct_only_correct: number; conduct_only_of: number; conduct_only_chance: string };
  observer_files_present: boolean;
}
