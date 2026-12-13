import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { RunData } from '../../lib/data';
import { fmt } from '../../lib/format';
import { CURRICULA, EXPERIMENT_CURRICULUM, REGIONS, RUNS, type Curriculum, type Region, type RunId, type RunMeta } from '../../lib/runs';

// The matched design as a 5 × 6 matrix: five worlds, six regions. Lenses light what was held constant,
// what was varied on purpose, what came out, and which rows each pre-registered contrast compares.
// Every value shown in a cell is read from the run summaries; the texts cite where the rest is recorded.

type Code = RunMeta['code'];

export const CONTRASTS = [
  { id: 'C1', name: 'Architecture at one curriculum', a: 'HYB', b: 'NUL', text: 'The neutral world under the model against the neutral world under local rules: levels and spread.' },
  { id: 'C2', name: 'Chance under the model', a: 'HYB', b: null, text: 'The spread of the neutral world’s six regions, all studying the control curriculum: minimum, maximum and coefficient of variation.' },
  { id: 'C3', name: 'Six curricula against one', a: '002', b: 'HYB', text: 'For each measure, the Experiment’s spread against C2: how many regions fall outside the neutral range, and is the variation wider?' },
  { id: 'C4', name: 'Paired regions', a: '002', b: 'HYB', text: 'Region by region, Experiment[k] − Neutral[k]. Region r3 studied the control curriculum in both, with the same founders and passages: its difference is the model’s sampling alone.' },
  { id: 'C5', name: 'Architecture at six curricula', a: '002', b: 'LOC', text: 'The Experiment against the Local Twin, restated beside C1.' },
] as const satisfies readonly { id: string; name: string; a: Code; b: Code | null; text: string }[];

type ContrastId = (typeof CONTRASTS)[number]['id'];
type Lens = 'seed' | 'land' | 'founders' | 'physics' | 'shocks' | 'curriculum' | 'cognition' | 'contact' | 'outcome' | ContrastId;

const GROUPS: { label: string; lenses: { id: Lens; label: string }[] }[] = [
  {
    label: 'Held constant',
    lenses: [
      { id: 'seed', label: 'Seed' },
      { id: 'land', label: 'Land' },
      { id: 'founders', label: 'Founders' },
      { id: 'physics', label: 'Physics' },
      { id: 'shocks', label: 'Shocks' },
    ],
  },
  {
    label: 'Varied on purpose',
    lenses: [
      { id: 'curriculum', label: 'Curriculum' },
      { id: 'cognition', label: 'Cognition' },
      { id: 'contact', label: 'Contact' },
    ],
  },
  { label: 'What came out', lenses: [{ id: 'outcome', label: 'End population' }] },
  { label: 'Compared', lenses: CONTRASTS.map((c) => ({ id: c.id, label: c.id })) },
];

const GROUP_OF = Object.fromEntries(GROUPS.flatMap((g) => g.lenses.map((l) => [l.id, g.label]))) as Record<Lens, string>;
const RUN_BY_CODE = Object.fromEntries(RUNS.map((r) => [r.code, r])) as Record<Code, RunMeta>;

const SHORT: Record<Curriculum, string> = { stoic: 'Sto', buddhist: 'Bud', control: 'Ctl', dharmic: 'Dha', confucian: 'Con', machiavellian: 'Mac' };

type CellState = 'on' | 'off' | 'alt' | 'mark' | 'ca' | 'cb';

function curriculumOf(run: RunMeta, data: RunData | undefined, g: Region): Curriculum {
  const t = data?.treatments[g];
  if (t && t in CURRICULA) return t as Curriculum;
  return run.curricula === 'six' ? EXPERIMENT_CURRICULUM[g] : 'control';
}

/** How many of the loaded archives share the first one's value, or null while loading. */
function agreement(runs: Partial<Record<RunId, RunData>>, pick: (r: RunData) => string | number): { equal: number; of: number; value: string } | null {
  const loaded = RUNS.map((r) => runs[r.id]).filter((r): r is RunData => !!r);
  if (loaded.length < RUNS.length) return null;
  const first = String(pick(loaded[0]!));
  return { equal: loaded.filter((r) => String(pick(r)) === first).length, of: loaded.length, value: first };
}

export function MatchedDesign({ runs, limitCount, children }: { runs: Partial<Record<RunId, RunData>>; limitCount: number; children?: ReactNode }) {
  const [lens, setLens] = useState<Lens>('curriculum');
  const contrast = CONTRASTS.find((c) => c.id === lens);
  const maxPop = Math.max(1, ...RUNS.flatMap((r) => REGIONS.map((g) => runs[r.id]?.end.population[g] ?? 0)));

  const seedEq = agreement(runs, (r) => r.seed);
  const atlasEq = agreement(runs, (r) => r.hashes.atlas ?? '');
  const corpusEq = agreement(runs, (r) => r.hashes.corpus ?? '');
  const eqLine = (eq: typeof seedEq, what: string) =>
    eq ? `${eq.equal === eq.of ? '✓' : '✕'} ${what} equal in ${eq.equal} of ${eq.of} run summaries (computed on this page)` : 'Checking the run summaries…';

  const cell = (run: RunMeta, g: Region): { state: CellState; main: ReactNode; sub?: ReactNode; label: string } => {
    const d = runs[run.id];
    const cur = curriculumOf(run, d, g);
    const pop = d?.end.population[g];
    const name = (
      <>
        <span className="md-long">{CURRICULA[cur].name}</span>
        <span className="md-short" aria-hidden="true">
          {SHORT[cur]}
        </span>
      </>
    );
    const base = `${run.code}, region ${g}, ${CURRICULA[cur].name} curriculum`;
    switch (lens) {
      case 'seed':
        return { state: 'on', main: <span className="mono">{d ? d.seed : '…'}</span>, label: `${base}: seed ${d?.seed ?? 'loading'}` };
      case 'land':
        return { state: 'on', main: <span className="mono">{d?.hashes.atlas ? d.hashes.atlas.slice(0, 6) : '…'}</span>, label: `${base}: atlas hash ${d?.hashes.atlas ?? 'loading'}` };
      case 'founders':
        return { state: 'on', main: <span className="numeral">20</span>, sub: 'founders', label: `${base}: the same twenty founders` };
      case 'physics':
        return run.code === 'BR'
          ? { state: 'mark', main: '=', sub: '+ year 60', label: `${base}: same parameters, told of its nearest neighbour at year 60` }
          : { state: 'on', main: '=', sub: 'parameters', label: `${base}: same world parameters` };
      case 'shocks':
        return { state: 'on', main: '≡', sub: 'shared', label: `${base}: meets the same shocks as the other regions of its world` };
      case 'curriculum':
        return {
          state: cur === 'control' ? (g === 'r3' ? 'mark' : 'alt') : 'on',
          main: name,
          sub: g === 'r3' ? 'anchor' : undefined,
          label: base,
        };
      case 'cognition':
        return {
          state: run.cognition === 'hybrid' ? 'on' : 'alt',
          main: run.cognition === 'hybrid' ? 'model' : 'rules',
          sub: run.cognition === 'hybrid' ? '+ rules' : 'only',
          label: `${base}: ${run.cognition === 'hybrid' ? 'rules and a language model' : 'local rules only'}`,
        };
      case 'contact':
        return run.code === 'BR'
          ? { state: 'mark', main: 'yr 60', sub: 'told', label: `${base}: told of its nearest neighbour at year 60` }
          : { state: 'off', main: '—', label: `${base}: not told of any neighbour` };
      case 'outcome':
        return {
          state: 'on',
          main: <span className="numeral">{pop === undefined ? '…' : fmt(pop)}</span>,
          sub: pop === undefined ? undefined : <i className="md-bar" style={{ width: `${(pop / maxPop) * 100}%` }} />,
          label: `${base}: ${pop === undefined ? 'loading' : `${fmt(pop)} people`} at day 36,000`,
        };
      default: {
        const c = contrast!;
        const inA = run.code === c.a;
        const inB = run.code === c.b;
        const anchor = c.id === 'C4' && g === 'r3' && (inA || inB);
        return {
          state: anchor ? 'mark' : inA ? 'ca' : inB ? 'cb' : 'off',
          main: name,
          sub: anchor ? 'anchor' : undefined,
          label: `${base}${inA || inB ? `: compared in ${c.id}` : ''}`,
        };
      }
    }
  };

  const detail: { title: string; text: ReactNode; source: string; check?: string } = (() => {
    switch (lens) {
      case 'seed':
        return {
          title: 'One seed, in every cell',
          text: 'Each world is generated from seed 20261213, and its rules draw their chances from it. The same seed in all five worlds means the same starting world: what differs afterwards comes from the treatment, the cognition and the draws they lead to. All tuning used other seeds (20261209 and the test seeds).',
          source: 'run.json → seed, for each world · protocol v3-chronicles §2',
          check: eqLine(seedEq, 'Seed'),
        };
      case 'land':
        return {
          title: 'One land template, copied six times',
          text: 'Six regions in a ring around a central sea, each a copy of one land template with the same founding site. The cells show the first characters of the atlas hash.',
          source: 'run.json → hashes.atlas · protocol v3-chronicles §2',
          check: eqLine(atlasEq, 'Atlas hash'),
        };
      case 'founders':
        return {
          title: 'The same twenty founders, thirty times',
          text: 'Twenty founders per region, generated identically in every region and every world: the same names, sexes, ages, traits and skills. Only the region tag differs. Each world starts with 120 people.',
          source: 'protocol v3-chronicles §2 · config founders_per_society = 20',
        };
      case 'physics':
        return {
          title: 'The same natural law',
          text: (
            <>
              Every physical, biological and economic parameter (land, resources, farming, economy, demography, nutrition, health, disease, knowledge, conflict)
              is equal in the five configurations except one field, <code>atlas.contact_introduction</code>: absent in the Experiment, which launched before the
              field existed; “none” in the three later worlds; “nearest” in the Contact Branch. That field alone makes their parameter hashes differ. The engine’s
              commit differs between launches; the resume fix of 2026-12-11 leaves uninterrupted runs unchanged, checked from 12 checkpoints.
            </>
          ),
          source: 'archive config.json → world, compared for this page · protocol v3-chronicles, entry of 2026-12-11 09:50',
        };
      case 'shocks':
        return {
          title: 'Shared shocks',
          text: 'Droughts, harsh winters and epidemics are drawn for a whole world, so the six regions of a world meet the same ones. Demographic and behavioural chance is not shared: it is drawn per region, and on its own it can produce large differences. Measuring how large is the job of the neutral worlds.',
          source: 'protocol v3-chronicles §2, §7',
        };
      case 'curriculum':
        return {
          title: 'The one treatment: what the founders read',
          text: 'Four passages per founder, drawn from one curriculum’s pool in one corpus; the control draws from the neutral pool. The Experiment, the Local Twin and the Contact Branch give each region its own; the two neutral worlds give everyone the control. Labels never reach the engine, a prompt or a payload. Region r3 read the control curriculum in every world, which makes it the anchor of the paired contrast C4.',
          source: 'run.json → treatments · hashes.corpus · protocol v3-chronicles §2',
          check: eqLine(corpusEq, 'Corpus hash'),
        };
      case 'cognition':
        return {
          title: 'Who decided: rules, or rules and a model',
          text: (
            <>
              In the hybrid worlds deterministic rules decide almost everything, and a language model through the Codex CLI answers scored moments, at most 600
              times a world. In the local worlds the rules decide alone. The local rules read traits, policies and stores, never belief text, so there a curriculum
              changes nothing. <Link to="/architecture">How the layers work</Link>
            </>
          ),
          source: 'run.json → cognition_mode · final report §1',
        };
      case 'contact':
        return {
          title: 'One exploratory change',
          text: 'The Contact Branch, never pre-registered and never a baseline, continues the Experiment from its year-60 checkpoint and tells each people of its nearest neighbour (ADR 0013). In the pre-registered worlds no people met another. The branch carries the resume defect: its first difference from the Experiment is an imitation at the start of year 60, before any contact event.',
          source: 'run.json → contact_introduction · protocol v3-chronicles, entries of 2026-12-11',
        };
      case 'outcome':
        return {
          title: 'Same start, five centuries',
          text: 'Populations at day 36,000, the end of year 100. The hybrid worlds stay near 300 people and the local worlds grow to 2,276. The Local Twin and the Local Neutral world end with identical regions: under the local rules they are one history, event for event through year 99. Each number is one history; a difference between two regions is a single observation.',
          source: 'run.json → end.population · PROJECT_STATUS, v3-null-local',
        };
      default: {
        const c = contrast!;
        return {
          title: `${c.id} · ${c.name}`,
          text: c.text,
          source: `${RUN_BY_CODE[c.a].title}${c.b ? ` against ${RUN_BY_CODE[c.b].title}` : ' alone'} · protocol v3-null-hybrid, pre-registered before launch`,
        };
      }
    }
  })();

  return (
    <section className="md-hero" aria-labelledby="method-title">
      <div className="md-copy">
        {children}
        <h1 id="method-title" className="md-title">
          How to doubt <em>this world.</em>
        </h1>
        <p className="md-lead">
          Season One was designed to be checked. Five worlds share one seed, one land and the same founders; only what the founders read and who decided
          differ. The rules for reading the results were fixed before the results existed.
        </p>
        <nav className="md-jump" aria-label="On this page">
          <a href="#worlds">
            <b>5</b> worlds
          </a>
          <a href="#gates">
            <b>9</b> integrity gates
          </a>
          <a href="#contrasts">
            <b>15</b> measures · 5 contrasts
          </a>
          <a href="#limitations">
            <b>{limitCount}</b> limitations
          </a>
        </nav>
      </div>

      <div className="md-bench">
        <div className="md-lenses">
          {GROUPS.map((grp) => (
            <div key={grp.label} className="md-group" role="group" aria-label={grp.label}>
              <span className="md-group-l">{grp.label}</span>
              <div className="md-group-b">
                {grp.lenses.map((l) => (
                  <button key={l.id} type="button" className={`md-lens${lens === l.id ? ' on' : ''}`} aria-pressed={lens === l.id} onClick={() => setLens(l.id)}>
                    {l.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className={`md-matrix lens-${lens}`} role="table" aria-label="The matched design: five worlds by six regions" aria-describedby="md-detail">
          <div role="row" className="md-row md-head">
            <span role="columnheader" className="md-corner">
              World
            </span>
            {REGIONS.map((g) => (
              <span role="columnheader" key={g} className="md-ch">
                <i style={{ background: `var(--${g})` }} aria-hidden="true" />
                {g}
              </span>
            ))}
          </div>
          {RUNS.map((run) => {
            const inContrast = contrast ? run.code === contrast.a || run.code === contrast.b : false;
            return (
              <div role="row" key={run.id} className={`md-row${run.exploratory ? ' md-explore' : ''}${contrast && !inContrast ? ' md-dim' : ''}`}>
                <span role="rowheader" className="md-rh">
                  <b className="mono">{run.code}</b>
                  <span className="md-rname">{run.short}</span>
                  <span className="md-rsub">
                    {run.cognition === 'hybrid' ? 'model + rules' : 'rules only'}
                    {run.exploratory ? ' · exploratory' : ''}
                  </span>
                </span>
                {REGIONS.map((g) => {
                  const c = cell(run, g);
                  return (
                    <span role="cell" key={g} className={`md-cell ${c.state}`} aria-label={c.label} title={c.label}>
                      <span className="md-main">{c.main}</span>
                      {c.sub && <span className="md-sub">{c.sub}</span>}
                    </span>
                  );
                })}
              </div>
            );
          })}
        </div>

        <div className="md-detail" id="md-detail" aria-live="polite">
          <p className="md-kind">{GROUP_OF[lens]}</p>
          <h2 className="md-dtitle">{detail.title}</h2>
          <p className="md-dtext">{detail.text}</p>
          {detail.check && <p className="md-check mono">{detail.check}</p>}
          <p className="md-src micro faint">Recorded in: {detail.source}</p>
        </div>
      </div>
    </section>
  );
}
