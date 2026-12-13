// The century dial on the home page: choose a world, then drag (or play) through its hundred recorded years. The
// track is the world's recorded population, year by year; the readouts come from the recorded monthly frames.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useData, runPath, totalPopulation, type RunData } from '../../lib/data';
import { RUN_BY_ID, type RunId } from '../../lib/runs';
import { fmt, yearOf } from '../../lib/format';
import { MONTHS, useFrame } from '../../three/worldData';

export const DIAL_RUNS: RunId[] = ['v3-chronicles-002', 'v3-null-hybrid', 'v3-chronicles-local'];
export const END = MONTHS - 1;

/** Month-by-month playback: whole recorded months only, at a steady rate; stops at the end of the century. */
export function useCenturyPlayback(initialMonth: number, monthsPerSecond = 15) {
  const [month, setMonth] = useState(initialMonth);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    const tick = (now: number) => {
      acc += ((now - last) / 1000) * monthsPerSecond;
      last = now;
      if (acc >= 1) {
        const step = Math.floor(acc);
        acc -= step;
        setMonth((m) => {
          const n = m + step;
          if (n >= END) {
            setPlaying(false);
            return END;
          }
          return n;
        });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, monthsPerSecond]);
  return { month, setMonth, playing, setPlaying };
}

function Spark({ values, month }: { values: number[]; month: number }) {
  const W = 1000;
  const H = 120;
  const max = Math.max(1, ...values);
  const pts = values.map((v, i) => [(i / (values.length - 1)) * W, H - (v / max) * (H - 8)] as const);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('');
  const area = `${line}L${W},${H}L0,${H}Z`;
  const x = (month / END) * W;
  return (
    <svg className="dial-spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <clipPath id="dial-past">
          <rect x="0" y="0" width={x} height={H} />
        </clipPath>
      </defs>
      <path d={area} className="spark-area" />
      <path d={area} className="spark-area past" clipPath="url(#dial-past)" />
      <path d={line} className="spark-line" vectorEffect="non-scaling-stroke" />
      <line x1={x} x2={x} y1={0} y2={H} className="spark-head" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function TimeDial({
  run,
  onRun,
  month,
  onMonth,
  playing,
  onPlaying,
  hidden,
}: {
  run: RunId;
  onRun: (r: RunId) => void;
  month: number;
  onMonth: (m: number) => void;
  playing: boolean;
  onPlaying: (p: boolean) => void;
  hidden?: boolean;
}) {
  const { data } = useData<RunData>(runPath(run, 'run.json'));
  const { frame } = useFrame(run, month);
  const totals = useMemo(() => (data ? totalPopulation(data) : []), [data]);
  const atEnd = month >= END && !!data;
  const alive = atEnd ? data!.end.total : frame ? frame.regions.reduce((a, r) => a + (r[0] ?? 0), 0) : null;
  const settlements = frame ? frame.settlements.length : null;
  const year = Math.min(100, yearOf(month * 30));
  const meta = RUN_BY_ID[run];
  const rangeRef = useRef<HTMLInputElement>(null);
  return (
    <div className={`time-dial${hidden ? ' is-hidden' : ''}`} role="group" aria-label="Travel through the recorded century" style={{ ['--c' as string]: meta.color }}>
      <div className="dial-top">
        <div className="dial-worlds" role="radiogroup" aria-label="World shown">
          {DIAL_RUNS.map((r) => (
            <button key={r} type="button" role="radio" aria-checked={r === run} className="dial-world" style={{ ['--c' as string]: RUN_BY_ID[r].color }} onClick={() => onRun(r)}>
              <span className="dw-code">{RUN_BY_ID[r].code}</span> {RUN_BY_ID[r].short}
            </button>
          ))}
        </div>
        <p className="dial-readout" aria-live="off">
          <span className="dr-year">
            Year <b>{year}</b>
          </span>
          <span className="dr-alive">
            <b>{fmt(alive)}</b> alive
          </span>
          <span className="dr-set">
            <b>{fmt(settlements)}</b> {settlements === 1 ? 'settlement' : 'settlements'}
          </span>
        </p>
      </div>
      <div className="dial-track">
        <button type="button" className="dial-play" onClick={() => onPlaying(!playing)} aria-pressed={playing} aria-label={playing ? 'Pause' : month >= END ? 'Replay the century' : 'Play the century'}>
          <span aria-hidden="true">{playing ? '❚❚' : month >= END ? '↺' : '▶'}</span>
        </button>
        <div className="dial-range">
          {totals.length > 0 && <Spark values={totals} month={month} />}
          <input
            ref={rangeRef}
            type="range"
            min={0}
            max={END}
            step={1}
            value={month}
            aria-label="Year"
            aria-valuetext={`Year ${year}: ${fmt(alive)} people alive in ${meta.title}`}
            onChange={(e) => {
              onPlaying(false);
              onMonth(Number(e.target.value));
            }}
          />
          <div className="dial-ticks" aria-hidden="true">
            {[0, 25, 50, 75, 100].map((y) => (
              <span key={y} style={{ left: `${y}%` }}>
                {y === 0 ? 'Day 0' : y}
              </span>
            ))}
            {totals.length > 0 && <span className="dial-max">peak {fmt(Math.max(...totals))}</span>}
          </div>
        </div>
      </div>
      <p className="dial-note">
        {meta.title} · population by year, recorded · {atEnd ? 'end state, day 36,000' : 'monthly frames'}
      </p>
    </div>
  );
}
