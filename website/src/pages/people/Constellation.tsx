// The constellation of lives: every person of one world as one point. The six sectors are the six regions, in the
// order they sit around the ring world; distance from the centre is the day a person was born (founders, who arrived
// already grown, sit inside the day-0 ring); inside a sector, each founding line has its own band, so families read as
// rays. Hovering a point draws its recorded ancestry and children. Positions inside a band are a layout, not data.

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Delaunay } from 'd3-delaunay';
import { usePrefersReducedMotion } from '../../components/Bits';
import { REGION_COLOR, REGIONS, type Region } from '../../lib/runs';
import { yearOf } from '../../lib/format';
import type { PeopleArchive, Person } from './model';

const T_END = 36000;
const R_ZERO = 0.13;
const GAP = 0.07; // radians left empty between sectors
const ALIVE = '#f0d9a6';

/** Normalised radius (0..1) of a birth day. */
export const radiusNorm = (t: number) => R_ZERO + (1 - R_ZERO) * Math.pow(Math.min(1, Math.max(0, t) / T_END), 0.82);

function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100000) / 100000;
}

interface Star {
  p: Person;
  a: number; // angle, 0 = up, clockwise
  r: number; // 0..1
  size: number;
}

function layout(a: PeopleArchive): { stars: Star[]; byId: Map<string, Star>; sectors: { region: Region; a0: number; a1: number }[] } {
  const span = (Math.PI * 2) / REGIONS.length;
  const lineOf = new Map<string, string>();
  const ordered = [...a.people].sort((x, y) => x.birthT - y.birthT || x.i - y.i);
  for (const p of ordered) {
    if (p.founder) {
      lineOf.set(p.id, p.id);
      continue;
    }
    const par = [p.pa, p.pb].find((id) => id && a.byId.get(id)?.region === p.region);
    lineOf.set(p.id, (par && lineOf.get(par)) || `none-${p.region}`);
  }
  const stars: Star[] = [];
  const sectors: { region: Region; a0: number; a1: number }[] = [];
  REGIONS.forEach((region, k) => {
    const a0 = k * span + GAP / 2 - span / 2;
    const a1 = a0 + span - GAP;
    sectors.push({ region, a0, a1 });
    const members = ordered.filter((p) => p.region === region);
    const lines = new Map<string, Person[]>();
    for (const p of members) {
      const l = lineOf.get(p.id)!;
      if (!lines.has(l)) lines.set(l, []);
      lines.get(l)!.push(p);
    }
    // founders in archive order, each band as wide as its line is large (with a floor so childless founders show)
    const keys = [...lines.keys()].sort((x, y) => (a.byId.get(x)?.i ?? 1e9) - (a.byId.get(y)?.i ?? 1e9));
    const total = keys.reduce((s, key) => s + lines.get(key)!.length + 3, 0);
    let at = a0;
    for (const key of keys) {
      const list = lines.get(key)!;
      const w = ((a1 - a0) * (list.length + 3)) / total;
      for (const p of list) {
        const h = hash01(p.id);
        const r = p.birthT < 0 ? R_ZERO * (0.55 + 0.4 * hash01(`${p.id}~`)) : radiusNorm(p.birthT);
        const ang = p.founder ? at + w / 2 : at + w * (0.08 + 0.84 * h);
        stars.push({ p, a: ang, r, size: 0.9 + 1.7 * Math.sqrt(Math.min(90, p.age) / 90) });
      }
      at += w;
    }
  });
  return { stars, byId: new Map(stars.map((s) => [s.p.id, s])), sectors };
}

export default function Constellation({
  archive,
  highlight,
  onOpen,
  label,
  curriculum,
}: {
  archive: PeopleArchive;
  highlight: Set<string> | null;
  onOpen: (id: string) => void;
  label: string;
  curriculum: (r: Region) => string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const base = useRef<HTMLCanvasElement>(null);
  const over = useRef<HTMLCanvasElement>(null);
  const reduced = usePrefersReducedMotion();
  const [size, setSize] = useState(0);
  const [sweep, setSweep] = useState(reduced ? 1 : 0);
  const [hot, setHot] = useState<string | null>(null);
  const [kbd, setKbd] = useState<number>(-1);

  const L = useMemo(() => layout(archive), [archive]);
  const order = useMemo(() => {
    const list = highlight ? L.stars.filter((s) => highlight.has(s.p.id)) : L.stars;
    return [...list].sort((x, y) => x.p.birthT - y.p.birthT || x.p.i - y.p.i);
  }, [L, highlight]);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize(el.clientWidth));
    ro.observe(el);
    setSize(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  // the century grows outwards once per world
  useEffect(() => {
    if (reduced) {
      setSweep(1);
      return;
    }
    setSweep(0);
    let raf = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / 2600);
      setSweep(1 - Math.pow(1 - k, 2.2));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [archive, reduced]);

  const geom = useMemo(() => {
    const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    const c = size / 2;
    const R = size / 2 - Math.max(26, size * 0.065);
    const xy = (s: { a: number; r: number }) => [c + Math.sin(s.a) * s.r * R, c - Math.cos(s.a) * s.r * R] as const;
    return { dpr, c, R, xy };
  }, [size]);

  const delaunay = useMemo(() => {
    if (!size) return null;
    const pts = L.stars.map((s) => [...geom.xy(s)] as [number, number]);
    return Delaunay.from(pts);
  }, [L, geom, size]);

  // base layer: guides and every star
  useEffect(() => {
    const cv = base.current;
    if (!cv || !size) return;
    const { dpr, c, R, xy } = geom;
    cv.width = Math.round(size * dpr);
    cv.height = Math.round(size * dpr);
    const g = cv.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, size, size);
    // year rings
    g.lineWidth = 1;
    for (const y of [0, 25, 50, 75, 100]) {
      g.beginPath();
      g.setLineDash(y === 0 ? [] : [1.5, 5]);
      g.strokeStyle = y === 0 ? 'rgba(241,235,221,0.16)' : 'rgba(241,235,221,0.12)';
      g.arc(c, c, radiusNorm(y * 360) * R, 0, Math.PI * 2);
      g.stroke();
    }
    g.setLineDash([]);
    // the sweep: the present of the animation
    if (sweep < 1) {
      g.beginPath();
      g.strokeStyle = 'rgba(212,188,132,0.6)';
      g.arc(c, c, Math.max(0.01, sweep) * R, 0, Math.PI * 2);
      g.stroke();
    }
    // sector edges
    g.strokeStyle = 'rgba(241,235,221,0.06)';
    for (const s of L.sectors) {
      for (const ang of [s.a0, s.a1]) {
        g.beginPath();
        g.moveTo(c + Math.sin(ang) * R_ZERO * R, c - Math.cos(ang) * R_ZERO * R);
        g.lineTo(c + Math.sin(ang) * R * 1.02, c - Math.cos(ang) * R * 1.02);
        g.stroke();
      }
    }
    const k = Math.max(0.75, Math.min(1.6, size / 640));
    for (const pass of [0, 1]) {
      for (const s of L.stars) {
        if (s.r > sweep + 1e-6) continue;
        const dim = highlight ? !highlight.has(s.p.id) : false;
        const alive = s.p.alive;
        if ((pass === 0) !== (dim || !alive)) continue; // dead and dimmed first, the living on top
        const [x, y] = xy(s);
        g.beginPath();
        g.arc(x, y, s.size * k * (alive ? 1.15 : 1), 0, Math.PI * 2);
        if (dim) g.fillStyle = 'rgba(241,235,221,0.07)';
        else g.fillStyle = alive ? ALIVE : `${REGION_COLOR[s.p.region]}9a`;
        g.fill();
        if (s.p.founder && !dim) {
          g.lineWidth = 1;
          g.strokeStyle = 'rgba(241,235,221,0.55)';
          g.beginPath();
          g.arc(x, y, s.size * k + 2.2, 0, Math.PI * 2);
          g.stroke();
        }
      }
    }
  }, [L, geom, size, sweep, highlight]);

  const focusId = kbd >= 0 ? (order[kbd]?.p.id ?? null) : hot;

  // overlay: the hovered or selected person's recorded ancestry and children
  useEffect(() => {
    const cv = over.current;
    if (!cv || !size) return;
    const { dpr, xy } = geom;
    cv.width = Math.round(size * dpr);
    cv.height = Math.round(size * dpr);
    const g = cv.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, size, size);
    if (!focusId) return;
    const me = L.byId.get(focusId);
    if (!me) return;
    const seen = new Set<string>([focusId]);
    const up = [focusId];
    g.lineWidth = 1.2;
    g.strokeStyle = 'rgba(251,247,236,0.7)';
    while (up.length) {
      const id = up.pop()!;
      const s = L.byId.get(id)!;
      for (const par of [s.p.pa, s.p.pb]) {
        const ps = par ? L.byId.get(par) : undefined;
        if (!ps) continue;
        const [x0, y0] = xy(s);
        const [x1, y1] = xy(ps);
        g.beginPath();
        g.moveTo(x0, y0);
        g.lineTo(x1, y1);
        g.stroke();
        if (!seen.has(ps.p.id)) {
          seen.add(ps.p.id);
          up.push(ps.p.id);
        }
      }
    }
    g.strokeStyle = 'rgba(240,217,166,0.85)';
    for (const kid of archive.kids.get(focusId) ?? []) {
      const ks = L.byId.get(kid);
      if (!ks) continue;
      const [x0, y0] = xy(me);
      const [x1, y1] = xy(ks);
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1, y1);
      g.stroke();
    }
    for (const id of seen) {
      const s = L.byId.get(id)!;
      const [x, y] = xy(s);
      g.beginPath();
      g.fillStyle = id === focusId ? '#fbf7ec' : 'rgba(251,247,236,0.8)';
      g.arc(x, y, id === focusId ? 4.5 : 2.6, 0, Math.PI * 2);
      g.fill();
    }
    const [fx, fy] = xy(me);
    g.beginPath();
    g.strokeStyle = '#d4bc84';
    g.lineWidth = 1.5;
    g.arc(fx, fy, 9, 0, Math.PI * 2);
    g.stroke();
  }, [focusId, L, geom, size, archive]);

  const pick = useCallback(
    (e: PointerEvent<HTMLCanvasElement>) => {
      if (!delaunay) return null;
      const r = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      const i = delaunay.find(x, y);
      const s = L.stars[i];
      if (!s) return null;
      const [sx, sy] = geom.xy(s);
      return Math.hypot(sx - x, sy - y) < Math.max(10, size / 60) ? s.p.id : null;
    },
    [delaunay, L, geom, size],
  );

  const onKey = (e: KeyboardEvent<HTMLCanvasElement>) => {
    if (!order.length) return;
    const k = kbd < 0 ? -1 : kbd;
    const move = (n: number) => {
      e.preventDefault();
      setHot(null);
      setKbd(Math.max(0, Math.min(order.length - 1, n)));
    };
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') move(k + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') move(k - 1);
    else if (e.key === 'PageDown') move(k + 25);
    else if (e.key === 'PageUp') move(k - 25);
    else if (e.key === 'Home') move(0);
    else if (e.key === 'End') move(order.length - 1);
    else if (e.key === 'Enter' && kbd >= 0 && order[kbd]) {
      e.preventDefault();
      onOpen(order[kbd]!.p.id);
    } else if (e.key === 'Escape') setKbd(-1);
  };

  const tipStar = focusId ? L.byId.get(focusId) : undefined;
  const tipXY = tipStar ? geom.xy(tipStar) : null;
  const nameOf = (id: string | null) => (id ? (archive.byId.get(id)?.name ?? id) : null);

  return (
    <div className="cst" ref={wrap}>
      <canvas ref={base} className="cst-base" style={{ width: size, height: size }} aria-hidden="true" />
      <canvas
        ref={over}
        className="cst-over"
        style={{ width: size, height: size }}
        tabIndex={0}
        role="img"
        aria-label={`${label}. Arrow keys step through the ${order.length} people shown in order of birth; Enter opens a life.`}
        onPointerMove={(e) => {
          const id = pick(e);
          setKbd(-1);
          setHot(id);
          e.currentTarget.style.cursor = id ? 'pointer' : 'default';
        }}
        onPointerLeave={() => setHot(null)}
        onClick={(e) => {
          const id = pick(e as unknown as PointerEvent<HTMLCanvasElement>);
          if (id) onOpen(id);
        }}
        onKeyDown={onKey}
        onBlur={() => setKbd(-1)}
      />
      {size > 0 &&
        L.sectors.map((s) => {
          const mid = (s.a0 + s.a1) / 2;
          const rr = geom.R + Math.max(10, size * 0.022);
          const x = geom.c + Math.sin(mid) * rr;
          const y = geom.c - Math.cos(mid) * rr;
          const side = x > geom.c + size * 0.05 ? ' right' : x < geom.c - size * 0.05 ? ' left' : '';
          return (
            <span key={s.region} className={`cst-region${side}`} style={{ left: x, top: y, ['--c' as string]: REGION_COLOR[s.region] }} aria-hidden="true">
              <b>{s.region}</b>
              {size >= 560 ? ` ${curriculum(s.region)}` : ''}
            </span>
          );
        })}
      {size > 0 &&
        [25, 50, 75, 100].map((y) => (
          <span key={y} className="cst-year" style={{ left: geom.c, top: geom.c - radiusNorm(y * 360) * geom.R }} aria-hidden="true">
            {y === 100 ? 'year 100' : y}
          </span>
        ))}
      {tipStar && tipXY && (
        <div className={`cst-tip${tipXY[0] > size * 0.6 ? ' left' : ''}`} style={{ left: tipXY[0], top: tipXY[1] }} role="status" aria-live="polite">
          <b>{tipStar.p.name}</b> <code>{tipStar.p.id}</code>
          <span>
            {tipStar.p.region} · {curriculum(tipStar.p.region)} region
          </span>
          <span>
            {tipStar.p.founder ? 'Founder' : `Born year ${yearOf(tipStar.p.birthT)}`} · {tipStar.p.alive ? 'alive at the end' : `died year ${yearOf(tipStar.p.deathT!)}, aged ${tipStar.p.age}`}
          </span>
          {!tipStar.p.founder && <span>Parents: {[tipStar.p.pa, tipStar.p.pb].map(nameOf).filter(Boolean).join(' & ') || 'not recorded'}</span>}
          <span>
            {tipStar.p.children} {tipStar.p.children === 1 ? 'child' : 'children'} · {kbd >= 0 ? 'Enter opens this life' : 'click to open'}
          </span>
        </div>
      )}
    </div>
  );
}
