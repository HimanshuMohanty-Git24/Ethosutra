import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { usePageMeta } from '../components/Layout';
import { Caveat, ErrorState, Loading, Reveal } from '../components/Bits';
import { Claim, ClaimLegend, type ClaimKind } from '../components/Claim';
import { Evidence } from '../components/Evidence';
import { BarRows, ChartFrame, DataTable } from '../charts/core';
import { useData } from '../lib/data';
import { REGION_COLOR, REGIONS, RUN_BY_ID, type Region, type RunId } from '../lib/runs';
import { fmt } from '../lib/format';
import { MEASURES, MEASURE_SHORT, fmtVal, regionValues, situationsShare, useComparison, useContrasts, useRunsData, type MeasureKey, type V2File } from './compare/data';
import { BoviCard, DecidingCard, MeasureGrid, PopulationFields, SaidDidCard } from './findings/Opening';
import { ChanceRule, OutsideTally, PairBars, RangeStrip, RangeStripKey, TallyDots, WorldDots } from './compare/charts';
import '../styles/pages/findings.css';

const EXP: RunId = 'v3-chronicles-002';
const HYB: RunId = 'v3-null-hybrid';
const LOC: RunId = 'v3-chronicles-local';
const NUL: RunId = 'v3-null-local';
const BR: RunId = 'v3-chronicles-002-contact';
const ALL: RunId[] = [EXP, HYB, LOC, NUL, BR];

const FINDINGS: { id: string; letter: string; short: string; kind: ClaimKind }[] = [
  { id: 'a', letter: 'A', short: 'Curricula changed what founders said, not what they did', kind: 'recorded' },
  { id: 'b', letter: 'B', short: 'The cognitive architecture shapes the worlds', kind: 'metric' },
  { id: 'c', letter: 'C', short: 'Chance under the model is large', kind: 'metric' },
  { id: 'd', letter: 'D', short: 'The model’s own sampling moves a society', kind: 'recorded' },
  { id: 'e', letter: 'E', short: 'Three candidate differences, as hypotheses', kind: 'hypothesis' },
  { id: 'f', letter: 'F', short: 'The world’s mechanics impose the rest', kind: 'recorded' },
];

function FindingHead({ letter, id, kicker, kind, children }: { letter: string; id: string; kicker: string; kind: ClaimKind; children: ReactNode }) {
  return (
    <header className="finding-head">
      <span className="finding-letter" aria-hidden="true">
        {letter}
      </span>
      <div>
        <p className="eyebrow">
          <span className="section-num">Finding {letter}</span>
          {kicker}
        </p>
        <h2 id={`finding-${id}`}>{children}</h2>
        <Claim kind={kind} />
      </div>
    </header>
  );
}

// ------------------------------------------------------------------------------------------------- A
function FindingA({ v2 }: { v2: V2File }) {
  const c = v2.combined;
  return (
    <section className="finding wrap section" id="a" aria-labelledby="finding-a">
      <FindingHead letter="A" id="a" kicker="The short universes, before Season One" kind="recorded">
        The curricula changed what founders said they believed — not, in a way a reader could see, what they did.
      </FindingHead>
      <div className="split finding-body">
        <div className="prose">
          <p>
            Before the century-long world, two short universes (A and A2) placed six societies of five identical founders in copies of
            one world for seven simulated days. Each society studied a different curriculum, and every decision was a model call.
            Afterwards a fresh model, given only a blinded evidence pack, tried to name each society’s curriculum.
          </p>
          <p>
            With the full packs, which include the beliefs the founders wrote after studying, it named <b>{c.full_pack_correct} of {c.full_pack_of}</b>.
            With the beliefs removed — conduct only — it named <b>{c.conduct_only_correct} of {c.conduct_only_of}</b>, which random guessing matches or
            beats with probability {c.conduct_only_chance.replace(' (at least 4 of 12)', '')}. The observer itself said its full-pack guesses rested on
            the wording of the beliefs, which paraphrase the teachings.
          </p>
        </div>
        <ChartFrame
          title="A blinded observer names the curricula"
          sub="Across both universes; each dot is one society’s curriculum, named correctly (filled) or not (hollow)."
          claim={<Claim kind="recorded" compact />}
          evidence={
            <Evidence
              spec={{
                id: 'finding-a-observer',
                title: 'Universes A and A2: blinded observers',
                claim: 'recorded',
                definition: 'Two fresh observer instances per universe, each given only an evidence-pack folder, guessed every society’s curriculum. Full packs were pre-registered; conduct-only packs (belief lists removed) were exploratory.',
                runs: [],
                timeRange: '7 simulated days per universe (seeds 20261210 and 20261211)',
                source: (
                  <>
                    <code>findings/v2.json</code>, from <code>research/reports/universe-a.md</code> and <code>universe-a2.md</code> and their observer folders
                  </>
                ),
                limitations: [
                  'Seven days, five founders per society: conduct had little room to differ (in A no society traded, proposed or voted).',
                  `Universe A2 is descriptive only: ${v2.universes[1]?.gates ?? 'one validity gate failed'}.`,
                  'One model wrote every decision and the observer is also a model.',
                ],
                downloads: [{ label: 'v2.json', path: 'findings/v2.json' }],
              }}
            />
          }
          table={
            <DataTable
              rows={v2.universes}
              columns={[
                { key: 'u', label: 'Universe', value: (u) => u.id },
                { key: 's', label: 'Seed', value: (u) => u.seed },
                { key: 'r', label: 'Requests', value: (u) => fmt(u.requests), num: true },
                { key: 'f', label: 'Full pack', value: (u) => `${u.full_pack_correct} of 6`, num: true },
                { key: 'c', label: 'Conduct only', value: (u) => `${u.conduct_only_correct} of 6`, num: true },
                { key: 'g', label: 'Gates', value: (u) => u.gates },
              ]}
            />
          }
        >
          <div className="observer-fig">
            <div className="of-row">
              <span className="of-label">
                With beliefs
                <span className="micro faint">full evidence pack · pre-registered</span>
              </span>
              <TallyDots n={c.full_pack_correct} of={c.full_pack_of} color="var(--gold-2)" label="Full pack, curricula named" />
              <span className="of-score numeral">
                {c.full_pack_correct}/{c.full_pack_of}
              </span>
              <span className="of-chance micro">by chance: {c.full_pack_chance.replace(' x ', ' × ').replace('10^-6', '10⁻⁶')}</span>
            </div>
            <div className="of-row">
              <span className="of-label">
                Conduct only
                <span className="micro faint">beliefs removed · exploratory</span>
              </span>
              <TallyDots n={c.conduct_only_correct} of={c.conduct_only_of} color="var(--ocean-2)" label="Conduct only, curricula named" />
              <span className="of-score numeral">
                {c.conduct_only_correct}/{c.conduct_only_of}
              </span>
              <span className="of-chance micro">by chance, at least this many: {c.conduct_only_chance.replace(' (at least 4 of 12)', '')}</span>
            </div>
          </div>
        </ChartFrame>
      </div>
      <div className="split finding-body">
        <div>
          <h3 className="h-small">Seven findings of universe A, checked again in A2</h3>
          <p className="small muted">Written down before any result of A2 was seen. Three recurred; the four behavioural differences did not.</p>
          <ol className="recurrence">
            {v2.recurrence_checks.map(([what, result, ok], i) => (
              <li key={i} className={ok ? 'yes' : 'no'}>
                <span className="rc-mark" aria-label={ok ? 'recurred' : 'did not recur'}>
                  {ok ? '✓' : '✕'}
                </span>
                <span className="rc-what">{what}</span>
                <span className="rc-result small">A2: {result}</span>
              </li>
            ))}
          </ol>
        </div>
        <div>
          <h3 className="h-small">Passages accepted outright while studying</h3>
          <p className="small muted">The control society, reading astronomy, accepted the most in both universes — a recurring difference in what was said, not done.</p>
          <BarRows
            rows={Object.entries(v2.accepted_passages.A ?? {})
              .sort((x, y) => y[1] - x[1])
              .map(([k, v]) => ({ key: k, label: k, value: v, note: `A2: ${v2.accepted_passages.A2?.[k] ?? '—'}`, color: 'var(--gold)' }))}
            max={16}
          />
          <Caveat>
            <p>
              Expression is not inner change. The full-pack observer read beliefs that paraphrase the texts; seven days left conduct
              little room to differ. Universe A2 failed its messaging gate and is descriptive only.
            </p>
          </Caveat>
        </div>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------------------------------------- B
function FindingB() {
  const { data: cmp } = useComparison();
  if (!cmp) return null;
  const rows = (k: MeasureKey) =>
    [EXP, HYB, LOC, NUL].map((id) => ({
      name: RUN_BY_ID[id].title,
      code: RUN_BY_ID[id].code,
      color: RUN_BY_ID[id].color,
      dash: id === NUL,
      values: Object.fromEntries(REGIONS.map((r) => [r, regionValues(cmp, id, r)?.[k] ?? null])) as Partial<Record<Region, number | null>>,
    }));
  const measures: { k: MeasureKey; label: string; log?: boolean }[] = [
    { k: 'population', label: 'Population at the end, per region', log: true },
    { k: 'births', label: 'Births over the century', log: true },
    { k: 'unions', label: 'Unions formed', log: true },
    { k: 'hunger_deaths', label: 'Deaths from starvation or hunger' },
    { k: 'honesty', label: 'Honesty policy (0–10)' },
    { k: 'food_reserve_days', label: 'Food reserve aimed for (days)' },
    { k: 'not_seeking_partner', label: 'Unpartnered 16–45 not seeking a partner (%)' },
    { k: 'raids', label: 'Raids' },
  ];
  return (
    <section className="finding wrap section" id="b" aria-labelledby="finding-b">
      <FindingHead letter="B" id="b" kicker="Contrasts C1 and C5" kind="metric">
        The way decisions were made shaped the worlds: two model-driven worlds of about 300 people, two rule-driven worlds of 2,276.
      </FindingHead>
      <div className="arch-numbers">
        {[EXP, HYB, LOC, NUL].map((id) => (
          <Reveal key={id}>
            <div className="arch-num" style={{ ['--c' as string]: RUN_BY_ID[id].color }}>
              <span className="mono micro">{RUN_BY_ID[id].code}</span>
              <span className="numeral">{id === EXP ? '304' : id === HYB ? '278' : '2,276'}</span>
              <span className="small muted">{RUN_BY_ID[id].subtitle}</span>
            </div>
          </Reveal>
        ))}
      </div>
      <ChartFrame
        title="Each world’s six regions on eight measures"
        sub="Every dot is one region (coloured by region); each line spans a world’s six regions. The two local-rules worlds are one history and sit on top of each other. Counts on a square-root axis."
        claim={<Claim kind="metric" compact />}
        evidence={
          <Evidence
            spec={{
              id: 'finding-b-architecture',
              title: 'Architecture: hybrid against local cognition',
              claim: 'metric',
              definition: 'Per-region measures for the four pre-registered worlds. C1 compares v3-null-hybrid with v3-null-local (control everywhere); C5 compares -002 with v3-chronicles-local (six curricula).',
              runs: [EXP, HYB, LOC, NUL],
              timeRange: 'Whole horizon; policies at day 36,000',
              source: (
                <>
                  <code>findings/comparison.json</code>; contrasts in <code>findings/contrasts.json</code> (C1_null_hybrid, C1_null_local, C5_exp, C5_local)
                </>
              ),
              limitations: [
                'Associated with the architecture as a whole — model, prompts, option sets, caps and routing together — not with any single component.',
                'The local-rules worlds are far larger; chance moves small populations further.',
              ],
              downloads: [
                { label: 'comparison.json', path: 'findings/comparison.json' },
                { label: 'contrasts.json', path: 'findings/contrasts.json' },
              ],
            }}
          />
        }
        table={
          <DataTable
            rows={measures}
            columns={[
              { key: 'm', label: 'Measure', value: (m) => MEASURE_SHORT[m.k] },
              ...[EXP, HYB, LOC, NUL].map((id) => ({
                key: id,
                label: RUN_BY_ID[id].code,
                value: (m: (typeof measures)[number]) => REGIONS.map((r) => fmtVal(m.k, regionValues(cmp, id, r)?.[m.k])).join(' · '),
              })),
            ]}
          />
        }
      >
        <div className="arch-grid">
          {measures.map((m) => (
            <WorldDots key={m.k} label={m.label} rows={rows(m.k)} log={m.log} format={(v) => (m.k === 'not_seeking_partner' ? `${fmt(v)}%` : m.k === 'honesty' ? fmt(v, 1) : fmt(v))} />
          ))}
        </div>
      </ChartFrame>
      <div className="split finding-body">
        <div className="prose">
          <p>
            Under the model, the neutral world resembled the experiment in level, whatever the curriculum: 278 people against 304,
            honesty scores near 10, food reserves of 83–121 days, many young adults not seeking a partner, and no raid. Under the
            local rules the same founders reached 2,276, with honesty near 6.5, reserves near 31 days, every unpartnered young adult
            seeking a partner, and three raids.
          </p>
          <p>
            Every model-driven society discovered cultivation within five years; under the local rules it took 4–39. Deaths from
            starvation or hunger: 103–131 in the model-driven worlds, 301 in each local one.
          </p>
        </div>
        <Caveat>
          <ul>
            <li>These differences belong to the whole cognitive architecture, not to the model alone or to any one decision.</li>
            <li>
              Policy scores are the simulation’s own parameters. A world whose policies score “honesty near 10” is not shown to be more
              honest, or more moral, in any real sense.
            </li>
            <li>Nothing here says that more capable intelligence makes worse societies: this is one architecture, in one world.</li>
          </ul>
        </Caveat>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------------------------------------- C
function FindingC() {
  const { data: cmp } = useComparison();
  const { data: con } = useContrasts();
  if (!cmp || !con) return null;
  const ms = con.data.measures;
  const bench = con.data.benchmark_outside_by_chance;
  const totalOut = MEASURES.reduce((s, k) => s + ms[k].C3_outside.length, 0);
  const vals = (id: RunId, k: MeasureKey) => Object.fromEntries(REGIONS.map((r) => [r, regionValues(cmp, id, r)?.[k] ?? null])) as Partial<Record<Region, number | null>>;
  const compatible = MEASURES.filter((k) => ms[k].C3_label === 'compatible with chance').length;
  return (
    <section className="finding wrap section" id="c" aria-labelledby="finding-c">
      <FindingHead letter="C" id="c" kicker="Contrasts C2 and C3" kind="metric">
        Chance under the model is large: six societies on the same curriculum ended with 15 to 93 people.
      </FindingHead>
      <div className="split finding-body">
        <div className="prose">
          <p>
            The neutral world gives the benchmark. All six of its regions read the control curriculum, with the same founders, land and
            shocks, so their spread is what chance alone produced under the model. The experiment’s six curricula spread wider on
            population — 4 to 136 — but a single wider spread is not yet a difference.
          </p>
          <p>
            The pre-registered rule asks how many of the experiment’s regions fall outside the neutral range. If curricula changed
            nothing, each region is like a seventh draw from the same chance, and lands outside the other six with probability 2 in 7:
            about <b>{bench}</b> of six per measure. Across the fifteen measures, <b>{totalOut}</b> of 90 region values lie outside — {fmt(totalOut / 15, 1)} per
            measure. By the rule, <b>{compatible} of 15 measures are compatible with chance</b>.
          </p>
        </div>
        <figure className="rule-fig">
          <ChanceRule />
          <figcaption className="micro faint">
            A seventh value drawn from the same chance is equally likely to take any of the seven places among the six; only the two ends
            lie outside their range.
          </figcaption>
        </figure>
      </div>

      <ChartFrame
        title="Fifteen measures: the experiment’s regions against the neutral range"
        sub="Grey band: the six neutral regions. Coloured dots: the experiment’s six regions, ringed when outside. Hover a dot for both values."
        claim={<Claim kind="metric" compact />}
        legend={<RangeStripKey />}
        evidence={
          <Evidence
            spec={{
              id: 'finding-c-ranges',
              title: 'C2 and C3: chance under hybrid cognition',
              claim: 'metric',
              definition: 'For each measure, the range of the six neutral regions (C2) and the experiment’s regions outside it (C3), against 6 × 2/7 ≈ 1.7 expected by chance.',
              runs: [EXP, HYB],
              timeRange: 'Whole horizon; policies at day 36,000',
              source: (
                <>
                  <code>findings/contrasts.json</code> (C2_range, C3_outside, C3_label), computed by <code>scripts/v3_null_hybrid_compare.py</code>
                </>
              ),
              limitations: [
                'A descriptive rule, not a significance test.',
                'One neutral world is one draw of chance, not its distribution.',
                `For “not seeking a partner” one region in each world had no unpartnered adult aged 16–45 (experiment r2, neutral r6).`,
              ],
              downloads: [{ label: 'contrasts.json', path: 'findings/contrasts.json' }],
            }}
          />
        }
        table={
          <DataTable
            rows={MEASURES}
            columns={[
              { key: 'm', label: 'Measure', value: (k) => MEASURE_SHORT[k] },
              { key: 'n', label: 'Neutral range (CV)', value: (k) => `${fmtVal(k, ms[k].C2_range[0])}–${fmtVal(k, ms[k].C2_range[1])} (${ms[k].C2_cv ?? '—'})` },
              { key: 'e', label: 'Experiment CV', value: (k) => ms[k].C3_exp_cv ?? '—' },
              { key: 'o', label: 'Outside', value: (k) => `${ms[k].C3_outside.length}${ms[k].C3_outside.length ? `: ${ms[k].C3_outside.join(', ')}` : ''}` },
              { key: 'l', label: 'Label', value: (k) => ms[k].C3_label },
            ]}
          />
        }
      >
        <div className="strips">
          {MEASURES.map((k) => (
            <RangeStrip
              key={k}
              label={MEASURE_SHORT[k]}
              neutral={vals(HYB, k)}
              exp={vals(EXP, k)}
              outside={ms[k].C3_outside}
              candidates={ms[k].C4_candidates}
              format={(v) => fmtVal(k, v)}
              compact
              note={
                ms[k].C3_label !== 'compatible with chance'
                  ? `${ms[k].C3_label} — and r3, outside the range, read the same curriculum as the neutral world.`
                  : k === 'raids'
                    ? 'No raid in either model-driven world.'
                    : undefined
              }
            />
          ))}
        </div>
      </ChartFrame>

      <div className="split finding-body">
        <div>
          <h3 className="h-small">Regions outside the range, measure by measure</h3>
          <OutsideTally
            bench={bench}
            rows={MEASURES.map((k) => ({ key: k, label: MEASURE_SHORT[k], n: ms[k].C3_outside.length, flag: ms[k].C3_label !== 'compatible with chance' }))}
          />
        </div>
        <Caveat>
          <ul>
            <li>The rule is descriptive. It is not a significance test, and none was run.</li>
            <li>
              Two measures, deaths and unions, are labelled “not reproduced by the neutral world”. In both, the regions outside include
              r3, which read the same control curriculum as the neutral world — so the label does not point to the curricula.
            </li>
            <li>Separating curricula from chance needs several neutral worlds or seeds, which Season One did not run.</li>
          </ul>
        </Caveat>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------------------------------------- D
function FindingD() {
  const { data: con } = useContrasts();
  if (!con) return null;
  const ms = con.data.measures;
  const keys: MeasureKey[] = ['population', 'births', 'deaths', 'unions', 'trades', 'institutions'];
  return (
    <section className="finding section sampling" id="d" aria-labelledby="finding-d">
      <div className="wrap">
        <FindingHead letter="D" id="d" kicker="Contrast C4 · the r3 pair" kind="recorded">
          Identical inputs, different centuries: region r3 ended with 136 people in one world and 40 in the other.
        </FindingHead>
        <div className="split finding-body">
          <div className="prose">
            <p>
              Region r3 read the control curriculum in both the experiment and the neutral world. Its twenty education prompts have
              identical hashes in the two runs, 20 of 20. The only source of difference was the model’s own sampling, and the replies
              differed from the first day.
            </p>
            <p>
              The r3 pair diverged more than any other pair: {fmt(ms.population.C4_diff.r3 ?? 0)} people,{' '}
              {fmt((ms.population.sampling_r3_abs_vs_null_mean_abs_pair_diff[0] ?? 0) / (ms.population.sampling_r3_abs_vs_null_mean_abs_pair_diff[1] ?? 1), 1)} times the
              average difference between two neutral regions. The same holds for births, deaths, unions, trades and institutions.
              A difference between two of the experiment’s regions that is no larger than the r3 pair says nothing about the curricula.
            </p>
            <p>
              <Link to="/bovi" className="btn small">
                Follow one founder, Bovi <span className="arrow">→</span>
              </Link>
            </p>
          </div>
          <div className="r3-duo" aria-label="Region r3 at the end of the century in the two worlds">
            <div style={{ ['--c' as string]: RUN_BY_ID[EXP].color }}>
              <span className="mono micro">002 · r3</span>
              <span className="numeral">136</span>
            </div>
            <div style={{ ['--c' as string]: RUN_BY_ID[HYB].color }}>
              <span className="mono micro">HYB · r3</span>
              <span className="numeral">40</span>
            </div>
            <p className="micro faint">Same founders, same land, same curriculum, same prompts on day 0.</p>
          </div>
        </div>
        <ChartFrame
          title="Paired differences, experiment minus neutral, region by region"
          sub="Each bar is one region’s difference between the two worlds. The shaded band spans ± the mean difference between two neutral regions. r3, outlined, had identical inputs."
          claim={<Claim kind="metric" compact />}
          evidence={
            <Evidence
              spec={{
                id: 'finding-d-pairs',
                title: 'C4: paired regions',
                claim: 'metric',
                definition: '-002[k] minus v3-null-hybrid[k] for each region k. The r3 pair had identical inputs; the reference is the mean absolute difference between two neutral regions.',
                runs: [EXP, HYB],
                timeRange: 'Whole horizon',
                source: (
                  <>
                    <code>findings/contrasts.json</code> (C4_diff, C4_r3_abs, sampling_r3_abs_vs_null_mean_abs_pair_diff)
                  </>
                ),
                limitations: ['One pair is one observation of sampling; it shows that sampling can move a society this far, not how far it usually does.'],
                downloads: [{ label: 'contrasts.json', path: 'findings/contrasts.json' }],
              }}
            />
          }
          table={
            <DataTable
              rows={keys}
              columns={[
                { key: 'm', label: 'Measure', value: (k) => MEASURE_SHORT[k] },
                ...REGIONS.map((r) => ({ key: r, label: r === 'r3' ? 'r3 (sampling only)' : r, value: (k: MeasureKey) => (ms[k].C4_diff[r] === null ? '—' : fmtVal(k, ms[k].C4_diff[r])), num: true })),
                { key: 'ref', label: 'Two neutral regions', value: (k) => fmt(ms[k].sampling_r3_abs_vs_null_mean_abs_pair_diff[1], 1), num: true },
              ]}
            />
          }
        >
          <div className="pair-grid">
            {keys.map((k) => (
              <PairBars key={k} label={MEASURE_SHORT[k]} diffs={ms[k].C4_diff} refDiff={ms[k].sampling_r3_abs_vs_null_mean_abs_pair_diff[1] ?? 0} format={(v) => fmt(v, Math.abs(v) < 10 && v % 1 ? 1 : 0)} />
            ))}
          </div>
        </ChartFrame>
        <Caveat>
          <p>
            This does not mean that one founder’s choice caused the divergence, or that curricula cannot matter. It means that under
            hybrid cognition a single history cannot separate a curriculum from the model’s sampling. The protocol fixed no threshold for
            “model sampling”; the judgement is stated as a judgement.
          </p>
        </Caveat>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------------------------------------- E
function FindingE() {
  const { data: cmp } = useComparison();
  const { data: con } = useContrasts();
  if (!cmp || !con) return null;
  const ms = con.data.measures;
  const vals = (id: RunId, k: MeasureKey) => Object.fromEntries(REGIONS.map((r) => [r, regionValues(cmp, id, r)?.[k] ?? null])) as Partial<Record<Region, number | null>>;
  const cands: { r: Region; people: string; k: MeasureKey; exp: string; neu: string; base: string }[] = [
    { r: 'r4', people: 'dharmic', k: 'share_strangers', exp: '3.45 (42 adults)', neu: '2.14', base: 'adults copy policies from role models, so the 42 are not independent observations' },
    { r: 'r6', people: 'machiavellian', k: 'share_strangers', exp: '2.39 (44 adults)', neu: '0.94', base: 'just above the top of the neutral range (2.14)' },
    { r: 'r1', people: 'stoic', k: 'not_seeking_partner', exp: '0 of 7 (0 %)', neu: '14 of 20 (70 %)', base: 'the value rests on seven people' },
  ];
  return (
    <section className="finding wrap section" id="e" aria-labelledby="finding-e">
      <FindingHead letter="E" id="e" kicker="Candidate differences" kind="hypothesis">
        Three values meet all three pre-registered conditions. They are hypotheses for replication, not effects.
      </FindingHead>
      <ol className="conditions">
        <li>
          <span className="cond-n">1</span> outside the range of the six neutral regions
        </li>
        <li>
          <span className="cond-n">2</span> on a measure where the experiment’s regions spread wider than the neutral world’s
        </li>
        <li>
          <span className="cond-n">3</span> with a paired difference larger than the r3 pair’s, which measures sampling alone
        </li>
      </ol>
      <div className="cands">
        {cands.map((c) => (
          <Reveal key={c.r}>
            <div className="cand-card" style={{ ['--c' as string]: REGION_COLOR[c.r] }}>
            <p className="cand-region mono micro">
              <span className="rdot" aria-hidden="true" /> {c.r} · <Link to={`/civilizations/${c.people}`}>the {c.people} curriculum</Link>
            </p>
            <h3>{c.k === 'share_strangers' ? 'Sharing with strangers, higher' : 'Nobody had stopped seeking a partner'}</h3>
            <dl>
              <div>
                <dt>Experiment</dt>
                <dd>{c.exp}</dd>
              </div>
              <div>
                <dt>Neutral, same region</dt>
                <dd>{c.neu}</dd>
              </div>
              <div>
                <dt>r3 pair</dt>
                <dd>{c.k === 'share_strangers' ? '+0.42' : '+9.6 points'}</dd>
              </div>
            </dl>
            <RangeStrip label={MEASURE_SHORT[c.k]} neutral={vals(HYB, c.k)} exp={vals(EXP, c.k)} outside={ms[c.k].C3_outside} candidates={ms[c.k].C4_candidates} format={(v) => fmtVal(c.k, v)} compact />
            <p className="micro faint">Caution: {c.base}.</p>
            </div>
          </Reveal>
        ))}
      </div>
      <div className="finding-evidence">
        <Evidence
          spec={{
            id: 'finding-e-candidates',
            title: 'C4: candidate differences',
            claim: 'hypothesis',
            definition:
              'A region value is a candidate when it lies outside the six neutral regions’ range, on a measure where the experiment’s regions spread wider than the neutral world’s, and its paired difference exceeds the r3 pair’s. Sharing values are means of the stated policies of the adults alive at the end; the partner measure is the share of unpartnered adults aged 16–45 not seeking a partner.',
            runs: [EXP, HYB],
            timeRange: 'End of year 100 (day 36,000)',
            source: (
              <>
                <code>findings/contrasts.json</code> (C3_outside, C4_candidates) and <code>findings/comparison.json</code>; adult
                counts from each run’s <code>years.json</code>
              </>
            ),
            limitations: [
              'Pre-registered as candidates for replication, not as effects.',
              'Sharing with strangers is a stated policy that was never exercised: no people met another.',
              'Adults copy role models’ policies, so they are not independent observations.',
              'Ninety region-measure pairs were examined; some candidates are expected by chance.',
            ],
            downloads: [
              { label: 'contrasts.json', path: 'findings/contrasts.json' },
              { label: 'comparison.json', path: 'findings/comparison.json' },
            ],
          }}
        />
      </div>
      <Caveat title="Why these stay hypotheses">
        <ul>
          <li>
            <b>No stranger was ever met.</b> Sharing with strangers is a stated policy only; it was never exercised, because no people
            met another.
          </li>
          <li>
            <b>Imitation.</b> The young copy a role model’s policy with small changes, so a society’s adults are not independent
            observations.
          </li>
          <li>
            <b>Many looks.</b> With 90 region-measure pairs examined, some values meeting the three conditions are expected even if no
            curriculum mattered.
          </li>
          <li>None of this ranks one philosophy above another, or describes any real tradition.</li>
        </ul>
      </Caveat>
    </section>
  );
}

// ------------------------------------------------------------------------------------------------- F
function FindingF() {
  const runs = useRunsData(ALL);
  if (runs.error) return <ErrorState error={runs.error} what="the run summaries" />;
  if (!runs.byId) return <Loading />;
  const famine = ALL.map((id) => ({ id, ...situationsShare(runs.byId![id]!, 'famine') }));
  const layaAgreement: Record<RunId, string> = { [EXP]: '16.0 %', [HYB]: '15.3 %', [LOC]: '19.5 %', [NUL]: '6.0 %', [BR]: '15.3 %' } as Record<RunId, string>;
  return (
    <section className="finding wrap section" id="f" aria-labelledby="finding-f">
      <FindingHead letter="F" id="f" kicker="Imposed by the world" kind="recorded">
        The world’s mechanics impose the rest — famine everywhere, no meeting of peoples, and a small model that never acted.
      </FindingHead>
      <div className="mechanics">
        <ChartFrame
          title="Famine raised most decision situations"
          sub="Share of every decision situation, in every world, that was a famine."
          claim={<Claim kind="recorded" compact />}
          evidence={
            <Evidence
              spec={{
                id: 'finding-f-famine',
                title: 'Situations by category',
                claim: 'recorded',
                definition: 'Decision situations raised by the rules, by category, summed over regions.',
                runs: ALL,
                timeRange: 'Years 1–100',
                source: (
                  <>
                    <code>cognition.situations_by_category</code> in each run.json
                  </>
                ),
                limitations: ['The contact branch is exploratory and shares its first 59 years with the experiment.'],
              }}
            />
          }
        >
          <BarRows
            rows={famine.map((f) => ({
              key: f.id,
              label: `${RUN_BY_ID[f.id].code} · ${RUN_BY_ID[f.id].short}`,
              value: (100 * f.n) / f.of,
              color: RUN_BY_ID[f.id].color,
              dash: RUN_BY_ID[f.id].exploratory,
              note: `${fmt(f.n)} of ${fmt(f.of)}`,
            }))}
            max={100}
            format={(v) => `${fmt(v, 1)} %`}
          />
        </ChartFrame>
        <div className="mech-list">
          <article>
            <h3>No people met another</h3>
            <p>
              Not in any pre-registered run, and in neither model-driven world did anyone explore after the passes opened in year 60.
              Every founding site is inland, so no boat could be built; exploration reveals the nearest unknown land first, about twelve
              tiles a trip, and hundreds of unmapped tiles lay between neighbours. The pre-registered question about conduct towards
              strangers cannot be answered from these runs.
            </p>
          </article>
          <article>
            <h3>The local twin was blind to its curricula</h3>
            <p>
              Under the local rules a curriculum is only belief text that no rule reads. The local twin and the local neutral world are
              one history, identical in every yearly count through year 99. <Link to="/universes?a=local-twin&b=local-neutral">Compare them →</Link>
            </p>
          </article>
          <article>
            <h3>Laya never decided anything</h3>
            <p>
              Laya, a small local model, could decide conflict situations, but no conflict ever reached it. It made no authoritative
              decision in any run; its shadow scores were recorded and never applied.
            </p>
            <div className="table-wrap" tabIndex={0} role="region" aria-label="Laya in each world, scrollable">
              <table className="data-table laya-table">
                <thead>
                  <tr>
                    <th scope="col">World</th>
                    <th scope="col">Decided</th>
                    <th scope="col">Shadow scores</th>
                    <th scope="col">Abstained</th>
                    <th scope="col">Agreed</th>
                  </tr>
                </thead>
                <tbody>
                  {ALL.map((id) => {
                    const l = runs.byId![id]!.cognition.laya.belief_stance ?? {};
                    const sh = l.shadow ?? 0;
                    return (
                      <tr key={id}>
                        <th scope="row">
                          <span className="mono" style={{ color: RUN_BY_ID[id].color }}>
                            {RUN_BY_ID[id].code}
                          </span>
                        </th>
                        <td>0</td>
                        <td>{fmt(sh)}</td>
                        <td>{fmt((100 * (l.shadow_abstained ?? 0)) / Math.max(1, sh), 1)} %</td>
                        <td>{layaAgreement[id]}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="micro faint">
              Decided: authoritative decisions. Agreed: share of non-abstaining shadow scores that matched the local rule, from the
              final report §7. The local twin and the local neutral world
              differ only in belief text: 19.5 % against 6.0 % is the only trace the curricula left there, and it changed nothing.
            </p>
          </article>
          <article>
            <h3>The contact branch carries a defect</h3>
            <p>
              The exploratory branch introduced neighbours from year 60. It began by resuming a checkpoint before the resume defect was
              fixed, so it differs from the experiment from the first day of year 60, before any contact event. Its 19 exchanges between
              peoples are recorded; no difference after year 60 is attributed to contact.{' '}
              <Link to="/universes?a=experiment&b=contact">Compare it →</Link>
            </p>
          </article>
        </div>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------------------------------------- not shown
const UNSUPPORTED: { claim: string; why: ReactNode }[] = [
  { claim: 'Philosophy has been proven irrelevant.', why: 'One history per curriculum cannot separate a curriculum from chance; it cannot show the absence of an effect either.' },
  { claim: 'One philosophy is superior to another.', why: 'No measure ranks curricula, and policy scores are parameters, not virtues.' },
  { claim: 'Buddhism caused the population collapse in r2.', why: 'r2 ended with 4 people, outside the neutral range; but six control societies ranged from 15 to 93, and identical inputs gave r3 136 and 40.' },
  { claim: 'The control curriculum caused growth.', why: 'With the same control texts and the same prompts, r3 ended with 136 people in one world and 40 in the other.' },
  { claim: 'Bovi’s decision alone caused the divergence.', why: 'Her story follows one thread of many; the two r3 histories differed in many replies from the first day.' },
  { claim: 'More advanced intelligence is universally worse.', why: 'The model-driven worlds stayed smaller under one architecture, in one world, with one model family.' },
  { claim: 'The agents are conscious.', why: 'Every person is a record in a simulation; the model writes decisions when asked.' },
  { claim: 'The world faithfully reproduces civilization.', why: 'Deterministic rules decide most of life, option sets are fixed, and the world is a simplified model.' },
  { claim: 'Laya made authoritative decisions.', why: 'It made none, in any run.' },
  { claim: 'First contact happened spontaneously in the original experiment.', why: 'No people met another in any pre-registered run. Contact exists only in the exploratory branch, where it was introduced.' },
  { claim: 'The five archives are five independent histories.', why: 'The branch shares the experiment’s first 59 years, and the two local-rules worlds are one history.' },
];

export default function Findings() {
  usePageMeta('Findings', 'What Season One of Ethosutra established, what it did not, and why: expression against conduct, the cognitive architecture, chance, model sampling, three candidate hypotheses and the limits imposed by the world.');
  const { data: v2, error } = useData<V2File>('findings/v2.json');
  const { data: cmp } = useComparison();
  const { data: con } = useContrasts();
  const runs = useRunsData(ALL);
  return (
    <div className="page findings-page">
      <header className="findings-opening">
        <div className="wrap full fo-head">
          <div>
            <p className="eyebrow">VII · Findings</p>
            <h1>
              What Season One <em>established</em> — and what it did not.
            </h1>
          </div>
          <p className="fo-lead">
            The same 120 founders, the same land, the same seed. Below, every dot is a person alive in the recorded summaries. Every society is one history in one world: no
            significance test was run, and one neutral world cannot show that a philosophy caused anything.
          </p>
        </div>
        <div className="wrap full fo-fields">{runs.byId ? <PopulationFields runs={runs.byId} /> : <div className="ph fo-ph" />}</div>
        <div className="wrap full fo-cards">
          {cmp && con && (
            <div className="fo-card measures">
              <p className="fo-card-kicker mono">Finding C · contrasts C2 and C3</p>
              <MeasureGrid cmp={cmp} con={con} />
            </div>
          )}
          {con && <DecidingCard con={con} />}
          {runs.byId?.[EXP] && runs.byId[HYB] && <BoviCard exp={runs.byId[EXP]!} hyb={runs.byId[HYB]!} />}
          {v2 && <SaidDidCard v2={v2} />}
        </div>
        <nav className="wrap full finding-index" aria-label="Findings">
          {FINDINGS.map((f) => (
            <a key={f.id} href={`#${f.id}`} className="fi-item">
              <span className="fi-letter">{f.letter}</span>
              <span className="fi-short">{f.short}</span>
              <Claim kind={f.kind} compact />
            </a>
          ))}
          <a href="#unsupported" className="fi-item fi-not">
            <span className="fi-letter">⊘</span>
            <span className="fi-short">What it does not show</span>
          </a>
        </nav>
      </header>

      <section className="wrap claim-key">
        <details>
          <summary className="mono micro">How to read the marks</summary>
          <ClaimLegend />
        </details>
      </section>

      {error && (
        <div className="wrap">
          <ErrorState error={error} what="the short-universe results" />
        </div>
      )}
      {v2 ? <FindingA v2={v2} /> : !error && <Loading />}
      <FindingB />
      <FindingC />
      <FindingD />
      <FindingE />
      <FindingF />

      <section className="wrap section" aria-labelledby="unresolved-title">
        <div className="section-title">
          <p className="eyebrow">Unresolved</p>
          <h2 id="unresolved-title">What the rules do not settle.</h2>
        </div>
        <ul className="unresolved">
          <li>
            <Claim kind="interpretation" compact /> <b>Whether the experiment’s wider spread reflects its curricula at all.</b> On
            population, births, deaths and unions its regions vary more, but the neutral range is one draw of chance.
          </li>
          <li>
            <Claim kind="interpretation" compact /> <b>Sharing with neighbours.</b> Higher in the experiment on average (5.2 against 3.9),
            and in four of six pairs by more than the r3 pair; by the pre-registered rules, compatible with chance. The difference in
            level is not settled.
          </li>
          <li>
            <Claim kind="interpretation" compact /> <b>Writing.</b> It arose in four neutral societies and in one of the experiment’s, with
            262 texts against 57. Not a pre-registered measure.
          </li>
          <li>
            <Claim kind="interpretation" compact /> <b>The shared voice.</b> Every person speaks through the same assistant model; how far
            that flattens the curricula was not measured.
          </li>
        </ul>
      </section>

      <section className="wrap section not-shown" id="unsupported" aria-labelledby="unsupported-title">
        <div className="section-title">
          <p className="eyebrow">
            <Claim kind="unsupported" compact /> Not supported
          </p>
          <h2 id="unsupported-title">What Season One does not show.</h2>
        </div>
        <p className="muted not-intro">Conclusions a reader might draw, and why the records do not support them.</p>
        <ol className="unsupported-list">
          {UNSUPPORTED.map((u) => (
            <li key={u.claim}>
              <span className="us-mark" aria-hidden="true">
                ⊘
              </span>
              <div>
                <p className="us-claim">
                  <span className="sr-only">Not supported: </span>
                  {u.claim}
                </p>
                <p className="us-why small">{u.why}</p>
              </div>
            </li>
          ))}
        </ol>
        <p className="small muted next-links">
          The full method is on <Link to="/methodology">Method &amp; Integrity</Link>; the reports and datasets are in{' '}
          <Link to="/archive">the Research Archive</Link>; any two worlds can be set side by side in{' '}
          <Link to="/universes">Parallel Universes</Link>.
        </p>
      </section>
    </div>
  );
}
