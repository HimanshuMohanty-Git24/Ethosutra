// The recorded land drawn as shaded relief. Every region of every world is a copy of one 32 × 32 template
// (atlas.json); the passes are a 12 × 5 template. Terrain class, elevation and rivers are recorded; the shading,
// blending between tiles, contour lines and the photographic grain are rendering choices.

import { useMemo } from 'react';
import { useData, type AtlasData } from '../../lib/data';
import { DTHETA, LL, LW, R_OUT, S, THETA0, TERRAIN, TERRAIN_COLOR, hexToRgb, tileCenter } from '../../lib/world';

export interface Template {
  /** per tile RGB (blurred over neighbours) and water share, region and link */
  col: Float32Array;
  wat: Float32Array;
  linkCol: Float32Array;
  linkWat: Float32Array;
  terrain: Uint8Array;
  elev: Float32Array;
  river: Uint8Array;
  linkTerrain: Uint8Array;
  linkElev: Float32Array;
  /** founding site in region coordinates [x, y] */
  site: [number, number];
  minE: number;
  maxE: number;
}

function toTemplate(a: AtlasData): Template {
  const n = S * S;
  const terrain = new Uint8Array(n),
    elev = new Float32Array(n),
    river = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    terrain[i] = Number(a.region.terrain[i]);
    elev[i] = a.region.elevation[i] ?? 0;
    river[i] = a.region.river[i] === '1' ? 1 : 0;
  }
  const m = LL * LW;
  const linkTerrain = new Uint8Array(m),
    linkElev = new Float32Array(m);
  for (let i = 0; i < m; i++) {
    linkTerrain[i] = Number(a.link.terrain[i]);
    linkElev[i] = a.link.elevation[i] ?? 0;
  }
  let minE = Infinity,
    maxE = -Infinity;
  for (const e of elev) {
    minE = Math.min(minE, e);
    maxE = Math.max(maxE, e);
  }
  const [col, wat] = colourGrid(terrain, S, S, false);
  const [linkCol, linkWat] = colourGrid(linkTerrain, LL, LW, true);
  return { col, wat, linkCol, linkWat, terrain, elev, river, linkTerrain, linkElev, site: [a.founding_site_local[0], a.founding_site_local[1]], minE, maxE };
}

/** Tile colours softened with a 3 × 3 kernel over land neighbours (vegetation reads as a field, not a mosaic). */
function colourGrid(codes: Uint8Array, w: number, h: number, xMajor: boolean): [Float32Array, Float32Array] {
  const idx = (x: number, y: number) => (xMajor ? x * h + y : y * w + x);
  const col = new Float32Array(w * h * 3),
    wat = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = idx(x, y);
      const code = codes[i]!;
      wat[i] = isWater(code) ? 1 : 0;
      let r = 0,
        g = 0,
        b = 0,
        ws = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx,
            yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const c2 = codes[idx(xx, yy)]!;
          if (isWater(c2) !== isWater(code)) continue;
          const k = dx === 0 && dy === 0 ? 4 : dx === 0 || dy === 0 ? 2 : 1;
          const c = COLOR[c2] ?? COLOR[5]!;
          r += c[0] * k;
          g += c[1] * k;
          b += c[2] * k;
          ws += k;
        }
      col[i * 3] = r / ws;
      col[i * 3 + 1] = g / ws;
      col[i * 3 + 2] = b / ws;
    }
  return [col, wat];
}

export function useLand() {
  const { data, error } = useData<AtlasData>('world/atlas.json');
  const tpl = useMemo(() => (data ? toTemplate(data) : undefined), [data]);
  return { tpl, error };
}

// ------------------------------------------------------------------------------------------ palette
const RGB = TERRAIN.map((t) => hexToRgb(TERRAIN_COLOR[t]).map((v) => v * 255) as [number, number, number]);
// a little richer than the flat legend colours, still geological rather than political
const LIFT: [number, number, number][] = [
  [0.82, 0.95, 1.08], // sea
  [0.85, 1.0, 1.1], // lake
  [1.12, 1.1, 1.08], // mountain
  [1.12, 1.08, 1.0], // hills
  [1.0, 1.08, 0.98], // forest
  [1.1, 1.1, 0.96], // plains
  [1.05, 1.12, 0.95], // fertile
  [1.0, 1.04, 1.0], // marsh
  [1.1, 1.08, 1.04], // highland
];
// toned for a physical relief model under low light: slightly darker and less saturated than the legend colours
const COLOR = RGB.map((c, i) => {
  const l = c.map((v, j) => v * LIFT[i]![j]!);
  const grey = (l[0]! + l[1]! + l[2]!) / 3;
  return l.map((v) => (v * 0.66 + grey * 0.34) * 0.95) as [number, number, number];
});

// ------------------------------------------------------------------------------------------ domain warp
// Smooth value noise bends the tile grid so terrain boundaries read as land rather than pixels. It moves where a
// boundary is drawn by at most ~0.4 of a tile; which tile holds which terrain is unchanged.
const h2 = (x: number, y: number) => {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
function vnoise(x: number, y: number): number {
  const xi = Math.floor(x),
    yi = Math.floor(y);
  const fx = x - xi,
    fy = y - yi;
  const u = fx * fx * (3 - 2 * fx),
    v = fy * fy * (3 - 2 * fy);
  const a = h2(xi, yi),
    b = h2(xi + 1, yi),
    c = h2(xi, yi + 1),
    d = h2(xi + 1, yi + 1);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}
function warp(gx: number, gy: number): [number, number] {
  const f = 0.42,
    amp = 0.8;
  const n1 = vnoise(gx * f + 11.3, gy * f + 3.7) + 0.5 * vnoise(gx * f * 2.1 + 5.1, gy * f * 2.1 + 9.2);
  const n2 = vnoise(gx * f + 41.9, gy * f + 27.1) + 0.5 * vnoise(gx * f * 2.1 + 17.5, gy * f * 2.1 + 33.3);
  return [gx + (n1 / 1.5 - 0.5) * amp, gy + (n2 / 1.5 - 0.5) * amp];
}
/** Fine relief texture (±~14 elevation units, 3 octaves): rendering only, it adds no recorded hills. */
function detail(gx: number, gy: number): number {
  const f = 1.7;
  const v = vnoise(gx * f + 71.3, gy * f + 13.9) + 0.5 * vnoise(gx * f * 2.3 + 3.3, gy * f * 2.3 + 51.7) + 0.25 * vnoise(gx * f * 5.1 + 29.1, gy * f * 5.1 + 7.7);
  return (v / 1.75 - 0.5) * 28;
}
const WATER_DEEP: [number, number, number] = [18, 34, 44];
const WATER_SHALLOW: [number, number, number] = [44, 82, 98];
const isWater = (code: number) => code === 0 || code === 1;

// ------------------------------------------------------------------------------------------ sampling
/** Catmull-Rom bicubic sample: continuous slopes, so hill shading has no tile facets. */
function bicubic(arr: ArrayLike<number>, w: number, h: number, gx: number, gy: number, xMajor = false): number {
  const x = Math.max(0, Math.min(w - 1, gx)),
    y = Math.max(0, Math.min(h - 1, gy));
  const x1 = Math.floor(x),
    y1 = Math.floor(y);
  const tx = x - x1,
    ty = y - y1;
  const at = (xx: number, yy: number) => {
    const cx = Math.max(0, Math.min(w - 1, xx)),
      cy = Math.max(0, Math.min(h - 1, yy));
    return xMajor ? arr[cx * h + cy]! : arr[cy * w + cx]!;
  };
  const cr = (p0: number, p1: number, p2: number, p3: number, t: number) =>
    p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
  const row = (yy: number) => cr(at(x1 - 1, yy), at(x1, yy), at(x1 + 1, yy), at(x1 + 2, yy), tx);
  return cr(row(y1 - 1), row(y1), row(y1 + 1), row(y1 + 2), ty);
}

/** Blended (pre-softened) terrain colour and water share at a continuous grid position. */
function terrainAt(col: Float32Array, wat: Float32Array, w: number, h: number, gx: number, gy: number, xMajor = false): { c: [number, number, number]; water: number } {
  const x = Math.max(0, Math.min(w - 1, gx)),
    y = Math.max(0, Math.min(h - 1, gy));
  const x0 = Math.floor(x),
    y0 = Math.floor(y);
  const x1 = Math.min(w - 1, x0 + 1),
    y1 = Math.min(h - 1, y0 + 1);
  const fx = x - x0,
    fy = y - y0;
  const id = (xx: number, yy: number) => (xMajor ? xx * h + yy : yy * w + xx);
  const cells = [id(x0, y0), id(x1, y0), id(x0, y1), id(x1, y1)];
  const ws = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy];
  const c: [number, number, number] = [0, 0, 0];
  let water = 0;
  for (let k = 0; k < 4; k++) {
    const i = cells[k]!,
      q = ws[k]!;
    c[0] += col[i * 3]! * q;
    c[1] += col[i * 3 + 1]! * q;
    c[2] += col[i * 3 + 2]! * q;
    water += wat[i]! * q;
  }
  return { c, water };
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Shade one pixel from its colour, water share and local slope (light from the upper left). */
function shade(c: [number, number, number], water: number, e: number, dx: number, dy: number, minE: number, maxE: number, out: Uint8ClampedArray, o: number) {
  const k = 1 / 26; // vertical exaggeration: elevation units per tile width
  let nx = -dx * k,
    ny = -dy * k;
  const nz = 1;
  const len = Math.hypot(nx, ny, nz);
  nx /= len;
  ny /= len;
  const lx = -0.55,
    ly = -0.62,
    lz = 0.56;
  const lam = Math.max(0, nx * lx + ny * ly + (nz / len) * lz);
  const height = (e - minE) / Math.max(1, maxE - minE);
  const land = 0.34 + 0.8 * lam + 0.1 * height;
  const w = smooth(0.38, 0.62, water);
  const depth = 1 - height;
  for (let j = 0; j < 3; j++) {
    const lv = c[j]! * land;
    const wv = WATER_SHALLOW[j]! * (1 - depth * 0.55) + WATER_DEEP[j]! * depth * 0.55;
    out[o + j] = lv * (1 - w) + wv * w;
  }
  out[o + 3] = 255;
}

// ------------------------------------------------------------------------------------------ region relief
const regionCache = new Map<string, HTMLCanvasElement>();

/** The region template as an N × N shaded relief with contour lines and rivers. */
export function regionRelief(tpl: Template, n: number, grain?: HTMLImageElement | null): HTMLCanvasElement {
  const ck = `${n}|${grain ? 1 : 0}`;
  const hit = regionCache.get(ck);
  if (hit) return hit;
  const cv = document.createElement('canvas');
  cv.width = cv.height = n;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(n, n);
  const E = new Float32Array(n * n);
  const g = (p: number) => ((p + 0.5) / n) * S - 0.5;
  const W = new Float32Array(n * n * 2);
  for (let py = 0; py < n; py++)
    for (let px = 0; px < n; px++) {
      const [wx, wy] = warp(g(px), g(py));
      const i = py * n + px;
      W[i * 2] = wx;
      W[i * 2 + 1] = wy;
      E[i] = bicubic(tpl.elev, S, S, wx, wy) + detail(g(px), g(py));
    }
  const step = S / n;
  for (let py = 0; py < n; py++) {
    for (let px = 0; px < n; px++) {
      const i = py * n + px;
      const e = E[i]!;
      const ex0 = E[py * n + Math.max(0, px - 1)]!,
        ex1 = E[py * n + Math.min(n - 1, px + 1)]!;
      const ey0 = E[Math.max(0, py - 1) * n + px]!,
        ey1 = E[Math.min(n - 1, py + 1) * n + px]!;
      const dx = (ex1 - ex0) / (2 * step),
        dy = (ey1 - ey0) / (2 * step);
      const { c, water } = terrainAt(tpl.col, tpl.wat, S, S, W[i * 2]!, W[i * 2 + 1]!);
      shade(c, water, e, dx, dy, tpl.minE, tpl.maxE, img.data, i * 4);
      // contour every 60 elevation units on land: an archival survey line, faint
      if (water < 0.5 && px + 1 < n && py + 1 < n) {
        const ci = Math.floor(e / 60);
        if (ci !== Math.floor(E[i + 1]! / 60) || ci !== Math.floor(E[i + n]! / 60)) {
          const o = i * 4;
          img.data[o] = img.data[o]! * 0.78;
          img.data[o + 1] = img.data[o + 1]! * 0.78;
          img.data[o + 2] = img.data[o + 2]! * 0.74;
        }
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  if (grain)
    applyGrain(ctx, n, n, grain, (px, py) => {
      const i = py * n + px;
      return terrainAt(tpl.col, tpl.wat, S, S, W[i * 2]!, W[i * 2 + 1]!).water < 0.5;
    });
  // depth at the edges of the survey sheet
  const vg = ctx.createRadialGradient(n / 2, n / 2, n * 0.35, n / 2, n / 2, n * 0.75);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.32)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, n, n);
  drawRivers(ctx, tpl, n / S, (x, y) => [(x + 0.5) * (n / S), (y + 0.5) * (n / S)]);
  regionCache.set(ck, cv);
  return cv;
}

/** Overlay a photographic aerial texture on land only (soft light, low opacity): texture, not data. */
function applyGrain(ctx: CanvasRenderingContext2D, w: number, h: number, grain: HTMLImageElement, isLand: (px: number, py: number) => boolean) {
  const t = document.createElement('canvas');
  t.width = w;
  t.height = h;
  const tc = t.getContext('2d')!;
  const pat = tc.createPattern(grain, 'repeat');
  if (!pat) return;
  const scale = Math.max(0.25, w / 1400);
  pat.setTransform(new DOMMatrix().scale(scale));
  tc.fillStyle = pat;
  tc.fillRect(0, 0, w, h);
  // mask to land at a coarse resolution (smoothed by the browser's scaling)
  const m = document.createElement('canvas');
  const mw = 128,
    mh = Math.max(1, Math.round((128 * h) / w));
  m.width = mw;
  m.height = mh;
  const mc = m.getContext('2d')!;
  const md = mc.createImageData(mw, mh);
  for (let y = 0; y < mh; y++)
    for (let x = 0; x < mw; x++) {
      const land = isLand(Math.floor(((x + 0.5) / mw) * w), Math.floor(((y + 0.5) / mh) * h));
      md.data[(y * mw + x) * 4 + 3] = land ? 255 : 0;
    }
  mc.putImageData(md, 0, 0);
  tc.globalCompositeOperation = 'destination-in';
  tc.imageSmoothingEnabled = true;
  tc.drawImage(m, 0, 0, w, h);
  ctx.save();
  ctx.globalCompositeOperation = 'soft-light';
  ctx.globalAlpha = 0.38;
  ctx.drawImage(t, 0, 0);
  ctx.restore();
}

/** Rivers: the recorded river tiles, traced into chains and drawn as smoothed channels. The tiles are recorded;
 *  the curve between their centres is rendering. Positions follow the same warp as the terrain colours. */
function drawRivers(ctx: CanvasRenderingContext2D, tpl: Template, unit: number, at: (x: number, y: number) => [number, number]) {
  const isR = (x: number, y: number) => x >= 0 && y >= 0 && x < S && y < S && tpl.river[y * S + x] === 1;
  // adjacency: 4-neighbours, plus a diagonal only where no orthogonal step already joins the pair
  const adj = new Map<number, number[]>();
  const link = (a: number, b: number) => {
    (adj.get(a) ?? adj.set(a, []).get(a)!).push(b);
    (adj.get(b) ?? adj.set(b, []).get(b)!).push(a);
  };
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      if (!isR(x, y)) continue;
      if (!adj.has(y * S + x)) adj.set(y * S + x, []);
      for (const [dx, dy] of [
        [1, 0],
        [0, 1],
        [1, 1],
        [-1, 1],
      ] as const) {
        if (!isR(x + dx, y + dy)) continue;
        if (dx !== 0 && dy !== 0 && (isR(x + dx, y) || isR(x, y + dy))) continue;
        link(y * S + x, (y + dy) * S + x + dx);
      }
    }
  // walk chains between junctions or ends
  const used = new Set<string>();
  const key = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  const chains: number[][] = [];
  const walk = (start: number, next: number) => {
    const c = [start, next];
    used.add(key(start, next));
    let prev = start,
      cur = next;
    while ((adj.get(cur)?.length ?? 0) === 2) {
      const nb = adj.get(cur)!.find((v) => v !== prev && !used.has(key(cur, v)));
      if (nb === undefined) break;
      used.add(key(cur, nb));
      c.push(nb);
      prev = cur;
      cur = nb;
    }
    chains.push(c);
  };
  for (const [v, nbs] of adj) if (nbs.length !== 2) for (const w of nbs) if (!used.has(key(v, w))) walk(v, w);
  for (const [v, nbs] of adj) for (const w of nbs) if (!used.has(key(v, w))) walk(v, w); // loops
  const pos = (t: number): [number, number] => {
    const gx = t % S,
      gy = Math.floor(t / S);
    const [wx, wy] = warp(gx, gy); // terrain colour at p comes from warp(p): place the channel near warp's inverse
    return at(2 * gx - wx, 2 * gy - wy);
  };
  const chaikin = (pts: [number, number][]) => {
    let p = pts;
    for (let it = 0; it < 3; it++) {
      if (p.length < 3) break;
      const q: [number, number][] = [p[0]!];
      for (let i = 0; i < p.length - 1; i++) {
        const [ax, ay] = p[i]!,
          [bx, by] = p[i + 1]!;
        q.push([ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25], [ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75]);
      }
      q.push(p[p.length - 1]!);
      p = q;
    }
    return p;
  };
  const w = Math.max(1, unit * 0.2);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const [stroke, lw] of [
    ['rgba(10, 18, 20, 0.45)', w * 2.1], // the incised bank
    ['rgba(98, 146, 168, 0.9)', w],
  ] as const) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    for (const c of chains) {
      const pts = chaikin(c.map(pos));
      ctx.beginPath();
      ctx.moveTo(pts[0]![0], pts[0]![1]);
      for (const [x, y] of pts.slice(1)) ctx.lineTo(x, y);
      ctx.stroke();
    }
    for (const [v, nbs] of adj)
      if (nbs.length === 0) {
        const [x, y] = pos(v);
        ctx.beginPath();
        ctx.arc(x, y, lw * 0.6, 0, Math.PI * 2);
        ctx.fillStyle = stroke;
        ctx.fill();
      }
  }
  ctx.restore();
}

// ------------------------------------------------------------------------------------------ ring relief
const ringCache = new Map<number, HTMLCanvasElement>();
/** Margin (tile units) between the outer edge of the ring and the canvas edge, for labels. */
export const RING_MARGIN = 13;
export const ringScale = (n: number) => n / 2 / (R_OUT + RING_MARGIN);
export function ringPoint(tile: number, n: number): [number, number] {
  const [x, y] = tileCenter(tile);
  const s = ringScale(n);
  return [n / 2 + x * s, n / 2 + y * s];
}

/** The whole ring world from above: six copies of the region template joined by the passes, around a central sea. */
export function ringRelief(tpl: Template, n: number): HTMLCanvasElement {
  const hit = ringCache.get(n);
  if (hit) return hit;
  const cv = document.createElement('canvas');
  cv.width = cv.height = n;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(n, n);
  const s = ringScale(n);
  const TAU = Math.PI * 2;
  const sample = (x: number, y: number): { kind: 0 | 1 | 2 | 3; gx: number; gy: number } => {
    // kind 0 outside, 1 region, 2 link, 3 central sea
    const r = Math.hypot(x, y);
    const row = R_OUT - r;
    if (row < 0) return { kind: 0, gx: 0, gy: 0 };
    if (row > S) return { kind: 3, gx: 0, gy: 0 };
    let a = Math.atan2(y, x) - THETA0;
    a = ((a % TAU) + TAU) % TAU;
    const u = a / DTHETA;
    const k = Math.floor(u / (S + LL));
    const col = u - k * (S + LL);
    if (col < S) return { kind: 1, gx: col - 0.5, gy: row - 0.5 };
    const j = col - S,
      i = row - 14;
    if (i >= 0 && i < LW) return { kind: 2, gx: j - 0.5, gy: i - 0.5 };
    return { kind: 0, gx: 0, gy: 0 };
  };
  const elevAt = (x: number, y: number): number => {
    const p = sample(x, y);
    if (p.kind === 1) {
      const [wx, wy] = warp(p.gx, p.gy);
      return bicubic(tpl.elev, S, S, wx, wy) + detail(p.gx, p.gy);
    }
    if (p.kind === 2) return bicubic(tpl.linkElev, LL, LW, p.gx, p.gy, true) + detail(p.gx + 40, p.gy);
    return tpl.minE;
  };
  // elevation per pixel first, slopes from neighbouring pixels
  const E = new Float32Array(n * n);
  const K = new Uint8Array(n * n);
  const GX = new Float32Array(n * n),
    GY = new Float32Array(n * n);
  for (let py = 0; py < n; py++)
    for (let px = 0; px < n; px++) {
      const x = (px + 0.5 - n / 2) / s,
        y = (py + 0.5 - n / 2) / s;
      const p = sample(x, y);
      const i = py * n + px;
      K[i] = p.kind;
      if (p.kind === 1 || p.kind === 2) {
        E[i] = elevAt(x, y);
        GX[i] = p.gx;
        GY[i] = p.gy;
      } else E[i] = tpl.minE;
    }
  const step = 1 / s; // tile units per pixel
  for (let py = 0; py < n; py++) {
    for (let px = 0; px < n; px++) {
      const i = py * n + px;
      const kind = K[i]!;
      const o = i * 4;
      if (kind === 0) continue;
      if (kind === 3) {
        const x = (px + 0.5 - n / 2) / s,
          y = (py + 0.5 - n / 2) / s;
        const r = Math.hypot(x, y) / (R_OUT - S);
        const k = 0.55 + 0.45 * r;
        img.data[o] = WATER_DEEP[0] * k;
        img.data[o + 1] = WATER_DEEP[1] * k;
        img.data[o + 2] = WATER_DEEP[2] * k;
        img.data[o + 3] = 255;
        continue;
      }
      const e = E[i]!;
      const ex0 = K[i - 1] === kind ? E[i - 1]! : e,
        ex1 = K[i + 1] === kind ? E[i + 1]! : e;
      const ey0 = K[i - n] === kind ? E[i - n]! : e,
        ey1 = K[i + n] === kind ? E[i + n]! : e;
      const dx = (ex1 - ex0) / (2 * step),
        dy = (ey1 - ey0) / (2 * step);
      const [wx, wy] = warp(GX[i]!, GY[i]!);
      const t = kind === 1 ? terrainAt(tpl.col, tpl.wat, S, S, wx, wy) : terrainAt(tpl.linkCol, tpl.linkWat, LL, LW, wx, wy, true);
      shade(t.c, t.water, e, dx, dy, tpl.minE, tpl.maxE, img.data, o);
    }
  }
  ctx.putImageData(img, 0, 0);
  ringCache.set(n, cv);
  return cv;
}

// ------------------------------------------------------------------------------------------ textures
const grains = new Map<string, Promise<HTMLImageElement | null>>();
/** A CC0 aerial texture from public/assets/terrain (Poly Haven), or null if it cannot load. */
export function loadGrain(name = 'aerial_grass_rock'): Promise<HTMLImageElement | null> {
  let p = grains.get(name);
  if (!p) {
    p = new Promise((res) => {
      const im = new Image();
      im.decoding = 'async';
      im.onload = () => res(im);
      im.onerror = () => res(null);
      im.src = `${import.meta.env.BASE_URL}assets/terrain/${name}_diff.webp`;
    });
    grains.set(name, p);
  }
  return p;
}

/** Region-local grid position [x, y] (0..32) of a region tile index. */
export function localXY(tile: number): [number, number] {
  const local = tile % (S * S);
  return [local % S, Math.floor(local / S)];
}
