// Figures used by the peoples, universes and findings pages. Built on the same conventions as src/charts/core:
// thin marks, recessive axes, direct labels (colour is never the only cue), hover detail, and a table elsewhere.

import { useState, type ReactNode } from 'react';
import { scaleLinear } from 'd3-scale';
import { useSize } from '../../charts/core';
import { REGION_COLOR, REGIONS, type Region } from '../../lib/runs';
import { fmt } from '../../lib/format';
import { CAUSE_COLOR } from './data';
import '../../styles/pages/compare.css';

/**
 * The C3 rule as a picture: the grey band is the range of the six neutral regions (all on the control curriculum);
 * the coloured dots are the experiment's six regions. A dot outside the band is ringed. By chance alone a seventh
 * draw falls outside a six-draw range with probability 2/7, so about 1.7 of six regions are expected outside.
 */
export function RangeStrip({
  label,
  neutral,
  exp,
  outside,
  candidates = [],
  format = (v: number) => fmt(v),
  note,
  compact = false,
}: {
  label: ReactNode;
  neutral: Partial<Record<Region, number | null>>;
  exp: Partial<Record<Region, number | null>>;
  outside: Region[];
  candidates?: Region[];
  format?: (v: number) => string;
  note?: ReactNode;
  compact?: boolean;
}) {
  const [ref, w] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<Region | null>(null);
  const nv = REGIONS.map((r) => neutral[r]).filter((v): v is number => typeof v === 'number');
  const ev = REGIONS.map((r) => exp[r]).filter((v): v is number => typeof v === 'number');
  const all = [...nv, ...ev];
  const lo = Math.min(...all),
    hi = Math.max(...all);
  const pad = (hi - lo || 1) * 0.06;
  const W = Math.max(260, w);
  const H = compact ? 58 : 70;
  const m = { l: 10, r: 10 };
  const x = scaleLinear()
    .domain([lo - pad, hi + pad])
    .range([m.l, W - m.r]);
  const yMid = compact ? 30 : 36;
  const nlo = nv.length ? Math.min(...nv) : 0,
    nhi = nv.length ? Math.max(...nv) : 0;
  // stagger region labels above/below so neighbours do not collide
  const sorted = REGIONS.filter((r) => typeof exp[r] === 'number').sort((a, b) => (exp[a] as number) - (exp[b] as number));
  const labelPos: Partial<Record<Region, number>> = {};
  let lastX = -1e9,
    flip = false;
  for (const r of sorted) {
    const px = x(exp[r] as number);
    flip = px - lastX < 26 ? !flip : false;
    labelPos[r] = flip ? yMid + 21 : yMid - 13;
    lastX = px;
  }
  return (
    <div className={`range-strip${compact ? ' compact' : ''}`}>
      <div className="rs-head">
        <span className="rs-label">{label}</span>
        <span className={`rs-count${outside.length > 2 ? ' many' : ''}`}>
          {outside.length} outside{outside.length ? `: ${outside.join(', ')}` : ''}
        </span>
      </div>
      <div ref={ref} className="rs-plot">
        <svg width={W} height={H} role="img" aria-label={`${typeof label === 'string' ? label : 'Measure'}: neutral range ${format(nlo)} to ${format(nhi)}; experiment regions ${sorted.map((r) => `${r} ${format(exp[r] as number)}`).join(', ')}; outside: ${outside.join(', ') || 'none'}`}>
          <line x1={m.l} x2={W - m.r} y1={yMid} y2={yMid} stroke="var(--line-2)" />
          <rect x={x(nlo)} y={yMid - 9} width={Math.max(2, x(nhi) - x(nlo))} height={18} rx={3} fill="rgba(241,235,221,0.1)" stroke="rgba(241,235,221,0.32)" />
          {REGIONS.map((r) => {
            const v = neutral[r];
            if (typeof v !== 'number') return null;
            return <circle key={`n-${r}`} cx={x(v)} cy={yMid} r={2.6} fill="none" stroke="rgba(241,235,221,0.6)" strokeWidth={1} />;
          })}
          {REGIONS.map((r) => {
            const v = exp[r];
            if (typeof v !== 'number') return null;
            const out = outside.includes(r);
            const cand = candidates.includes(r);
            return (
              <g key={`e-${r}`} onPointerEnter={() => setHover(r)} onPointerLeave={() => setHover(null)}>
                <circle cx={x(v)} cy={yMid} r={12} fill="transparent" />
                {out && <circle cx={x(v)} cy={yMid} r={7.5} fill="none" stroke={cand ? 'var(--gold-2)' : 'var(--text)'} strokeWidth={cand ? 1.8 : 1.1} strokeDasharray={cand ? undefined : '2 2'} />}
                <circle cx={x(v)} cy={yMid} r={4.6} fill={REGION_COLOR[r]} stroke="var(--bg)" strokeWidth={1.5} />
                <text x={x(v)} y={labelPos[r]} textAnchor="middle" fontSize={9.5} fontFamily="var(--font-mono)" fill={out ? 'var(--text)' : 'var(--text-3)'} fontWeight={out ? 600 : 400}>
                  {r}
                </text>
              </g>
            );
          })}
          <text x={x(nlo)} y={H - 3} fontSize={9} fontFamily="var(--font-mono)" fill="var(--text-3)" textAnchor="middle">
            {format(nlo)}
          </text>
          {nhi !== nlo && (
            <text x={x(nhi)} y={H - 3} fontSize={9} fontFamily="var(--font-mono)" fill="var(--text-3)" textAnchor="middle">
              {format(nhi)}
            </text>
          )}
        </svg>
        {hover && (
          <div className="rs-tip" role="status">
            <b style={{ color: REGION_COLOR[hover] }}>{hover}</b> experiment {typeof exp[hover] === 'number' ? format(exp[hover] as number) : '—'} · neutral {typeof neutral[hover] === 'number' ? format(neutral[hover] as number) : '—'}
          </div>
        )}
      </div>
      {note && <p className="rs-note">{note}</p>}
    </div>
  );
}

export function RangeStripKey() {
  return (
    <div className="rs-key micro">
      <span>
        <svg width="34" height="14" aria-hidden="true">
          <rect x="1" y="2" width="32" height="10" rx="2" fill="rgba(241,235,221,0.1)" stroke="rgba(241,235,221,0.32)" />
        </svg>
        range of the six neutral regions (all control curriculum)
      </span>
      <span>
        <svg width="14" height="14" aria-hidden="true">
          <circle cx="7" cy="7" r="2.6" fill="none" stroke="rgba(241,235,221,0.6)" />
        </svg>
        a neutral region
      </span>
      <span>
        <svg width="14" height="14" aria-hidden="true">
          <circle cx="7" cy="7" r="4.6" fill="var(--gold-2)" />
        </svg>
        an experiment region (labelled)
      </span>
      <span>
        <svg width="18" height="18" aria-hidden="true">
          <circle cx="9" cy="9" r="7" fill="none" stroke="var(--text)" strokeDasharray="2 2" />
          <circle cx="9" cy="9" r="4" fill="var(--gold-2)" />
        </svg>
        outside the neutral range
      </span>
      <span>
        <svg width="18" height="18" aria-hidden="true">
          <circle cx="9" cy="9" r="7" fill="none" stroke="var(--gold-2)" strokeWidth="1.8" />
          <circle cx="9" cy="9" r="4" fill="var(--gold-2)" />
        </svg>
        also a C4 candidate
      </span>
    </div>
  );
}

/** One horizontal stacked bar of causes (or any parts), with 2px gaps between parts and an accessible title. */
export function StackBar({ parts, max, label, height = 18 }: { parts: { key: string; value: number; color?: string }[]; max: number; label: string; height?: number }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  return (
    <div className="stack-bar" role="img" aria-label={`${label}: ${parts.filter((p) => p.value).map((p) => `${p.key} ${p.value}`).join(', ')}`}>
      <div className="sb-track" style={{ height, width: `${(100 * total) / Math.max(1, max)}%` }}>
        {parts
          .filter((p) => p.value > 0)
          .map((p) => (
            <span key={p.key} className="sb-part" style={{ flexGrow: p.value, background: p.color ?? CAUSE_COLOR[p.key] ?? 'var(--text-3)' }} title={`${p.key}: ${p.value}`} />
          ))}
      </div>
    </div>
  );
}

export function CauseLegend({ causes }: { causes: string[] }) {
  return (
    <div className="chart-legend">
      {causes.map((c) => (
        <span className="item" key={c}>
          <span className="cause-sw" style={{ background: CAUSE_COLOR[c] }} aria-hidden="true" />
          {c}
        </span>
      ))}
    </div>
  );
}

/** Paired columns per decade (e.g. births and deaths), each pair labelled on the axis. */
export function DecadeColumns({
  a,
  b,
  labels,
  colorA,
  colorB,
  nameA,
  nameB,
  height = 170,
}: {
  a: number[];
  b: number[];
  labels: string[];
  colorA: string;
  colorB: string;
  nameA: string;
  nameB: string;
  height?: number;
}) {
  const [ref, w] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const W = Math.max(280, w);
  const m = { t: 16, b: 26, l: 30, r: 6 };
  const max = Math.max(1, ...a, ...b);
  const y = scaleLinear().domain([0, max]).nice(4).range([height - m.b, m.t]);
  const n = labels.length;
  const slot = (W - m.l - m.r) / n;
  const bw = Math.max(3, Math.min(16, slot / 2 - 4));
  return (
    <div ref={ref} className="chart decade-cols" style={{ position: 'relative' }}>
      <svg width={W} height={height} role="img" aria-label={`${nameA} and ${nameB} by decade: ${labels.map((l, i) => `${l}: ${a[i]} and ${b[i]}`).join('; ')}`}>
        <g className="grid">
          {y.ticks(4).map((t) => (
            <line key={t} x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} />
          ))}
        </g>
        <g className="axis">
          {y.ticks(4).map((t) => (
            <text key={t} x={m.l - 6} y={y(t)} dy="0.32em" textAnchor="end">
              {t}
            </text>
          ))}
        </g>
        {labels.map((l, i) => {
          const cx = m.l + slot * i + slot / 2;
          const va = a[i] ?? 0,
            vb = b[i] ?? 0;
          return (
            <g key={l} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
              <rect x={cx - slot / 2} y={m.t} width={slot} height={height - m.t - m.b} fill={hover === i ? 'rgba(241,235,221,0.04)' : 'transparent'} />
              <rect x={cx - bw - 1} y={y(va)} width={bw} height={Math.max(0, y(0) - y(va))} rx={2} fill={colorA} />
              <rect x={cx + 1} y={y(vb)} width={bw} height={Math.max(0, y(0) - y(vb))} rx={2} fill={colorB} />
              <text x={cx} y={height - 8} textAnchor="middle" fontSize={9} fill="var(--text-3)" fontFamily="var(--font-mono)">
                {i % 2 === 0 || W > 520 ? l : ''}
              </text>
            </g>
          );
        })}
        <line x1={m.l} x2={W - m.r} y1={y(0)} y2={y(0)} stroke="var(--line-2)" />
      </svg>
      {hover !== null && (
        <div className="chart-tooltip" style={{ left: Math.min(m.l + slot * hover + slot, W - 170), top: 4 }}>
          <div className="tt-head">Years {labels[hover]}</div>
          <div className="tt-row">
            <span>
              <span style={{ color: colorA }}>■</span> {nameA}
            </span>
            <b>{a[hover]}</b>
          </div>
          <div className="tt-row">
            <span>
              <span style={{ color: colorB }}>■</span> {nameB}
            </span>
            <b>{b[hover]}</b>
          </div>
        </div>
      )}
    </div>
  );
}

/** Two values mirrored about a centre label: world A grows left, world B grows right. */
/** One mirrored comparison row. With `row`, it carries table semantics (for a parent with role="table"). */
export function MirrorRow({ label, a, b, colorA, colorB, max, format = (v: number) => fmt(v), dashA, dashB, row = false }: { label: ReactNode; a: number | null; b: number | null; colorA: string; colorB: string; max: number; format?: (v: number) => string; dashA?: boolean; dashB?: boolean; row?: boolean }) {
  const pa = a === null ? 0 : (100 * a) / Math.max(1e-9, max);
  const pb = b === null ? 0 : (100 * b) / Math.max(1e-9, max);
  const cell = row ? { role: 'cell' } : {};
  return (
    <div className="mirror-row" {...(row ? { role: 'row' } : {})}>
      <span className="mr-val a tabular" {...cell}>
        {a === null ? '—' : format(a)}
      </span>
      <span className="mr-bar a" aria-hidden="true">
        <span className={dashA ? 'dash' : undefined} style={{ width: `${pa}%`, ['--c' as string]: colorA }} />
      </span>
      <span className="mr-label" {...(row ? { role: 'rowheader' } : {})}>
        {label}
      </span>
      <span className="mr-bar b" aria-hidden="true">
        <span className={dashB ? 'dash' : undefined} style={{ width: `${pb}%`, ['--c' as string]: colorB }} />
      </span>
      <span className="mr-val b tabular" {...cell}>
        {b === null ? '—' : format(b)}
      </span>
    </div>
  );
}

/** Events along a 0–100 year axis (e.g. first discoveries), labelled, two tracks for two worlds. */
export function YearTracks({
  tracks,
}: {
  tracks: { name: ReactNode; color: string; dash?: boolean; items: { year: number; label: string; title?: string }[] }[];
}) {
  const [ref, w] = useSize<HTMLDivElement>();
  const W = Math.max(300, w);
  const m = { l: 10, r: 10 };
  const x = scaleLinear().domain([0, 100]).range([m.l, W - m.r]);
  const LANE = 11;
  // Greedy lane assignment: each label sits in the lowest lane where it does not overlap the previous label.
  const layouts = tracks.map((t) => {
    const ends: number[] = [];
    const items = [...t.items]
      .sort((a, b) => a.year - b.year)
      .map((it) => {
        const px = x(it.year);
        const width = it.label.length * 5.5 + 8;
        const flip = px + width > W - m.r;
        const x0 = flip ? px - width : px - 2;
        let lane = ends.findIndex((e) => e < x0);
        if (lane < 0) {
          lane = ends.length;
          ends.push(0);
        }
        ends[lane] = x0 + width;
        return { ...it, px, lane, flip };
      });
    return { items, lanes: Math.max(1, ends.length) };
  });
  const heights = layouts.map((l) => 30 + l.lanes * LANE);
  const H = heights.reduce((a, b) => a + b, 0) + 22;
  let acc = 0;
  return (
    <div ref={ref} className="year-tracks">
      <svg width={W} height={H} role="img" aria-label={tracks.map((t) => `${typeof t.name === 'string' ? t.name : 'track'}: ${t.items.map((i) => `${i.label} year ${i.year}`).join(', ')}`).join('. ')}>
        {[0, 20, 40, 60, 80, 100].map((yv) => (
          <g key={yv}>
            <line x1={x(yv)} x2={x(yv)} y1={4} y2={H - 18} stroke="var(--line)" />
            <text x={x(yv)} y={H - 4} fontSize={9.5} textAnchor={yv === 0 ? 'start' : yv === 100 ? 'end' : 'middle'} fill="var(--text-3)" fontFamily="var(--font-mono)">
              {yv === 0 ? 'year 0' : yv}
            </text>
          </g>
        ))}
        {layouts.map((lay, k) => {
          const t = tracks[k]!;
          acc += heights[k]!;
          const y0 = acc - 6;
          return (
            <g key={k}>
              <line x1={x(0)} x2={x(100)} y1={y0} y2={y0} stroke={t.color} strokeOpacity={0.5} strokeDasharray={t.dash ? '5 4' : undefined} />
              {lay.items.map((it, i) => {
                const ly = y0 - 10 - it.lane * LANE;
                return (
                  <g key={i}>
                    <title>{it.title ?? `${it.label}, year ${it.year}`}</title>
                    {it.lane > 0 && <line x1={it.px} x2={it.px} y1={y0 - 4} y2={ly + 2} stroke={t.color} strokeOpacity={0.35} />}
                    <circle cx={it.px} cy={y0} r={3.6} fill={t.color} stroke="var(--bg)" strokeWidth={1.4} />
                    <text x={it.flip ? it.px - 3 : it.px + 3} y={ly} fontSize={9} textAnchor={it.flip ? 'end' : 'start'} fill="var(--text-2)" fontFamily="var(--font-mono)">
                      {it.label}
                    </text>
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/**
 * Architecture strip: for one measure, each world's six region values as labelled dots on a shared axis.
 * Rows are worlds, so the gap between model-driven and local-rule worlds is visible at a glance.
 */
export function WorldDots({
  label,
  rows,
  format = (v: number) => fmt(v),
  log = false,
}: {
  label: ReactNode;
  rows: { name: string; code: string; color: string; values: Partial<Record<Region, number | null>>; dash?: boolean }[];
  format?: (v: number) => string;
  log?: boolean;
}) {
  const [ref, w] = useSize<HTMLDivElement>();
  const W = Math.max(260, w);
  const rowH = 26;
  const m = { l: 44, r: 14, t: 8, b: 20 };
  const vals = rows.flatMap((r) => REGIONS.map((g) => r.values[g])).filter((v): v is number => typeof v === 'number');
  const lo = Math.min(0, ...vals),
    hi = Math.max(1, ...vals);
  const tr = (v: number) => (log ? Math.sqrt(Math.max(0, v)) : v);
  const x = scaleLinear()
    .domain([tr(lo), tr(hi)])
    .nice()
    .range([m.l, W - m.r]);
  const allInt = vals.every((v) => Number.isInteger(v));
  const ticks = log ? [0, hi / 9, hi / 2.25, hi].map((t) => Math.round(t)) : x.ticks(4).filter((t) => !allInt || Number.isInteger(t));
  const H = m.t + rows.length * rowH + m.b;
  return (
    <div className="world-dots">
      <p className="wd-label">{label}</p>
      <div ref={ref}>
        <svg width={W} height={H} role="img" aria-label={`${typeof label === 'string' ? label : 'Measure'}: ${rows.map((r) => `${r.code} ${REGIONS.map((g) => (typeof r.values[g] === 'number' ? format(r.values[g] as number) : '—')).join(', ')}`).join('; ')}`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={x(tr(t))} x2={x(tr(t))} y1={m.t} y2={H - m.b} stroke="var(--line)" />
              <text x={x(tr(t))} y={H - 5} fontSize={9} textAnchor="middle" fill="var(--text-3)" fontFamily="var(--font-mono)">
                {format(t)}
              </text>
            </g>
          ))}
          {rows.map((r, k) => {
            const yy = m.t + k * rowH + rowH / 2;
            const v = REGIONS.map((g) => r.values[g]).filter((q): q is number => typeof q === 'number');
            return (
              <g key={r.code}>
                <text x={0} y={yy} dy="0.32em" fontSize={10} fill={r.color} fontFamily="var(--font-mono)">
                  {r.code}
                </text>
                {v.length > 0 && <line x1={x(tr(Math.min(...v)))} x2={x(tr(Math.max(...v)))} y1={yy} y2={yy} stroke={r.color} strokeOpacity={0.55} strokeWidth={2} strokeDasharray={r.dash ? '4 3' : undefined} />}
                {REGIONS.map((g) => {
                  const q = r.values[g];
                  if (typeof q !== 'number') return null;
                  return (
                    <circle key={g} cx={x(tr(q))} cy={yy} r={3.4} fill={REGION_COLOR[g]} stroke="var(--bg)" strokeWidth={1.2}>
                      <title>{`${r.code} ${g}: ${format(q)}`}</title>
                    </circle>
                  );
                })}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

/** n of `of` as a row of dots: filled for a hit, hollow for a miss. */
export function TallyDots({ n, of, color, label }: { n: number; of: number; color: string; label: string }) {
  return (
    <span className="tally-dots" role="img" aria-label={`${label}: ${n} of ${of}`}>
      {Array.from({ length: of }, (_, i) => (
        <span key={i} className={i < n ? 'hit' : 'miss'} style={{ ['--c' as string]: color }} />
      ))}
    </span>
  );
}

/**
 * The 2/7 rule drawn out: seven values drawn from the same chance, in order. The new (seventh) one falls outside
 * the range of the other six only when it is the lowest or the highest of the seven: two of seven equally likely places.
 */
export function ChanceRule() {
  const W = 340,
    H = 92;
  const xs = [30, 70, 110, 150, 190, 230, 270, 310];
  return (
    <svg className="chance-rule" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Seven places a seventh value can take among six others: two of them, the lowest and the highest, lie outside the six-value range.">
      <rect x={xs[1]! - 12} y={30} width={xs[6]! - xs[1]! + 24} height={22} rx={4} fill="rgba(241,235,221,0.08)" stroke="rgba(241,235,221,0.28)" />
      <line x1={10} x2={W - 10} y1={41} y2={41} stroke="var(--line-2)" />
      {xs.slice(1, 7).map((x) => (
        <circle key={x} cx={x} cy={41} r={4} fill="none" stroke="rgba(241,235,221,0.7)" />
      ))}
      {[0, 7].map((k) => (
        <g key={k}>
          <circle cx={xs[k]} cy={41} r={9} fill="none" stroke="var(--gold-2)" strokeDasharray="2 2" />
          <circle cx={xs[k]} cy={41} r={4.5} fill="var(--gold-2)" />
        </g>
      ))}
      {[1, 2, 3, 4, 5].map((k) => (
        <circle key={k} cx={(xs[k]! + xs[k + 1]!) / 2} cy={41} r={2.4} fill="var(--text-3)" />
      ))}
      <text x={xs[0]} y={20} textAnchor="middle" fontSize={10} fill="var(--gold-2)" fontFamily="var(--font-mono)">
        lowest
      </text>
      <text x={xs[7]} y={20} textAnchor="middle" fontSize={10} fill="var(--gold-2)" fontFamily="var(--font-mono)">
        highest
      </text>
      <text x={W / 2} y={20} textAnchor="middle" fontSize={10} fill="var(--text-3)" fontFamily="var(--font-mono)">
        five places inside
      </text>
      <text x={W / 2} y={78} textAnchor="middle" fontSize={10.5} fill="var(--text-2)" fontFamily="var(--font-mono)">
        2 of 7 places outside × 6 regions ≈ 1.7
      </text>
    </svg>
  );
}

/** Regions outside the neutral range, one bar per measure, against the chance benchmark. */
export function OutsideTally({ rows, bench, max = 6 }: { rows: { key: string; label: string; n: number; flag?: boolean }[]; bench: number; max?: number }) {
  return (
    <div className="outside-tally" role="list">
      {rows.map((r) => (
        <div key={r.key} className={`ot-row${r.flag ? ' flag' : ''}`} role="listitem">
          <span className="ot-label">{r.label}</span>
          <span className="ot-track">
            {Array.from({ length: max }, (_, i) => (
              <span key={i} className={`ot-cell${i < r.n ? ' on' : ''}`} />
            ))}
            <span className="ot-bench" style={{ left: `${(100 * bench) / max}%` }} aria-hidden="true" />
          </span>
          <span className="ot-n tabular">{r.n}</span>
        </div>
      ))}
      <div className="ot-row ot-axis" aria-hidden="true">
        <span />
        <span className="ot-track">
          <span className="ot-bench-label" style={{ left: `${(100 * bench) / max}%` }}>
            {bench} expected by chance
          </span>
        </span>
        <span />
      </div>
    </div>
  );
}

/**
 * Paired differences (experiment minus neutral, region by region) for one measure on a centred axis. The shaded
 * band is ± the mean difference between two neutral regions; r3, whose inputs were identical, is drawn emphasised.
 */
export function PairBars({ label, diffs, refDiff, format = (v: number) => fmt(v) }: { label: ReactNode; diffs: Partial<Record<Region, number | null>>; refDiff: number; format?: (v: number) => string }) {
  const [box, w] = useSize<HTMLDivElement>();
  const W = Math.max(260, w);
  const vals = REGIONS.map((r) => diffs[r]).filter((v): v is number => typeof v === 'number');
  const lim = Math.max(refDiff, ...vals.map(Math.abs)) * 1.08 || 1;
  const x = scaleLinear().domain([-lim, lim]).range([34, W - 34]);
  const rowH = 15;
  const H = REGIONS.length * rowH + 26;
  return (
    <div className="pair-bars">
      <p className="pb-label">{label}</p>
      <div ref={box}>
        <svg width={W} height={H} role="img" aria-label={`${typeof label === 'string' ? label : 'Paired differences'}: ${REGIONS.map((r) => `${r} ${typeof diffs[r] === 'number' ? format(diffs[r] as number) : 'no value'}`).join(', ')}; two neutral regions differ by ${format(refDiff)} on average`}>
          <rect x={x(-refDiff)} y={2} width={x(refDiff) - x(-refDiff)} height={H - 22} fill="rgba(241,235,221,0.07)" />
          <line x1={x(0)} x2={x(0)} y1={0} y2={H - 20} stroke="var(--line-2)" />
          {REGIONS.map((r, i) => {
            const v = diffs[r];
            const y = 4 + i * rowH;
            const r3 = r === 'r3';
            return (
              <g key={r}>
                <text x={0} y={y + 8} fontSize={9.5} fontFamily="var(--font-mono)" fill={r3 ? 'var(--text)' : 'var(--text-3)'} fontWeight={r3 ? 600 : 400}>
                  {r}
                </text>
                {typeof v === 'number' ? (
                  <>
                    <rect x={Math.min(x(0), x(v))} y={y + 2} width={Math.max(1.5, Math.abs(x(v) - x(0)))} height={rowH - 6} rx={2} fill={REGION_COLOR[r]} opacity={r3 ? 1 : 0.55} stroke={r3 ? 'var(--text)' : 'none'} strokeWidth={r3 ? 1 : 0} />
                    <text x={v >= 0 ? x(v) + 4 : x(v) - 4} y={y + 9} fontSize={9} textAnchor={v >= 0 ? 'start' : 'end'} fontFamily="var(--font-mono)" fill={r3 ? 'var(--text)' : 'var(--text-2)'}>
                      {v > 0 ? '+' : ''}
                      {format(v)}
                    </text>
                  </>
                ) : (
                  <text x={x(0) + 4} y={y + 9} fontSize={9} fontFamily="var(--font-mono)" fill="var(--text-3)">
                    no value
                  </text>
                )}
              </g>
            );
          })}
          <text x={x(refDiff)} y={H - 6} fontSize={9} textAnchor="middle" fontFamily="var(--font-mono)" fill="var(--text-3)">
            ±{format(refDiff)}
          </text>
          <text x={x(0)} y={H - 6} fontSize={9} textAnchor="middle" fontFamily="var(--font-mono)" fill="var(--text-3)">
            0
          </text>
        </svg>
      </div>
    </div>
  );
}
