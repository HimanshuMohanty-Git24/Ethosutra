// A small external store for "the month of the century" shared by every view on a page. Canvases subscribe and redraw
// without re-rendering React; text readouts subscribe through useClock with a selector, so a playing century updates
// the year shown on a chart three times a second instead of re-rendering the page sixty times a second.

import { useEffect, useRef, useSyncExternalStore } from "react";

/** 1,200 monthly frames: month m is day 30·m; month 1199 is the last recorded frame (day 35,970). */
export const LAST_MONTH = 1199;

export class Clock {
  /** True once anything has moved, played, paused or re-speeded the clock: autoplay never overrides that. */
  touched = false;
  month: number;
  playing = false;
  /** simulated years per second of real time */
  speed: number;
  private listeners = new Set<() => void>();
  private raf = 0;
  private last = 0;
  private exact: number;
  private snapshot: { month: number; playing: boolean; speed: number };

  constructor(month = 0, speed = 3) {
    this.month = month;
    this.exact = month;
    this.speed = speed;
    this.snapshot = { month, playing: false, speed };
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  getSnapshot = () => this.snapshot;

  private emit() {
    this.snapshot = {
      month: this.month,
      playing: this.playing,
      speed: this.speed,
    };
    for (const fn of this.listeners) fn();
  }

  set(month: number) {
    this.touched = true;
    const m = Math.max(0, Math.min(LAST_MONTH, Math.round(month)));
    this.exact = m;
    if (m === this.month) return;
    this.month = m;
    this.emit();
  }
  /** Seek to the start of a year (0 = day 0, 100 = the last frame). */
  setYear(year: number) {
    this.set(year >= 100 ? LAST_MONTH : year * 12);
  }
  setSpeed(s: number) {
    this.touched = true;
    this.speed = s;
    this.emit();
  }

  play() {
    this.touched = true;
    if (this.playing) return;
    if (this.month >= LAST_MONTH) this.set(0);
    this.playing = true;
    this.last = 0;
    this.exact = this.month;
    this.emit();
    const tick = (now: number) => {
      if (!this.playing) return;
      if (this.last) {
        const dt = Math.min(0.1, (now - this.last) / 1000);
        this.exact = Math.min(LAST_MONTH, this.exact + dt * this.speed * 12);
        const m = Math.floor(this.exact);
        if (m !== this.month) {
          this.month = m;
          if (m >= LAST_MONTH) this.playing = false;
          this.emit();
        }
      }
      this.last = now;
      if (this.playing) this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }
  pause() {
    if (!this.playing) return;
    this.touched = true;
    this.playing = false;
    cancelAnimationFrame(this.raf);
    this.emit();
  }
  toggle() {
    if (this.playing) this.pause();
    else this.play();
  }
  dispose() {
    this.playing = false;
    cancelAnimationFrame(this.raf);
    this.listeners.clear();
  }
}

/** One clock per component instance, disposed on unmount. */
export function useClockInstance(month = 0, speed = 3): Clock {
  const ref = useRef<Clock | null>(null);
  if (!ref.current) ref.current = new Clock(month, speed);
  useEffect(() => {
    const c = ref.current!;
    return () => c.pause();
  }, []);
  return ref.current;
}

/** Subscribe to the clock; re-render only when the selected value changes. */
export function useClock<T>(
  clock: Clock,
  select: (s: { month: number; playing: boolean; speed: number }) => T,
): T {
  const cache = useRef<{ snap: unknown; value: T } | null>(null);
  const get = () => {
    const snap = clock.getSnapshot();
    const value = select(snap);
    if (cache.current && Object.is(cache.current.value, value))
      return cache.current.value;
    cache.current = { snap, value };
    return value;
  };
  return useSyncExternalStore(clock.subscribe, get, get);
}

/** Call fn on every clock change (for canvases), without re-rendering. */
export function useClockEffect(
  clock: Clock,
  fn: (month: number) => void,
  deps: unknown[],
) {
  const f = useRef(fn);
  f.current = fn;
  useEffect(() => {
    f.current(clock.month);
    return clock.subscribe(() => f.current(clock.month));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clock, ...deps]);
}

/** Year of the century shown for a month: 0 at day 0, then the year in progress (1..100). */
export const yearAtMonth = (m: number) =>
  m <= 0 ? 0 : Math.min(100, Math.floor(m / 12) + 1);
/** Fractional position on a 0..100 year axis (end of year N = N). */
export const axisAtMonth = (m: number) => (m >= LAST_MONTH ? 100 : m / 12);
export const SEASON = ["spring", "summer", "autumn", "winter"] as const;
export const seasonAtMonth = (m: number) => SEASON[Math.floor((m % 12) / 3)]!;
