// The lifespan loom: every person of a run as one thread from birth to death across the century, woven into
// lanes per region (people whose lives do not overlap share a lane). Canvas-drawn, so thousands of lives stay
// smooth; zoom with the wheel, a pinch or the buttons, drag to pan, click a thread to open that life.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { REGION_COLOR, REGIONS, type Region } from '../../lib/runs';
import { DAYS_PER_YEAR, fmt, yearOf } from '../../lib/format';
import type { PeopleArchive, Person } from './model';
import { lifeSpanShort } from './model';

interface Band {
  region: Region;
  lanes: Person[][];
  top: number;
  height: number;
  laneH: number;
}

// the century itself, plus a short lead-in: founders' earlier years run off the left edge, faint
const yearMin = -8;
const PAD_L = 64;
const PAD_R = 18;
const PAD_T = 28;
const PAD_B = 26;

function packLanes(people: Person[], endT: number): Person[][] {
  const sorted = [...people].sort((a, b) => a.birthT - b.birthT || a.i - b.i);
  const lanes: Person[][] = [];
  const lastEnd: number[] = [];
  for (const p of sorted) {
    const end = p.deathT ?? endT;
    let placed = false;
    for (let l = 0; l < lanes.length; l++) {
      if (lastEnd[l]! + 60 <= p.birthT) {
        lanes[l]!.push(p);
        lastEnd[l] = end;
        placed = true;
        break;
      }
    }
    if (!placed) {
      lanes.push([p]);
      lastEnd.push(end);
    }
  }
  return lanes;
}

export default function Loom({
  archive,
  people,
  onOpen,
  height = 560,
  highlight,
}: {
  archive: PeopleArchive;
  people: Person[];
  onOpen: (id: string) => void;
  height?: number;
  highlight?: Set<string> | null;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(900);
  const [view, setView] = useState({ k: 1, tx: 0, ty: 0 });
  const [hover, setHover] = useState<{ p: Person; x: number; y: number } | null>(null);
  const drag = useRef<{ x: number; y: number; tx: number; ty: number; moved: boolean } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; k: number; cx: number; cy: number; tx: number; ty: number } | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => e && setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const yearMax = archive.endT / DAYS_PER_YEAR;

  const bands = useMemo<Band[]>(() => {
    const byRegion = new Map<Region, Person[]>();
    for (const r of REGIONS) byRegion.set(r, []);
    for (const p of people) byRegion.get(p.region)?.push(p);
    const packed = REGIONS.map((r) => ({ region: r, lanes: packLanes(byRegion.get(r) ?? [], archive.endT) })).filter((b) => b.lanes.length > 0);
    const total = packed.reduce((s, b) => s + b.lanes.length, 0) || 1;
    const avail = height - PAD_T - PAD_B - (packed.length - 1) * 8;
    const minH = 26;
    // proportional to lane count, with a floor so a small society is still readable
    const raw = packed.map((b) => Math.max(minH, (avail * b.lanes.length) / total));
    const scale = avail / raw.reduce((s, v) => s + v, 0);
    let top = PAD_T;
    return packed.map((b, i) => {
      const h = raw[i]! * scale;
      const band = { ...b, top, height: h, laneH: h / b.lanes.length };
      top += h + 8;
      return band;
    });
  }, [people, archive.endT, height]);

  const plotW = Math.max(200, width - PAD_L - PAD_R);
  const X = useCallback((tDays: number) => PAD_L + ((tDays / DAYS_PER_YEAR - yearMin) / (yearMax - yearMin)) * plotW, [plotW, yearMax]);

  // draw
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(width * dpr);
    cv.height = Math.round(height * dpr);
    cv.style.width = `${width}px`;
    cv.style.height = `${height}px`;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const raf = requestAnimationFrame(() => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const { k, tx, ty } = view;
      const sx = (x: number) => (x - PAD_L) * k + PAD_L + tx;
      const sy = (y: number) => (y - PAD_T) * k + PAD_T + ty;

      // year grid
      const span = (yearMax - yearMin) / k;
      const step = span > 120 ? 25 : span > 50 ? 10 : span > 20 ? 5 : 1;
      ctx.font = '10px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      for (let y = Math.ceil(yearMin / step) * step; y <= 100; y += step) {
        const x = sx(X(y * DAYS_PER_YEAR));
        if (x < PAD_L - 1 || x > width - PAD_R + 1) continue;
        ctx.strokeStyle = y === 0 ? 'rgba(212,188,132,0.55)' : 'rgba(241,235,221,0.07)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, PAD_T - 6);
        ctx.lineTo(x, height - PAD_B + 4);
        ctx.stroke();
        ctx.fillStyle = y === 0 ? '#d4bc84' : '#858d82';
        if (y >= 0) ctx.fillText(y === 0 ? 'founding' : `Y${y}`, x, height - 8);
      }

      ctx.save();
      ctx.beginPath();
      ctx.rect(PAD_L, PAD_T - 4, width - PAD_L - PAD_R, height - PAD_T - PAD_B + 8);
      ctx.clip();
      for (const b of bands) {
        const lw = Math.max(0.7, Math.min(5, b.laneH * k * 0.62));
        const color = REGION_COLOR[b.region];
        const pre = new Path2D();
        const main = new Path2D();
        const ends = new Path2D();
        let dimmed: Path2D | null = highlight ? new Path2D() : null;
        for (let l = 0; l < b.lanes.length; l++) {
          const y = sy(b.top + (l + 0.5) * b.laneH);
          if (y < PAD_T - 8 || y > height - PAD_B + 8) continue;
          for (const p of b.lanes[l]!) {
            const x0 = sx(X(p.birthT));
            const x1 = sx(X(p.deathT ?? archive.endT));
            if (x1 < PAD_L || x0 > width) continue;
            const target = highlight && !highlight.has(p.id) ? dimmed! : main;
            if (p.birthT < 0) {
              const xf = sx(X(0));
              pre.moveTo(x0, y);
              pre.lineTo(Math.min(xf, x1), y);
              if (x1 > xf) {
                target.moveTo(xf, y);
                target.lineTo(x1, y);
              }
            } else {
              target.moveTo(x0, y);
              target.lineTo(Math.max(x1, x0 + 0.8), y);
            }
            if (p.deathT === null && lw > 1.2) {
              ends.moveTo(x1 + lw, y);
              ends.arc(x1, y, lw, 0, Math.PI * 2);
            }
          }
        }
        ctx.lineCap = 'butt';
        ctx.lineWidth = lw;
        ctx.strokeStyle = color;
        ctx.globalAlpha = 0.28;
        ctx.stroke(pre);
        if (dimmed) {
          ctx.globalAlpha = 0.13;
          ctx.stroke(dimmed);
          dimmed = null;
        }
        ctx.globalAlpha = 0.92;
        ctx.stroke(main);
        ctx.fillStyle = '#f0d9a6';
        ctx.globalAlpha = 0.9;
        ctx.fill(ends);
        ctx.globalAlpha = 1;
      }
      // hovered life and its links to its parents
      if (hover) {
        const p = hover.p;
        const locate = (q: Person) => {
          for (const b of bands) {
            const l = b.lanes.findIndex((lane) => lane.includes(q));
            if (l >= 0) return sy(b.top + (l + 0.5) * b.laneH);
          }
          return null;
        };
        const y = locate(p);
        if (y !== null) {
          const x0 = sx(X(p.birthT));
          ctx.strokeStyle = '#fbf7ec';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(x0, y);
          ctx.lineTo(sx(X(p.deathT ?? archive.endT)), y);
          ctx.stroke();
          for (const par of [p.pa, p.pb]) {
            const q = par ? archive.byId.get(par) : undefined;
            if (!q) continue;
            const py = locate(q);
            if (py === null) continue;
            ctx.strokeStyle = 'rgba(251,247,236,0.65)';
            ctx.lineWidth = 1;
            ctx.setLineDash([3, 3]);
            ctx.beginPath();
            ctx.moveTo(x0, py);
            ctx.lineTo(x0, y);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = '#fbf7ec';
            ctx.beginPath();
            ctx.arc(x0, py, 2.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      ctx.restore();

      // region labels
      ctx.textAlign = 'left';
      ctx.font = '500 11px "IBM Plex Mono", monospace';
      for (const b of bands) {
        const y0 = sy(b.top);
        const y1 = sy(b.top + b.height);
        const yc = Math.max(PAD_T + 6, Math.min(height - PAD_B - 6, (Math.max(y0, PAD_T) + Math.min(y1, height - PAD_B)) / 2));
        if (y1 < PAD_T || y0 > height - PAD_B) continue;
        ctx.fillStyle = REGION_COLOR[b.region];
        ctx.fillRect(10, yc - 4, 8, 8);
        ctx.fillStyle = '#f1ebdd';
        ctx.fillText(b.region, 24, yc + 4);
        ctx.fillStyle = '#858d82';
        ctx.font = '10px "IBM Plex Mono", monospace';
        ctx.fillText(fmt(b.lanes.reduce((s, l) => s + l.length, 0)), 24, yc + 17);
        ctx.font = '500 11px "IBM Plex Mono", monospace';
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [bands, view, width, height, X, archive, hover, highlight, yearMax]);

  const clampView = useCallback(
    (v: { k: number; tx: number; ty: number }) => {
      const k = Math.max(1, Math.min(60, v.k));
      const contentW = plotW * k;
      const contentH = (height - PAD_T - PAD_B) * k;
      const tx = Math.min(0, Math.max(plotW - contentW, v.tx));
      const ty = Math.min(0, Math.max(height - PAD_T - PAD_B - contentH, v.ty));
      return { k, tx, ty };
    },
    [plotW, height],
  );

  const zoomAt = useCallback(
    (factor: number, cx: number, cy: number) => {
      setView((v) => {
        const k = Math.max(1, Math.min(60, v.k * factor));
        const f = k / v.k;
        // keep the point under the cursor fixed
        const tx = cx - PAD_L - (cx - PAD_L - v.tx) * f;
        const ty = cy - PAD_T - (cy - PAD_T - v.ty) * f;
        return clampView({ k, tx, ty });
      });
    },
    [clampView],
  );

  // wheel zoom (non-passive so the page does not scroll while zooming the loom)
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const on = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey && Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      const r = cv.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * 0.0022), e.clientX - r.left, e.clientY - r.top);
    };
    cv.addEventListener('wheel', on, { passive: false });
    return () => cv.removeEventListener('wheel', on);
  }, [zoomAt]);

  const hit = (mx: number, my: number): Person | null => {
    const { k, tx, ty } = view;
    const wx = (mx - PAD_L - tx) / k + PAD_L;
    const wy = (my - PAD_T - ty) / k + PAD_T;
    const t = ((wx - PAD_L) / plotW) * (yearMax - yearMin) * DAYS_PER_YEAR + yearMin * DAYS_PER_YEAR;
    const tol = Math.max(30, (6 / (plotW * k)) * (yearMax - yearMin) * DAYS_PER_YEAR);
    for (const b of bands) {
      if (wy < b.top - 2 || wy > b.top + b.height + 2) continue;
      // with thin lanes, search the neighbouring lanes too
      const centre = Math.floor((wy - b.top) / b.laneH);
      const reach = Math.max(0, Math.ceil(3 / (b.laneH * k)));
      let best: Person | null = null;
      let bestD = Infinity;
      for (let l = Math.max(0, centre - reach); l <= Math.min(b.lanes.length - 1, centre + reach); l++) {
        const ly = b.top + (l + 0.5) * b.laneH;
        const d = Math.abs(ly - wy) * k;
        if (d >= bestD) continue;
        for (const p of b.lanes[l]!) {
          if (p.birthT - tol <= t && (p.deathT ?? archive.endT) + tol >= t) {
            best = p;
            bestD = d;
            break;
          }
        }
      }
      return best;
    }
    return null;
  };

  const localXY = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const total = people.length;
  const peak = bands.reduce((s, b) => s + b.lanes.length, 0);

  return (
    <div className="loom" ref={wrapRef}>
      <div className="loom-tools">
        <span className="micro faint">
          {fmt(total)} lives · {fmt(peak)} lanes · zoom {view.k.toFixed(1)}×
        </span>
        <span className="spacer" />
        <button type="button" className="btn small" onClick={() => zoomAt(1.6, PAD_L + plotW / 2, height / 2)} aria-label="Zoom in">
          +
        </button>
        <button type="button" className="btn small" onClick={() => zoomAt(1 / 1.6, PAD_L + plotW / 2, height / 2)} aria-label="Zoom out">
          −
        </button>
        <button type="button" className="btn small" onClick={() => setView({ k: 1, tx: 0, ty: 0 })} disabled={view.k === 1 && view.tx === 0 && view.ty === 0}>
          Reset
        </button>
      </div>
      <div className="loom-stage">
        <canvas
          ref={canvasRef}
          role="img"
          tabIndex={0}
          aria-label={`Lifespans of ${fmt(total)} people, one thread per life from birth to death, grouped by region. The list below gives the same people as text.`}
          onKeyDown={(e) => {
            const pan = 60;
            if (e.key === '+' || e.key === '=') zoomAt(1.4, PAD_L + plotW / 2, height / 2);
            else if (e.key === '-') zoomAt(1 / 1.4, PAD_L + plotW / 2, height / 2);
            else if (e.key === 'ArrowLeft') setView((v) => clampView({ ...v, tx: v.tx + pan }));
            else if (e.key === 'ArrowRight') setView((v) => clampView({ ...v, tx: v.tx - pan }));
            else if (e.key === 'ArrowUp') setView((v) => clampView({ ...v, ty: v.ty + pan }));
            else if (e.key === 'ArrowDown') setView((v) => clampView({ ...v, ty: v.ty - pan }));
            else if (e.key === '0') setView({ k: 1, tx: 0, ty: 0 });
            else return;
            e.preventDefault();
          }}
          onPointerDown={(e) => {
            const p = localXY(e);
            pointers.current.set(e.pointerId, p);
            (e.target as HTMLCanvasElement).setPointerCapture(e.pointerId);
            if (pointers.current.size === 2) {
              const [a, b] = [...pointers.current.values()];
              pinch.current = { d: Math.hypot(a!.x - b!.x, a!.y - b!.y), k: view.k, cx: (a!.x + b!.x) / 2, cy: (a!.y + b!.y) / 2, tx: view.tx, ty: view.ty };
              drag.current = null;
            } else drag.current = { x: p.x, y: p.y, tx: view.tx, ty: view.ty, moved: false };
          }}
          onPointerMove={(e) => {
            const p = localXY(e);
            if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, p);
            if (pinch.current && pointers.current.size === 2) {
              const [a, b] = [...pointers.current.values()];
              const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
              const pc = pinch.current;
              const k = Math.max(1, Math.min(60, (pc.k * d) / pc.d));
              const f = k / pc.k;
              setView(clampView({ k, tx: pc.cx - PAD_L - (pc.cx - PAD_L - pc.tx) * f, ty: pc.cy - PAD_T - (pc.cy - PAD_T - pc.ty) * f }));
              return;
            }
            const dr = drag.current;
            if (dr && pointers.current.has(e.pointerId)) {
              const dx = p.x - dr.x,
                dy = p.y - dr.y;
              if (Math.abs(dx) + Math.abs(dy) > 4) dr.moved = true;
              if (dr.moved) {
                setView(clampView({ k: view.k, tx: dr.tx + dx, ty: dr.ty + dy }));
                setHover(null);
                return;
              }
            }
            const h = hit(p.x, p.y);
            setHover(h ? { p: h, x: p.x, y: p.y } : null);
          }}
          onPointerUp={(e) => {
            pointers.current.delete(e.pointerId);
            if (pointers.current.size < 2) pinch.current = null;
            const dr = drag.current;
            drag.current = null;
            if (dr && !dr.moved) {
              const p = localXY(e);
              const h = hit(p.x, p.y);
              if (h) onOpen(h.id);
            }
          }}
          onPointerCancel={(e) => {
            pointers.current.delete(e.pointerId);
            pinch.current = null;
            drag.current = null;
          }}
          onPointerLeave={() => setHover(null)}
          style={{ cursor: hover ? 'pointer' : drag.current?.moved ? 'grabbing' : 'grab' }}
        />
        {hover && (
          <div className="loom-tip" style={{ left: Math.min(hover.x + 14, width - 230), top: Math.max(6, hover.y - 72) }}>
            <b>{hover.p.name}</b> <code>{hover.p.id}</code>
            <span>
              {lifeSpanShort(hover.p)} · {hover.p.deathT === null ? `aged ${hover.p.age}` : `died at ${hover.p.age}${hover.p.cause ? `, ${hover.p.cause}` : ''}`}
            </span>
            <span>
              {hover.p.children} {hover.p.children === 1 ? 'child' : 'children'} · generation {hover.p.gen}
              {hover.p.birthT >= 0 ? ` · born Y${yearOf(hover.p.birthT)}` : ''}
            </span>
            <em>Click to open this life</em>
          </div>
        )}
      </div>
      <p className="micro faint loom-key">
        Each thread is one life, from birth to death (or to day 36,000 for the living, ending in a light dot). Faint thread
        before “founding”: a founder’s life before the archive began. Hover a thread to see the person and links to their
        parents.
      </p>
    </div>
  );
}
