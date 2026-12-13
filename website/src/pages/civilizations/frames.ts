// Monthly DRISHTI frames (derived views of the recorded state), loaded a decade file at a time and kept for
// synchronous drawing. A frame is never interpolated: a month without its decade loaded yet draws nothing new.

import { useCallback, useEffect, useState } from 'react';
import { load, runPath, type FrameDecade } from '../../lib/data';
import type { RunId } from '../../lib/runs';
import { LAST_MONTH } from './clock';

export interface MonthFrame {
  month: number;
  t: number;
  /** [settlementIndex, tile, people, households, food, rationing, structures[]] */
  settlements: FrameDecade['settlements'][number];
  /** flattened [tile, activity, people]* */
  presence: number[];
  /** per region [population, food, households, institutions, techs] */
  regions: FrameDecade['regions'][number];
  linksOpen: boolean;
}

const store = new Map<string, FrameDecade>();
const pending = new Map<string, Promise<void>>();
const key = (run: RunId, d: number) => `${run}/${d}`;

function fetchDecade(run: RunId, d: number): Promise<void> {
  const k = key(run, d);
  if (store.has(k)) return Promise.resolve();
  let p = pending.get(k);
  if (!p) {
    p = load<FrameDecade>(runPath(run, `frames/d${d}.json`)).then(
      (data) => {
        store.set(k, data);
        pending.delete(k);
      },
      () => {
        pending.delete(k);
      },
    );
    pending.set(k, p);
  }
  return p;
}

export function frameAt(run: RunId, month: number): MonthFrame | null {
  const m = Math.max(0, Math.min(LAST_MONTH, Math.round(month)));
  const d = Math.floor(m / 120);
  const data = store.get(key(run, d));
  if (!data) return null;
  const i = m - d * 120;
  if (i >= data.t.length) return null;
  return {
    month: m,
    t: data.t[i]!,
    settlements: data.settlements[i] ?? [],
    presence: data.presence[i] ?? [],
    regions: data.regions[i] ?? [],
    linksOpen: !!data.links_open[i],
  };
}

/**
 * Frames for some runs: `ensure(month)` loads the decade of that month and the next one; `version` changes whenever a
 * decade arrives so views can redraw.
 */
export function useFrames(runs: RunId[]) {
  const [version, setVersion] = useState(0);
  const runKey = runs.join('|');
  const ensure = useCallback(
    (month: number) => {
      const d = Math.floor(Math.max(0, Math.min(LAST_MONTH, month)) / 120);
      for (const run of runKey.split('|') as RunId[]) {
        for (const dd of [d, d + 1]) {
          if (dd > 9 || store.has(key(run, dd))) continue;
          void fetchDecade(run, dd).then(() => setVersion((v) => v + 1));
        }
      }
    },
    [runKey],
  );
  useEffect(() => {
    // a newly chosen pair starts with whatever is already cached
    setVersion((v) => v + 1);
  }, [runKey]);
  return { ensure, version };
}

/** Is the frame of this month loaded for every run? */
export function framesReady(runs: RunId[], month: number): boolean {
  return runs.every((r) => store.has(key(r, Math.floor(Math.max(0, Math.min(LAST_MONTH, month)) / 120))));
}
