// Turns the recorded frames, tile layers and known-land masks into the marks and colours the world views draw.

import { useMemo } from 'react';
import { useData, runPath, type AtlasData, type FrameDecade, type KnownData, type RunData, type TilesData } from '../lib/data';
import { REGION_COLOR, type Region, type RunId } from '../lib/runs';
import { ACTIVITY_CODES, ACTIVITY_GROUP, ACTIVITY_GROUP_COLOR, N_TILES, REGION_IDS, decodeMask, expandAtlas, hexToRgb, regionOfTile, type WorldTiles } from '../lib/world';
import { baseColors, ramp, regionRgb, tint } from './terrain';
import type { PresenceMark, RouteMark, SettlementMark } from './WorldScene';

export const MONTHS = 1200;

export function useWorld(): { world: WorldTiles | undefined; atlas: AtlasData | undefined; base: Float32Array | undefined; error: Error | undefined } {
  const { data, error } = useData<AtlasData>('world/atlas.json');
  const world = useMemo(() => (data ? expandAtlas(data) : undefined), [data]);
  const base = useMemo(() => (world ? baseColors(world) : undefined), [world]);
  return { world, atlas: data, base, error };
}

export interface Frame {
  t: number;
  settlements: FrameDecade['settlements'][number];
  presence: number[];
  regions: FrameDecade['regions'][number];
  shocks: string[];
  linksOpen: boolean;
}

/** The recorded frame for a month (0..1199): loads the decade file it lives in. */
export function useFrame(run: RunId | null, month: number): { frame: Frame | null; loading: boolean; error: Error | undefined } {
  const m = Math.max(0, Math.min(MONTHS - 1, Math.round(month)));
  const decade = Math.floor(m / 120);
  const { data, loading, error } = useData<FrameDecade>(run ? runPath(run, `frames/d${decade}.json`) : null);
  const frame = useMemo(() => {
    if (!data) return null;
    const i = m - decade * 120;
    if (i < 0 || i >= data.t.length) return null;
    return {
      t: data.t[i]!,
      settlements: data.settlements[i] ?? [],
      presence: data.presence[i] ?? [],
      regions: data.regions[i] ?? [],
      shocks: data.shocks[i] ?? [],
      linksOpen: !!data.links_open[i],
    };
  }, [data, m, decade]);
  return { frame, loading, error };
}

export function settlementMarks(run: RunData | undefined, frame: Frame | null, selected?: string | null): SettlementMark[] {
  if (!frame) return [];
  return frame.settlements.map(([idx, tile, pop, households]) => {
    const s = run?.settlements[idx];
    const region = (s?.region ?? regionOfTile(tile) ?? 'r1') as Region;
    return { tile, pop, households, color: REGION_COLOR[region], selected: !!selected && s?.id === selected };
  });
}

export function presenceMarks(frame: Frame | null): PresenceMark[] {
  if (!frame) return [];
  const out: PresenceMark[] = [];
  const p = frame.presence;
  for (let i = 0; i + 2 < p.length; i += 3) {
    const tile = p[i]!,
      act = p[i + 1]!,
      count = p[i + 2]!;
    const a = ACTIVITY_CODES[act] ?? 'idle';
    out.push({ tile, count, color: ACTIVITY_GROUP_COLOR[ACTIVITY_GROUP[a]]!, slot: act });
  }
  return out;
}

/** Contact routes: settlement pairs of the recorded first meetings, drawn as arcs (the path itself is not recorded). */
export function contactRoutes(run: RunData | undefined, t: number): RouteMark[] {
  if (!run || !run.contact.first.length) return [];
  const byId = new Map(run.settlements.map((s) => [s.id, s]));
  return run.contact.first
    .filter((c) => c.t <= t && c.settlements.length === 2)
    .map((c) => ({ from: byId.get(c.settlements[0]!)?.tile ?? -1, to: byId.get(c.settlements[1]!)?.tile ?? -1, color: '#f0d9a6' }))
    .filter((r) => r.from >= 0 && r.to >= 0);
}

export type ColorLayer = 'terrain' | 'regions' | 'fertility' | 'stock' | 'known' | 'resources';

export interface LayerInputs {
  base: Float32Array;
  world: WorldTiles;
  layer: ColorLayer;
  regionTint?: boolean;
  year: number;
  tiles?: TilesData;
  known?: KnownData;
  knownRegion?: Region | 'all';
  dimExcept?: Region | null;
}

function yearIndex(years: number[], year: number): number {
  let k = 0;
  for (let i = 0; i < years.length; i++) if (years[i]! <= year) k = i;
  return k;
}

/** Compute the per-tile colours for the chosen layer at a given year. */
export function layerColors(p: LayerInputs): Float32Array {
  const c = new Float32Array(p.base);
  const land = (i: number) => p.world.terrain[i] !== 0 && p.world.terrain[i] !== 1;
  if (p.layer === 'regions' || p.regionTint) {
    tint(c, (i) => (land(i) && regionOfTile(i) ? (p.layer === 'regions' ? 0.62 : 0.16) : 0), regionRgb);
  }
  if (p.layer === 'fertility' && p.tiles) {
    // fertility: recorded base per tile, with the yearly recorded changes applied up to the chosen year
    const fert = new Float32Array(N_TILES);
    for (let i = 0; i < N_TILES; i++) fert[i] = p.world.baseFertility[i]!;
    for (const [tile, v] of p.tiles.fertility_base) fert[tile] = v;
    const k = yearIndex(p.tiles.year, p.year);
    for (let y = 0; y <= k; y++) for (const [tile, v] of p.tiles.fertility[y] ?? []) fert[tile] = v;
    tint(c, (i) => (land(i) ? 0.9 : 0), (i) => ramp(fert[i]! / 1000, 'green'));
  }
  if (p.layer === 'stock' && p.tiles) {
    const k = yearIndex(p.tiles.year, p.year);
    const s = p.tiles.stock[k] ?? '';
    tint(c, (i) => (land(i) ? 0.9 : 0), (i) => ramp(Number(s[i] ?? 0) / 9, 'amber'));
  }
  if (p.layer === 'known' && p.known) {
    const regions: Region[] = !p.knownRegion || p.knownRegion === 'all' ? REGION_IDS : [p.knownRegion];
    const seen = new Uint8Array(N_TILES);
    const owner = new Int8Array(N_TILES).fill(-1);
    regions.forEach((r) => {
      const changes = p.known!.regions[r] ?? [];
      let mask: string | null = null;
      for (const [yr, m] of changes) if (yr <= p.year) mask = m;
      if (!mask) return;
      const bits = decodeMask(mask, N_TILES);
      const ri = REGION_IDS.indexOf(r);
      for (let i = 0; i < N_TILES; i++)
        if (bits[i]) {
          seen[i] = seen[i]! + 1;
          owner[i] = owner[i] === -1 ? ri : owner[i]!;
        }
    });
    // unknown land is darkened; known land wears the colour of the region whose people know it
    for (let i = 0; i < N_TILES; i++) {
      if (!seen[i]) {
        c[i * 3] = c[i * 3]! * 0.28;
        c[i * 3 + 1] = c[i * 3 + 1]! * 0.28;
        c[i * 3 + 2] = c[i * 3 + 2]! * 0.3;
      } else {
        const rc = hexToRgb(REGION_COLOR[REGION_IDS[owner[i]!]!]);
        const a = seen[i]! > 1 ? 0.75 : 0.5;
        c[i * 3] = c[i * 3]! * (1 - a) + (seen[i]! > 1 ? 0.98 : rc[0]) * a;
        c[i * 3 + 1] = c[i * 3 + 1]! * (1 - a) + (seen[i]! > 1 ? 0.92 : rc[1]) * a;
        c[i * 3 + 2] = c[i * 3 + 2]! * (1 - a) + (seen[i]! > 1 ? 0.78 : rc[2]) * a;
      }
    }
  }
  if (p.layer === 'resources') {
    // recorded resource tiles: ore, clay, coast and rivers; everything else is quietened
    for (let i = 0; i < N_TILES; i++) {
      const w = p.world;
      const rgb: [number, number, number] | null = w.ore[i]
        ? [0.93, 0.42, 0.3]
        : w.clay[i]
          ? [0.86, 0.66, 0.42]
          : w.river[i]
            ? [0.42, 0.72, 0.92]
            : w.coast[i]
              ? [0.55, 0.85, 0.82]
              : null;
      if (rgb) {
        c[i * 3] = rgb[0];
        c[i * 3 + 1] = rgb[1];
        c[i * 3 + 2] = rgb[2];
      } else {
        c[i * 3] = c[i * 3]! * 0.45;
        c[i * 3 + 1] = c[i * 3 + 1]! * 0.45;
        c[i * 3 + 2] = c[i * 3 + 2]! * 0.47;
      }
    }
  }
  if (p.dimExcept) {
    const keep = p.dimExcept;
    for (let i = 0; i < N_TILES; i++)
      if (regionOfTile(i) !== keep) {
        c[i * 3] = c[i * 3]! * 0.4;
        c[i * 3 + 1] = c[i * 3 + 1]! * 0.4;
        c[i * 3 + 2] = c[i * 3 + 2]! * 0.42;
      }
  }
  return c;
}
