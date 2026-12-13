// Terrain geometry and per-tile colouring for the ring world. Each recorded tile is drawn as a terraced prism whose
// height follows the recorded elevation, so the relief is the data at its native resolution (no interpolation).

import * as THREE from 'three';
import { N_TILES, TERRAIN, TERRAIN_COLOR, hexToRgb, regionOfTile, tileSector, type WorldTiles } from '../lib/world';
import { REGION_COLOR } from '../lib/runs';
import { TERRAIN_LAYER } from './textures';

export const WATER_Y = 0.32;
export const BASE_Y = -0.6;
/** Triangles per tile in the merged geometry (2 top + 8 walls); used to map a picked face back to its tile. */
export const TRIS_PER_TILE = 10;

export function tileHeight(w: WorldTiles, i: number): number {
  const t = w.terrain[i]!;
  if (t === 0 || t === 1) return 0.12; // sea and lake sit under the water plane
  const e = w.elevation[i]!;
  return 0.5 + (e / 1000) * 3.8;
}

const TERRAIN_RGB = TERRAIN.map((t) => hexToRgb(TERRAIN_COLOR[t]));

/** Base colour of every tile: terrain, lightly shaded by elevation, rivers drawn as a blue tint. */
export function baseColors(w: WorldTiles): Float32Array {
  const out = new Float32Array(N_TILES * 3);
  for (let i = 0; i < N_TILES; i++) {
    const t = w.terrain[i]!;
    const c = TERRAIN_RGB[t] ?? [0.3, 0.3, 0.3];
    const e = w.elevation[i]! / 1000;
    let k = t === 0 ? 1 : 0.84 + e * 0.32;
    // a faint per-tile variation so the model reads as hand-made, deterministic from the index
    k *= 0.96 + (((i * 2654435761) >>> 0) % 1000) / 1000 * 0.08;
    let [r, g, b] = [c[0] * k, c[1] * k, c[2] * k];
    if (w.river[i]) [r, g, b] = [r * 0.45 + 0.17, g * 0.45 + 0.33, b * 0.45 + 0.42];
    out[i * 3] = r;
    out[i * 3 + 1] = g;
    out[i * 3 + 2] = b;
  }
  return out;
}

/** Blend a colour into the tiles selected by `weight` (0..1 per tile). */
export function tint(colors: Float32Array, weight: (i: number) => number, rgb: [number, number, number] | ((i: number) => [number, number, number])) {
  for (let i = 0; i < N_TILES; i++) {
    const a = weight(i);
    if (a <= 0) continue;
    const c = typeof rgb === 'function' ? rgb(i) : rgb;
    colors[i * 3] = colors[i * 3]! * (1 - a) + c[0] * a;
    colors[i * 3 + 1] = colors[i * 3 + 1]! * (1 - a) + c[1] * a;
    colors[i * 3 + 2] = colors[i * 3 + 2]! * (1 - a) + c[2] * a;
  }
}

const REGION_RGB = Object.fromEntries(Object.entries(REGION_COLOR).map(([k, v]) => [k, hexToRgb(v)])) as Record<string, [number, number, number]>;
export function regionRgb(i: number): [number, number, number] {
  const r = regionOfTile(i);
  return r ? REGION_RGB[r]! : [0.6, 0.58, 0.5];
}
export { REGION_RGB };

/** Sequential ramp (single hue, dark → light) for magnitude layers: a green for fertility, an amber for stock. */
export function ramp(v: number, hue: 'green' | 'amber'): [number, number, number] {
  const x = Math.max(0, Math.min(1, v));
  const lo = hue === 'green' ? [0.1, 0.14, 0.1] : [0.14, 0.11, 0.07];
  const hi = hue === 'green' ? [0.62, 0.86, 0.46] : [0.98, 0.78, 0.38];
  return [lo[0]! + (hi[0]! - lo[0]!) * x, lo[1]! + (hi[1]! - lo[1]!) * x, lo[2]! + (hi[2]! - lo[2]!) * x];
}

/**
 * Build the merged terrain geometry: for each tile a top quad (2 triangles) and four walls (8 triangles), in tile
 * order, so faceIndex / 10 is the tile. Positions are x = cos(a)·r, z = sin(a)·r, y = height.
 */
export function buildTerrainGeometry(w: WorldTiles): { geometry: THREE.BufferGeometry; topIndex: Uint32Array } {
  const vertsPerTile = 4 + 16;
  const pos = new Float32Array(N_TILES * vertsPerTile * 3);
  const col = new Float32Array(N_TILES * vertsPerTile * 3);
  const idx = new Uint32Array(N_TILES * TRIS_PER_TILE * 3);
  // per vertex: the photographic layer of the tile's recorded terrain, and flags (1 river, 2 coast)
  const layer = new Float32Array(N_TILES * vertsPerTile);
  const flags = new Float32Array(N_TILES * vertsPerTile);
  const topIndex = new Uint32Array(N_TILES); // first vertex of each tile's top quad
  let v = 0;
  let f = 0;
  const put = (x: number, y: number, z: number) => {
    pos[v * 3] = x;
    pos[v * 3 + 1] = y;
    pos[v * 3 + 2] = z;
    return v++;
  };
  for (let i = 0; i < N_TILES; i++) {
    const { a0, a1, r0, r1 } = tileSector(i);
    const h = tileHeight(w, i);
    layer.fill(TERRAIN_LAYER[w.terrain[i]!] ?? 2, v, v + vertsPerTile);
    flags.fill((w.river[i] ? 1 : 0) + (w.coast[i] ? 2 : 0), v, v + vertsPerTile);
    const c0 = Math.cos(a0),
      s0 = Math.sin(a0),
      c1 = Math.cos(a1),
      s1 = Math.sin(a1);
    // corners: inner-start, inner-end, outer-end, outer-start
    const P = [
      [c0 * r0, s0 * r0],
      [c1 * r0, s1 * r0],
      [c1 * r1, s1 * r1],
      [c0 * r1, s0 * r1],
    ] as const;
    topIndex[i] = v;
    const t0 = put(P[0][0], h, P[0][1]);
    const t1 = put(P[1][0], h, P[1][1]);
    const t2 = put(P[2][0], h, P[2][1]);
    const t3 = put(P[3][0], h, P[3][1]);
    idx.set([t0, t1, t2, t0, t2, t3], f * 3); // counter-clockwise from above: normal +y
    f += 2;
    for (let e = 0; e < 4; e++) {
      const A = P[e]!,
        B = P[(e + 1) % 4]!;
      const q0 = put(A[0], h, A[1]);
      const q1 = put(B[0], h, B[1]);
      const q2 = put(B[0], BASE_Y, B[1]);
      const q3 = put(A[0], BASE_Y, A[1]);
      idx.set([q0, q2, q1, q0, q3, q2], f * 3); // outward-facing walls
      f += 2;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geometry.setAttribute('aLayer', new THREE.BufferAttribute(layer, 1));
  geometry.setAttribute('aFlags', new THREE.BufferAttribute(flags, 1));
  geometry.setIndex(new THREE.BufferAttribute(idx, 1));
  geometry.computeVertexNormals();
  return { geometry, topIndex };
}

/** Write per-tile colours into the geometry (top faces full colour, walls darker). */
export function applyColors(geometry: THREE.BufferGeometry, colors: Float32Array) {
  const attr = geometry.getAttribute('color') as THREE.BufferAttribute;
  const arr = attr.array as Float32Array;
  const vpt = 20;
  for (let i = 0; i < N_TILES; i++) {
    const r = colors[i * 3]!,
      g = colors[i * 3 + 1]!,
      b = colors[i * 3 + 2]!;
    const base = i * vpt * 3;
    for (let k = 0; k < 4; k++) {
      arr[base + k * 3] = r;
      arr[base + k * 3 + 1] = g;
      arr[base + k * 3 + 2] = b;
    }
    for (let k = 4; k < vpt; k++) {
      const top = (k - 4) % 4 < 2; // upper edge of a wall
      const d = top ? 0.62 : 0.22;
      arr[base + k * 3] = r * d;
      arr[base + k * 3 + 1] = g * d;
      arr[base + k * 3 + 2] = b * d;
    }
  }
  attr.needsUpdate = true;
}
