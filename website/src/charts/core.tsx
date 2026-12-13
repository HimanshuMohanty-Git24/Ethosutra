// Chart primitives. Hand-built SVG on d3 scales: thin 2px lines, recessive axes, a crosshair and tooltip on
// every line chart, end labels so identity never rests on colour alone, and a table view for every figure.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { scaleLinear } from 'd3-scale';
import { line as d3line, area as d3area, curveMonotoneX } from 'd3-shape';
import { fmt } from '../lib/format';

export function useSize<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => e && setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

export interface Series {
  id: string;
  label: string;
  color: string;
  values: (number | null)[];
  dash?: string;
  width?: number;
  /** drawn quietly behind the others */
  muted?: boolean;
  /** shaded band [lo, hi] per x, drawn under the line */
  band?: [number, number][];
}

export interface Marker {
  x: number;
  label: string;
}

function niceTicks(max: number, n = 4): number[] {
  const s = scaleLinear().domain([0, max]).nice(n);
  return s.ticks(n);
}

/** Relax label positions so they do not overlap (simple 1-D repulsion). */
function relax(ys: number[], gap: number, lo: number, hi: number): number[] {
  const idx = ys.map((y, i) => [y, i] as [number, number]).sort((a, b) => a[0] - b[0]);
  const out = idx.map(([y]) => y);
  for (let pass = 0; pass < 40; pass++) {
    let moved = false;
    for (let i = 1; i < out.length; i++) {
      const d = out[i]! - out[i - 1]!;
      if (d < gap) {
        const push = (gap - d) / 2;
        out[i - 1] = out[i - 1]! - push;
        out[i] = out[i]! + push;
        moved = true;
      }
    }
    for (let i = 0; i < out.length; i++) out[i] = Math.max(lo, Math.min(hi, out[i]!));
    if (!moved) break;
  }
  const res = new Array<number>(ys.length);
  idx.forEach(([, i], k) => (res[i] = out[k]!));
  return res;
}

export function LineChart({
  series,
  x,
  height = 300,
  yMax,
  yMin = 0,
  yFormat = (v: number) => fmt(v),
  // x is years elapsed: 0 is the founding, 25 is the end of the 25th year (day 9,000)
  xFormat = (v: number) => (v === 0 ? 'Day 0 · the founding' : `End of year ${v}`),
  xTicks,
  markers = [],
  cursor,
  onCursor,
  endLabels = true,
  label,
  area = false,
  logLike = false,
}: {
  series: Series[];
  x: number[];
  height?: number;
  yMax?: number;
  yMin?: number;
  yFormat?: (v: number) => string;
  xFormat?: (v: number) => string;
  xTicks?: number[];
  markers?: Marker[];
  cursor?: number | null;
  onCursor?: (x: number | null) => void;
  endLabels?: boolean;
  label: string;
  area?: boolean;
  logLike?: boolean;
}) {
  const [wrapRef, width] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const active = cursor ?? hover;
  const W = Math.max(280, width);
  // end labels hang 92px into the right margin; on a phone or tablet, where the chart spans the screen, the margin grows to fit
  // the longest label (11px mono, about 6.7px a character) so no label runs past the edge
  const longest = Math.max(0, ...series.filter((s) => !s.muted).map((s) => s.label.length));
  const labelW = endLabels ? (W < 760 ? Math.max(92, Math.ceil(16 + 6.7 * (longest + 2))) : 92) : 12;
  const m = { t: 14, r: labelW, b: 30, l: 46 };
  const iw = W - m.l - m.r;
  const ih = height - m.t - m.b;
  const all = series.flatMap((s) => [...s.values, ...(s.band ?? []).map((b) => b[1])]).filter((v): v is number => v !== null);
  const max = yMax ?? Math.max(1, ...all);
  const xs = scaleLinear().domain([x[0] ?? 0, x[x.length - 1] ?? 1]).range([0, iw]);
  const ysLin = scaleLinear().domain([yMin, max]).nice(4).range([ih, 0]);
  // optional square-root scale for series that span orders of magnitude (labelled on the axis)
  const sq = (v: number) => Math.sqrt(Math.max(0, v - yMin));
  const ySqrt = scaleLinear().domain([0, sq(ysLin.domain()[1]!)]).range([ih, 0]);
  const y = (v: number) => (logLike ? ySqrt(sq(v)) : ysLin(v));
  const ticks = logLike ? niceTicks(ysLin.domain()[1]!, 4).filter((t) => t > 0).concat(0) : ysLin.ticks(4);
  const tickX = xTicks ?? xs.ticks(Math.max(3, Math.min(10, Math.floor(iw / 90))));

  const line = d3line<[number, number | null]>()
    .defined((d) => d[1] !== null)
    .x((d) => xs(d[0]))
    .y((d) => y(d[1] as number))
    .curve(curveMonotoneX);
  const areaGen = d3area<[number, number | null]>()
    .defined((d) => d[1] !== null)
    .x((d) => xs(d[0]))
    .y0(ih)
    .y1((d) => y(d[1] as number))
    .curve(curveMonotoneX);
  const bandGen = d3area<[number, [number, number]]>()
    .x((d) => xs(d[0]))
    .y0((d) => y(d[1][0]))
    .y1((d) => y(d[1][1]))
    .curve(curveMonotoneX);

  const idxOf = (px: number) => {
    const v = xs.invert(px);
    let best = 0;
    for (let i = 0; i < x.length; i++) if (Math.abs(x[i]! - v) < Math.abs(x[best]! - v)) best = i;
    return best;
  };
  const activeIdx = active === null || active === undefined ? null : x.indexOf(active) >= 0 ? x.indexOf(active) : idxOf(xs(active));

  const ends = series.map((s) => {
    let i = s.values.length - 1;
    while (i >= 0 && s.values[i] === null) i--;
    return i >= 0 ? { i, v: s.values[i] as number } : null;
  });
  const endYs = relax(
    ends.map((e) => (e ? y(e.v) : ih)),
    13,
    0,
    ih,
  );

  const setFromEvent = (clientX: number, target: SVGElement) => {
    const r = target.getBoundingClientRect();
    const px = clientX - r.left - m.l;
    if (px < -10 || px > iw + 10) return;
    const i = idxOf(px);
    const xv = x[i]!;
    if (onCursor) onCursor(xv);
    else setHover(xv);
  };

  const ttRows =
    activeIdx === null
      ? []
      : series
          .map((s) => ({ s, v: s.values[activeIdx] ?? null }))
          .filter((r) => r.v !== null)
          .sort((a, b) => (b.v as number) - (a.v as number));
  const ttLeft = activeIdx === null ? 0 : m.l + xs(x[activeIdx]!);

  return (
    <div className="chart" ref={wrapRef} style={{ position: 'relative' }}>
      <svg
        width={W}
        height={height}
        role="img"
        aria-label={label}
        tabIndex={0}
        onPointerMove={(e) => setFromEvent(e.clientX, e.currentTarget)}
        onPointerLeave={() => (onCursor ? onCursor(null) : setHover(null))}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
          e.preventDefault();
          const cur = activeIdx ?? (e.key === 'ArrowLeft' ? x.length : -1);
          const n = Math.max(0, Math.min(x.length - 1, cur + (e.key === 'ArrowRight' ? 1 : -1)));
          const xv = x[n]!;
          if (onCursor) onCursor(xv);
          else setHover(xv);
        }}
        onBlur={() => !onCursor && setHover(null)}
        style={{ touchAction: 'pan-y' }}
      >
        <g transform={`translate(${m.l},${m.t})`}>
          <g className="grid">
            {ticks.map((t) => (
              <line key={t} x1={0} x2={iw} y1={y(t)} y2={y(t)} />
            ))}
          </g>
          <g className="axis">
            {ticks.map((t) => (
              <text key={t} x={-8} y={y(t)} dy="0.32em" textAnchor="end">
                {yFormat(t)}
              </text>
            ))}
            <line x1={0} x2={iw} y1={ih} y2={ih} />
            {tickX.map((t) => (
              <text key={t} x={xs(t)} y={ih + 18} textAnchor="middle">
                {t}
              </text>
            ))}
          </g>
          {markers.map((mk) => (
            <g key={`${mk.x}-${mk.label}`} className="marker">
              <line x1={xs(mk.x)} x2={xs(mk.x)} y1={0} y2={ih} stroke="var(--line-2)" strokeDasharray="2 3" />
              <text x={xs(mk.x) + 4} y={10} fill="var(--text-3)" fontSize={10} fontFamily="var(--font-mono)">
                {mk.label}
              </text>
            </g>
          ))}
          {series.map((s) =>
            s.band ? (
              <path
                key={`band-${s.id}`}
                d={bandGen(x.map((xv, i) => [xv, s.band![i] ?? [0, 0]])) ?? undefined}
                fill={s.color}
                opacity={0.12}
              />
            ) : null,
          )}
          {area &&
            series.map((s) => (
              <path
                key={`area-${s.id}`}
                d={areaGen(x.map((xv, i) => [xv, s.values[i] ?? null])) ?? undefined}
                fill={s.color}
                opacity={0.08}
              />
            ))}
          {[...series]
            .sort((a, b) => Number(!!b.muted) - Number(!!a.muted))
            .map((s) => (
              <path
                key={s.id}
                d={line(x.map((xv, i) => [xv, s.values[i] ?? null])) ?? undefined}
                fill="none"
                stroke={s.color}
                strokeWidth={s.width ?? 2}
                strokeDasharray={s.dash && s.dash !== 'none' ? s.dash : undefined}
                strokeLinejoin="round"
                strokeLinecap="round"
                opacity={s.muted ? 0.35 : 1}
              />
            ))}
          {endLabels &&
            series.map((s, k) => {
              const e = ends[k];
              if (!e || s.muted) return null;
              return (
                <g key={`end-${s.id}`}>
                  <circle cx={xs(x[e.i]!)} cy={y(e.v)} r={3} fill={s.color} stroke="var(--bg)" strokeWidth={2} />
                  <text x={iw + 8} y={endYs[k]} dy="0.32em" fontSize={11} fill="var(--text-2)" fontFamily="var(--font-mono)">
                    <tspan fill={s.color}>■ </tspan>
                    {s.label}
                  </text>
                </g>
              );
            })}
          {activeIdx !== null && (
            <g pointerEvents="none">
              <line x1={xs(x[activeIdx]!)} x2={xs(x[activeIdx]!)} y1={0} y2={ih} stroke="var(--gold-2)" strokeOpacity={0.5} />
              {series.map((s) => {
                const v = s.values[activeIdx];
                if (v === null || v === undefined) return null;
                return <circle key={s.id} cx={xs(x[activeIdx]!)} cy={y(v)} r={4} fill={s.color} stroke="var(--bg)" strokeWidth={2} />;
              })}
            </g>
          )}
        </g>
      </svg>
      {activeIdx !== null && ttRows.length > 0 && (
        <div
          className="chart-tooltip"
          style={{
            left: Math.min(ttLeft + 14, W - 170),
            top: m.t,
          }}
        >
          <div className="tt-head">{xFormat(x[activeIdx]!)}</div>
          {ttRows.slice(0, 8).map(({ s, v }) => (
            <div className="tt-row" key={s.id}>
              <span>
                <span style={{ color: s.color }}>■</span> {s.label}
              </span>
              <b>{yFormat(v as number)}</b>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export interface Column<R> {
  key: string;
  label: ReactNode;
  value: (r: R) => ReactNode;
  num?: boolean;
}

export function DataTable<R>({ rows, columns, caption }: { rows: R[]; columns: Column<R>[]; caption?: ReactNode }) {
  return (
    <div className="table-wrap" tabIndex={0} role="region" aria-label="Data table, scrollable">
      <table className="data-table">
        {caption && <caption>{caption}</caption>}
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col">
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {columns.map((c, k) =>
                k === 0 ? (
                  <th key={c.key} scope="row" style={{ fontWeight: 400 }}>
                    {c.value(r)}
                  </th>
                ) : (
                  <td key={c.key}>{c.value(r)}</td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The frame every figure sits in: title, plain-language subtitle, a table toggle (the accessible view of the same
 * numbers), the evidence drawer, and a catalogue line naming the metric and its source.
 */
export function ChartFrame({
  title,
  sub,
  children,
  table,
  evidence,
  claim,
  card,
  legend,
  id,
}: {
  title: ReactNode;
  sub?: ReactNode;
  children: ReactNode;
  table?: ReactNode;
  evidence?: ReactNode;
  claim?: ReactNode;
  card?: { k: string; v: ReactNode }[];
  legend?: ReactNode;
  id?: string;
}) {
  const [showTable, setShowTable] = useState(false);
  return (
    <figure className="chart-frame" id={id}>
      <div className="chart-head">
        <div>
          <h3 className="chart-title">{title}</h3>
          {sub && <p className="chart-sub">{sub}</p>}
        </div>
        <div className="chart-tools">
          {claim}
          {table && (
            <button type="button" className="btn small" aria-pressed={showTable} onClick={() => setShowTable((v) => !v)}>
              {showTable ? 'Chart' : 'Table'}
            </button>
          )}
          {evidence}
        </div>
      </div>
      {showTable && table ? table : children}
      {legend && !showTable && <div className="chart-legend">{legend}</div>}
      {card && (
        <figcaption className="chart-card">
          {card.map((c) => (
            <span key={c.k}>
              {c.k} <b>{c.v}</b>
            </span>
          ))}
        </figcaption>
      )}
    </figure>
  );
}

export function LegendItem({ color, label, dash, pressed, onClick }: { color: string; label: ReactNode; dash?: boolean; pressed?: boolean; onClick?: () => void }) {
  const sw = <span className={`swatch${dash ? ' dash' : ''}`} style={{ ['--c' as string]: color }} aria-hidden="true" />;
  if (onClick)
    return (
      <button type="button" aria-pressed={pressed} onClick={onClick}>
        {sw}
        {label}
      </button>
    );
  return (
    <span className="item">
      {sw}
      {label}
    </span>
  );
}

/** Horizontal bars, one per row, labelled; an optional grey band marks a reference range (e.g. the neutral world). */
export function BarRows({
  rows,
  max,
  format = (v: number) => fmt(v),
  range,
  rangeLabel,
}: {
  rows: { key: string; label: ReactNode; value: number | null; color: string; note?: ReactNode; dash?: boolean }[];
  max?: number;
  format?: (v: number) => string;
  range?: [number, number];
  rangeLabel?: string;
}) {
  const M = max ?? Math.max(1, ...rows.map((r) => r.value ?? 0), range?.[1] ?? 0);
  const pc = (v: number) => `${(100 * v) / M}%`;
  return (
    <div className="bar-rows" role="list">
      {rows.map((r) => (
        <div className="bar-row" role="listitem" key={r.key}>
          <div className="bar-label">{r.label}</div>
          <div className="bar-track">
            {range && (
              <span
                className="bar-range"
                style={{ left: pc(range[0]), width: `calc(${pc(range[1])} - ${pc(range[0])})` }}
                title={rangeLabel}
              />
            )}
            {r.value !== null && (
              <span
                className={`bar-fill${r.dash ? ' dash' : ''}`}
                style={{ width: pc(r.value), ['--c' as string]: r.color }}
              />
            )}
          </div>
          <div className="bar-value tabular">
            {r.value === null ? '—' : format(r.value)}
            {r.note && <span className="bar-note">{r.note}</span>}
          </div>
        </div>
      ))}
      {range && rangeLabel && (
        <p className="bar-range-key micro faint">
          <span className="bar-range-swatch" aria-hidden="true" /> {rangeLabel}
        </p>
      )}
    </div>
  );
}

/** Age pyramid from 5-year bins (female left, male right). */
export function Pyramid({ f, m, color, label, maxBin }: { f: number[]; m: number[]; color: string; label: string; maxBin?: number }) {
  const bins = Math.max(f.length, m.length);
  const M = maxBin ?? Math.max(1, ...f, ...m);
  const rowH = 9;
  const W = 220;
  const half = W / 2 - 14;
  return (
    <svg viewBox={`0 0 ${W} ${bins * rowH + 16}`} role="img" aria-label={label} className="pyramid">
      {Array.from({ length: bins }, (_, i) => {
        const yy = (bins - 1 - i) * rowH;
        const fw = ((f[i] ?? 0) / M) * half;
        const mw = ((m[i] ?? 0) / M) * half;
        return (
          <g key={i}>
            <rect x={W / 2 - 2 - fw} y={yy} width={fw} height={rowH - 2} rx={1.5} fill={color} opacity={0.85} />
            <rect x={W / 2 + 2} y={yy} width={mw} height={rowH - 2} rx={1.5} fill={color} opacity={0.5} />
            {i % 4 === 0 && (
              <text x={W / 2} y={yy + rowH - 2.5} fontSize={6.5} textAnchor="middle" fill="var(--text-3)" fontFamily="var(--font-mono)">
                {i * 5}
              </text>
            )}
          </g>
        );
      })}
      <text x={4} y={bins * rowH + 12} fontSize={7.5} fill="var(--text-3)" fontFamily="var(--font-mono)">
        women
      </text>
      <text x={W - 4} y={bins * rowH + 12} fontSize={7.5} fill="var(--text-3)" textAnchor="end" fontFamily="var(--font-mono)">
        men
      </text>
    </svg>
  );
}

/** A tiny trend line for tables and cards. */
export function Spark({ values, color, w = 96, h = 26, max }: { values: number[]; color: string; w?: number; h?: number; max?: number }) {
  const M = max ?? Math.max(1, ...values);
  const xs = scaleLinear().domain([0, Math.max(1, values.length - 1)]).range([1, w - 1]);
  const ys = scaleLinear().domain([0, M]).range([h - 2, 2]);
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${xs(i).toFixed(1)},${ys(v).toFixed(1)}`).join('');
  return (
    <svg width={w} height={h} aria-hidden="true" className="spark">
      <path d={d} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" />
    </svg>
  );
}
