import { useEffect, useMemo, useRef, useState } from "react";
import type { FramePerson, FrameSettlement, V3Atlas, V3Frame } from "./v3api";
import { activityFamily, familyColor, regionColor } from "./v3api";

// Muted terrain so that activity colours of people stay the loudest marks on the map.
export const TERRAIN_V3: Record<string, string> = {
  sea: "#13293f", lake: "#1d4a6b", mountain: "#4b4846", hills: "#5c5539", forest: "#23432a",
  plains: "#55603a", fertile: "#3d6a2e", marsh: "#2f4a44", highland: "#625d4e",
};
const RIVER = "#3277b3";
const SURFACE = "#191919";

// World layout (display only): region k is an S×S square centred at angle -90° + 60°·k on a ring around the
// central sea, rotated so that its local +y (outer peaks -> shore) points to the centre and its local +x (east)
// points towards region k+1. Link k is drawn as a strip between region k's east pass and region k+1's west pass.
export interface Geo {
  S: number;
  L: number;
  W: number;
  R: number;
  extent: number;
  regions: { cx: number; cy: number; rot: number }[];
  links: { ax: number; ay: number; ang: number; len: number; step: number }[];
  x: Float32Array; // world position of every tile centre (tile units)
  y: Float32Array;
}

export function geometry(a: V3Atlas): Geo {
  const { S, L, W } = a;
  const R = Math.max(L + 0.866 * S, 1.366 * S) + 2;
  const regions = Array.from({ length: 6 }, (_, k) => {
    const th = -Math.PI / 2 + (k * Math.PI) / 3;
    return { cx: R * Math.cos(th), cy: R * Math.sin(th), rot: (k * Math.PI) / 3 };
  });
  const toWorld = (k: number, ux: number, uy: number): [number, number] => {
    const g = regions[k];
    const c = Math.cos(g.rot);
    const s = Math.sin(g.rot);
    return [g.cx + ux * c - uy * s, g.cy + ux * s + uy * c];
  };
  const py = Math.floor(S / 2) + 0.5 - S / 2; // the passes sit on local row S//2
  const links = Array.from({ length: 6 }, (_, k) => {
    const [ax, ay] = toWorld(k, S / 2, py);
    const [bx, by] = toWorld((k + 1) % 6, -S / 2, py);
    const len = Math.hypot(bx - ax, by - ay);
    return { ax, ay, ang: Math.atan2(by - ay, bx - ax), len, step: len / L };
  });
  const n = a.n_tiles;
  const x = new Float32Array(n);
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = a.region[i];
    if (r >= 0) {
      const [wx, wy] = toWorld(r, a.lx[i] + 0.5 - S / 2, a.ly[i] + 0.5 - S / 2);
      x[i] = wx;
      y[i] = wy;
    } else {
      const lk = links[a.link[i]];
      if (!lk) continue;
      const along = (a.ly[i] + 0.5) * lk.step;
      const across = a.lx[i] + 0.5 - W / 2;
      x[i] = lk.ax + along * Math.cos(lk.ang) - across * Math.sin(lk.ang);
      y[i] = lk.ay + along * Math.sin(lk.ang) + across * Math.cos(lk.ang);
    }
  }
  return { S, L, W, R, extent: R + 0.72 * S + 7, regions, links, x, y };
}

const jitterCache = new Map<string, [number, number]>();
function jitter(pid: string): [number, number] {
  // Stable offset inside the tile so people sharing a tile stay distinguishable; never leaves the tile.
  let j = jitterCache.get(pid);
  if (!j) {
    let h = 2166136261;
    for (let i = 0; i < pid.length; i++) h = Math.imul(h ^ pid.charCodeAt(i), 16777619);
    const u = (h >>> 0) / 4294967296;
    const v = ((Math.imul(h, 2654435761) >>> 0) % 10007) / 10007;
    const ang = u * 2 * Math.PI;
    const rad = 0.42 * Math.sqrt(v);
    j = [rad * Math.cos(ang), rad * Math.sin(ang)];
    jitterCache.set(pid, j);
  }
  return j;
}

export interface TilePick {
  kind: "tile" | "settlement";
  tile: number;
  settlement?: FrameSettlement;
}

interface Props {
  atlas: V3Atlas;
  geo: Geo;
  a: V3Frame | null; // the recorded frame shown (or the start of an interpolation)
  b: V3Frame | null; // the next recorded frame (end of an interpolation)
  fracRef: React.MutableRefObject<number>;
  interpolating: boolean;
  selected: string | null;
  regionLabel: (r: number) => string;
  onPerson: (pid: string) => void;
  onPick: (p: TilePick) => void;
}

type Hit = { k: "person"; person: FramePerson } | { k: "settlement"; settlement: FrameSettlement } | { k: "tile"; tile: number };

interface Drawn {
  p: FramePerson;
  sx: number;
  sy: number;
}

export function V3AtlasCanvas({ atlas, geo, a, b, fracRef, interpolating, selected, regionLabel, onPerson, onPick }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const bg = useRef<{ key: string; c: HTMLCanvasElement | null }>({ key: "", c: null });
  const drawn = useRef<Drawn[]>([]);
  const [size, setSize] = useState({ w: 600, h: 500 });
  const [view, setView] = useState({ z: 1, px: 0, py: 0 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const drag = useRef<{ x: number; y: number; px: number; py: number; moved: boolean } | null>(null);
  const [hover, setHover] = useState<{ x: number; y: number; html: React.ReactNode } | null>(null);

  const terrainColor = useMemo(() => atlas.terrain_names.map((n) => TERRAIN_V3[n] ?? "#333"), [atlas]);
  const bTiles = useMemo(() => new Map((b?.persons ?? []).map((p) => [p[0], p])), [b]);
  const aIds = useMemo(() => new Set((a?.persons ?? []).map((p) => p[0])), [a]);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const scale = (z: number) => (Math.min(size.w, size.h) / (2 * geo.extent)) * z;
  const toScreen = (wx: number, wy: number, v = viewRef.current): [number, number] => {
    const s = scale(v.z);
    return [size.w / 2 + v.px + wx * s, size.h / 2 + v.py + wy * s];
  };

  // Static layer: sea, terrain, rivers, outlines and labels; re-rendered only when the view changes.
  const renderBackground = (dpr: number, linksOpen: boolean) => {
    const key = `${size.w}x${size.h}@${dpr}|${view.z},${view.px},${view.py}|${linksOpen}|${regionLabel(0)}${regionLabel(1)}`;
    if (bg.current.key === key && bg.current.c) return bg.current.c;
    const c = bg.current.c ?? document.createElement("canvas");
    c.width = Math.max(1, Math.floor(size.w * dpr));
    c.height = Math.max(1, Math.floor(size.h * dpr));
    const ctx = c.getContext("2d")!;
    const s = scale(view.z);
    const ox = size.w / 2 + view.px;
    const oy = size.h / 2 + view.py;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = SURFACE;
    ctx.fillRect(0, 0, size.w, size.h);
    // central sea
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const th = -Math.PI / 2 + (k * Math.PI) / 3;
      const rr = (geo.R - geo.S * 0.2) * s;
      ctx[k ? "lineTo" : "moveTo"](ox + rr * Math.cos(th), oy + rr * Math.sin(th));
    }
    ctx.closePath();
    ctx.fillStyle = TERRAIN_V3.sea;
    ctx.fill();
    const { S, W } = geo;
    const n = atlas.n_tiles;
    const setFrame = (cx: number, cy: number, rot: number) => {
      const co = Math.cos(rot) * s * dpr;
      const si = Math.sin(rot) * s * dpr;
      ctx.setTransform(co, si, -si, co, dpr * (ox + cx * s), dpr * (oy + cy * s));
    };
    for (let k = 0; k < 6; k++) {
      const g = geo.regions[k];
      setFrame(g.cx, g.cy, g.rot);
      for (let i = k * S * S; i < (k + 1) * S * S && i < n; i++) {
        const lx = atlas.lx[i] - S / 2;
        const ly = atlas.ly[i] - S / 2;
        ctx.fillStyle = terrainColor[atlas.terrain[i]];
        ctx.fillRect(lx, ly, 1.04, 1.04);
        if (atlas.river[i]) {
          ctx.fillStyle = RIVER;
          ctx.fillRect(lx + 0.25, ly + 0.25, 0.5, 0.5);
        }
      }
      ctx.lineWidth = 1.2 / s;
      ctx.strokeStyle = "#8a8a8a";
      ctx.strokeRect(-S / 2, -S / 2, S, S);
    }
    for (let i = 6 * S * S; i < n; i++) {
      const lk = geo.links[atlas.link[i]];
      if (!lk) continue;
      setFrame(lk.ax, lk.ay, lk.ang);
      const ax = atlas.ly[i] * lk.step;
      const ay = atlas.lx[i] - W / 2;
      ctx.fillStyle = terrainColor[atlas.terrain[i]];
      ctx.fillRect(ax, ay, lk.step * 1.04, 1.04);
      if (atlas.river[i]) {
        ctx.fillStyle = RIVER;
        ctx.fillRect(ax + lk.step * 0.25, ay + 0.25, lk.step * 0.5, 0.5);
      }
    }
    for (const lk of geo.links) {
      setFrame(lk.ax, lk.ay, lk.ang);
      ctx.lineWidth = 1 / s;
      ctx.setLineDash(linksOpen ? [] : [3 / s, 3 / s]);
      ctx.strokeStyle = linksOpen ? "#8a8a8a" : "#6f6f6f";
      ctx.strokeRect(0, -W / 2, lk.len, W);
      ctx.setLineDash([]);
    }
    // labels
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.font = "600 12px system-ui";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let k = 0; k < 6; k++) {
      const g = geo.regions[k];
      const d = Math.hypot(g.cx, g.cy);
      const out = (d + S / 2 + 2.2) / d;
      const lx = ox + g.cx * out * s;
      const ly = oy + g.cy * out * s;
      const text = regionLabel(k);
      const w = ctx.measureText(text).width;
      ctx.fillStyle = regionColor(k);
      ctx.fillRect(lx - w / 2 - 14, ly - 5, 10, 10);
      ctx.fillStyle = "#efefef";
      ctx.fillText(text, lx + 2, ly);
    }
    ctx.font = "11px system-ui";
    ctx.fillStyle = "#9c9c9c";
    geo.links.forEach((lk, k) => {
      const mx = lk.ax + (Math.cos(lk.ang) * lk.len) / 2;
      const my = lk.ay + (Math.sin(lk.ang) * lk.len) / 2;
      const d = Math.hypot(mx, my);
      const f = (d + W / 2 + 2.2) / d;
      ctx.fillText(`link ${k + 1}${linksOpen ? "" : " (closed)"}`, ox + mx * f * s, oy + my * f * s);
    });
    ctx.fillStyle = "#6f8aa6";
    ctx.fillText("central sea", ox, oy);
    bg.current = { key, c };
    return c;
  };

  const draw = () => {
    const c = canvas.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.floor(size.w * dpr) || c.height !== Math.floor(size.h * dpr)) {
      c.width = Math.max(1, Math.floor(size.w * dpr));
      c.height = Math.max(1, Math.floor(size.h * dpr));
    }
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const back = renderBackground(dpr, !!a?.links_open);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(back, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!a) return;
    const s = scale(view.z);
    const f = interpolating && b ? Math.max(0, Math.min(1, fracRef.current)) : 0;
    // settlements (recorded frame A)
    for (const st of a.settlements) {
      if (st[1] < 0) continue;
      const [sx, sy] = toScreen(geo.x[st[1]], geo.y[st[1]]);
      const r = Math.max(3, (0.5 + Math.sqrt(st[2]) * 0.3) * s);
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, 2 * Math.PI);
      ctx.fillStyle = "rgba(239,239,239,0.08)";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "rgba(239,239,239,0.8)";
      ctx.stroke();
      if (r > 9) {
        ctx.font = "11px system-ui";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.lineWidth = 3;
        ctx.strokeStyle = "rgba(17,17,17,0.85)";
        const label = `${st[0]} · ${st[2]}`;
        ctx.strokeText(label, sx + r + 3, sy - r * 0.7);
        ctx.fillStyle = "#efefef";
        ctx.fillText(label, sx + r + 3, sy - r * 0.7);
      }
    }
    // people
    const rad = Math.max(1.6, Math.min(5, s * 0.16));
    const out: Drawn[] = [];
    const dot = (p: FramePerson, sx: number, sy: number, alpha: number) => {
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(sx, sy, rad, 0, 2 * Math.PI);
      ctx.fillStyle = familyColor(activityFamily(atlas.activity_codes[p[2]] ?? "idle"));
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = SURFACE;
      ctx.stroke();
      if (p[8]) {
        ctx.beginPath();
        ctx.arc(sx, sy, rad + 1.8, 0, 2 * Math.PI);
        ctx.strokeStyle = "#dc3c3d";
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      out.push({ p, sx, sy });
    };
    const pos = (p: FramePerson): [number, number] => {
      const [jx, jy] = jitter(p[0]);
      return [geo.x[p[1]] + jx, geo.y[p[1]] + jy];
    };
    for (const p of a.persons) {
      if (p[1] < 0) continue;
      const [x0, y0] = pos(p);
      if (f > 0) {
        const q = bTiles.get(p[0]);
        if (q && q[1] >= 0) {
          const [x1, y1] = pos(q);
          const [sx, sy] = toScreen(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f);
          dot(p, sx, sy, 1);
        } else {
          const [sx, sy] = toScreen(x0, y0);
          dot(p, sx, sy, 1 - f); // absent from the next frame: fades out
        }
      } else {
        const [sx, sy] = toScreen(x0, y0);
        dot(p, sx, sy, 1);
      }
    }
    if (f > 0 && b) {
      for (const q of b.persons) {
        if (aIds.has(q[0]) || q[1] < 0) continue;
        const [sx, sy] = toScreen(...pos(q));
        dot(q, sx, sy, f); // new in the next frame: fades in
      }
    }
    const sel = out.find((d) => d.p[0] === selected);
    if (sel) {
      ctx.beginPath();
      ctx.arc(sel.sx, sel.sy, rad + 4, 0, 2 * Math.PI);
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#ffffff";
      ctx.stroke();
    }
    drawn.current = out;
  };

  useEffect(draw); // every render (cheap: the static layer is cached)

  useEffect(() => {
    if (!interpolating) return;
    let raf = 0;
    const loop = () => {
      draw();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  });

  // wheel zoom towards the cursor (native listener: React's wheel listener is passive)
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = c.getBoundingClientRect();
      const mx = e.clientX - rect.left - c.clientWidth / 2;
      const my = e.clientY - rect.top - c.clientHeight / 2;
      setView((v) => {
        const z = Math.max(1, Math.min(14, v.z * Math.exp(-e.deltaY * 0.0015)));
        const k = z / v.z;
        return { z, px: mx - (mx - v.px) * k, py: my - (my - v.py) * k };
      });
    };
    c.addEventListener("wheel", onWheel, { passive: false });
    return () => c.removeEventListener("wheel", onWheel);
  }, []);

  const pick = (mx: number, my: number): Hit | null => {
    const rad = Math.max(6, Math.min(5, scale(view.z) * 0.16) + 3);
    let best: Drawn | null = null;
    let bd = rad;
    for (const d of drawn.current) {
      const dd = Math.hypot(d.sx - mx, d.sy - my);
      if (dd < bd) {
        bd = dd;
        best = d;
      }
    }
    if (best) return { k: "person", person: best.p };
    const s = scale(view.z);
    const wx = (mx - size.w / 2 - view.px) / s;
    const wy = (my - size.h / 2 - view.py) / s;
    for (const st of a?.settlements ?? []) {
      if (st[1] < 0) continue;
      const r = Math.max(3 / s, 0.5 + Math.sqrt(st[2]) * 0.3);
      if (Math.hypot(geo.x[st[1]] - wx, geo.y[st[1]] - wy) <= r) return { k: "settlement", settlement: st };
    }
    let tile = -1;
    let td = 0.8;
    for (let i = 0; i < atlas.n_tiles; i++) {
      const dd = Math.hypot(geo.x[i] - wx, geo.y[i] - wy);
      if (dd < td) {
        td = dd;
        tile = i;
      }
    }
    return tile >= 0 ? { k: "tile", tile } : null;
  };

  const tileText = (i: number) => {
    const r = atlas.region[i];
    const area = r >= 0 ? `r${r + 1}` : `link ${atlas.link[i] + 1}`;
    return `${area} (${atlas.lx[i]}, ${atlas.ly[i]}) · ${atlas.terrain_names[atlas.terrain[i]]}${atlas.river[i] ? " · river" : ""} · elevation ${atlas.elevation[i]}`;
  };

  const local = (e: React.MouseEvent) => {
    const rect = (e.currentTarget as HTMLCanvasElement).getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top] as const;
  };

  return (
    <div className="map-wrap" ref={wrap}>
      <canvas
        ref={canvas}
        style={{ cursor: drag.current?.moved ? "grabbing" : "crosshair" }}
        onMouseDown={(e) => {
          const [mx, my] = local(e);
          drag.current = { x: mx, y: my, px: view.px, py: view.py, moved: false };
        }}
        onMouseUp={(e) => {
          const d = drag.current;
          drag.current = null;
          if (d?.moved) return;
          const [mx, my] = local(e);
          const hit = pick(mx, my);
          if (!hit) return;
          if (hit.k === "person") onPerson(hit.person[0]);
          else if (hit.k === "settlement") onPick({ kind: "settlement", tile: hit.settlement[1], settlement: hit.settlement });
          else onPick({ kind: "tile", tile: hit.tile });
        }}
        onMouseMove={(e) => {
          const [mx, my] = local(e);
          const d = drag.current;
          if (d) {
            if (Math.hypot(mx - d.x, my - d.y) > 3) d.moved = true;
            if (d.moved) {
              setView((v) => ({ ...v, px: d.px + mx - d.x, py: d.py + my - d.y }));
              setHover(null);
              return;
            }
          }
          const hit = pick(mx, my);
          if (!hit) return setHover(null);
          let html: React.ReactNode;
          if (hit.k === "person") {
            const p = hit.person;
            html = (
              <>
                <div style={{ fontWeight: 600 }}>{p[0]}</div>
                <div>
                  {atlas.activity_codes[p[2]] ?? "?"} · age {p[3]} · {p[4] === 0 ? "female" : "male"} · generation {p[6]}
                </div>
                <div className="muted">
                  household {p[5] || "—"} · reserve {p[7]} days{p[8] ? " · sick" : ""}
                </div>
                <div className="faint">{interpolating ? "position interpolated (not recorded)" : `recorded frame, day ${a?.t}`}</div>
              </>
            );
          } else if (hit.k === "settlement") {
            const st = hit.settlement;
            html = (
              <>
                <div style={{ fontWeight: 600 }}>{st[0]}</div>
                <div>
                  population {st[2]} · {st[3]} households · {st[4].length} structures
                </div>
                <div className="muted">{tileText(st[1])}</div>
              </>
            );
          } else html = <div>{tileText(hit.tile)}</div>;
          setHover({ x: mx, y: my, html });
        }}
        onMouseLeave={() => {
          drag.current = null;
          setHover(null);
        }}
        role="img"
        aria-label={`Atlas: six regions in a ring with ${a?.persons.length ?? 0} people and ${a?.settlements.length ?? 0} settlements`}
      />
      {hover && (
        <div className="tooltip" style={{ left: Math.min(hover.x + 14, size.w - 270), top: Math.min(hover.y + 14, size.h - 90) }}>
          {hover.html}
        </div>
      )}
      <div className="map-tools">
        <button className="ghost" title="Zoom in" onClick={() => setView((v) => ({ z: Math.min(14, v.z * 1.4), px: v.px * 1.4, py: v.py * 1.4 }))}>
          +
        </button>
        <button className="ghost" title="Zoom out" onClick={() => setView((v) => ({ z: Math.max(1, v.z / 1.4), px: v.px / 1.4, py: v.py / 1.4 }))}>
          −
        </button>
        <button className="ghost" title="Reset view" onClick={() => setView({ z: 1, px: 0, py: 0 })}>
          ⟲
        </button>
      </div>
    </div>
  );
}
