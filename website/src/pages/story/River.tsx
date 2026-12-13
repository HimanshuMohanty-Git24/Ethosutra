// The river of time: the recorded population of the six regions, year 0 to 100, as one stream whose width is the
// number of people alive. A playhead travels the century; recorded milestones surface as it passes them.
// Every band value is a recorded year-end summary (day 0, years 1–99, day 36,000). The curve between two yearly
// records is drawn, not recorded, and the morph between worlds is a transition, not data.

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { area, curveMonotoneX, stack, stackOffsetSilhouette, stackOrderNone, type SeriesPoint } from 'd3-shape';
import { scaleLinear } from 'd3-scale';
import { DataTable, useSize } from '../../charts/core';
import { Claim } from '../../components/Claim';
import { usePrefersReducedMotion } from '../../components/Bits';
import type { PeopleIndex, RunData } from '../../lib/data';
import { REGION_COLOR, REGIONS, type Region } from '../../lib/runs';
import { cap, fmt } from '../../lib/format';
import { hardship, milestones, stackRows, type Milestone } from './time';

type World = 'experiment' | 'neutral';
type Row = { year: number; values: Record<Region, number> };

const PLAY_MS = 15000; // the whole century, when it plays by itself

function lerpRows(a: Row[], b: Row[], k: number): Row[] {
  return a.map((ra, i) => ({
    year: ra.year,
    values: Object.fromEntries(REGIONS.map((r) => [r, ra.values[r] + ((b[i]?.values[r] ?? 0) - ra.values[r]) * k])) as Record<Region, number>,
  }));
}

export function yearCaption(x: number): string {
  if (x < 0.5) return 'Day 1';
  if (x >= 99.5) return 'Year 100';
  return `Year ${Math.round(x)}`;
}

export function RiverOfTime({
  exp,
  hyb,
  people,
  labels,
  hybLabels,
}: {
  exp: RunData;
  hyb?: RunData;
  people?: PeopleIndex;
  labels: Record<Region, string>;
  hybLabels: Record<Region, string>;
}) {
  const reduced = usePrefersReducedMotion();
  const uid = useId().replace(/:/g, '');
  const [wrapRef, width] = useSize<HTMLDivElement>();
  const [world, setWorld] = useState<World>('experiment');
  const [x, setX] = useState(() => (reduced ? 100 : 0));
  const [playing, setPlaying] = useState(false);
  const [hover, setHover] = useState(false);
  const autoplayed = useRef(false);
  const rafRef = useRef(0);

  const rowsExp = useMemo(() => stackRows(exp), [exp]);
  const rowsHyb = useMemo(() => (hyb ? stackRows(hyb) : null), [hyb]);
  const target = world === 'neutral' && rowsHyb ? rowsHyb : rowsExp;
  const [shown, setShown] = useState<Row[]>(rowsExp);
  const shownRef = useRef(shown);
  shownRef.current = shown;

  // morph between worlds
  useEffect(() => {
    const from = shownRef.current;
    if (reduced || from === target) {
      setShown(target);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / 900);
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      setShown(k >= 1 ? target : lerpRows(from, target, e));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, reduced]);

  const run = world === 'neutral' && hyb ? hyb : exp;
  const regionLabels = world === 'neutral' ? hybLabels : labels;
  const marks = useMemo(
    // 21240 is the contact branch's recorded branch_from_t (runs/v3-chronicles-002-contact/run.json): the start of year 60
    () => (world === 'neutral' && hyb ? milestones(hyb, undefined) : milestones(exp, people, { bovi: true, branchAt: 21240 })),
    [world, exp, hyb, people],
  );
  const hard = useMemo(() => hardship(run), [run]);

  // play: the playhead travels from where it is to year 100
  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    const step = (now: number) => {
      const dt = now - last;
      last = now;
      setX((v) => {
        const nv = Math.min(100, v + (dt / PLAY_MS) * 100);
        if (nv >= 100) setPlaying(false);
        return nv;
      });
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafRef.current);
  }, [playing]);

  // autoplay once, when the river first appears, unless motion is reduced
  useEffect(() => {
    if (autoplayed.current || reduced || width === 0) return;
    const id = window.setTimeout(() => {
      if (autoplayed.current) return; // the reader has already taken the controls
      autoplayed.current = true;
      setPlaying(true);
    }, 700);
    return () => window.clearTimeout(id);
  }, [reduced, width]);
  useEffect(() => {
    if (reduced) {
      setPlaying(false);
      setX((v) => (v === 0 ? 100 : v));
    }
  }, [reduced]);

  const w = Math.max(width, 300);
  // the root font grows on large screens (base.css); scale the drawing's type and margins with it
  const rem = useMemo(() => (typeof window === 'undefined' ? 16 : parseFloat(getComputedStyle(document.documentElement).fontSize) || 16), [width]); // eslint-disable-line react-hooks/exhaustive-deps
  const k = rem / 16;
  const narrow = w < 640;
  const h = Math.round(Math.min(560 * k, Math.max(230, w * (narrow ? 0.62 : 0.28))));
  const pad = { l: narrow ? 8 : 12 * k, r: narrow ? 12 : 150 * k, t: narrow ? 34 : 62 * k, b: 58 * k };
  const xs = scaleLinear().domain([0, 100]).range([pad.l, w - pad.r]);
  const maxTotal = useMemo(() => {
    const tot = (rows: Row[]) => Math.max(...rows.map((r) => REGIONS.reduce((s, k) => s + r.values[k], 0)));
    return Math.max(tot(rowsExp), rowsHyb ? tot(rowsHyb) : 0);
  }, [rowsExp, rowsHyb]);
  const ys = scaleLinear()
    .domain([-maxTotal * 0.55, maxTotal * 0.55])
    .range([h - pad.b, pad.t]);

  const layers = useMemo(() => {
    const st = stack<Row, Region>()
      .keys(REGIONS)
      .value((d, k) => d.values[k])
      .order(stackOrderNone)
      .offset(stackOffsetSilhouette);
    return st(shown);
  }, [shown]);
  const areaGen = area<SeriesPoint<Row>>()
    .x((d) => xs(d.data.year))
    .y0((d) => ys(d[0]))
    .y1((d) => ys(d[1]))
    .curve(curveMonotoneX);

  const i = Math.max(0, Math.min(100, Math.round(x)));
  const rec = target[i]!;
  const total = REGIONS.reduce((s, r) => s + rec.values[r], 0);
  const passed = marks.filter((m) => m.x <= x + 1e-6);
  const current: Milestone | undefined = passed[passed.length - 1];

  // end labels, pushed apart
  const ends = useMemo(() => {
    const last = layers.map((l) => ({ r: l.key as Region, y: ys((l[100]![0] + l[100]![1]) / 2), v: target[100]!.values[l.key as Region] }));
    const sorted = [...last].sort((a, b) => a.y - b.y);
    const gap = 17 * k;
    for (let k = 1; k < sorted.length; k++) if (sorted[k]!.y - sorted[k - 1]!.y < gap) sorted[k]!.y = sorted[k - 1]!.y + gap;
    const over = sorted[sorted.length - 1]!.y - (h - pad.b + 6);
    if (over > 0) for (const s of sorted) s.y -= over;
    return { list: sorted, raw: Object.fromEntries(last.map((l) => [l.r, l.y])) as Record<Region, number> };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layers, h, w]);

  // named flags: each takes the first of three label rows where it does not collide with an earlier label
  const flags = useMemo(() => {
    const rowsEnd = [-Infinity, -Infinity, -Infinity];
    const out: { m: Milestone; row: number; anchor: 'start' | 'middle' | 'end' }[] = [];
    for (const m of marks.filter((k) => k.major)) {
      const text = m.label.replace(/^(Year \d+|Day [\d,]+) · /, '');
      const tw = (text.length * 6.1 + 10) * k;
      const mx = xs(m.x);
      const anchor: 'start' | 'middle' | 'end' = mx > w - pad.r - tw / 2 ? 'end' : mx < pad.l + tw / 2 ? 'start' : 'middle';
      const x0 = anchor === 'start' ? mx - 4 : anchor === 'end' ? mx - tw : mx - tw / 2;
      const row = rowsEnd.findIndex((e) => e < x0);
      if (row < 0 || (narrow && row > 0)) continue;
      rowsEnd[row] = x0 + tw;
      out.push({ m, row, anchor });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marks, w, narrow, k]);
  const flagY = (row: number) => (14 + row * 15) * k;

  const onPointer = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const v = xs.invert(((e.clientX - box.left) / box.width) * w);
    autoplayed.current = true;
    setPlaying(false);
    setX(Math.max(0, Math.min(100, v)));
  };

  const togglePlay = () => {
    autoplayed.current = true;
    if (playing) return setPlaying(false);
    if (x >= 100) setX(0);
    setPlaying(true);
  };

  const hardColor = { drought: '#c2932b', 'harsh winter': '#8fb3c9', epidemic: '#d27a62' } as const;

  return (
    <div className="river">
      <div className="river-top">
        <div className="river-clock" aria-hidden="true">
          <span className="rc-year numeral">{yearCaption(x)}</span>
          <span className="rc-sub mono">
            {x < 0.5 ? 'the founders' : x >= 99.5 ? 'day 36,000 · the end state' : `end-of-year record`}
          </span>
        </div>
        <div className="river-readout">
          <p className="rr-total">
            <span className="numeral">{fmt(total)}</span> alive
            <span className="rr-world mono">{world === 'experiment' ? 'the experiment' : 'the neutral world'}</span>
          </p>
          <ul className="rr-regions" aria-label={`Alive by region at ${yearCaption(x)}`}>
            {REGIONS.map((r) => (
              <li key={r}>
                <span className="rr-dot" style={{ background: REGION_COLOR[r] }} aria-hidden="true" />
                <span className="rr-r mono">{r}</span>
                <span className="rr-v">{fmt(rec.values[r])}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div ref={wrapRef} className="river-chart">
        <svg
          width={w}
          height={h}
          viewBox={`0 0 ${w} ${h}`}
          role="img"
          aria-label={`Population of the six regions of ${world === 'experiment' ? 'the experiment' : 'the neutral world'} from day 1 to day 36,000, drawn as one stream whose width is the number of people alive. At ${yearCaption(x)}, ${fmt(total)} people.`}
          onPointerMove={(e) => e.pointerType === 'mouse' && onPointer(e)}
          onPointerDown={onPointer}
          onPointerEnter={() => setHover(true)}
          onPointerLeave={() => setHover(false)}
        >
          <defs>
            <clipPath id={`past-${uid}`}>
              <rect x={0} y={0} width={xs(x)} height={h} />
            </clipPath>
            <linearGradient id={`fade-${uid}`} x1="0" x2="1">
              <stop offset="0" stopColor="var(--bg)" stopOpacity="0" />
              <stop offset="1" stopColor="var(--bg)" stopOpacity="0.55" />
            </linearGradient>
          </defs>

          {/* decades */}
          {Array.from({ length: 11 }, (_, k) => k * 10).map((yr) => (
            <g key={yr}>
              <line x1={xs(yr)} x2={xs(yr)} y1={pad.t - 6} y2={h - pad.b + 4} stroke="var(--line)" />
              {(!narrow || yr % 20 === 0) && (
                <text x={xs(yr)} y={h - pad.b + 18 * k} textAnchor="middle" className="river-tick">
                  {yr === 0 ? 'day 1' : yr}
                </text>
              )}
            </g>
          ))}

          {/* the future: faint */}
          <g opacity={0.16}>
            {layers.map((l) => (
              <path key={l.key} d={areaGen(l) ?? ''} fill={REGION_COLOR[l.key as Region]} stroke="var(--bg)" strokeWidth={1.2} />
            ))}
          </g>
          {/* the past: travelled */}
          <g clipPath={`url(#past-${uid})`}>
            {layers.map((l) => (
              <path key={l.key} d={areaGen(l) ?? ''} fill={REGION_COLOR[l.key as Region]} fillOpacity={0.9} stroke="var(--bg)" strokeWidth={1.2} />
            ))}
          </g>

          {/* hardship lane */}
          <g transform={`translate(0 ${h - pad.b + 30 * k})`}>
            {!narrow && (
              <text x={pad.l} y={-1} className="river-lane-label">
                hardship
              </text>
            )}
            {hard.map((m) => (
              <line
                key={`${m.kind}-${m.seq}`}
                x1={xs(m.x)}
                x2={xs(m.x)}
                y1={(m.kind === 'epidemic' ? 4 : 8) * k}
                y2={(m.kind === 'epidemic' ? 18 : 16) * k}
                stroke={hardColor[m.kind]}
                strokeWidth={m.kind === 'epidemic' ? 2 : 1.5}
                opacity={m.x <= x ? 1 : 0.3}
              />
            ))}
          </g>

          {/* milestone flags */}
          {flags.map(({ m, row, anchor }) => {
            const mx = xs(m.x);
            const on = m.x <= x + 1e-6;
            return (
              <g key={`${m.kind}-${m.x}`} className={`river-flag ${on ? 'on' : ''} k-${m.kind}`}>
                <line x1={mx} x2={mx} y1={flagY(row) + 4} y2={h - pad.b} />
                <circle cx={mx} cy={flagY(row) + 4} r={2.6} />
                <text x={anchor === 'start' ? mx + 5 : mx} y={flagY(row)} textAnchor={anchor}>
                  {m.label.replace(/^(Year \d+|Day [\d,]+) · /, '')}
                </text>
              </g>
            );
          })}

          {/* discoveries: small marks along the top of the river */}
          {marks
            .filter((m) => m.kind === 'discovery' || m.kind === 'writing')
            .map((m) => (
              <circle key={`d-${m.x}-${m.label}`} cx={xs(m.x)} cy={h - pad.b + 4} r={m.kind === 'writing' ? 3.4 : 2.2} className={`river-disc ${m.x <= x ? 'on' : ''} ${m.kind}`} />
            ))}

          {/* end labels */}
          {!narrow &&
            ends.list.map((e) => (
              <g key={e.r} className="river-end">
                <line x1={xs(100) + 3} x2={xs(100) + 14 * k} y1={ends.raw[e.r]} y2={e.y} stroke="var(--line-2)" />
                <circle cx={xs(100) + 20 * k} cy={e.y} r={3.5 * k} fill={REGION_COLOR[e.r]} />
                <text x={xs(100) + 28 * k} y={e.y} dy="0.35em">
                  <tspan className="re-r">{e.r}</tspan> {cap(regionLabels[e.r])} <tspan className="re-v">{fmt(e.v)}</tspan>
                </text>
              </g>
            ))}

          {/* the playhead */}
          <g className="river-head" transform={`translate(${xs(x)} 0)`}>
            <line y1={pad.t - 10} y2={h - pad.b + 4} />
            <circle cy={h - pad.b + 4} r={4} />
          </g>
          {hover && (
            <rect x={xs(x) - 0.5} y={pad.t - 10} width={1} height={h - pad.b - pad.t + 14} fill="var(--gold-2)" opacity={0.4} pointerEvents="none" />
          )}
        </svg>
      </div>

      <div className="river-ticker" aria-live={playing ? 'off' : 'polite'}>
        {current && (
          <p key={current.label} className={`rt-line k-${current.kind}`}>
            <span className="rt-mark" aria-hidden="true" />
            {current.label}
            {current.detail && <span className="rt-detail"> · {current.detail}</span>}
          </p>
        )}
      </div>

      <div className="river-controls">
        <button type="button" className="btn small river-play" aria-pressed={playing} onClick={togglePlay}>
          {playing ? 'Pause' : x >= 100 ? 'Replay the century' : 'Play the century'}
        </button>
        <label className="river-scrub">
          <span className="sr-only">Year of the century</span>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={Math.round(x)}
            aria-valuetext={`${yearCaption(x)}: ${fmt(total)} alive`}
            onChange={(e) => {
              autoplayed.current = true;
              setPlaying(false);
              setX(Number(e.target.value));
            }}
          />
        </label>
        <div className="river-worlds" role="radiogroup" aria-label="World">
          {(['experiment', 'neutral'] as World[]).map((wd) => (
            <button key={wd} type="button" role="radio" aria-checked={world === wd} disabled={wd === 'neutral' && !hyb} onClick={() => setWorld(wd)}>
              {wd === 'experiment' ? 'The experiment' : 'The neutral world'}
            </button>
          ))}
        </div>
      </div>

      <div className="river-key">
        <span>
          <i style={{ background: hardColor.drought }} /> drought
        </span>
        <span>
          <i style={{ background: hardColor['harsh winter'] }} /> harsh winter
        </span>
        <span>
          <i style={{ background: hardColor.epidemic }} /> epidemic
        </span>
        <span>
          <i className="disc" /> a technology learned for the first time in this world
        </span>
        <span className="river-claim">
          <Claim kind="recorded" compact /> Yearly records; the curve between two records is drawn, not recorded.
        </span>
      </div>

      <details className="river-table">
        <summary className="mono micro">The river as a table</summary>
        <DataTable
          rows={[0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]}
          columns={[
            { key: 'y', label: 'Year', value: (y: number) => (y === 0 ? 'Day 1 (founders)' : y === 100 ? 'Day 36,000' : `End of year ${y}`) },
            ...REGIONS.map((r) => ({ key: r, label: `${r} ${regionLabels[r]}`, value: (y: number) => fmt(target[y]!.values[r]) })),
            { key: 't', label: 'All', value: (y: number) => fmt(REGIONS.reduce((s, r) => s + target[y]!.values[r], 0)) },
          ]}
          caption={`${world === 'experiment' ? 'The experiment' : 'The neutral world'}: people alive in each region, every ten years.`}
        />
      </details>
    </div>
  );
}
