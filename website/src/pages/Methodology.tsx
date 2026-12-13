import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Caveat, ErrorState, Loading, SectionTitle } from '../components/Bits';
import { Claim, ClaimLegend } from '../components/Claim';
import { Evidence } from '../components/Evidence';
import { usePageMeta } from '../components/Layout';
import { useData, useDataMany, type Manifest, type RunData } from '../lib/data';
import { fmt } from '../lib/format';
import { REGIONS, RUNS, RUN_BY_ID, type Region, type RunId } from '../lib/runs';
import { destination } from '../lib/site';
import { useHashScroll } from './lab/hash';
import { CONTRASTS, MatchedDesign } from './method/Matrix';
import { ResumeDefect } from './method/Resume';
import '../styles/pages/method.css';

// ------------------------------------------------------------------------------------------ data types

interface Spread {
  min: number;
  max: number;
  mean: number;
  cv: number | null;
}
interface ContrastMeasure {
  label: string;
  C1_null_hybrid: Spread;
  C1_null_local: Spread;
  C2_range: [number, number];
  C2_cv: number | null;
  C3_exp_cv: number | null;
  C3_outside: Region[];
  C3_label: string;
  C4_diff: Record<Region, number | null>;
  C4_r3_abs: number | null;
  C4_candidates: Region[];
  regions_without_value: Record<string, Region[]>;
  C5_exp: Spread;
  C5_local: Spread;
}
interface ContrastsFile {
  source: string;
  sha256: string;
  data: { benchmark_outside_by_chance: number; measures: Record<string, ContrastMeasure> };
}
interface ComparisonFile {
  source: string;
  data: {
    measures: Record<string, string>;
    runs: { run: RunId; regions: Record<Region, Record<string, number | string | null>> }[];
  };
}

// ------------------------------------------------------------------------------------------ static content

const GATES: { key: string; name: string; rule: string }[] = [
  { key: 'event_chain', name: 'Event chain', rule: 'Every stored event is hash-linked to the one before it, and the chain verifies.' },
  { key: 'checkpoints_reproduce_hash', name: 'Checkpoints', rule: 'Every checkpoint reproduces its stored state hash.' },
  { key: 'conservation', name: 'Conservation', rule: 'Goods, treasuries and wild stocks balance against the ledger and the integrated flows at every checkpoint.' },
  { key: 'no_impossible_state', name: 'No impossible state', rule: 'No store, stock or bodily reserve outside its bounds.' },
  { key: 'isolation_before_contact', name: 'Isolation before contact', rule: 'Before year 60 no one lives outside their region, holds another region’s belief or knows another region’s settlement.' },
  { key: 'lineage_and_technology', name: 'Lineage & technology', rule: 'Parents exist and were born before their children; mothers are female; no technology without its prerequisites.' },
  { key: 'cognitive_envelopes', name: 'Cognitive envelopes', rule: 'At most 600 external calls, and no society above its education, contact, life or service-level envelope.' },
  { key: 'laya_confined', name: 'Laya confinement', rule: 'No acting Laya decision outside conflict response; no month above its caps.' },
  { key: 'yearly_hashes', name: 'Replay', rule: 'A re-run from day 0 with the recorded decisions reproduces the yearly state hashes, for at least the first 10 years.' },
];


const LIMITS_PROTOCOL = [
  'Deterministic rules shape most of life; the model writes policies, beliefs and reflections, not daily acts.',
  'Each person makes few model calls.',
  'Every person speaks through the same assistant persona.',
  'Founder traits are identical in every region, by design.',
  'Option sets are fixed.',
  'The curricula are not anonymized: the model may recognise a tradition’s texts.',
  'There is one history per treatment.',
];

const LIMITS_FOUND: [string, string][] = [
  ['Contact was not reachable.', 'The passes opened in year 60, but exploration reveals about 12 tiles a trip and hundreds of unmapped tiles lay between neighbours; no people met another in a pre-registered run. This was not checked before launch.'],
  ['Laya could not act.', 'No conflict situation reached its acting category, and the validity of that category was never tested in place.'],
  ['The local twin was blind to the treatment.', 'Under the local rules a curriculum is only belief text that no rule reads.'],
  ['The resume defect.', 'It touches the Local Twin’s year 100 and the whole Contact Branch. Fixed on 2026-12-11 (commit 9639250); those histories are kept as recorded.'],
  ['Scale.', 'Local-rule worlds grow to 2,276 people, hybrid worlds stay near 300; relative chance variation is larger in small populations, so only a neutral world under the same cognition is a fair baseline.'],
  ['One neutral world.', 'It gives one draw of the chance spread under hybrid cognition, not its distribution.'],
  ['No threshold for “model sampling”.', 'The protocol fixed none; the numbers are reported and the judgement is stated as a judgement.'],
  ['The neutral world restarted on day 0.', 'Paused by the budget guard during education, it restarted from genesis and reused its 94 stored replies.'],
  ['Small denominators.', 'The share not seeking a partner rests on 0 to 30 people per region; policy means average adults who copied one another.'],
];

const CHECK_GROUPS = [
  ['Totals', 'births, deaths, hunger deaths, unions, trades, texts, institutions, distinct technologies and end population against the generated tables'],
  ['Event counts and gates', 'per run, against the evidence pack'],
  ['People index', '120 founders plus every birth, with alive flags at day 36,000'],
  ['Replies and Laya', 'model replies per run, shadow evaluations, and zero authoritative decisions'],
  ['Per-region measures', 'every region against comparison.json, including final policies'],
  ['Checkpoints', 'checkpoint living counts equal populations; year summaries within 2 of the same-day checkpoint'],
  ['Lineages', 'founder lineages against the evidence pack'],
  ['Report figures', 'the 1,260 requests, a founder’s lineage, writing years, branch facts, no contact in pre-registered runs, the local raids'],
  ['Checksums', 'every file in the manifest against its recorded SHA-256'],
];

// ------------------------------------------------------------------------------------------ pieces

function DesignGrid({ runs }: { runs: Partial<Record<RunId, RunData>> }) {
  const cell = (id: RunId, prereg: string) => {
    const m = RUN_BY_ID[id];
    const r = runs[id];
    return (
      <Link to="/universes" className="design-cell" style={{ ['--w' as string]: m.color }}>
        <span className="design-code mono">{m.code}</span>
        <b>{m.title}</b>
        <span className="small muted">{m.subtitle}</span>
        <span className="micro faint">{prereg}</span>
        {r && (
          <span className="design-nums mono micro">
            120 → {fmt(r.end.total)} people · {fmt(r.status.events)} events
          </span>
        )}
      </Link>
    );
  };
  return (
    <div className="design">
      <div className="design-grid" role="table" aria-label="The two-by-two design: curricula against cognition">
        <div role="row" className="design-row head">
          <span role="columnheader" />
          <span role="columnheader">Hybrid cognition (a model, sparingly)</span>
          <span role="columnheader">Local rules only</span>
        </div>
        <div role="row" className="design-row">
          <span role="rowheader" className="design-rh">
            Six curricula
          </span>
          <span role="cell">{cell('v3-chronicles-002', 'the experiment · pre-registered 2026-12-09')}</span>
          <span role="cell">{cell('v3-chronicles-local', 'local twin · pre-registered 2026-12-09')}</span>
        </div>
        <div role="row" className="design-row">
          <span role="rowheader" className="design-rh">
            Control everywhere
          </span>
          <span role="cell">{cell('v3-null-hybrid', 'neutral world · pre-registered 2026-12-11, before launch')}</span>
          <span role="cell">{cell('v3-null-local', 'chance baseline · pre-registered 2026-12-09')}</span>
        </div>
      </div>
      <div className="design-branch">
        {cell('v3-chronicles-002-contact', 'exploratory · not pre-registered · never a baseline')}
        <p className="micro faint">
          Branched from the Experiment’s year-60 checkpoint with one change: each people was told of its nearest neighbour (ADR 0013). It carries the resume
          defect and is described apart.
        </p>
      </div>
    </div>
  );
}

function StripChart({ hyb, exp, range, outside }: { hyb: (number | null)[]; exp: (number | null)[]; range: [number, number]; outside: Region[] }) {
  const vals = [...hyb, ...exp].filter((v): v is number => v !== null);
  const lo = Math.min(...vals, range[0]);
  const hi = Math.max(...vals, range[1]);
  const pad = (hi - lo || 1) * 0.06;
  const W = 640;
  const x = (v: number) => 90 + ((v - (lo - pad)) / (hi - lo + 2 * pad)) * (W - 110);
  const row = (vs: (number | null)[], y: number, isExp: boolean) => {
    // stagger labels of nearby dots so they stay legible
    const lift: Record<number, number> = {};
    const order = vs.map((v, i) => [v, i] as const).filter((p): p is readonly [number, number] => p[0] !== null).sort((a, b) => a[0] - b[0]);
    let last = -1e9;
    let level = 0;
    for (const [v, i] of order) {
      level = x(v) - last < 16 ? level + 1 : 0;
      lift[i] = level;
      last = x(v);
    }
    return vs.map((v, i) => {
      const r = REGIONS[i]!;
      if (v === null) return null;
      const out = isExp && outside.includes(r);
      const dy = (lift[i] ?? 0) * 10;
      return (
        <g key={`${y}-${r}`} transform={`translate(${x(v)},${y})`}>
          {out && <circle r={10} className="strip-out" />}
          <circle r={5.5} style={{ fill: `var(--${r})` }} className="strip-dot" />
          <text y={isExp ? 24 + dy : -12 - dy} textAnchor="middle" className="strip-lab">
            {r}
          </text>
        </g>
      );
    });
  };
  return (
    <svg viewBox={`0 0 ${W} 160`} className="strip" role="img" aria-label="The neutral world's six regions, its range, and the Experiment's six regions on the same scale">
      <rect x={x(range[0])} y={22} width={Math.max(2, x(range[1]) - x(range[0]))} height={112} className="strip-band" />
      <line x1={90} x2={W - 20} y1={56} y2={56} className="strip-axis" />
      <line x1={90} x2={W - 20} y1={106} y2={106} className="strip-axis" />
      <text x={0} y={60} className="strip-row">
        Neutral (HYB)
      </text>
      <text x={0} y={110} className="strip-row">
        Experiment
      </text>
      <text x={x(range[0])} y={154} textAnchor="middle" className="strip-tick">
        {fmt(range[0], range[0] % 1 ? 2 : 0)}
      </text>
      <text x={x(range[1])} y={154} textAnchor="middle" className="strip-tick">
        {fmt(range[1], range[1] % 1 ? 2 : 0)}
      </text>
      {row(hyb, 56, false)}
      {row(exp, 106, true)}
    </svg>
  );
}

function RuleMachine({ contrasts, comparison }: { contrasts: ContrastsFile; comparison: ComparisonFile }) {
  const keys = Object.keys(contrasts.data.measures);
  const [key, setKey] = useState('population');
  const m = contrasts.data.measures[key]!;
  const bench = contrasts.data.benchmark_outside_by_chance;
  const regionVals = (run: RunId) => {
    const r = comparison.data.runs.find((x) => x.run === run)!;
    return REGIONS.map((g) => {
      const v = r.regions[g]?.[key];
      return typeof v === 'number' ? v : null;
    });
  };
  const hyb = regionVals('v3-null-hybrid');
  const exp = regionVals('v3-chronicles-002');
  const nOut = m.C3_outside.length;
  const wider = m.C3_exp_cv !== null && m.C2_cv !== null && m.C3_exp_cv > m.C2_cv;
  const compatible = !wider || nOut <= 2;
  const cvs = (v: number | null) => (v === null ? '—' : fmt(v, 2));

  return (
    <div className="rules">
      <label className="field rules-pick">
        <span>Measure (all 15 pre-specified, none dropped)</span>
        <select className="input" value={key} onChange={(e) => setKey(e.target.value)}>
          {keys.map((k) => (
            <option key={k} value={k}>
              {contrasts.data.measures[k]!.label}
            </option>
          ))}
        </select>
      </label>
      <StripChart hyb={hyb} exp={exp} range={m.C2_range} outside={m.C3_outside} />
      <ol className="rule-steps">
        <li className={nOut > 2 ? 'hit' : ''}>
          <span className="rule-q">Regions outside the neutral range</span>
          <span className="rule-a">
            <b>{nOut}</b> {nOut ? `(${m.C3_outside.join(', ')})` : ''} <span className="faint">against ≈{fmt(bench, 1)} by chance</span>
          </span>
        </li>
        <li className={wider ? 'hit' : ''}>
          <span className="rule-q">Is the Experiment’s variation wider?</span>
          <span className="rule-a">
            CV <b>{cvs(m.C3_exp_cv)}</b> against <b>{cvs(m.C2_cv)}</b> {wider ? '— wider' : '— not wider'}
          </span>
        </li>
        <li className="rule-verdict">
          <span className="rule-q">Pre-registered label</span>
          <span className="rule-a">
            <b className={compatible ? 'v-chance' : 'v-not'}>{m.C3_label}</b>
            {(compatible ? 'compatible with chance' : 'not reproduced by the neutral world') !== m.C3_label && <span className="faint"> (recomputed label differs)</span>}
          </span>
        </li>
        <li>
          <span className="rule-q">Candidates (outside, wider, and a paired difference larger than r3’s {m.C4_r3_abs === null ? '—' : fmt(m.C4_r3_abs, m.C4_r3_abs % 1 ? 2 : 0)})</span>
          <span className="rule-a">{m.C4_candidates.length ? <b className="v-cand">{m.C4_candidates.join(', ')}</b> : <span className="faint">none</span>}</span>
        </li>
      </ol>
      {Object.values(m.regions_without_value).some((x) => x.length > 0) && (
        <p className="micro faint">
          No value (no one in the denominator):{' '}
          {Object.entries(m.regions_without_value)
            .filter(([, v]) => v.length)
            .map(([run, v]) => `${RUN_BY_ID[run as RunId]?.code ?? run} ${v.join(', ')}`)
            .join('; ')}
          .
        </p>
      )}
    </div>
  );
}

function BenchmarkFigure() {
  return (
    <figure className="bench" aria-label="Seven exchangeable values: the chance that a given one is the smallest or the largest is two in seven">
      <div className="bench-dots" aria-hidden="true">
        {[0.08, 0.2, 0.33, 0.47, 0.6, 0.74, 0.9].map((p, i) => (
          <i key={i} style={{ left: `${p * 100}%` }} className={i === 0 || i === 6 ? 'edge' : ''} />
        ))}
      </div>
      <figcaption>
        <p className="bench-eq numeral">
          6 × 2/7 ≈ 1.7
        </p>
        <p className="small muted">
          If the regions were exchangeable, a seventh neutral region would be the smallest or the largest of seven — outside the range of the other six — with
          probability 2/7. Six regions of the Experiment would therefore put about 1.7 outside the neutral range by chance alone. The count is reported against
          this benchmark, never tested.
        </p>
      </figcaption>
    </figure>
  );
}

// ------------------------------------------------------------------------------------------ page

const RUN_IDS = RUNS.map((r) => r.id);

export default function Methodology() {
  const d = destination('/methodology');
  usePageMeta(d?.title ?? 'Method & Integrity', d?.description);
  useHashScroll();
  const runs = useDataMany<RunData>(RUN_IDS.map((r) => `runs/${r}/run.json`));
  const manifest = useData<Manifest>('manifest.json');
  const contrasts = useData<ContrastsFile>('findings/contrasts.json');
  const comparison = useData<ComparisonFile>('findings/comparison.json');
  const byId = useMemo(() => Object.fromEntries((runs.data ?? []).map((r) => [r.run, r])) as Partial<Record<RunId, RunData>>, [runs.data]);
  const totalBytes = manifest.data?.files.reduce((a, f) => a + f.bytes, 0) ?? 0;

  return (
    <div className="page method">
      <MatchedDesign runs={byId} limitCount={LIMITS_PROTOCOL.length + LIMITS_FOUND.length}>
        <nav aria-label="Breadcrumb" className="breadcrumbs">
          <Link to="/">Ethosutra</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page">{d?.title ?? 'Method & Integrity'}</span>
        </nav>
        <p className="eyebrow md-eyebrow">{`${d?.num ?? 'VIII'} · Method & Integrity`}</p>
      </MatchedDesign>

      <section className="section tight wrap" aria-labelledby="q-title">
        <SectionTitle num="01" kicker="The question" id="question">
          <span id="q-title">Do the histories differ?</span>
        </SectionTitle>
        <blockquote className="method-q display">
          When the founders of six otherwise matched societies study different philosophical curricula, and their descendants live under the same rules, do the
          societies’ histories differ?
        </blockquote>
        <p className="micro faint method-q-src">Protocol v3-chronicles §1, pre-registered 2026-12-09. The study is exploratory and descriptive; no outcome was predicted or preferred.</p>
        <div className="method-facts">
          {[
            ['One seed', '20261213. Six regions in a ring around a central sea, each a copy of one land template with the same founding site.'],
            ['Matched founders', 'Twenty per region, identical everywhere: the same names, sexes, ages, traits and skills.'],
            ['One treatment', 'Four passages per founder from one curriculum: stoic, buddhist, control, dharmic, confucian, machiavellian for r1 … r6.'],
            ['Blind rules', 'The engine sees region indices only. No treatment label reaches a rule, a prompt or a payload.'],
            ['Shared shocks', 'Droughts, harsh winters and epidemics are drawn for the whole world: every region meets the same ones.'],
            ['A century', '100 years of 360 days. The passes and the sea between neighbours open at the start of year 60.'],
          ].map(([t, s]) => (
            <div key={t} className="method-fact">
              <b>{t}</b>
              <span className="small muted">{s}</span>
            </div>
          ))}
        </div>
        <Caveat title="How a curriculum can matter">
          <p>
            Only through the education prompt. Founders’ replies become beliefs and remembered reflections, and only these carry a curriculum into later prompts.
            The local rules read traits, policies and stores, never belief text: under them the curricula changed nothing. That is why the neutral world had to
            be run with the model.
          </p>
        </Caveat>
      </section>

      <section className="section tight wrap" aria-labelledby="worlds-title">
        <SectionTitle num="02" kicker="Five worlds, one design" id="worlds">
          <span id="worlds-title">Two questions crossed: what they studied, and who decided.</span>
        </SectionTitle>
        {runs.error && <ErrorState error={runs.error} what="the run summaries" />}
        <DesignGrid runs={byId} />
        <ol className="method-timeline">
          <li>
            <span className="mono">2026-12-09</span> The Chronicles protocol is pre-registered. <code>v3-chronicles-001</code> is stopped at its first month
            boundary, before any life situation, after a code review finds defects; the experiment is relaunched as <code>-002</code> with the same seed and
            design.
          </li>
          <li>
            <span className="mono">2026-12-11</span> The resume defect is found and fixed (commit 9639250). The Experiment is replayed for all 100 years with
            identical yearly hashes. The neutral-world protocol is pre-registered <em>before</em> its launch; the world completes its 100 years on 540 of 600
            requests.
          </li>
          <li>
            <span className="mono">{manifest.data?.generated_at.slice(0, 10) ?? '2026-12-12'}</span> This website’s datasets are exported read-only from the five
            archives and checked.
          </li>
        </ol>
      </section>

      <section className="section tight wrap" aria-labelledby="gates-title">
        <SectionTitle num="03" kicker="Integrity gates" id="gates">
          <span id="gates-title">A run is a valid record only if all nine pass.</span>
        </SectionTitle>
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Integrity gates, scrollable">
          <table className="data-table gates-table">
            <caption className="micro faint">
              Gates 1–8 from <code>chronicles evaluate</code> (run.json, gates). Replay is checked by <code>chronicles verify</code>: the Experiment 100 of 100
              years, the Neutral World 10 of 10; the final report records all nine gates passing for every run (§2). A failure would be reported, not repaired.
            </caption>
            <thead>
              <tr>
                <th scope="col">Gate</th>
                {RUNS.map((r) => (
                  <th scope="col" key={r.id}>
                    <span className="rdot" style={{ ['--c' as string]: r.color }} /> {r.code}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {GATES.map((g, i) => (
                <tr key={g.key}>
                  <th scope="row">
                    <span className="gate-n mono">{i + 1}</span> <b>{g.name}</b>
                    <span className="gate-rule">{g.rule}</span>
                  </th>
                  {RUNS.map((r) => {
                    const v = byId[r.id]?.gates.gates[g.key];
                    return (
                      <td key={r.id} className={v === false ? 'gate-fail' : 'gate-pass'}>
                        {v === undefined ? '…' : v === false ? '✕' : v === null ? '✓ verify' : '✓'}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="section tight wrap" aria-labelledby="contrasts-title">
        <SectionTitle num="04" kicker="Pre-registered comparisons" id="contrasts">
          <span id="contrasts-title">Five contrasts, read by rules fixed before launch.</span>
        </SectionTitle>
        <div className="contrast-cards">
          {CONTRASTS.map((c) => (
            <div key={c.id} className="contrast-card">
              <span className="contrast-id numeral">{c.id}</span>
              <b>{c.name}</b>
              <span className="contrast-runs mono micro">
                {c.a}
                {c.b ? ` vs ${c.b}` : ' alone'}
              </span>
              <span className="small muted">{c.text}</span>
            </div>
          ))}
        </div>

        <div className="split method-split">
          <BenchmarkFigure />
          <div className="labels">
            <h3>The labels</h3>
            <dl>
              <dt>
                <Claim kind="interpretation" compact /> Compatible with chance
              </dt>
              <dd>The Experiment’s coefficient of variation is no larger than the neutral world’s, or at most two of its regions lie outside the neutral range.</dd>
              <dt>
                <Claim kind="interpretation" compact /> Not reproduced by the neutral world
              </dt>
              <dd>Wider spread, and three or more regions outside. A description, not a finding of cause.</dd>
              <dt>
                <Claim kind="hypothesis" compact /> Candidate philosophical difference
              </dt>
              <dd>A region outside the range, on a measure with wider variation, whose paired difference exceeds r3’s in absolute value. A hypothesis for replication, never an established effect.</dd>
              <dt>
                <Claim kind="interpretation" compact /> Associated with the cognitive architecture
              </dt>
              <dd>Differences in level between the two architectures (C1, C5), not attributed to any single component.</dd>
              <dt>
                <Claim kind="interpretation" compact /> Imposed by the world’s mechanics
              </dt>
              <dd>Patterns present in every run whatever the curriculum and the cognition.</dd>
            </dl>
          </div>
        </div>

        <h3 className="method-h3">Apply the rules yourself</h3>
        {contrasts.loading || comparison.loading ? <Loading /> : null}
        {contrasts.error && <ErrorState error={contrasts.error} what="the contrasts" />}
        {contrasts.data && comparison.data && <RuleMachine contrasts={contrasts.data} comparison={comparison.data} />}
        {contrasts.data && (
          <div className="method-evidence">
            <Evidence
              spec={{
                id: 'contrasts',
                title: 'The pre-registered contrasts',
                claim: 'metric',
                definition: 'Ranges, coefficients of variation and paired differences per measure, computed by scripts/v3_null_hybrid_compare.py from the five archives.',
                runs: ['v3-chronicles-002', 'v3-null-hybrid', 'v3-chronicles-local', 'v3-null-local'],
                timeRange: 'End state at day 36,000; per-region totals over the century',
                source: `${contrasts.data.source} (SHA-256 ${contrasts.data.sha256.slice(0, 12)}…)`,
                limitations: ['One history per region and one neutral world: no significance tests, no p-values.', 'Candidates are hypotheses for replication, never established effects.'],
                downloads: [
                  { label: 'contrasts.json', path: 'findings/contrasts.json' },
                  { label: 'comparison.json', path: 'findings/comparison.json' },
                ],
                children: (
                  <p className="small">
                    13 of 15 measures are compatible with chance; deaths and unions are not reproduced by the neutral world (in both, r3 is among the regions
                    outside, and r3 studied the same control curriculum). Three candidate differences meet all three conditions: sharing with strangers in r4 and r6,
                    and not seeking a partner in r1.
                  </p>
                ),
              }}
            />
          </div>
        )}
        <div className="method-legend">
          <h3 className="method-h3">How every claim on this site is marked</h3>
          <ClaimLegend />
        </div>
      </section>

      <section className="section tight wrap" aria-labelledby="lim-title">
        <SectionTitle num="05" kicker="Limitations" id="limitations">
          <span id="lim-title">What Season One cannot tell you.</span>
        </SectionTitle>
        <div className="split method-split">
          <div>
            <h3 className="method-h3">Stated in the protocol</h3>
            <ul className="lim-list">
              {LIMITS_PROTOCOL.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="method-h3">Found during Season One</h3>
            <ul className="lim-list found">
              {LIMITS_FOUND.map(([t, s]) => (
                <li key={t}>
                  <b>{t}</b> {s}
                </li>
              ))}
            </ul>
          </div>
        </div>
        <ResumeDefect runs={byId} />
        <Caveat title="What no run here can establish">
          <p>
            That a philosophy caused anything, that one tradition is better than another, or anything about real traditions or peoples. Every society is one
            history in one world, and every difference between regions is a single observation. Separating curricula from chance needs replicate worlds.
          </p>
        </Caveat>
      </section>

      <section className="section tight wrap" aria-labelledby="prov-title">
        <SectionTitle num="06" kicker="Provenance of this website" id="provenance">
          <span id="prov-title">From five archives to these pages, read-only.</span>
        </SectionTitle>
        {manifest.error && <ErrorState error={manifest.error} what="the data manifest" />}
        {manifest.data && (
          <>
            <div className="prov-head">
              <dl className="kv">
                <dt>Dataset</dt>
                <dd>{manifest.data.dataset}</dd>
                <dt>Generated</dt>
                <dd className="mono">{manifest.data.generated_at}</dd>
                <dt>Generator</dt>
                <dd className="mono">{manifest.data.generator}</dd>
                <dt>Code</dt>
                <dd>
                  <span className="mono">{manifest.data.code_version.git_head}</span> (repository head at export) · Season One tag{' '}
                  <span className="mono">season-one</span> at commit <span className="mono">{manifest.data.code_version.season_one_tag}</span>
                </dd>
                <dt>Files</dt>
                <dd>
                  {fmt(manifest.data.files.length)} files, {fmt(totalBytes / 1e6, 1)} MB, each with a SHA-256 — <Link to="/archive#datasets">browse them</Link>
                </dd>
                <dt>Schema</dt>
                <dd>version {manifest.data.schema_version}</dd>
              </dl>
              <div className="checks">
                <p className="numeral checks-num">1,132</p>
                <p className="small">
                  consistency checks passed, 0 failed <span className="faint">(website/pipeline/check_site_data.py, re-run 2026-12-12)</span>
                </p>
                <p className="micro faint">Every assertion compares an exported number with an independent source: the evidence pack, the generated tables, and figures stated in the final report.</p>
              </div>
            </div>
            <div className="table-wrap" tabIndex={0} role="region" aria-label="Sources, scrollable">
              <table className="data-table prov-table">
                <caption className="micro faint">Sources, from manifest.json. The archives themselves are not part of this website; their checksums file is identified by its SHA-256.</caption>
                <thead>
                  <tr>
                    <th scope="col">World</th>
                    <th scope="col">Archive</th>
                    <th scope="col">Events</th>
                    <th scope="col">Chain head</th>
                    <th scope="col">checksums.sha256</th>
                  </tr>
                </thead>
                <tbody>
                  {RUNS.map((r) => {
                    const s = manifest.data!.sources[r.id];
                    if (!s) return null;
                    return (
                      <tr key={r.id}>
                        <th scope="row">
                          <span className="rdot" style={{ ['--c' as string]: r.color }} /> {r.code}
                        </th>
                        <td className="mono micro">{s.archive}</td>
                        <td>{fmt(s.events)}</td>
                        <td className="mono micro" title={s.chain_head}>
                          {s.chain_head.slice(0, 16)}…
                        </td>
                        <td className="mono micro" title={s.checksums_sha256 ?? ''}>
                          {s.checksums_sha256 ? `${s.checksums_sha256.slice(0, 16)}…` : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="split method-split">
              <div>
                <h3 className="method-h3">What the 1,132 checks cover</h3>
                <dl className="kv check-kv">
                  {CHECK_GROUPS.map(([k, v]) => (
                    <div key={k} style={{ display: 'contents' }}>
                      <dt>{k}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              <div>
                <h3 className="method-h3">Withheld by design</h3>
                <ul className="lim-list">
                  {manifest.data.redaction_policy.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </div>
            </div>
          </>
        )}
      </section>

      <section className="section tight wrap" aria-labelledby="y99-title">
        <SectionTitle num="07" kicker="A note on endings" id="year-100">
          <span id="y99-title">Year 99 or day 36,000?</span>
        </SectionTitle>
        <div className="split method-split">
          <div className="prose">
            <p>
              Each run records a summary at the end of years 1 to 99, and its last checkpoint at day 36,000, the end of year 100. The final report and this site
              read <b>final populations from the day-36,000 end state</b>, never from the year-99 summary.
            </p>
            <p>
              A summary and the checkpoint of the same day are taken at slightly different moments of that day, so a few year summaries differ from the same-day
              checkpoint by one or two people. The consistency checks allow at most two and list every case.
            </p>
          </div>
          {runs.data && (
            <div className="table-wrap" tabIndex={0} role="region" aria-label="Population by region, scrollable">
              <table className="data-table">
                <caption className="micro faint">Population, all six regions: year-99 summary (day 35,640) and end state (day 36,000).</caption>
                <thead>
                  <tr>
                    <th scope="col">World</th>
                    <th scope="col">Year-99 summary</th>
                    <th scope="col">Day 36,000</th>
                  </tr>
                </thead>
                <tbody>
                  {RUNS.map((r) => {
                    const x = byId[r.id];
                    if (!x) return null;
                    const y99 = REGIONS.reduce((a, g) => a + (x.annual.summary[g].population.at(-1) ?? 0), 0);
                    return (
                      <tr key={r.id}>
                        <th scope="row">
                          <span className="rdot" style={{ ['--c' as string]: r.color }} /> {r.code} · {r.short}
                        </th>
                        <td className="faint">{fmt(y99)}</td>
                        <td>
                          <b>{fmt(x.end.total)}</b>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <p className="small muted method-next">
          The documents behind every rule on this page are in the <Link to="/archive">research archive</Link>; the engine is explained on the{' '}
          <Link to="/architecture">architecture</Link> page.
        </p>
      </section>
    </div>
  );
}
