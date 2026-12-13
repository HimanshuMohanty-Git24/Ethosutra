// Photographic detail for the ring world: CC0 aerial ground textures from Poly Haven (see public/assets/credits.json),
// packed into two texture arrays (colour and normal), and the sky panoramas. Everything is loaded once per visit and
// shared by the home page and the atlas. The textures only add surface detail: each tile keeps the colour of its
// recorded terrain (or of the data layer on show), so the picture never says more than the record.

import * as THREE from 'three';

const ASSETS = `${import.meta.env.BASE_URL}assets/`;

/** Texture layers, in array order. */
export const TEX_LAYERS = ['aerial_sand', 'aerial_rocks_02', 'aerial_grass_rock', 'dirt_aerial_02', 'aerial_ground_rock', 'aerial_beach_01'] as const;
/** Recorded terrain (lib/world TERRAIN order: sea, lake, mountain, hills, forest, plains, fertile, marsh, highland) → layer. */
export const TERRAIN_LAYER = [0, 0, 1, 4, 2, 2, 2, 3, 4] as const;
export const COAST_LAYER = 5;
const SIZE = 512;

export interface TerrainTextures {
  diff: THREE.DataArrayTexture;
  nor: THREE.DataArrayTexture;
  /** mean linear colour of each colour layer, used to turn the photograph into relative detail */
  means: THREE.Vector3[];
}

function srgbToLinear(c: number): number {
  const x = c / 255;
  return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
}

async function pixels(url: string, ctx: CanvasRenderingContext2D): Promise<Uint8ClampedArray> {
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  await img.decode();
  ctx.clearRect(0, 0, SIZE, SIZE);
  ctx.drawImage(img, 0, 0, SIZE, SIZE);
  return ctx.getImageData(0, 0, SIZE, SIZE).data;
}

function arrayTexture(data: Uint8Array, layers: number, srgb: boolean): THREE.DataArrayTexture {
  const t = new THREE.DataArrayTexture(data, SIZE, SIZE, layers);
  t.format = THREE.RGBAFormat;
  t.type = THREE.UnsignedByteType;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

let terrainPromise: Promise<TerrainTextures> | null = null;

/** Load (once) the aerial colour and normal maps as two 512 px texture arrays. */
export function loadTerrainTextures(): Promise<TerrainTextures> {
  if (terrainPromise) return terrainPromise;
  terrainPromise = (async () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const n = TEX_LAYERS.length;
    const diff = new Uint8Array(SIZE * SIZE * 4 * n);
    const nor = new Uint8Array(SIZE * SIZE * 4 * n);
    const means: THREE.Vector3[] = [];
    for (let k = 0; k < n; k++) {
      const id = TEX_LAYERS[k]!;
      const d = await pixels(`${ASSETS}terrain/${id}_diff.webp`, ctx);
      diff.set(d, k * SIZE * SIZE * 4);
      let r = 0,
        g = 0,
        b = 0,
        c = 0;
      for (let i = 0; i < d.length; i += 4 * 7) {
        r += srgbToLinear(d[i]!);
        g += srgbToLinear(d[i + 1]!);
        b += srgbToLinear(d[i + 2]!);
        c++;
      }
      means.push(new THREE.Vector3(r / c, g / c, b / c));
      nor.set(await pixels(`${ASSETS}terrain/${id}_nor.webp`, ctx), k * SIZE * SIZE * 4);
    }
    return { diff: arrayTexture(diff, n, true), nor: arrayTexture(nor, n, false), means };
  })();
  terrainPromise.catch(() => (terrainPromise = null));
  return terrainPromise;
}

export interface SkyTextures {
  /** the Milky Way over a dark desert (Poly Haven 'Rogland Clear Night'), equirectangular */
  stars: THREE.Texture;
  /** a clear dusk sky (Poly Haven 'Qwantani Dusk 2 (Pure Sky)'), equirectangular */
  dusk: THREE.Texture;
}

let skyPromise: Promise<SkyTextures> | null = null;
const loader = () => new THREE.TextureLoader();

function panorama(t: THREE.Texture): THREE.Texture {
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  // no mipmaps: the panoramas are magnified on screen, and mipmaps would draw a seam where the longitude wraps
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  return t;
}

/** Load (once) the sky panoramas: 4k stars on large screens, 2k elsewhere; the smooth dusk sky is always 2k. */
export function loadSkyTextures(): Promise<SkyTextures> {
  if (skyPromise) return skyPromise;
  // the panorama is magnified several times on screen, so anything wider than a phone gets the 4k version
  const big = typeof window !== 'undefined' && window.innerWidth * Math.min(2, window.devicePixelRatio || 1) >= 1000;
  skyPromise = Promise.all([
    loader().loadAsync(`${ASSETS}sky/rogland_clear_night_${big ? '4k' : '2k'}.webp`),
    loader().loadAsync(`${ASSETS}sky/qwantani_dusk_2_puresky_2k.webp`),
  ]).then(([stars, dusk]) => ({ stars: panorama(stars), dusk: panorama(dusk) }));
  skyPromise.catch(() => (skyPromise = null));
  return skyPromise;
}

export const DUSK_HDR = `${ASSETS}sky/qwantani_dusk_2_puresky_1k.hdr`;
