// Exhibit pieces shared by the Six Peoples, people and universes pages: a region map that lives on the page clock,
// the clock's controls, a population trajectory with a playhead and an event strip that reveals history as time
// passes. Every mark is a recorded settlement, person, count or event; the relief and glow are rendering.

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ACTIVITY_CODES,
  ACTIVITY_GROUP,
  ACTIVITY_GROUP_COLOR,
  S,
  regionOfTile,
} from "../../lib/world";
import type { RunData } from "../../lib/data";
import type { Region, RunId } from "../../lib/runs";
import { fmt } from "../../lib/format";
import { usePrefersReducedMotion } from "../../components/Bits";
import {
  LAST_MONTH,
  axisAtMonth,
  seasonAtMonth,
  useClock,
  useClockEffect,
  type Clock,
} from "./clock";
import { frameAt } from "./frames";
import { loadGrain, localXY, regionRelief, type Template } from "./land";
import "./exhibit.css";

export function useGrain(name = "aerial_grass_rock") {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    let alive = true;
    void loadGrain(name).then((im) => alive && setImg(im));
    return () => {
      alive = false;
    };
  }, [name]);
  return img;
}

/** Size a canvas to its box (device pixels, capped at 2×) and report the size in device pixels. */
export function useCanvasBox(ref: React.RefObject<HTMLCanvasElement | null>) {
  const [px, setPx] = useState(0);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const fit = () => {
      const w = cv.clientWidth;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      // quantised so the relief cache is reused while a window is resized
      const n = Math.max(64, Math.round((w * dpr) / 32) * 32);
      if (cv.width !== n) {
        cv.width = n;
        cv.height = n;
      }
      setPx(n);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(cv);
    return () => ro.disconnect();
  }, [ref]);
  return px;
}

/** Width of an element in CSS pixels, kept current. */
export function useWidth<T extends HTMLElement>(
  fallback = 600,
): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => setW(Math.max(120, Math.round(el.clientWidth)));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

const hash = (a: number, b: number) => {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

export interface MapOptions {
  people?: boolean;
  ruins?: boolean;
  site?: boolean;
}

/** Draw settlements (glow sized by recorded people) and people at work onto a region map. */
export function drawRegionLife(
  ctx: CanvasRenderingContext2D,
  n: number,
  region: Region,
  frame: ReturnType<typeof frameAt>,
  run: RunData | undefined,
  color: string,
  month: number,
  opt: MapOptions,
) {
  const u = n / S;
  const k = Number(region.slice(1)) - 1;
  const t = month * 30;
  if (opt.ruins && run) {
    // recorded settlements already abandoned by this month: hollow rings
    ctx.save();
    ctx.strokeStyle = "rgba(241,235,221,0.42)";
    ctx.lineWidth = Math.max(1, u * 0.08);
    ctx.setLineDash([u * 0.18, u * 0.14]);
    for (const s of run.settlements) {
      if (s.region !== region || !s.abandoned || s.abandoned.t > t) continue;
      const [x, y] = localXY(s.tile);
      ctx.beginPath();
      ctx.arc((x + 0.5) * u, (y + 0.5) * u, u * 0.42, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }
  if (!frame) return;
  if (opt.people) {
    const p = frame.presence;
    for (let i = 0; i + 2 < p.length; i += 3) {
      const tile = p[i]!;
      if (regionOfTile(tile) !== region) continue;
      const act = ACTIVITY_CODES[p[i + 1]!] ?? "idle";
      const count = p[i + 2]!;
      const [x, y] = localXY(tile);
      ctx.fillStyle = ACTIVITY_GROUP_COLOR[ACTIVITY_GROUP[act]] ?? "#fff4dc";
      ctx.globalAlpha = 0.85;
      const dot = Math.max(1, u * 0.11);
      for (let q = 0; q < Math.min(count, 40); q++) {
        const jx = hash(tile * 7 + q, k) * 0.8 + 0.1,
          jy = hash(tile * 13 + q, k + 3) * 0.8 + 0.1;
        ctx.fillRect((x + jx) * u - dot / 2, (y + jy) * u - dot / 2, dot, dot);
      }
    }
    ctx.globalAlpha = 1;
  }
  for (const [, tile, people] of frame.settlements) {
    if (regionOfTile(tile) !== region || people <= 0) continue;
    const [x, y] = localXY(tile);
    const cx = (x + 0.5) * u,
      cy = (y + 0.5) * u;
    const r = u * (0.55 + 0.42 * Math.sqrt(people));
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, "rgba(255,236,190,0.95)");
    g.addColorStop(0.18, hexA(color, 0.75));
    g.addColorStop(1, hexA(color, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff6df";
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(1.2, u * 0.16), 0, Math.PI * 2);
    ctx.fill();
  }
}

export function hexA(hex: string, a: number): string {
  const h = hex.replace("#", "");
  return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${a})`;
}

/** One region of one world on the page clock: the shared relief plus that world's recorded life. */
export function RegionMap({
  tpl,
  run,
  runId,
  region,
  color,
  clock,
  version,
  label,
  options = { people: true, ruins: true, site: true },
  className = "",
}: {
  tpl: Template;
  run: RunData | undefined;
  runId: RunId;
  region: Region;
  color: string;
  clock: Clock;
  /** frames version from useFrames, so the map redraws when a decade arrives */
  version: number;
  label: string;
  options?: MapOptions;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const n = useCanvasBox(ref);
  const grain = useGrain();
  const draw = (month: number) => {
    const cv = ref.current;
    if (!cv || !n) return;
    const ctx = cv.getContext("2d")!;
    ctx.clearRect(0, 0, n, n);
    ctx.drawImage(regionRelief(tpl, n, grain), 0, 0);
    if (options.site) {
      const u = n / S;
      const [sx, sy] = tpl.site;
      ctx.save();
      ctx.strokeStyle = "rgba(212,188,132,0.9)";
      ctx.lineWidth = Math.max(1, u * 0.07);
      const cx = (sx + 0.5) * u,
        cy = (sy + 0.5) * u,
        a = u * 0.75;
      ctx.beginPath();
      ctx.moveTo(cx - a, cy);
      ctx.lineTo(cx - a * 0.45, cy);
      ctx.moveTo(cx + a * 0.45, cy);
      ctx.lineTo(cx + a, cy);
      ctx.moveTo(cx, cy - a);
      ctx.lineTo(cx, cy - a * 0.45);
      ctx.moveTo(cx, cy + a * 0.45);
      ctx.lineTo(cx, cy + a);
      ctx.stroke();
      ctx.restore();
    }
    drawRegionLife(
      ctx,
      n,
      region,
      frameAt(runId, month),
      run,
      color,
      month,
      options,
    );
  };
  useClockEffect(clock, draw, [n, grain, version, runId, region, run, tpl]);
  return (
    <canvas
      ref={ref}
      className={`region-map ${className}`}
      role="img"
      aria-label={label}
    />
  );
}

// ------------------------------------------------------------------------------------------ clock controls
const SPEEDS = [1, 3, 10];

export function ClockBar({
  clock,
  label = "Year",
  className = "",
  slider = true,
  children,
}: {
  clock: Clock;
  label?: string;
  className?: string;
  /** a page has one slider; secondary bars keep play, step and speed */
  slider?: boolean;
  children?: ReactNode;
}) {
  const month = useClock(clock, (s) => s.month);
  const playing = useClock(clock, (s) => s.playing);
  const speed = useClock(clock, (s) => s.speed);
  const v = month >= LAST_MONTH ? 100 : Math.floor(month / 12);
  const day = month >= LAST_MONTH ? 36000 : month * 30;
  return (
    <div className={`clock-bar ${className}`}>
      <button
        type="button"
        className="clock-play"
        onClick={() => clock.toggle()}
        aria-label={playing ? "Pause the century" : "Play the century"}
      >
        <span aria-hidden="true">{playing ? "❚❚" : "▶"}</span>
      </button>
      <button
        type="button"
        className="clock-step"
        onClick={() => {
          clock.pause();
          clock.setYear(Math.max(0, v - 1));
        }}
        aria-label="Previous year"
      >
        <span aria-hidden="true">‹</span>
      </button>
      {slider && (
        <label className="clock-range">
          <span className="sr-only">{label}</span>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={v}
            onChange={(e) => {
              clock.pause();
              clock.setYear(Number(e.target.value));
            }}
            aria-valuetext={
              v === 0 ? "Day 0, the founding" : `End of year ${v}`
            }
            style={{
              ["--p" as string]: `${(axisAtMonth(month) / 100) * 100}%`,
            }}
          />
        </label>
      )}
      <button
        type="button"
        className="clock-step"
        onClick={() => {
          clock.pause();
          clock.setYear(Math.min(100, v + 1));
        }}
        aria-label="Next year"
      >
        <span aria-hidden="true">›</span>
      </button>
      <p className="clock-now" aria-live="off">
        <span className="clock-year">
          <span className="numeral">{v}</span>
          <span className="clock-unit mono micro">
            {v === 1 ? "year" : "years"}
          </span>
        </span>
        <span className="clock-sub mono micro">
          {month === 0
            ? "day 0 · the founding"
            : month >= LAST_MONTH
              ? "day 36,000 · the end"
              : `${seasonAtMonth(month)} of year ${Math.floor(month / 12) + 1} · day ${fmt(day)}`}
        </span>
      </p>
      <div className="clock-speed" role="group" aria-label="Playback speed">
        {SPEEDS.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={speed === s}
            onClick={() => clock.setSpeed(s)}
            title={`${s} simulated year${s > 1 ? "s" : ""} per second`}
          >
            {s}×
          </button>
        ))}
      </div>
      {children}
    </div>
  );
}

/** Start the clock once when its element first comes into view, unless motion is reduced. */
export function useAutoplay(
  clock: Clock,
  ref: React.RefObject<HTMLElement | null>,
  enabled = true,
) {
  const reduced = usePrefersReducedMotion();
  const done = useRef(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled || reduced || done.current || clock.touched) return;
    const io = new IntersectionObserver(
      (es) => {
        if (!es.some((e) => e.isIntersecting)) return;
        done.current = true;
        io.disconnect();
        // a visitor who has already moved the clock (even before the data arrived) keeps their year
        if (clock.touched) return;
        clock.setYear(0);
        clock.play();
      },
      { threshold: 0.35 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [clock, ref, enabled, reduced]);
  // stop playing if the visitor turns motion off
  useEffect(() => {
    if (reduced) clock.pause();
  }, [reduced, clock]);
}

// ------------------------------------------------------------------------------------------ trajectory
export interface TrajSeries {
  id: string;
  label: string;
  color: string;
  values: (number | null)[];
  dash?: string;
  width?: number;
}

/** A population trajectory over years 0..100 with the clock's playhead; hover reads values, click seeks. */
export function Trajectory({
  series,
  band,
  clock,
  height = 120,
  yMax,
  label,
  markers = [],
  sqrt = false,
  className = "",
  hint = true,
  format = (v: number) => fmt(v),
}: {
  series: TrajSeries[];
  band?: [number, number][];
  clock: Clock;
  height?: number;
  yMax?: number;
  label: string;
  markers?: { x: number; label: string }[];
  sqrt?: boolean;
  className?: string;
  hint?: boolean;
  format?: (v: number) => string;
}) {
  const month = useClock(clock, (s) => s.month);
  const [hover, setHover] = useState<number | null>(null);
  const [box, W] = useWidth<HTMLElement>();
  const H = height;
  const pad = { l: 4, r: 4, t: 8, b: 16 };
  const max =
    yMax ??
    Math.max(
      1,
      ...series.flatMap((s) => s.values.filter((v): v is number => v !== null)),
      ...(band ?? []).map((b) => b[1]),
    );
  const sx = (x: number) => pad.l + (x / 100) * (W - pad.l - pad.r);
  const tf = (v: number) =>
    sqrt ? Math.sqrt(Math.max(0, v)) / Math.sqrt(max) : v / max;
  const sy = (v: number) => H - pad.b - tf(v) * (H - pad.t - pad.b);
  const path = (vals: (number | null)[]) => {
    let d = "";
    let on = false;
    vals.forEach((v, i) => {
      if (v === null || v === undefined) {
        on = false;
        return;
      }
      d += `${on ? "L" : "M"}${sx(i).toFixed(1)},${sy(v).toFixed(1)}`;
      on = true;
    });
    return d;
  };
  const bandPath = band
    ? `M${band.map((b, i) => `${sx(i).toFixed(1)},${sy(b[1]).toFixed(1)}`).join("L")}L${band
        .map((b, i) => [i, b] as const)
        .reverse()
        .map(([i, b]) => `${sx(i).toFixed(1)},${sy(b[0]).toFixed(1)}`)
        .join("L")}Z`
    : null;
  const ph = axisAtMonth(month);
  const hx = hover ?? null;
  const yearAt = (
    e: React.PointerEvent<SVGSVGElement> | React.MouseEvent<SVGSVGElement>,
  ) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    return Math.max(
      0,
      Math.min(100, Math.round(((x - pad.l) / (W - pad.l - pad.r)) * 100)),
    );
  };
  return (
    <figure className={`traj ${className}`} ref={box}>
      <div className="traj-read micro mono" aria-hidden="true">
        {hx !== null ? (
          <>
            <span className="faint">
              {hx === 0 ? "day 0" : `end of year ${hx}`}
            </span>
            {series.map((s) => (
              <span key={s.id} style={{ color: s.color }}>
                {s.label}{" "}
                {s.values[hx] === null || s.values[hx] === undefined
                  ? "—"
                  : format(s.values[hx]!)}
              </span>
            ))}
          </>
        ) : hint ? (
          <span className="faint">hover to read · click to travel there</span>
        ) : null}
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width={W}
        height={H}
        role="img"
        aria-label={label}
        onPointerMove={(e) => setHover(yearAt(e))}
        onPointerLeave={() => setHover(null)}
        onClick={(e) => {
          clock.pause();
          clock.setYear(yearAt(e));
        }}
      >
        {[0.5, 1].map((f) => (
          <line
            key={f}
            x1={pad.l}
            x2={W - pad.r}
            y1={sy(f * max)}
            y2={sy(f * max)}
            className="traj-grid"
          />
        ))}
        <line
          x1={pad.l}
          x2={W - pad.r}
          y1={sy(0)}
          y2={sy(0)}
          className="traj-axis"
        />
        {bandPath && <path d={bandPath} className="traj-band" />}
        {markers.map((m) => (
          <g key={m.label}>
            <line
              x1={sx(m.x)}
              x2={sx(m.x)}
              y1={pad.t}
              y2={H - pad.b}
              className="traj-marker"
            />
          </g>
        ))}
        {series.map((s) => (
          <path
            key={s.id}
            d={path(s.values)}
            fill="none"
            stroke={s.color}
            strokeWidth={s.width ?? 2}
            strokeDasharray={s.dash}
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
          />
        ))}
        {hx !== null && (
          <line
            x1={sx(hx)}
            x2={sx(hx)}
            y1={pad.t}
            y2={H - pad.b}
            className="traj-hover"
          />
        )}
        <line
          x1={sx(ph)}
          x2={sx(ph)}
          y1={2}
          y2={H - pad.b}
          className="traj-head"
        />
        {[0, 25, 50, 75, 100].map((x) => (
          <text
            key={x}
            x={sx(x)}
            y={H - 3}
            className="traj-tick"
            textAnchor={x === 0 ? "start" : x === 100 ? "end" : "middle"}
          >
            {x}
          </text>
        ))}
      </svg>
      <figcaption className="sr-only">{label}</figcaption>
    </figure>
  );
}

// ------------------------------------------------------------------------------------------ event strip
export interface StripEvent {
  t: number;
  kind: string;
  title: string;
}
export interface StripKind {
  key: string;
  label: string;
  color: string;
  shape: "tick" | "dot" | "diamond";
}

/** Recorded events on a 0..100 year line; events after the clock's month are drawn dim. */
export function EventStrip({
  events,
  kinds,
  clock,
  label,
  rows = true,
  className = "",
}: {
  events: StripEvent[];
  kinds: StripKind[];
  clock: Clock;
  label: string;
  rows?: boolean;
  className?: string;
}) {
  const month = useClock(clock, (s) => s.month);
  const now = month >= LAST_MONTH ? 36000 : month * 30;
  const [box, W] = useWidth<HTMLElement>();
  const rowH = 12;
  const nRows = rows ? kinds.length : 1;
  const H = nRows * rowH + 4;
  const sx = (t: number) => 3 + (Math.min(36000, t) / 36000) * (W - 6);
  const counts = useMemo(
    () =>
      Object.fromEntries(
        kinds.map((k) => [
          k.key,
          events.filter((e) => e.kind === k.key).length,
        ]),
      ),
    [events, kinds],
  );
  const seen = Object.fromEntries(
    kinds.map((k) => [
      k.key,
      events.filter((e) => e.kind === k.key && e.t <= now).length,
    ]),
  );
  return (
    <figure className={`strip ${className}`} ref={box}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width={W}
        height={H}
        role="img"
        aria-label={label}
      >
        {kinds.map((k, ri) => {
          const y = (rows ? ri : 0) * rowH + rowH / 2 + 2;
          return (
            <g key={k.key}>
              {rows && (
                <line x1={0} x2={W} y1={y} y2={y} className="strip-row" />
              )}
              {events
                .filter((e) => e.kind === k.key)
                .map((e, i) => {
                  const x = sx(e.t);
                  const past = e.t <= now;
                  const op = past ? 1 : 0.18;
                  return k.shape === "tick" ? (
                    <line
                      key={i}
                      x1={x}
                      x2={x}
                      y1={y - 4.5}
                      y2={y + 4.5}
                      stroke={k.color}
                      strokeWidth={1.4}
                      opacity={op}
                      vectorEffect="non-scaling-stroke"
                    >
                      <title>{e.title}</title>
                    </line>
                  ) : k.shape === "diamond" ? (
                    <path
                      key={i}
                      d={`M${x},${y - 3.6}L${x + 2.2},${y}L${x},${y + 3.6}L${x - 2.2},${y}Z`}
                      fill={k.color}
                      opacity={op}
                    >
                      <title>{e.title}</title>
                    </path>
                  ) : (
                    <circle
                      key={i}
                      cx={x}
                      cy={y}
                      r={2.4}
                      fill={k.color}
                      opacity={op}
                    >
                      <title>{e.title}</title>
                    </circle>
                  );
                })}
            </g>
          );
        })}
        <line x1={sx(now)} x2={sx(now)} y1={0} y2={H} className="traj-head" />
      </svg>
      <figcaption className="strip-key micro">
        {kinds.map((k) => (
          <span key={k.key}>
            <i
              className={`sk sk-${k.shape}`}
              style={{ ["--c" as string]: k.color }}
              aria-hidden="true"
            />
            {k.label}{" "}
            {counts[k.key] ? (
              <>
                <b className="tabular">{fmt(seen[k.key])}</b>
                <span className="faint">/{fmt(counts[k.key])}</span>
              </>
            ) : (
              <span className="faint">none recorded</span>
            )}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}
