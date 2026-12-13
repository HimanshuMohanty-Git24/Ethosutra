// The opening of the Findings page: the major results as bespoke figures, every value read from public/data.
//   PopulationFields  one dot per person alive, year by year, in three worlds that began with the same 120 founders
//   MeasureGrid       the fifteen pre-registered measures: 13 compatible with chance, 2 not reproduced
//   DecidingCard      the C5 contrast: the same curricula decided by the model or by local rules
//   BoviCard          one founder's two recorded families
//   SaidDidCard       the blinded observer: what founders said against what they did

import { useEffect, useMemo, useRef, useState } from 'react';
import { usePrefersReducedMotion, useInView } from '../../components/Bits';
import { Claim } from '../../components/Claim';
import { DataTable, useSize } from '../../charts/core';
import type { RunData } from '../../lib/data';
import { REGION_COLOR, REGIONS, RUN_BY_ID, type Region, type RunId } from '../../lib/runs';
import { fmt } from '../../lib/format';
import { MEASURES, MEASURE_SHORT, fmtVal, regionValues, type ComparisonFile, type ContrastsFile, type MeasureKey, type V2File } from '../compare/data';

const EXP: RunId = 'v3-chronicles-002';
const HYB: RunId = 'v3-null-hybrid';
const LOC: RunId = 'v3-chronicles-local';
const NUL: RunId = 'v3-null-local';
const BR: RunId = 'v3-chronicles-002-contact';
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/** population by region at year index 0..100 (0 founders, 1..99 year-end summaries, 100 end state) */
function regionAt(run: RunData, i: number): Record<Region, number> {
  return Object.fromEntries(REGIONS.map((r) => [r, i === 0 ? 20 : i === 100 ? run.end.population[r] : (run.annual.summary[r].population[i - 1] ?? 0)])) as Record<Region, number>;
}
const totalAt = (run: RunData, i: number) => REGIONS.reduce((s, r) => s + regionAt(run, i)[r], 0);

interface FieldGeo {
  id: RunId;
  run: RunData;
  maxN: number;
  /** unit positions (multiply by spacing): sunflower packing, then indices sorted clockwise from twelve o'clock */
  px: Float32Array;
  py: Float32Array;
  ang: Float32Array;
  order: Uint32Array;
}

function buildField(id: RunId, run: RunData): FieldGeo {
  let maxN = 0;
  for (let i = 0; i <= 100; i++) maxN = Math.max(maxN, totalAt(run, i));
  const px = new Float32Array(maxN);
  const py = new Float32Array(maxN);
  const ang = new Float32Array(maxN);
  for (let i = 0; i < maxN; i++) {
    const r = Math.sqrt(i + 0.5);
    const th = i * GOLDEN;
    px[i] = r * Math.cos(th);
    py[i] = r * Math.sin(th);
    ang[i] = (Math.atan2(px[i]!, -py[i]!) + Math.PI * 2) % (Math.PI * 2);
  }
  const order = Uint32Array.from({ length: maxN }, (_, i) => i).sort((a, b) => ang[a]! - ang[b]!);
  return { id, run, maxN, px, py, ang, order };
}

const FIELD_NOTE: Record<string, string> = {
  [EXP]: 'five curricula and a control · a language model decided scored situations',
  [HYB]: 'every region read the control text · the same language model',
  [LOC]: 'the experiment’s curricula · local rules decided everything',
};

export function PopulationFields({ runs }: { runs: Partial<Record<RunId, RunData>> }) {
  const reduced = usePrefersReducedMotion();
  const [sizeRef, width] = useSize<HTMLDivElement>();
  const [viewRef, inView] = useInView<HTMLDivElement>('-10% 0px');
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [year, setYear] = useState(reduced ? 100 : 0);
  const [playing, setPlaying] = useState(false);
  const started = useRef(false);
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null);

  const fields = useMemo(() => {
    const ids = [EXP, HYB, LOC].filter((id) => runs[id]);
    return ids.length === 3 ? ids.map((id) => buildField(id, runs[id]!)) : null;
  }, [runs]);

  // geometry: three fields with the same spacing, so area is proportional to people
  const W = Math.max(width, 300);
  const narrow = W < 720;
  const geo = useMemo(() => {
    if (!fields) return null;
    const R = fields.map((f) => Math.sqrt(f.maxN));
    const labelH = narrow ? 74 : 92;
    const gap = narrow ? 18 : 56;
    let c: number;
    let centers: [number, number][];
    let H: number;
    if (!narrow) {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const maxH = Math.max(240, Math.min((560 * rem) / 16, window.innerHeight * 0.4));
      c = Math.min((W - gap * 2 - 8) / (2 * (R[0]! + R[1]! + R[2]!)), (maxH - 8) / (2 * R[2]!));
      const used = 2 * c * (R[0]! + R[1]! + R[2]!) + gap * 2;
      let x = (W - used) / 2;
      const cy = c * R[2]! + 6;
      centers = R.map((r) => {
        const cx = x + c * r;
        x += 2 * c * r + gap;
        return [cx, cy] as [number, number];
      });
      H = 2 * c * R[2]! + 12 + labelH;
    } else {
      c = Math.min((W - gap - 8) / (2 * (R[0]! + R[1]!)), (W - 16) / (2 * R[2]!));
      const r01 = Math.max(R[0]!, R[1]!) * c;
      const top = r01 + 4;
      centers = [
        [W / 2 - gap / 2 - R[0]! * c, top],
        [W / 2 + gap / 2 + R[1]! * c, top],
        [W / 2, 2 * r01 + labelH + 8 + R[2]! * c],
      ];
      H = 2 * r01 + labelH + 8 + 2 * R[2]! * c + 8 + labelH;
    }
    return { c, centers, H, labelH, R };
  }, [fields, W, narrow]);

  // the century, year by year
  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setYear((y) => {
        if (y >= 100) {
          setPlaying(false);
          return 100;
        }
        return y + 1;
      });
    }, 55);
    return () => window.clearInterval(id);
  }, [playing]);
  useEffect(() => {
    if (started.current || !inView || !fields || reduced) return;
    started.current = true;
    setYear(0);
    setPlaying(true);
  }, [inView, fields, reduced]);
  useEffect(() => {
    if (reduced) {
      setPlaying(false);
      setYear(100);
    }
  }, [reduced]);

  // draw, and remember each region's wedge for hover
  const wedges = useRef<{ field: number; r: Region; a0: number; a1: number }[]>([]);
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv || !geo || !fields) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(geo.H * dpr);
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, geo.H);
    const dot = Math.max(0.7, geo.c * 0.62);
    const ws: typeof wedges.current = [];
    fields.forEach((f, k) => {
      const [cx, cy] = geo.centers[k]!;
      const counts = regionAt(f.run, year);
      const n = REGIONS.reduce((s, r) => s + counts[r], 0);
      // faint ring: the field's largest size over the century
      ctx.beginPath();
      ctx.arc(cx, cy, geo.c * geo.R[k]! + dot + 2, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(241,235,221,0.07)';
      ctx.lineWidth = 1;
      ctx.stroke();
      let ri = 0;
      let left = counts[REGIONS[0]!];
      let a0 = -1;
      let lastA = 0;
      for (let j = 0; j < f.maxN; j++) {
        const i = f.order[j]!;
        if (i >= n) continue;
        while (left <= 0 && ri < 5) {
          if (a0 >= 0) ws.push({ field: k, r: REGIONS[ri]!, a0, a1: lastA });
          ri++;
          left = counts[REGIONS[ri]!];
          a0 = -1;
        }
        if (a0 < 0) a0 = f.ang[i]!;
        lastA = f.ang[i]!;
        left--;
        ctx.fillStyle = REGION_COLOR[REGIONS[ri]!];
        ctx.beginPath();
        ctx.arc(cx + f.px[i]! * geo.c, cy + f.py[i]! * geo.c, dot, 0, Math.PI * 2);
        ctx.fill();
      }
      if (a0 >= 0) ws.push({ field: k, r: REGIONS[ri]!, a0, a1: lastA });
    });
    wedges.current = ws;
  }, [geo, fields, year, W]);

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!geo || !fields) return;
    const b = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - b.left;
    const y = e.clientY - b.top;
    for (let k = 0; k < fields.length; k++) {
      const [cx, cy] = geo.centers[k]!;
      const n = totalAt(fields[k]!.run, year);
      const rad = geo.c * Math.sqrt(n) + 4;
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy <= rad * rad) {
        const a = (Math.atan2(dx, -dy) + Math.PI * 2) % (Math.PI * 2);
        const wdg = wedges.current.find((w) => w.field === k && a >= w.a0 - 0.02 && a <= w.a1 + 0.02);
        const f = fields[k]!;
        const counts = regionAt(f.run, year);
        const text = wdg
          ? `${RUN_BY_ID[f.id].title} · ${wdg.r} (${f.run.treatments[wdg.r]}): ${fmt(counts[wdg.r])} ${counts[wdg.r] === 1 ? 'person' : 'people'} · ${year === 0 ? 'day 1' : year === 100 ? 'day 36,000' : `end of year ${year}`}`
          : `${RUN_BY_ID[f.id].title}: ${fmt(n)} people`;
        setTip({ x, y, text });
        return;
      }
    }
    setTip(null);
  };

  const label = (k: number) => {
    if (!fields) return '';
    const f = fields[k]!;
    return `${RUN_BY_ID[f.id].title}: ${fmt(totalAt(f.run, year))} people`;
  };

  return (
    <figure className="pop-fields" ref={viewRef}>
      <div className="pf-bar">
        <p className="pf-year">
          <span className="numeral">{year === 0 ? 'Day 1' : year === 100 ? 'Year 100' : `Year ${year}`}</span>
          <span className="mono micro">{year === 0 ? '20 founders in each region' : year === 100 ? 'day 36,000 · the end state' : 'end-of-year record'}</span>
        </p>
        <button
          type="button"
          className="btn small"
          onClick={() => {
            if (playing) setPlaying(false);
            else {
              if (year >= 100) setYear(0);
              setPlaying(true);
            }
          }}
          aria-pressed={playing}
        >
          {playing ? 'Pause' : year >= 100 ? 'Replay the century' : 'Play'}
        </button>
        <label className="pf-scrub">
          <span className="sr-only">Year shown in the population fields</span>
          <input
            type="range"
            min={0}
            max={100}
            value={year}
            onChange={(e) => {
              setPlaying(false);
              setYear(Number(e.target.value));
            }}
          />
        </label>
      </div>
      <div ref={sizeRef} className="pf-stage" style={{ height: geo?.H ?? 360 }}>
        {fields && geo ? (
          <>
            <canvas
              ref={canvasRef}
              style={{ width: W, height: geo.H }}
              role="img"
              aria-label={`One dot per person alive at ${year === 100 ? 'the end of the century' : `the end of year ${year}`}, coloured by region. ${[0, 1, 2].map(label).join('; ')}. All three worlds began with the same 120 founders.`}
              onPointerMove={onMove}
              onPointerLeave={() => setTip(null)}
            />
            {fields.map((f, k) => {
              const [cx, cy] = geo.centers[k]!;
              const top = cy + geo.c * geo.R[k]! + (narrow ? 8 : 14);
              return (
                <div key={f.id} className="pf-label" style={{ left: cx, top, maxWidth: Math.max(120, 2 * geo.c * geo.R[k]! + (narrow ? 14 : 40)) }}>
                  <span className="pf-n numeral">{fmt(totalAt(f.run, year))}</span>
                  <span className="pf-name">
                    <span className="pf-swatch" style={{ background: RUN_BY_ID[f.id].color }} aria-hidden="true" /> {RUN_BY_ID[f.id].title}
                    <span className="mono faint"> {RUN_BY_ID[f.id].code}</span>
                  </span>
                  {!narrow && (
                    <span className="pf-note" style={{ maxWidth: Math.max(130, 2 * geo.c * geo.R[k]! + 40) }}>
                      {FIELD_NOTE[f.id]}
                    </span>
                  )}
                </div>
              );
            })}
            {tip && (
              <div className="chart-tooltip pf-tip" style={{ left: tip.x, top: tip.y }} role="status">
                {tip.text}
              </div>
            )}
          </>
        ) : (
          <div className="ph" />
        )}
      </div>
      <figcaption className="pf-caption">
        <span className="pf-legend">
          {REGIONS.map((r) => (
            <span key={r}>
              <i style={{ background: REGION_COLOR[r] }} /> {r}
            </span>
          ))}
        </span>
        <span>
          <Claim kind="recorded" compact /> One dot per person alive, year by year, from the recorded year-end summaries. The same spacing in every field, so area is
          people. {runs[NUL] && runs[BR] && (
            <>
              The local neutral world (NUL) ended identically with {fmt(runs[NUL]!.end.total)}: the local rules never read belief text. The exploratory contact branch ended
              with {fmt(runs[BR]!.end.total)}.
            </>
          )}
        </span>
      </figcaption>
      {fields && (
        <details className="pf-table">
          <summary className="mono micro">The fields as a table</summary>
          <DataTable
            rows={[0, 25, 50, 75, 100]}
            columns={[
              { key: 'y', label: 'Year', value: (y: number) => (y === 0 ? 'Day 1' : y === 100 ? 'Day 36,000' : `End of year ${y}`) },
              ...fields.map((f) => ({ key: f.id, label: `${RUN_BY_ID[f.id].code} ${RUN_BY_ID[f.id].title}`, value: (y: number) => fmt(totalAt(f.run, y)) })),
            ]}
          />
        </details>
      )}
    </figure>
  );
}

// ------------------------------------------------------------------------------------------------ 15 measures
const CELL_NAME: Record<MeasureKey, string> = {
  population: 'Population',
  births: 'Births',
  deaths: 'Deaths',
  hunger_deaths: 'Hunger deaths',
  max_generation: 'Generations',
  discoveries: 'Technologies',
  institutions: 'Institutions',
  unions: 'Unions',
  trades: 'Trades',
  raids: 'Raids',
  honesty: 'Honesty',
  share_neighbors: 'Sharing, neighbours',
  share_strangers: 'Sharing, strangers',
  food_reserve_days: 'Food reserve',
  not_seeking_partner: 'Not seeking a partner',
};

function MiniStrip({ cmp, con, k }: { cmp: ComparisonFile; con: ContrastsFile; k: MeasureKey }) {
  const m = con.data.measures[k];
  const exp = REGIONS.map((r) => ({ r, v: regionValues(cmp, EXP, r)?.[k] ?? null }));
  const all = [...exp.map((e) => e.v), m.C2_range[0], m.C2_range[1]].filter((v): v is number => typeof v === 'number');
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const sx = (v: number) => 4 + ((v - lo) / Math.max(1e-9, hi - lo)) * 92;
  return (
    <span className="ms-strip" aria-hidden="true">
      <span className="ms-band" style={{ left: `${sx(m.C2_range[0])}%`, width: `${Math.max(1.5, sx(m.C2_range[1]) - sx(m.C2_range[0]))}%` }} />
      {exp.map(({ r, v }) =>
        v === null ? null : <span key={r} className={`ms-dot ${m.C3_outside.includes(r) ? 'out' : ''}`} style={{ left: `${sx(v)}%`, background: REGION_COLOR[r] }} />,
      )}
    </span>
  );
}

export function MeasureGrid({ cmp, con }: { cmp: ComparisonFile; con: ContrastsFile }) {
  const [sel, setSel] = useState<MeasureKey | null>(null);
  const ms = con.data.measures;
  const compatible = MEASURES.filter((k) => ms[k].C3_label === 'compatible with chance').length;
  const m = sel ? ms[sel] : null;
  return (
    <div className="measure-grid-wrap">
      <p className="fo-kicker">
        <span className="numeral">{compatible}</span> of {MEASURES.length} measures compatible with chance
      </p>
      <p className="small muted">
        Each cell is a pre-registered measure. The grey bar is the neutral world’s six regions; the dots are the experiment’s six, ringed when they fall outside. Choose a
        cell to open it.
      </p>
      <div className="measure-grid" role="group" aria-label="The fifteen pre-registered measures">
        {MEASURES.map((k) => {
          const nr = ms[k].C3_label !== 'compatible with chance';
          return (
            <button
              key={k}
              type="button"
              className={`mg-cell ${nr ? 'nr' : ''} ${sel === k ? 'on' : ''}`}
              aria-pressed={sel === k}
              aria-label={`${CELL_NAME[k]}, ${ms[k].C3_outside.length} of 6 outside the neutral range: ${ms[k].C3_label} (${MEASURE_SHORT[k]})`}
              onClick={() => setSel(sel === k ? null : k)}
            >
              <span className="mg-name">{CELL_NAME[k]}</span>{' '}
              <MiniStrip cmp={cmp} con={con} k={k} />{' '}
              <span className="mg-out mono">{ms[k].C3_outside.length} of 6 outside</span>
            </button>
          );
        })}
      </div>
      <div className="mg-key micro">
        <span>
          <i className="k-c" /> compatible with chance ({compatible})
        </span>
        <span>
          <i className="k-n" /> not reproduced by the neutral world ({MEASURES.length - compatible})
        </span>
      </div>
      {sel && m && (
        <div className="mg-detail" role="region" aria-live="polite" aria-label={`Measure: ${MEASURE_SHORT[sel]}`}>
          <p className="mg-d-title">
            {MEASURE_SHORT[sel]} <span className={`mg-d-label ${m.C3_label === 'compatible with chance' ? '' : 'nr'}`}>{m.C3_label}</span>
          </p>
          <p className="small muted">Defined as: {cmp.data.measures[sel]}.</p>
          <p className="small">
            Neutral world, six regions: {fmtVal(sel, m.C2_range[0])} to {fmtVal(sel, m.C2_range[1])}. The experiment:{' '}
            {REGIONS.map((r, i) => {
              const v = regionValues(cmp, EXP, r)?.[sel] ?? null;
              const out = m.C3_outside.includes(r);
              return (
                <span key={r}>
                  {i > 0 && ', '}
                  <b className={out ? 'mg-out-v' : ''}>
                    {r} {fmtVal(sel, v)}
                    {out ? ' (outside)' : ''}
                  </b>
                </span>
              );
            })}
            .
          </p>
          {m.C4_candidates.length > 0 && (
            <p className="small">
              <Claim kind="hypothesis" compact /> Candidate difference in {m.C4_candidates.join(' and ')}: a hypothesis for replication, not a result.
            </p>
          )}
          <a href="#c" className="small">
            The rule, all fifteen measures and their evidence: Finding C →
          </a>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ deciding (C5)
export function DecidingCard({ con }: { con: ContrastsFile }) {
  const rows: { k: MeasureKey; label: string; unit: (v: number) => string }[] = [
    { k: 'population', label: 'People at the end, per region', unit: (v) => fmt(v) },
    { k: 'food_reserve_days', label: 'Food reserve aimed for', unit: (v) => `${fmt(v)} days` },
    { k: 'honesty', label: 'Honesty policy (0–10)', unit: (v) => fmt(v, 1) },
    { k: 'not_seeking_partner', label: 'Not seeking a partner', unit: (v) => `${fmt(v)} %` },
  ];
  const cExp = RUN_BY_ID[EXP].color;
  const cLoc = RUN_BY_ID[LOC].color;
  return (
    <div className="fo-card deciding">
      <p className="fo-card-kicker mono">Finding B · contrast C5</p>
      <p className="fo-card-title">The same curricula, two ways of deciding.</p>
      <p className="small muted">Means of the six regions: the experiment, where a language model decided scored situations, against its local-rules twin.</p>
      <ul className="dumbbells">
        {rows.map(({ k, label, unit }) => {
          const a = con.data.measures[k].C5_exp.mean;
          const b = con.data.measures[k].C5_local.mean;
          const max = Math.max(a, b) * 1.08 || 1;
          return (
            <li key={k}>
              <span className="db-label">{label}</span>
              <span className="db-track" aria-hidden="true">
                <span className="db-line" style={{ left: `${(Math.min(a, b) / max) * 100}%`, width: `${(Math.abs(a - b) / max) * 100}%` }} />
                <span className="db-dot" style={{ left: `${(a / max) * 100}%`, background: cExp }} />
                <span className="db-dot" style={{ left: `${(b / max) * 100}%`, background: cLoc }} />
              </span>
              <span className="db-vals">
                <b style={{ color: 'var(--text)' }}>{unit(a)}</b> <span className="faint">against</span> <b style={{ color: 'var(--text)' }}>{unit(b)}</b>
              </span>
            </li>
          );
        })}
      </ul>
      <p className="db-key micro">
        <span>
          <i style={{ background: cExp }} /> model-decided (002)
        </span>
        <span>
          <i style={{ background: cLoc }} /> local rules (LOC)
        </span>
      </p>
      <a href="#b" className="small">
        Finding B →
      </a>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ Bovi
export function BoviCard({ exp, hyb }: { exp: RunData; hyb: RunData }) {
  const le = exp.lineages.find((l) => l.founder === 'r3-p0011');
  const lh = hyb.lineages.find((l) => l.founder === 'r3-p0011');
  if (!le || !lh) return null;
  const kids = (n: number) =>
    Array.from({ length: n }, (_, i) => {
      const a = -Math.PI / 2 + ((i + 0.5) / Math.max(n, 1)) * Math.PI * 2;
      return <circle key={i} cx={30 + Math.cos(a) * 19} cy={30 + Math.sin(a) * 19} r={3} fill={REGION_COLOR.r3} />;
    });
  return (
    <div className="fo-card bovi-card">
      <p className="fo-card-kicker mono">Finding D · the r3 pair</p>
      <p className="fo-card-title">One founder, the same inputs, two families.</p>
      <div className="bc-pair">
        <figure>
          <svg viewBox="0 0 60 60" role="img" aria-label={`The experiment: Bovi had ${le.children} children`}>
            <circle cx={30} cy={30} r={19} fill="none" stroke="var(--line)" />
            {kids(le.children)}
            <circle cx={30} cy={30} r={5} fill="var(--ivory)" />
          </svg>
          <figcaption>
            <b>{le.children} children</b>
            <span className="micro muted">
              {fmt(le.descendants_born)} descendants · {fmt(le.descendants_living_at_end)} of r3’s {fmt(exp.end.population.r3)} alive at the end
            </span>
            <span className="micro faint">the experiment</span>
          </figcaption>
        </figure>
        <figure>
          <svg viewBox="0 0 60 60" role="img" aria-label={`The neutral world: Bovi had ${lh.children === 0 ? 'no' : lh.children} children`}>
            <circle cx={30} cy={30} r={19} fill="none" stroke="var(--line)" strokeDasharray="2 3" />
            {kids(lh.children)}
            <circle cx={30} cy={30} r={5} fill="var(--ivory)" />
          </svg>
          <figcaption>
            <b>{lh.children === 0 ? 'No children' : `${lh.children} children`}</b>
            <span className="micro muted">r3 ended with {fmt(hyb.end.population.r3)}</span>
            <span className="micro faint">the neutral world</span>
          </figcaption>
        </figure>
      </div>
      <p className="micro muted">Path dependence, not a single cause: the two histories differed in many replies from the first day.</p>
      <a href="#d" className="small">
        Finding D →
      </a>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ said / did
export function SaidDidCard({ v2 }: { v2: V2File }) {
  const c = v2.combined;
  const row = (k: number, n: number, color: string) => (
    <span className="sd-row" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <i key={i} style={i < k ? { background: color, borderColor: color } : undefined} />
      ))}
    </span>
  );
  return (
    <div className="fo-card said-did">
      <p className="fo-card-kicker mono">Finding A · before Season One</p>
      <p className="fo-card-title">What they said gave the curricula away. What they did, much less.</p>
      <p className="sd-line">
        <span className="sd-label">From stated beliefs and conduct</span>
        {row(c.full_pack_correct, c.full_pack_of, 'var(--gold-2)')}
        <b>
          {c.full_pack_correct} of {c.full_pack_of}
        </b>
      </p>
      <p className="sd-line">
        <span className="sd-label">From conduct alone</span>
        {row(c.conduct_only_correct, c.conduct_only_of, 'var(--ocean-2)')}
        <b>
          {c.conduct_only_correct} of {c.conduct_only_of}
        </b>
      </p>
      <p className="micro muted">
        A blinded observer model named each society’s curriculum in two seven-day universes. Guessing reaches {c.conduct_only_correct} of {c.conduct_only_of} or better
        with probability {c.conduct_only_chance.replace(' (at least 4 of 12)', '')}.
      </p>
      <a href="#a" className="small">
        Finding A →
      </a>
    </div>
  );
}
