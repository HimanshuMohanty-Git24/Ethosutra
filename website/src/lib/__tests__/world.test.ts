import { expect, it } from 'vitest';
import { DTHETA, LL, LW, N_TILES, R_IN, R_OUT, REGION_TILES, S, decodeMask, regionOfTile, tileCenter, tileRef, tileSector } from '../world';
import { tileAt } from '../../three/RingMap2D';

it('ring-world geometry: has the recorded tile count: six 32×32 regions and six 12×5 links', () => {
  expect(N_TILES).toBe(6 * S * S + 6 * LL * LW);
  expect(N_TILES).toBe(6504);
});

it('ring-world geometry: indexes regions as r*1024 + y*32 + x and links after them', () => {
  expect(tileRef(529)).toEqual({ kind: 'region', k: 0, x: 17, y: 16 }); // founding site of r1
  expect(tileRef(2 * REGION_TILES + 529)).toEqual({ kind: 'region', k: 2, x: 17, y: 16 });
  expect(tileRef(6 * REGION_TILES)).toEqual({ kind: 'link', k: 0, x: 0, y: 0 });
  expect(tileRef(N_TILES - 1)).toEqual({ kind: 'link', k: 5, x: LL - 1, y: LW - 1 });
  expect(regionOfTile(529)).toBe('r1');
  expect(regionOfTile(5 * REGION_TILES)).toBe('r6');
  expect(regionOfTile(6 * REGION_TILES + 3)).toBeNull();
});

it('ring-world geometry: places the outer ridge (y = 0) outside and the shore (y = 31) inside', () => {
  expect(tileSector(0).r1).toBeCloseTo(R_OUT);
  expect(tileSector(31 * S).r0).toBeCloseTo(R_IN);
});

it('ring-world geometry: keeps every tile inside its own angular cell', () => {
  for (const i of [0, 529, 1023, 1024, 6143, 6144, 6503]) {
    const s = tileSector(i);
    expect(s.a1 - s.a0).toBeCloseTo(DTHETA);
    expect(s.r1 - s.r0).toBeCloseTo(1);
  }
});

it('ring-world geometry: the 2D picker inverts the layout for every tile', () => {
  for (let i = 0; i < N_TILES; i++) {
    const [x, y] = tileCenter(i);
    expect(tileAt(x, y)).toBe(i);
  }
});

it('ring-world geometry: decodes little-endian known-land masks (bit i = tile i)', () => {
  const bytes = new Uint8Array(Math.ceil(N_TILES / 8));
  bytes[529 >> 3] |= 1 << (529 & 7);
  bytes[0] |= 1;
  const b64 = btoa(String.fromCharCode(...bytes));
  const m = decodeMask(b64);
  expect(m[0]).toBe(1);
  expect(m[529]).toBe(1);
  expect(m[528]).toBe(0);
  expect(m.reduce((a, b) => a + b, 0)).toBe(2);
});
