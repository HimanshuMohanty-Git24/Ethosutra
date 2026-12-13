import { Delaunay } from 'd3-delaunay';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePrefersReducedMotion } from '../../components/Bits';
import type { Reply } from '../../lib/data';
import { fmt } from '../../lib/format';
import { REGION_INDEX, RUN_BY_ID, type RunId } from '../../lib/runs';
import { CATEGORY_LABEL, SILENT_RUNS, TIER_COLOR, VOICE_RUNS, decisionTotals, perYear, type Tier, type VoicesBundle } from './data';

interface Mark {
  x: number;
  y: number;
  run: RunId;
  reply: Reply;
}

const DURATION = 7000;
const BANDS = VOICE_RUNS.length;
const BRANCH_YEAR = 60;

/** Every recorded reply as one mark on a hundred-year line, one band per world, one lane per region. */
export function Observatory({ bundle, onPick }: { bundle: VoicesBundle; onPick: (run: RunId, reply: Reply) => void }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reduced = usePrefersReducedMotion();
  const [width, setWidth] = useState(0);
  const [progress, setProgress] = useState(reduced ? 1 : 0);
  const [hover, setHover] = useState<Mark | null>(null);
  const [started, setStarted] = useState(false);
  const marksRef = useRef<Mark[]>([]);
  const delaunayRef = useRef<Delaunay<number[]> | null>(null);

  const narrow = width > 0 && width < 680;
  const labelW = narrow ? 0 : Math.min(210, Math.max(150, width * 0.15));
  const stripH = narrow ? 18 : 26;
  const laneH = narrow ? 7 : Math.max(8, Math.min(14, width / 120));
  const bandH = laneH * 6;
  const bandGap = narrow ? 34 : 22;
  const silentH = narrow ? 30 : 34;
  const top = 8;
  const axisH = 26;
  const height = top + BANDS * (stripH + bandH + bandGap) + SILENT_RUNS.length * (silentH + bandGap) + axisH;

  const x0 = labelW + (narrow ? 4 : 18);
  const x1 = width - (narrow ? 4 : 10);
  const xs = useCallback((years: number) => x0 + ((x1 - x0) * years) / 100, [x0, x1]);

  // layout of the marks
  useEffect(() => {
    if (!width) return;
    const marks: Mark[] = [];
    VOICE_RUNS.forEach((run, b) => {
      const by = top + b * (stripH + bandH + bandGap) + stripH;
      for (const r of bundle.worlds[run].replies) {
        const lane = REGION_INDEX[r.region];
        marks.push({ x: xs(r.t / 360 + 0.5 / 360), y: by + lane * laneH + laneH / 2, run, reply: r });
      }
    });
    marksRef.current = marks;
    delaunayRef.current = Delaunay.from(marks.map((m) => [m.x, m.y]));
  }, [bundle, width, xs, stripH, bandH, bandGap, laneH]);

  // size
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // start the sweep when first seen
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || started) return;
    if (typeof IntersectionObserver === 'undefined') {
      setStarted(true);
      return;
    }
    const io = new IntersectionObserver(([e]) => e?.isIntersecting && setStarted(true), { threshold: 0.2 });
    io.observe(el);
    return () => io.disconnect();
  }, [started]);

  const [runKey, setRunKey] = useState(0);
  useEffect(() => {
    if (reduced) {
      setProgress(1);
      return;
    }
    if (!started) return;
    let raf = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / DURATION);
      // ease in-out so the first and last decades are not rushed
      setProgress(p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [started, reduced, runKey]);

  const year = progress * 100;

  // draw
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv || !width) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(width * dpr);
    cv.height = Math.round(height * dpr);
    cv.style.height = `${height}px`;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const mono = '"IBM Plex Mono", ui-monospace, monospace';
    const serif = '"Fraunces Variable", Georgia, serif';

    // decade grid
    ctx.strokeStyle = 'rgba(241,235,221,0.06)';
    ctx.lineWidth = 1;
    for (let d = 0; d <= 100; d += 10) {
      const x = Math.round(xs(d)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, height - axisH + 4);
      ctx.stroke();
    }

    VOICE_RUNS.forEach((run, b) => {
      const meta = RUN_BY_ID[run];
      const sy = top + b * (stripH + bandH + bandGap);
      const by = sy + stripH;
      const replies = bundle.worlds[run].replies;
      // per-year strip (linear; year 1 is clipped and labelled)
      const counts = perYear(replies);
      const capV = Math.max(1, ...counts.slice(1));
      const bw = Math.max(1, (x1 - x0) / 100 - (narrow ? 0.6 : 1.4));
      counts.forEach((c, i) => {
        if (!c) return;
        const yrEnd = i + 1;
        const visible = yrEnd - 1 <= year;
        const h = Math.min(stripH - 6, ((stripH - 6) * c) / capV);
        ctx.fillStyle = visible ? 'rgba(212,188,132,0.38)' : 'rgba(212,188,132,0.06)';
        ctx.fillRect(xs(i) + 0.5, by - 3 - h, bw, h);
        if (c > capV && visible) {
          ctx.font = `500 ${narrow ? 9 : 10}px ${mono}`;
          const tw = ctx.measureText(`${c}`).width;
          ctx.fillStyle = '#101411';
          ctx.fillRect(xs(i) + bw + 2, by - stripH + 1, tw + 6, 12);
          ctx.fillStyle = 'rgba(241,235,221,0.85)';
          ctx.fillText(`${c}`, xs(i) + bw + 5, by - stripH + 10);
        }
      });
      // lanes
      ctx.fillStyle = 'rgba(241,235,221,0.025)';
      ctx.fillRect(x0, by, x1 - x0, bandH);
      for (let l = 1; l < 6; l++) {
        ctx.fillStyle = 'rgba(241,235,221,0.04)';
        ctx.fillRect(x0, by + l * laneH, x1 - x0, 1);
      }
      // branch marker
      if (meta.exploratory) {
        const bx = Math.round(xs(BRANCH_YEAR - 1)) + 0.5;
        ctx.strokeStyle = 'rgba(208,111,74,0.85)';
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(bx, by - stripH + 2);
        ctx.lineTo(bx, by + bandH + 4);
        ctx.stroke();
        ctx.setLineDash([]);
        const label = narrow ? 'branch · yr 60' : 'branches from the experiment · year 60';
        ctx.font = `500 ${narrow ? 9 : 10}px ${mono}`;
        const lw = ctx.measureText(label).width;
        const ly = by + bandH + 13;
        ctx.fillStyle = '#101411';
        ctx.fillRect(bx - lw - 10, ly - 10, lw + 8, 14);
        ctx.fillStyle = 'rgba(208,111,74,0.95)';
        ctx.textAlign = 'right';
        ctx.fillText(label, bx - 5, ly);
        ctx.textAlign = 'left';
      }
      // labels
      if (narrow) {
        ctx.fillStyle = 'rgba(241,235,221,0.92)';
        ctx.font = `600 11px ${mono}`;
        ctx.fillText(`${meta.code} · ${meta.short.toUpperCase()}`, x0, sy + 9);
      } else {
        ctx.fillStyle = meta.color;
        ctx.fillRect(0, by + 2, 2, bandH - 4);
        ctx.fillStyle = 'rgba(241,235,221,0.95)';
        ctx.font = `400 ${Math.round(laneH * 1.25)}px ${serif}`;
        ctx.fillText(meta.title, 12, by + laneH * 1.6);
        ctx.fillStyle = 'rgba(180,186,174,0.9)';
        ctx.font = `500 10px ${mono}`;
        const shown = replies.filter((r) => r.t / 360 <= year).length;
        ctx.fillText(`${fmt(shown)} / ${fmt(replies.length)} replies`, 12, by + laneH * 3.2);
        ctx.fillStyle = 'rgba(133,141,130,0.9)';
        ctx.fillText(meta.code === 'BR' ? 'own replies from year 60' : 'model and local rules', 12, by + laneH * 4.5);
      }
    });

    // marks
    for (const m of marksRef.current) {
      const yr = m.reply.t / 360;
      if (yr > year) continue;
      const tier = (m.reply.tier as Tier) in TIER_COLOR ? (m.reply.tier as Tier) : 'luna';
      const inherited = m.reply.branch_only === false;
      const fresh = Math.max(0, 1 - (year - yr) / 4); // a brief glow as the playhead passes
      ctx.globalAlpha = inherited ? 0.28 : 0.9;
      ctx.fillStyle = TIER_COLOR[tier];
      const w = tier === 'luna' ? 1.6 : 2.4;
      ctx.fillRect(m.x - w / 2, m.y - laneH * 0.36, w, laneH * 0.72);
      if ((tier === 'sol' || tier === 'astra') && !inherited) {
        ctx.globalAlpha = 0.9;
        ctx.beginPath();
        ctx.arc(m.x, m.y, tier === 'astra' ? 4.2 : 3.2, 0, Math.PI * 2);
        ctx.strokeStyle = TIER_COLOR[tier];
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      if (fresh > 0 && !reduced && progress < 1) {
        ctx.globalAlpha = 0.35 * fresh;
        ctx.beginPath();
        ctx.arc(m.x, m.y, 5 + 6 * (1 - fresh), 0, Math.PI * 2);
        ctx.fillStyle = TIER_COLOR[tier];
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    // silent worlds
    SILENT_RUNS.forEach((run, i) => {
      const meta = RUN_BY_ID[run];
      const sy = top + BANDS * (stripH + bandH + bandGap) + i * (silentH + bandGap);
      ctx.strokeStyle = 'rgba(241,235,221,0.16)';
      ctx.setLineDash([2, 5]);
      ctx.beginPath();
      ctx.moveTo(x0, sy + silentH / 2 + 0.5);
      ctx.lineTo(x1, sy + silentH / 2 + 0.5);
      ctx.stroke();
      ctx.setLineDash([]);
      const local = decisionTotals(bundle.worlds[run].data).local;
      const msg = `no model was ever asked · ${fmt(local)} decisions by local rules`;
      ctx.font = `500 ${narrow ? 9 : 10}px ${mono}`;
      const tw = ctx.measureText(msg).width;
      const cx = (x0 + x1) / 2;
      ctx.fillStyle = '#101411';
      ctx.fillRect(cx - tw / 2 - 10, sy + silentH / 2 - 8, tw + 20, 16);
      ctx.fillStyle = 'rgba(133,141,130,0.95)';
      ctx.fillText(msg, cx - tw / 2, sy + silentH / 2 + 3.5);
      if (narrow) {
        ctx.fillStyle = 'rgba(241,235,221,0.75)';
        ctx.font = `600 11px ${mono}`;
        ctx.fillText(`${meta.code} · ${meta.short.toUpperCase()}`, x0, sy + 2);
      } else {
        ctx.fillStyle = 'rgba(241,235,221,0.6)';
        ctx.font = `400 ${Math.round(laneH * 1.25)}px ${serif}`;
        ctx.fillText(meta.title, 12, sy + silentH / 2 + 2);
        ctx.fillStyle = 'rgba(133,141,130,0.9)';
        ctx.font = `500 10px ${mono}`;
        ctx.fillText('local rules only', 12, sy + silentH / 2 + 16);
      }
    });

    // axis
    ctx.fillStyle = 'rgba(133,141,130,0.95)';
    ctx.font = `500 10px ${mono}`;
    ctx.textAlign = 'center';
    for (let d = 0; d <= 100; d += narrow ? 20 : 10) ctx.fillText(d === 0 ? 'day 1' : `${d}`, xs(d), height - 8);
    ctx.textAlign = 'left';

    // playhead
    if (progress < 1) {
      const px = Math.round(xs(year)) + 0.5;
      ctx.strokeStyle = 'rgba(212,188,132,0.9)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px, top);
      ctx.lineTo(px, height - axisH + 4);
      ctx.stroke();
    }

    // hover ring
    if (hover) {
      ctx.beginPath();
      ctx.arc(hover.x, hover.y, 7, 0, Math.PI * 2);
      ctx.strokeStyle = '#fbf7ec';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }, [bundle, width, height, year, progress, hover, narrow, reduced, xs, x0, x1, stripH, bandH, bandGap, laneH, silentH]);

  const pick = (e: React.MouseEvent<HTMLCanvasElement>): Mark | null => {
    const d = delaunayRef.current;
    if (!d) return null;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const i = d.find(px, py);
    const m = marksRef.current[i];
    if (!m || m.reply.t / 360 > year) return null;
    return Math.hypot(m.x - px, m.y - py) < 12 ? m : null;
  };

  const totals = useMemo(
    () =>
      VOICE_RUNS.map((run) => {
        const shown = bundle.worlds[run].replies.filter((r) => r.t / 360 <= year && r.branch_only !== false).length;
        return { run, shown };
      }),
    [bundle, year],
  );
  const shownTotal = totals.reduce((a, b) => a + b.shown, 0);

  return (
    <div className="obs" ref={wrapRef}>
      <div className="obs-head">
        <p className="obs-clock" aria-live="off">
          <span className="mono micro faint">Simulated year</span>
          <span className="numeral">{progress >= 1 ? '100' : Math.max(1, Math.ceil(year)).toString()}</span>
        </p>
        <p className="obs-count">
          <span className="mono micro faint">Replies written so far</span>
          <span className="numeral">{fmt(shownTotal)}</span>
        </p>
        <ul className="obs-legend" aria-label="Mark colour: the router's service level">
          {(['luna', 'terra', 'sol', 'astra'] as Tier[]).map((t) => (
            <li key={t}>
              <span className={`obs-key ${t}`} style={{ ['--c' as string]: TIER_COLOR[t] }} aria-hidden="true" />
              {t}
            </li>
          ))}
          <li className="faint">dim marks: inherited from the experiment</li>
        </ul>
        {!reduced && (
          <button
            type="button"
            className="btn small ghost obs-replay"
            onClick={() => {
              setStarted(true);
              setRunKey((k) => k + 1);
            }}
          >
            ↻ Replay the century
          </button>
        )}
      </div>
      <canvas
        ref={canvasRef}
        className="obs-canvas"
        role="img"
        aria-label={`Every recorded model reply of Season One as a mark on a hundred-year line: ${VOICE_RUNS.map((r) => `${RUN_BY_ID[r].title} ${bundle.worlds[r].replies.length}`).join(', ')}. The local twin and the local neutral world have none. Details are in the table below and in the reading room.`}
        onPointerMove={(e) => setHover(pick(e))}
        onPointerLeave={() => setHover(null)}
        onClick={(e) => {
          const m = pick(e);
          if (m) onPick(m.run, m.reply);
        }}
        style={{ cursor: hover ? 'pointer' : 'default' }}
      />
      {hover && (
        <div
          className="obs-tip"
          style={{ left: Math.min(Math.max(8, hover.x - 150), width - 308), top: hover.y + 16 }}
          role="status"
        >
          <p className="mono micro">
            {RUN_BY_ID[hover.run].code} · year {hover.reply.year} · {hover.reply.region} · {CATEGORY_LABEL[hover.reply.category] ?? hover.reply.category} ·{' '}
            {hover.reply.tier}
          </p>
          <p className="obs-tip-name">{hover.reply.name ?? hover.reply.person}</p>
          <p className="obs-tip-text">“{trim(hover.reply.reflection ?? '', 170)}”</p>
          <p className="micro faint">Click to read it in full · model-written</p>
        </div>
      )}
    </div>
  );
}

export function trim(s: string, n: number) {
  return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s;
}
