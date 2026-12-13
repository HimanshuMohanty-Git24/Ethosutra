// Visual pieces of the Century story. Every mark is drawn from recorded data; labels say what each shows.

import { useEffect, useMemo, useRef } from 'react';
import { scaleLinear } from 'd3-scale';
import type { AtlasData, RunData } from '../../lib/data';
import { REGION_COLOR, REGIONS, RUNS, type Region, type RunId } from '../../lib/runs';
import { TERRAIN, TERRAIN_COLOR, S } from '../../lib/world';
import { fmt, techName } from '../../lib/format';
import { useSize } from '../../charts/core';

/** Six copies of the one region template, drawn tile by tile, with the founding site and twenty founders. */
export function RegionTemplates({ atlas, labels }: { atlas: AtlasData; labels: Record<Region, string> }) {
  return (
    <div className="templates" role="img" aria-label="The six regions are tile-for-tile identical: the same 32 by 32 map, the same founding site, twenty founders each.">
      {REGIONS.map((r) => (
        <figure key={r} className="template" style={{ ['--c' as string]: REGION_COLOR[r] }}>
          <TemplateCanvas atlas={atlas} />
          <figcaption>
            <b>{r}</b> {labels[r]}
            <span className="founder-dots" aria-hidden="true">
              {Array.from({ length: 20 }, (_, i) => (
                <i key={i} />
              ))}
            </span>
          </figcaption>
        </figure>
      ))}
    </div>
  );
}

function TemplateCanvas({ atlas }: { atlas: AtlasData }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const px = 6;
    c.width = S * px;
    c.height = S * px;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const i = y * S + x;
        const t = TERRAIN[Number(atlas.region.terrain[i])] ?? 'sea';
        ctx.fillStyle = atlas.region.river[i] === '1' ? '#4f8fae' : TERRAIN_COLOR[t];
        ctx.fillRect(x * px, y * px, px, px);
      }
    const [fx, fy] = atlas.founding_site_local;
    ctx.strokeStyle = '#fbf7ec';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(fx * px + px / 2, fy * px + px / 2, px * 1.6, 0, Math.PI * 2);
    ctx.stroke();
  }, [atlas]);
  return <canvas ref={ref} className="template-canvas" />;
}

/** A row of n slots with k filled: used for counts out of a total (order carries no meaning). */
export function UnitRow({ k, n, color, label }: { k: number; n: number; color: string; label: string }) {
  return (
    <div className="unit-row" role="img" aria-label={label}>
      {Array.from({ length: n }, (_, i) => (
        <span key={i} className={i < k ? 'on' : ''} style={{ ['--c' as string]: color }} />
      ))}
    </div>
  );
}

/** Technologies first discovered in each region, year by year (dots), for one run. */
export function TechMatrix({ run, labels }: { run: RunData; labels: Record<Region, string> }) {
  const [ref, w] = useSize<HTMLDivElement>();
  const W = Math.max(320, w);
  const left = 118;
  const x = scaleLinear().domain([0, 100]).range([left, W - 12]);
  const rowH = 30;
  const firsts = run.discoveries.filter((d) => d.first_in_region);
  return (
    <div ref={ref} className="tech-matrix">
      <svg width={W} height={rowH * 6 + 26} role="img" aria-label="Technologies first discovered in each region of the experiment, by year">
        {[0, 25, 50, 75, 100].map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={0} y2={rowH * 6} stroke="var(--line)" />
            <text x={x(t)} y={rowH * 6 + 16} textAnchor="middle" fontSize={10} fill="var(--text-3)" fontFamily="var(--font-mono)">
              {t}
            </text>
          </g>
        ))}
        {REGIONS.map((r, k) => (
          <g key={r} transform={`translate(0,${k * rowH})`}>
            <text x={0} y={rowH / 2} dy="0.32em" fontSize={11} fill="var(--text-2)" fontFamily="var(--font-mono)">
              <tspan fill={REGION_COLOR[r]}>● </tspan>
              {r} {labels[r]}
            </text>
            <line x1={left} x2={W - 12} y1={rowH / 2} y2={rowH / 2} stroke="var(--line)" />
            {firsts
              .filter((d) => d.region === r)
              .map((d) => (
                <g key={d.seq}>
                  <circle cx={x(d.year)} cy={rowH / 2} r={d.tech === 'writing' ? 7 : 4.5} fill={d.tech === 'writing' ? 'var(--ivory)' : REGION_COLOR[r]} stroke="var(--bg)" strokeWidth={1.5}>
                    <title>{`Year ${d.year}: ${techName(d.tech)}${d.name ? `, ${d.name}` : ''}`}</title>
                  </circle>
                </g>
              ))}
          </g>
        ))}
      </svg>
    </div>
  );
}

/** Deaths by recorded cause per decade, all regions together, as stacked columns. */
export function DeathsByDecade({ run, causes }: { run: RunData; causes: string[] }) {
  const [ref, w] = useSize<HTMLDivElement>();
  const W = Math.max(320, w);
  const H = 220;
  const groups: { key: string; label: string; color: string; match: (c: string) => boolean }[] = [
    { key: 'hunger', label: 'starvation and hunger', color: '#d9a23a', match: (c) => c === 'starvation' || c === 'hunger' },
    { key: 'infant', label: 'infant illness', color: '#d9607f', match: (c) => c === 'infant illness' },
    { key: 'illness', label: 'illness, accident, epidemic', color: '#9a88e6', match: (c) => c === 'illness or accident' || c === 'epidemic disease' },
    { key: 'old', label: 'old age', color: '#8aa1ad', match: (c) => c === 'old age' },
    { key: 'other', label: 'exposure, childbirth, violence', color: '#5b93d6', match: (c) => c === 'exposure' || c === 'childbirth' || c === 'violence' },
  ];
  const decades = Array.from({ length: 10 }, (_, d) => d);
  const data = decades.map((d) =>
    groups.map((g) => {
      let s = 0;
      for (const r of REGIONS) {
        const byCause = run.annual.deaths_by_cause[r] ?? {};
        for (const [cause, arr] of Object.entries(byCause)) if (g.match(cause)) for (let y = d * 10; y < d * 10 + 10; y++) s += arr[y] ?? 0;
      }
      return s;
    }),
  );
  const max = Math.max(1, ...data.map((row) => row.reduce((a, b) => a + b, 0)));
  const x = scaleLinear().domain([0, 10]).range([36, W - 8]);
  const y = scaleLinear().domain([0, max]).nice(4).range([H - 24, 8]);
  const bw = (x(1) - x(0)) * 0.72;
  void causes;
  return (
    <div ref={ref}>
      <svg width={W} height={H} role="img" aria-label="Deaths per decade in the experiment by recorded cause">
        {y.ticks(4).map((t) => (
          <g key={t}>
            <line x1={36} x2={W - 8} y1={y(t)} y2={y(t)} stroke="var(--line)" />
            <text x={30} y={y(t)} dy="0.32em" textAnchor="end" fontSize={10} fill="var(--text-3)" fontFamily="var(--font-mono)">
              {t}
            </text>
          </g>
        ))}
        {data.map((row, d) => {
          let acc = 0;
          return (
            <g key={d}>
              {row.map((v, gi) => {
                const y0 = y(acc);
                acc += v;
                const y1 = y(acc);
                return v > 0 ? (
                  <rect key={gi} x={x(d) + 2} y={y1 + 1} width={bw} height={Math.max(0, y0 - y1 - 2)} fill={groups[gi]!.color} rx={2}>
                    <title>{`Years ${d * 10 + 1}–${d * 10 + 10}: ${v} ${groups[gi]!.label}`}</title>
                  </rect>
                ) : null;
              })}
              <text x={x(d) + 2 + bw / 2} y={H - 8} textAnchor="middle" fontSize={10} fill="var(--text-3)" fontFamily="var(--font-mono)">
                {d * 10 + 1}–{d * 10 + 10}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="chart-legend">
        {groups.map((g) => (
          <span className="item" key={g.key}>
            <span style={{ width: 10, height: 10, background: g.color, borderRadius: 2, display: 'inline-block' }} />
            {g.label}
          </span>
        ))}
      </div>
    </div>
  );
}

/** When writing first appeared in each region of each world. */
export function WritingTimeline({ runs }: { runs: Partial<Record<RunId, RunData>> }) {
  const [ref, w] = useSize<HTMLDivElement>();
  const W = Math.max(320, w);
  const left = 150;
  const x = scaleLinear().domain([0, 100]).range([left, W - 16]);
  const rowH = 38;
  const rows = RUNS.filter((r) => runs[r.id]);
  return (
    <div ref={ref}>
      <svg width={W} height={rows.length * rowH + 24} role="img" aria-label="The year writing was first discovered in each region of each world">
        {[0, 20, 40, 60, 80, 100].map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={0} y2={rows.length * rowH} stroke="var(--line)" />
            <text x={x(t)} y={rows.length * rowH + 16} textAnchor="middle" fontSize={10} fill="var(--text-3)" fontFamily="var(--font-mono)">
              {t}
            </text>
          </g>
        ))}
        {rows.map((m, k) => {
          const d = runs[m.id]!;
          const writes = d.discoveries.filter((x) => x.tech === 'writing' && x.first_in_region);
          return (
            <g key={m.id} transform={`translate(0,${k * rowH})`}>
              <text x={0} y={rowH / 2} dy="0.32em" fontSize={11} fill="var(--text-2)" fontFamily="var(--font-mono)">
                <tspan fill={m.color}>{m.code}</tspan> {m.short}
              </text>
              <line x1={left} x2={W - 16} y1={rowH / 2} y2={rowH / 2} stroke="var(--line-2)" strokeDasharray={m.exploratory ? '4 3' : undefined} />
              {writes.length === 0 && (
                <text x={left + 8} y={rowH / 2 - 7} fontSize={10} fill="var(--text-3)" fontFamily="var(--font-mono)">
                  no writing
                </text>
              )}
              {writes.map((x0) => (
                <g key={x0.seq}>
                  <circle cx={x(x0.year)} cy={rowH / 2} r={8} fill={REGION_COLOR[x0.region]} stroke="var(--bg)" strokeWidth={2}>
                    <title>{`${m.code} ${x0.region}: writing in year ${x0.year}${x0.name ? ` (${x0.name})` : ''} [${m.code} #${x0.seq}]`}</title>
                  </circle>
                  <text x={x(x0.year)} y={rowH / 2} dy="0.34em" textAnchor="middle" fontSize={8} fill="#0a0d0b" fontFamily="var(--font-mono)" fontWeight={600}>
                    {x0.region.slice(1)}
                  </text>
                </g>
              ))}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** The six regions as a ring, with the neighbouring pairs introduced in the contact branch. */
export function ContactRing({ run, labels }: { run: RunData; labels: Record<Region, string> }) {
  const pts = useMemo(() => REGIONS.map((_, k) => {
    const a = (-120 + k * 60) * (Math.PI / 180);
    return [Math.cos(a) * 120, Math.sin(a) * 120] as const;
  }), []);
  const borders = new Map<string, number>();
  for (const e of run.contact.exchanges_between_peoples) {
    const rs = e.households.map((h) => h.slice(0, 2)).sort().join('-');
    borders.set(rs, (borders.get(rs) ?? 0) + 1);
  }
  return (
    <svg viewBox="-235 -170 470 340" className="contact-ring" role="img" aria-label="The six neighbouring pairs introduced in the contact branch, and the number of exchanges recorded on each border">
      <circle r={120} fill="none" stroke="var(--line)" strokeDasharray="2 4" />
      {run.contact.first.map((c) => {
        const [a, b] = c.regions as [Region, Region];
        const pa = pts[REGIONS.indexOf(a)]!,
          pb = pts[REGIONS.indexOf(b)]!;
        const key = [a, b].sort().join('-');
        const n = borders.get(key) ?? 0;
        const mx = (pa[0] + pb[0]) / 2,
          my = (pa[1] + pb[1]) / 2;
        return (
          <g key={c.seq}>
            <line x1={pa[0]} y1={pa[1]} x2={pb[0]} y2={pb[1]} stroke={n ? 'var(--gold-2)' : 'var(--line-2)'} strokeWidth={n ? 1 + n * 0.5 : 1} strokeDasharray={n ? undefined : '3 3'} />
            <text x={mx * 0.66} y={my * 0.66} textAnchor="middle" dy="0.32em" fontSize={11} fill={n ? 'var(--gold-2)' : 'var(--text-3)'} fontFamily="var(--font-mono)">
              {n ? `${n} exchange${n > 1 ? 's' : ''}` : 'none'}
            </text>
          </g>
        );
      })}
      {REGIONS.map((r, k) => (
        <g key={r} transform={`translate(${pts[k]![0]},${pts[k]![1]})`}>
          <circle r={22} fill="var(--bg)" stroke={REGION_COLOR[r]} strokeWidth={2} />
          <text textAnchor="middle" dy="0.35em" fontSize={13} fill="var(--text)" fontFamily="var(--font-mono)">
            {r}
          </text>
          {/* the curriculum sits outside the node (above, below or beside it) so long names never overflow it */}
          {Math.abs(pts[k]![1]) < 1 ? (
            <text x={pts[k]![0] > 0 ? 30 : -30} dy="0.35em" textAnchor={pts[k]![0] > 0 ? 'start' : 'end'} fontSize={10} fill="var(--text-2)" fontFamily="var(--font-mono)">
              {labels[r]}
            </text>
          ) : (
            <text textAnchor="middle" y={pts[k]![1] < 0 ? -31 : 37} fontSize={10} fill="var(--text-2)" fontFamily="var(--font-mono)">
              {labels[r]}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}

/** Twelve children, or none: one dot per recorded child. */
export function ChildrenBloom({ n, color, label }: { n: number; color: string; label: string }) {
  return (
    <svg viewBox="-60 -60 120 120" className="bloom" role="img" aria-label={label}>
      <circle r={9} fill={color} />
      {Array.from({ length: n }, (_, i) => {
        const a = (i / Math.max(1, n)) * Math.PI * 2 - Math.PI / 2;
        return (
          <g key={i}>
            <line x1={0} y1={0} x2={Math.cos(a) * 40} y2={Math.sin(a) * 40} stroke={color} strokeOpacity={0.45} />
            <circle cx={Math.cos(a) * 40} cy={Math.sin(a) * 40} r={5} fill={color} />
          </g>
        );
      })}
      {n === 0 && <circle r={40} fill="none" stroke="#a88a5a" strokeOpacity={0.7} strokeDasharray="2 4" />}
    </svg>
  );
}

export function BigNumber({ value, label, color }: { value: number; label: string; color?: string }) {
  return (
    <div className="big-number" style={color ? { ['--c' as string]: color } : undefined}>
      <span className="numeral">{fmt(value)}</span>
      <span className="bn-label">{label}</span>
    </div>
  );
}
