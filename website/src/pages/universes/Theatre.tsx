// The split-screen theatre: two recorded worlds on one clock. Each ring is the same land; the settlements, people at
// work, regional populations, open passes and first meetings are each world's own monthly frames and records.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ACTIVITY_CODES, ACTIVITY_GROUP, ACTIVITY_GROUP_COLOR, LL, LW, R_OUT, REGION_TILES, regionAngle, regionOfTile } from '../../lib/world';
import type { RunData } from '../../lib/data';
import { REGION_COLOR, REGIONS, RUN_BY_ID, type Region, type RunId } from '../../lib/runs';
import { fmt } from '../../lib/format';
import { popTotal } from '../compare/data';
import { LAST_MONTH, axisAtMonth, useClock, useClockEffect, type Clock } from '../civilizations/clock';
import { frameAt } from '../civilizations/frames';
import { ringPoint, ringRelief, ringScale, type Template } from '../civilizations/land';
import { hexA, useCanvasBox, useWidth } from '../civilizations/Portrait';

const jit = (a: number, b: number) => {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

function drawWorld(ctx: CanvasRenderingContext2D, n: number, tpl: Template, runId: RunId, run: RunData | undefined, month: number) {
  ctx.clearRect(0, 0, n, n);
  ctx.drawImage(ringRelief(tpl, n), 0, 0);
  const f = frameAt(runId, month);
  const s = ringScale(n);
  const t = month >= LAST_MONTH ? 36000 : month * 30;
  if (f?.linksOpen) {
    // the six passes, open from year 60 in every world
    ctx.save();
    ctx.strokeStyle = 'rgba(240,217,166,0.55)';
    ctx.lineWidth = Math.max(1, s * 0.35);
    ctx.setLineDash([s * 0.8, s * 0.6]);
    for (let k = 0; k < 6; k++) {
      const a = 6 * REGION_TILES + k * LL * LW + 2;
      const b = 6 * REGION_TILES + k * LL * LW + (LL - 1) * LW + 2;
      const [ax, ay] = ringPoint(a, n),
        [bx, by] = ringPoint(b, n);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    }
    ctx.restore();
  }
  if (run?.contact.first.length) {
    const byId = new Map(run.settlements.map((x) => [x.id, x]));
    ctx.save();
    ctx.strokeStyle = 'rgba(240,217,166,0.9)';
    ctx.lineWidth = Math.max(1, s * 0.3);
    for (const c of run.contact.first) {
      if (c.t > t || c.settlements.length !== 2) continue;
      const p = byId.get(c.settlements[0]!),
        q = byId.get(c.settlements[1]!);
      if (!p || !q) continue;
      const [ax, ay] = ringPoint(p.tile, n),
        [bx, by] = ringPoint(q.tile, n);
      const mx = (ax + bx) / 2,
        my = (ay + by) / 2;
      const pull = 0.82; // arc towards the centre: the route itself is not recorded
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.quadraticCurveTo(n / 2 + (mx - n / 2) * pull, n / 2 + (my - n / 2) * pull, bx, by);
      ctx.stroke();
    }
    ctx.restore();
  }
  if (!f) return;
  const p = f.presence;
  const dot = Math.max(1, s * 0.22);
  ctx.globalAlpha = 0.8;
  for (let i = 0; i + 2 < p.length; i += 3) {
    const tile = p[i]!;
    const act = ACTIVITY_CODES[p[i + 1]!] ?? 'idle';
    const count = Math.min(30, p[i + 2]!);
    const [x, y] = ringPoint(tile, n);
    ctx.fillStyle = ACTIVITY_GROUP_COLOR[ACTIVITY_GROUP[act]] ?? '#fff4dc';
    for (let q = 0; q < count; q++) ctx.fillRect(x + (jit(tile, q) - 0.5) * s * 0.9 - dot / 2, y + (jit(q, tile) - 0.5) * s * 0.9 - dot / 2, dot, dot);
  }
  ctx.globalAlpha = 1;
  for (const [, tile, people] of f.settlements) {
    if (people <= 0) continue;
    const [x, y] = ringPoint(tile, n);
    const region = regionOfTile(tile) ?? 'r1';
    const r = s * (0.7 + 0.32 * Math.sqrt(people));
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,236,190,0.95)');
    g.addColorStop(0.2, hexA(REGION_COLOR[region], 0.7));
    g.addColorStop(1, hexA(REGION_COLOR[region], 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff6df';
    ctx.beginPath();
    ctx.arc(x, y, Math.max(1.2, s * 0.3), 0, Math.PI * 2);
    ctx.fill();
  }
  // region labels with the population of this month (only where there is room to read them)
  if (n < 420) return;
  ctx.font = `${Math.round(Math.max(10, n * 0.026))}px "IBM Plex Mono", monospace`;
  ctx.textBaseline = 'middle';
  REGIONS.forEach((reg, k) => {
    const a = regionAngle(k);
    const ca = Math.cos(a);
    // labels at the sides start just outside the ring and read outward; top and bottom ones sit centred
    ctx.textAlign = ca > 0.35 ? 'left' : ca < -0.35 ? 'right' : 'center';
    const rr = (R_OUT + (Math.abs(ca) > 0.35 ? 1.6 : 4.6)) * s;
    const x = n / 2 + ca * rr,
      y = n / 2 + Math.sin(a) * rr;
    const pop = f.regions[k]?.[0] ?? 0;
    ctx.fillStyle = REGION_COLOR[reg];
    ctx.fillText(`${reg} ${pop}`, x, y);
  });
}

function WorldRing({ tpl, runId, run, clock, version, side }: { tpl: Template; runId: RunId; run: RunData | undefined; clock: Clock; version: number; side: 'A' | 'B' }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const n = useCanvasBox(ref);
  useClockEffect(
    clock,
    (m) => {
      const cv = ref.current;
      if (cv && n) drawWorld(cv.getContext('2d')!, n, tpl, runId, run, m);
    },
    [n, tpl, runId, run, version],
  );
  const m = RUN_BY_ID[runId];
  return <canvas ref={ref} className="world-ring" role="img" aria-label={`World ${side}, ${m.title}: the ring of six regions with this month's recorded settlements, people at work and regional populations`} />;
}

function CentreCount({ clock, runId, run, side, version }: { clock: Clock; runId: RunId; run: RunData; side: 'A' | 'B'; version: number }) {
  const month = useClock(clock, (s) => s.month);
  void version;
  const f = frameAt(runId, month);
  const alive = month >= LAST_MONTH ? run.end.total : f ? f.regions.reduce((s, r) => s + (r[0] ?? 0), 0) : (popTotal(run)[Math.floor(month / 12)] ?? 0);
  const m = RUN_BY_ID[runId];
  return (
    <div className="ring-centre" style={{ ['--c' as string]: m.color }}>
      <span className="rc-side mono micro">World {side}</span>
      <span className="rc-n numeral">{fmt(alive)}</span>
      <span className="rc-l mono micro">alive</span>
    </div>
  );
}

function StateReadout({ clock, runId, run, version }: { clock: Clock; runId: RunId; run: RunData; version: number }) {
  const month = useClock(clock, (s) => s.month);
  void version;
  const t = month >= LAST_MONTH ? 36000 : month * 30;
  // the last completed year: a readout never shows counts from months still to come
  const done = month >= LAST_MONTH ? 100 : Math.floor(month / 12);
  const f = frameAt(runId, month);
  const sumR = (arr: Record<Region, number[]>) => REGIONS.reduce((s, r) => s + (arr[r][done - 1] ?? 0), 0);
  const items: [string, ReactNode][] = [
    ['settlements', f ? fmt(f.settlements.filter((x) => x[2] > 0).length) : '…'],
    [done ? `born in year ${done}` : 'born in year 1', done ? fmt(sumR(run.annual.births)) : '—'],
    [done ? `died in year ${done}` : 'died in year 1', done ? fmt(sumR(run.annual.deaths)) : '—'],
    ['texts so far', fmt(run.texts.filter((x) => x.t <= t).length)],
    ['discoveries so far', fmt(run.discoveries.filter((x) => x.t <= t).length)],
    ['institutions so far', fmt(run.institutions.filter((x) => x.t <= t).length)],
  ];
  return (
    <dl className="state-readout">
      {items.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd className="tabular">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

// ------------------------------------------------------------------------------------------ the river
type Ev = { t: number; kind: 'text' | 'disc' | 'inst' };
function worldEvents(d: RunData): Ev[] {
  return [
    ...d.texts.map((x) => ({ t: x.t, kind: 'text' as const })),
    ...d.discoveries.filter((x) => x.new_to_world).map((x) => ({ t: x.t, kind: 'disc' as const })),
    ...d.institutions.map((x) => ({ t: x.t, kind: 'inst' as const })),
  ];
}
const EV_COLOR = { text: '#d4bc84', disc: '#f1ebdd', inst: '#7aa6c8' } as const;

function River({ A, B, a, b, clock, diverge }: { A: RunData; B: RunData; a: RunId; b: RunId; clock: Clock; diverge: number | null }) {
  const month = useClock(clock, (s) => s.month);
  const [box, W] = useWidth<HTMLDivElement>(1200);
  const [hover, setHover] = useState<number | null>(null);
  const drag = useRef(false);
  const H = Math.round(Math.max(150, Math.min(250, W * 0.085))); // taller on wide screens
  const mid = H / 2;
  const padX = 34,
    padY = 22;
  const pa = popTotal(A),
    pb = popTotal(B);
  const max = Math.max(1, ...pa, ...pb);
  const ratio = Math.max(...pa, 1) / Math.max(...pb, 1);
  const sqrt = ratio > 3.5 || ratio < 1 / 3.5;
  const f = (v: number) => (sqrt ? Math.sqrt(v / max) : v / max) * (mid - padY);
  const x = (yr: number) => padX + (yr / 100) * (W - padX - 8);
  const line = (vals: number[], dir: 1 | -1) => vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${(mid - dir * f(v)).toFixed(1)}`).join('');
  const area = (vals: number[], dir: 1 | -1) => `${line(vals, dir)}L${x(100).toFixed(1)},${mid}L${x(0).toFixed(1)},${mid}Z`;
  const gap = `${line(pa, 1)}${pb
    .map((v, i) => [i, v] as const)
    .reverse()
    .map(([i, v]) => `L${x(i).toFixed(1)},${(mid - f(v)).toFixed(1)}`)
    .join('')}Z`;
  const evA = useMemo(() => worldEvents(A), [A]);
  const evB = useMemo(() => worldEvents(B), [B]);
  const shared = useMemo(() => [...A.shocks.map((s) => ({ t: s.t, k: s.kind })), ...A.epidemics.map((e) => ({ t: e.t, k: 'epidemic' }))], [A]);
  const now = axisAtMonth(month);
  const nowT = month >= LAST_MONTH ? 36000 : month * 30;
  const ma = RUN_BY_ID[a],
    mb = RUN_BY_ID[b];
  const yearAt = (clientX: number, el: Element) => {
    const r = el.getBoundingClientRect();
    return Math.max(0, Math.min(100, Math.round((((clientX - r.left) / r.width) * W - padX) / ((W - padX - 8) / 100))));
  };
  const hy = hover;
  const evMark = (e: Ev, top: boolean, i: number) => {
    const xx = x(e.t / 360);
    const y = top ? 7 : H - 7;
    const op = e.t <= nowT ? 0.95 : 0.16;
    if (e.kind === 'text') return <line key={i} x1={xx} x2={xx} y1={y - 4} y2={y + 4} stroke={EV_COLOR.text} strokeWidth={1.2} opacity={op} />;
    if (e.kind === 'disc') return <path key={i} d={`M${xx},${y - 3.4}L${xx + 2.1},${y}L${xx},${y + 3.4}L${xx - 2.1},${y}Z`} fill={EV_COLOR.disc} opacity={op} />;
    return <circle key={i} cx={xx} cy={y} r={2.2} fill={EV_COLOR.inst} opacity={op} />;
  };
  return (
    <figure className="river" ref={box} style={{ ['--ca' as string]: ma.color, ['--cb' as string]: mb.color }}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width={W}
        height={H}
        role="img"
        aria-label={`Population of world A (${ma.title}) above the line and world B (${mb.title}) below it, years 0 to 100, with each world's texts, discoveries and institutions along its edge and the shared droughts, winters and epidemics on the centre line. End: ${fmt(A.end.total)} and ${fmt(B.end.total)} people.`}
        onPointerDown={(e) => {
          drag.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          clock.pause();
          clock.setYear(yearAt(e.clientX, e.currentTarget));
        }}
        onPointerMove={(e) => {
          const y = yearAt(e.clientX, e.currentTarget);
          setHover(y);
          if (drag.current) clock.setYear(y);
        }}
        onPointerUp={() => (drag.current = false)}
        onPointerLeave={() => setHover(null)}
      >
        <defs>
          <pattern id="gap-hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="5" stroke="rgba(212,188,132,0.55)" strokeWidth="1.4" />
          </pattern>
          <linearGradient id="ra" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={ma.color} stopOpacity="0.55" />
            <stop offset="1" stopColor={ma.color} stopOpacity="0.12" />
          </linearGradient>
          <linearGradient id="rb" x1="0" x2="0" y1="1" y2="0">
            <stop offset="0" stopColor={mb.color} stopOpacity="0.55" />
            <stop offset="1" stopColor={mb.color} stopOpacity="0.12" />
          </linearGradient>
        </defs>
        <path d={area(pa, 1)} fill="url(#ra)" />
        <path d={area(pb, -1)} fill="url(#rb)" />
        <path d={gap} fill="url(#gap-hatch)" opacity={0.9} />
        <path d={line(pb, 1)} fill="none" stroke={mb.color} strokeWidth={1} strokeDasharray="3 3" opacity={0.85} />
        <path d={line(pa, -1)} fill="none" stroke={ma.color} strokeWidth={1} strokeDasharray="3 3" opacity={0.6} />
        <path d={line(pa, 1)} fill="none" stroke={ma.color} strokeWidth={2} />
        <path d={line(pb, -1)} fill="none" stroke={mb.color} strokeWidth={2} />
        <line x1={x(0)} x2={x(100)} y1={mid} y2={mid} className="river-axis" />
        {shared.map((s, i) => (
          <line key={i} x1={x(s.t / 360)} x2={x(s.t / 360)} y1={mid - 3} y2={mid + 3} stroke={s.k === 'epidemic' ? '#d9607f' : 'rgba(241,235,221,0.5)'} strokeWidth={s.k === 'epidemic' ? 2 : 1} opacity={s.t <= nowT ? 1 : 0.3} />
        ))}
        {evA.map((e, i) => evMark(e, true, i))}
        {evB.map((e, i) => evMark(e, false, i + 10000))}
        <line x1={x(60)} x2={x(60)} y1={padY - 6} y2={H - padY + 6} className="river-marker" />
        <text x={x(60) + 4} y={padY - 2} className="river-note">
          passes open
        </text>
        {diverge !== null && diverge > 1 && diverge !== 60 && (
          <>
            <line x1={x(diverge - 1)} x2={x(diverge - 1)} y1={padY - 6} y2={H - padY + 6} className="river-marker div" />
            <text x={x(diverge - 1) + 4} y={H - padY + 4} className="river-note">
              first difference · year {diverge}
            </text>
          </>
        )}
        <text x={2} y={mid - f(max) + 4} className="river-tick">
          {fmt(max)}
        </text>
        <text x={2} y={mid + 4} className="river-tick">
          0
        </text>
        <text x={2} y={mid + f(max) + 4} className="river-tick">
          {fmt(max)}
        </text>
        {[0, 25, 50, 75, 100].map((t) => (
          <text key={t} x={x(t)} y={mid + 14} className="river-tick" textAnchor={t === 100 ? 'end' : 'middle'} opacity={0.7}>
            {t}
          </text>
        ))}
        {hy !== null && <line x1={x(hy)} x2={x(hy)} y1={0} y2={H} className="river-hover" />}
        <line x1={x(now)} x2={x(now)} y1={0} y2={H} className="river-head" />
        <circle cx={x(now)} cy={mid - f(pa[Math.min(100, Math.round(now))] ?? 0)} r={3.5} fill={ma.color} stroke="var(--bg)" strokeWidth={1.5} />
        <circle cx={x(now)} cy={mid + f(pb[Math.min(100, Math.round(now))] ?? 0)} r={3.5} fill={mb.color} stroke="var(--bg)" strokeWidth={1.5} />
      </svg>
      <figcaption className="river-cap micro">
        <span className="rc-a">
          <i aria-hidden="true" /> A · {ma.code} above
        </span>
        <span className="rc-b">
          <i aria-hidden="true" /> B · {mb.code} below
        </span>
        <span>
          <i className="rc-gap" aria-hidden="true" /> the gap between them
        </span>
        <span>
          <i className="sk sk-tick" style={{ ['--c' as string]: EV_COLOR.text }} aria-hidden="true" /> text
        </span>
        <span>
          <i className="sk sk-diamond" style={{ ['--c' as string]: EV_COLOR.disc }} aria-hidden="true" /> new to that world
        </span>
        <span>
          <i className="sk sk-dot" style={{ ['--c' as string]: EV_COLOR.inst }} aria-hidden="true" /> institution
        </span>
        <span className="faint">centre line: the same droughts, harsh winters and (red) epidemics struck every world on the same days</span>
        {sqrt && <span className="faint">square-root scale: the worlds differ more than threefold</span>}
        {hy !== null && (
          <span className="river-read mono">
            {hy === 0 ? 'day 0' : `end of year ${hy}`} · A {fmt(pa[hy])} · B {fmt(pb[hy])}
          </span>
        )}
      </figcaption>
    </figure>
  );
}

// ------------------------------------------------------------------------------------------ the theatre
export function Theatre({
  tpl,
  a,
  b,
  A,
  B,
  clock,
  version,
  diverge,
  pickerA,
  pickerB,
  swap,
  clockBar,
}: {
  tpl: Template | undefined;
  a: RunId;
  b: RunId;
  A: RunData | undefined;
  B: RunData | undefined;
  clock: Clock;
  version: number;
  diverge: number | null;
  pickerA: ReactNode;
  pickerB: ReactNode;
  swap: ReactNode;
  clockBar: ReactNode;
}) {
  const ma = RUN_BY_ID[a],
    mb = RUN_BY_ID[b];
  const panel = (id: RunId, run: RunData | undefined, side: 'A' | 'B', picker: ReactNode) => {
    const m = RUN_BY_ID[id];
    return (
      <div className={`stage-panel side-${side.toLowerCase()}${m.exploratory ? ' exploratory' : ''}`} style={{ ['--c' as string]: m.color }}>
        <div className="sp-head">
          {picker}
          <p className="sp-title">
            <span className="sp-name">{m.title}</span>
            <span className="sp-sub micro">{m.subtitle}</span>
          </p>
        </div>
        <div className="sp-body">
          {run ? <StateReadout clock={clock} runId={id} run={run} version={version} /> : <dl className="state-readout" />}
          <div className="sp-ring">
            {tpl ? <WorldRing tpl={tpl} runId={id} run={run} clock={clock} version={version} side={side} /> : <div className="world-ring" />}
            {run && <CentreCount clock={clock} runId={id} run={run} side={side} version={version} />}
          </div>
        </div>
      </div>
    );
  };
  return (
    <div className="theatre" style={{ ['--ca' as string]: ma.color, ['--cb' as string]: mb.color }}>
      <div className="stage">
        {panel(a, A, 'A', pickerA)}
        <div className="stage-seam">{swap}</div>
        {panel(b, B, 'B', pickerB)}
      </div>
      <div className="stage-clock">{clockBar}</div>
      {A && B && <River A={A} B={B} a={a} b={b} clock={clock} diverge={diverge} />}
    </div>
  );
}

/** Keep frames for both worlds loading around the clock. */
export function useTheatreFrames(clock: Clock, ensure: (m: number) => void) {
  useEffect(() => {
    ensure(clock.month);
    return clock.subscribe(() => ensure(clock.month));
  }, [clock, ensure]);
}
