// The recorded world's geometry and the display mapping used by the atlas, the homepage and the 2D fallback.
//
// Recorded (atlas.json, rebuilt from seed 20261213 and hash-checked against every run): six identical 32 × 32
// regions in a ring, joined by six 12 × 5 mountain links. Tile i of region r is r*1024 + y*32 + x, with y = 0 the
// outer mountain edge and y = 31 the inner shore; link k joins region k's east pass (31, 16) to region k+1's west
// pass (0, 16).
//
// Display choice (artistic, labelled as such on every view): the ring is drawn as an annulus. Region columns map
// to angle and rows to radius, so outer tiles are drawn wider than inner ones. The inner sea beyond the three coast
// rows, and the dark water between the links, are not part of the simulated world.

import type { AtlasData } from './data';
import type { Region } from './runs';

export const ACTIVITY_CODES = [
  'idle',
  'child',
  'rest',
  'forage',
  'hunt',
  'fish',
  'farm',
  'herd',
  'woodcut',
  'quarry',
  'dig_clay',
  'mine',
  'build',
  'craft',
  'research',
  'teach',
  'explore',
  'care',
  'ritual',
  'duty',
] as const;
export type Activity = (typeof ACTIVITY_CODES)[number];

/** Activity groups used for the people layer (a reading aid; the codes are the engine's, views.py). */
export const ACTIVITY_GROUP: Record<Activity, 'food' | 'materials' | 'making' | 'learning' | 'home' | 'travel' | 'care'> = {
  idle: 'home',
  child: 'home',
  rest: 'home',
  forage: 'food',
  hunt: 'food',
  fish: 'food',
  farm: 'food',
  herd: 'food',
  woodcut: 'materials',
  quarry: 'materials',
  dig_clay: 'materials',
  mine: 'materials',
  build: 'making',
  craft: 'making',
  research: 'learning',
  teach: 'learning',
  explore: 'travel',
  care: 'care',
  ritual: 'care',
  duty: 'care',
};
export const ACTIVITY_GROUP_COLOR: Record<string, string> = {
  food: '#ffd36b',
  materials: '#ff9f5a',
  making: '#ff7b54',
  learning: '#7cc8ff',
  home: '#fff4dc',
  travel: '#ffffff',
  care: '#d9a3ff',
};

export const TERRAIN = ['sea', 'lake', 'mountain', 'hills', 'forest', 'plains', 'fertile', 'marsh', 'highland'] as const;
export type Terrain = (typeof TERRAIN)[number];

/** Terrain colours: a geological, desaturated palette (physical-model look, not a political map). */
export const TERRAIN_COLOR: Record<Terrain, string> = {
  sea: '#21404f',
  lake: '#2c5566',
  mountain: '#5d5b57',
  hills: '#77714f',
  forest: '#34502f',
  plains: '#7f8b50',
  fertile: '#5a8a3c',
  marsh: '#4b5b4a',
  highland: '#7a7466',
};

export const S = 32;
export const LL = 12;
export const LW = 5;
export const REGION_TILES = S * S;
export const N_TILES = 6 * REGION_TILES + 6 * LL * LW;

/** Angular units: 6 × (32 region columns + 12 link tiles) = 264 around the ring. */
export const UNITS = 6 * (S + LL);
export const DTHETA = (Math.PI * 2) / UNITS;
/** Radii in tile units: the pass row (y = 16) sits where a tile is square. */
export const R_MID = UNITS / (Math.PI * 2); // ≈ 42.0
export const R_OUT = R_MID + 16; // y = 0 outer edge
export const R_IN = R_OUT - S; // y = 31 inner edge
/** r1 is centred at the upper left (−120°, screen y down) and the regions follow clockwise: r2 upper right,
 * r3 right, r4 lower right, r5 lower left, r6 left. */
export const THETA0 = (-2 * Math.PI) / 3 - (S / 2) * DTHETA;

export interface TileRef {
  kind: 'region' | 'link';
  /** region index 0..5 (for links: the region the link starts from) */
  k: number;
  /** column (region) or position along the link */
  x: number;
  /** row (region) or position across the link */
  y: number;
}

export function tileRef(i: number): TileRef {
  if (i < 6 * REGION_TILES) {
    const k = Math.floor(i / REGION_TILES);
    const r = i % REGION_TILES;
    return { kind: 'region', k, x: r % S, y: Math.floor(r / S) };
  }
  const j = i - 6 * REGION_TILES;
  const k = Math.floor(j / (LL * LW));
  const r = j % (LL * LW);
  return { kind: 'link', k, x: Math.floor(r / LW), y: r % LW };
}

export const REGION_IDS: Region[] = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'];
export function regionOfTile(i: number): Region | null {
  return i < 6 * REGION_TILES ? REGION_IDS[Math.floor(i / REGION_TILES)]! : null;
}

/** Angular start (radians) and radial bounds of a tile in the display annulus. */
export function tileSector(i: number): { a0: number; a1: number; r0: number; r1: number } {
  const t = tileRef(i);
  if (t.kind === 'region') {
    const a0 = THETA0 + (t.k * (S + LL) + t.x) * DTHETA;
    return { a0, a1: a0 + DTHETA, r0: R_OUT - t.y - 1, r1: R_OUT - t.y };
  }
  // link rows are centred on the pass row y = 16 (rows 14..18)
  const a0 = THETA0 + (t.k * (S + LL) + S + t.x) * DTHETA;
  const yy = 14 + t.y;
  return { a0, a1: a0 + DTHETA, r0: R_OUT - yy - 1, r1: R_OUT - yy };
}

/** Planar centre of a tile in display units (x right, y down when drawn in 2D; z in 3D). */
export function tileCenter(i: number): [number, number] {
  const { a0, a1, r0, r1 } = tileSector(i);
  const a = (a0 + a1) / 2;
  const r = (r0 + r1) / 2;
  return [Math.cos(a) * r, Math.sin(a) * r];
}

/** Display angle at the centre of a region (for labels and camera focus). */
export function regionAngle(k: number): number {
  return THETA0 + (k * (S + LL) + S / 2) * DTHETA;
}

export interface WorldTiles {
  terrain: Uint8Array;
  elevation: Float32Array;
  baseFertility: Uint16Array;
  river: Uint8Array;
  coast: Uint8Array;
  ore: Uint8Array;
  clay: Uint8Array;
}

/** Expand the region and link templates into per-tile arrays for all 6,504 tiles. */
export function expandAtlas(a: AtlasData): WorldTiles {
  const n = N_TILES;
  const out: WorldTiles = {
    terrain: new Uint8Array(n),
    elevation: new Float32Array(n),
    baseFertility: new Uint16Array(n),
    river: new Uint8Array(n),
    coast: new Uint8Array(n),
    ore: new Uint8Array(n),
    clay: new Uint8Array(n),
  };
  for (let k = 0; k < 6; k++) {
    for (let r = 0; r < REGION_TILES; r++) {
      const i = k * REGION_TILES + r;
      out.terrain[i] = Number(a.region.terrain[r]);
      out.elevation[i] = a.region.elevation[r] ?? 0;
      out.baseFertility[i] = a.region.base_fertility[r] ?? 0;
      out.river[i] = a.region.river[r] === '1' ? 1 : 0;
      out.coast[i] = a.region.coast[r] === '1' ? 1 : 0;
      out.ore[i] = a.region.ore[r] === '1' ? 1 : 0;
      out.clay[i] = a.region.clay[r] === '1' ? 1 : 0;
    }
    for (let r = 0; r < LL * LW; r++) {
      const i = 6 * REGION_TILES + k * LL * LW + r;
      out.terrain[i] = Number(a.link.terrain[r]);
      out.elevation[i] = a.link.elevation[r] ?? 0;
      out.baseFertility[i] = a.link.base_fertility[r] ?? 0;
      out.river[i] = a.link.river[r] === '1' ? 1 : 0;
      out.ore[i] = a.link.ore[r] === '1' ? 1 : 0;
    }
  }
  return out;
}

/** Decode a base64 little-endian bitmask (bit i = tile i) into a boolean array. */
export function decodeMask(b64: string, n = N_TILES): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const byte = bin.charCodeAt(i >> 3);
    out[i] = (byte >> (i & 7)) & 1;
  }
  return out;
}

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
}
