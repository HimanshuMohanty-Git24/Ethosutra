// The two-dimensional fallback of the ring world (no WebGL needed): the same tiles, colours, settlements and
// people, drawn on a canvas from above. Also used when a visitor prefers a flat map.

import { useEffect, useRef } from 'react';
import { DTHETA, LL, LW, N_TILES, R_IN, R_OUT, REGION_TILES, S, THETA0, regionAngle, tileCenter, tileSector } from '../lib/world';
import type { PresenceMark, RouteMark, SettlementMark } from './WorldScene';

/** Inverse of the display mapping: which tile is at planar point (x, y)? */
export function tileAt(x: number, y: number): number | null {
  const r = Math.hypot(x, y);
  if (r > R_OUT || r < R_IN) return null;
  let a = Math.atan2(y, x) - THETA0;
  a = ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const u = Math.floor(a / DTHETA);
  const k = Math.floor(u / (S + LL));
  const col = u % (S + LL);
  const row = Math.floor(R_OUT - r);
  if (col < S) return k * REGION_TILES + row * S + col;
  const j = col - S;
  const i = row - 14;
  if (i < 0 || i >= LW) return null;
  return 6 * REGION_TILES + k * LL * LW + j * LW + i;
}

export default function RingMap2D({
  colors,
  settlements = [],
  presence = [],
  routes = [],
  highlightTile,
  onHoverTile,
  onClickTile,
  regionLabels,
  ariaLabel,
  className = '',
}: {
  colors: Float32Array;
  settlements?: SettlementMark[];
  presence?: PresenceMark[];
  routes?: RouteMark[];
  highlightTile?: number | null;
  onHoverTile?: (t: number | null) => void;
  onClickTile?: (t: number) => void;
  regionLabels?: { k: number; text: string; color: string }[];
  ariaLabel: string;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const cv = ref.current,
      el = wrap.current;
    if (!cv || !el) return;
    const draw = () => {
      const size = Math.min(el.clientWidth, el.clientHeight || el.clientWidth);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = size * dpr;
      cv.height = size * dpr;
      cv.style.width = `${size}px`;
      cv.style.height = `${size}px`;
      const ctx = cv.getContext('2d');
      if (!ctx) return;
      const sc = (size * dpr) / 2 / (R_OUT + 13);
      ctx.setTransform(sc, 0, 0, sc, (size * dpr) / 2, (size * dpr) / 2);
      ctx.clearRect(-R_OUT * 2, -R_OUT * 2, R_OUT * 4, R_OUT * 4);
      // inner sea (artistic)
      const g = ctx.createRadialGradient(0, 0, 2, 0, 0, R_OUT + 2);
      g.addColorStop(0, '#1d3a49');
      g.addColorStop(1, '#0f1f27');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, R_OUT + 1.5, 0, Math.PI * 2);
      ctx.fill();
      for (let i = 0; i < N_TILES; i++) {
        const { a0, a1, r0, r1 } = tileSector(i);
        ctx.beginPath();
        ctx.arc(0, 0, r1, a0, a1 + 0.0015);
        ctx.arc(0, 0, r0, a1 + 0.0015, a0, true);
        ctx.closePath();
        const r = Math.round(colors[i * 3]! * 255),
          gg = Math.round(colors[i * 3 + 1]! * 255),
          b = Math.round(colors[i * 3 + 2]! * 255);
        ctx.fillStyle = `rgb(${r},${gg},${b})`;
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(180,154,98,0.45)';
      ctx.lineWidth = 0.18;
      ctx.beginPath();
      ctx.arc(0, 0, R_OUT + 1.5, 0, Math.PI * 2);
      ctx.stroke();
      for (const p of presence) {
        const { a0, a1, r0, r1 } = tileSector(p.tile);
        const fa = 0.25 + ((p.slot * 37) % 50) / 100,
          fr = 0.25 + ((p.slot * 61) % 50) / 100;
        const a = a0 + (a1 - a0) * fa,
          rr = r0 + (r1 - r0) * fr;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * rr, Math.sin(a) * rr, 0.16 + Math.sqrt(p.count) * 0.09, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const s of settlements) {
        const [x, y] = tileCenter(s.tile);
        const rad = 0.45 + Math.sqrt(s.pop) * 0.16;
        ctx.fillStyle = 'rgba(255,220,150,0.18)';
        ctx.beginPath();
        ctx.arc(x, y, rad * 2.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = s.color;
        ctx.strokeStyle = '#0a0d0b';
        ctx.lineWidth = 0.18;
        ctx.beginPath();
        ctx.arc(x, y, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      for (const rt of routes) {
        const [x0, y0] = tileCenter(rt.from);
        const [x1, y1] = tileCenter(rt.to);
        ctx.strokeStyle = rt.color;
        ctx.lineWidth = 0.3;
        ctx.setLineDash([0.8, 0.5]);
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo((x0 + x1) * 0.35, (y0 + y1) * 0.35, x1, y1);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (highlightTile !== null && highlightTile !== undefined) {
        const { a0, a1, r0, r1 } = tileSector(highlightTile);
        ctx.strokeStyle = '#fbf7ec';
        ctx.lineWidth = 0.25;
        ctx.beginPath();
        ctx.arc(0, 0, r1, a0, a1);
        ctx.arc(0, 0, r0, a1, a0, true);
        ctx.closePath();
        ctx.stroke();
      }
      if (regionLabels) {
        ctx.font = `600 2.3px 'IBM Plex Mono', monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const l of regionLabels) {
          const a = regionAngle(l.k);
          const rr = R_OUT + 6;
          ctx.fillStyle = l.color;
          ctx.fillText(l.text, Math.cos(a) * rr, Math.sin(a) * rr);
        }
      }
    };
    draw();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(draw) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [colors, settlements, presence, routes, highlightTile, regionLabels]);

  const pick = (e: React.PointerEvent<HTMLCanvasElement> | React.MouseEvent<HTMLCanvasElement>) => {
    const cv = ref.current;
    if (!cv) return null;
    const rect = cv.getBoundingClientRect();
    const sc = rect.width / 2 / (R_OUT + 13);
    const x = (e.clientX - rect.left - rect.width / 2) / sc;
    const y = (e.clientY - rect.top - rect.height / 2) / sc;
    return tileAt(x, y);
  };

  return (
    <div ref={wrap} className={`ring2d ${className}`} role="img" aria-label={ariaLabel}>
      <canvas
        ref={ref}
        onPointerMove={onHoverTile ? (e) => onHoverTile(pick(e)) : undefined}
        onPointerLeave={onHoverTile ? () => onHoverTile(null) : undefined}
        onClick={
          onClickTile
            ? (e) => {
                const t = pick(e);
                if (t !== null) onClickTile(t);
              }
            : undefined
        }
      />
    </div>
  );
}
