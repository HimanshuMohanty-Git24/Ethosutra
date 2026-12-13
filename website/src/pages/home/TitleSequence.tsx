// A short opening over the world, once per visit: four recorded facts, then the page. Skippable, and skipped
// entirely when motion is reduced.

import { useEffect, useState } from 'react';

const KEY = 'ethosutra-intro-seen';

export const INTRO_LINES: { big: string; small?: string }[] = [
  { big: 'Day 0.', small: 'Season One · seed 20261213' },
  { big: 'Six lands, joined in a ring by mountain passes.' },
  { big: 'Twenty founders in each. The same land, six times.' },
  { big: 'One hundred years, recorded month by month.' },
];
const STEP = 1900;

export function introSeen(): boolean {
  try {
    return sessionStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

/** Plays the lines; calls onStep(i) as each appears and onDone() at the end or on skip. */
export function TitleSequence({ onStep, onDone }: { onStep: (i: number) => void; onDone: () => void }) {
  const [i, setI] = useState(0);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    onStep(i);
    const id = window.setTimeout(
      () => {
        if (i < INTRO_LINES.length - 1) setI(i + 1);
        else setLeaving(true);
      },
      i === 0 ? STEP + 500 : STEP,
    );
    return () => window.clearTimeout(id);
  }, [i, onStep]);
  useEffect(() => {
    if (!leaving) return;
    const id = window.setTimeout(finish, 900);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving]);
  function finish() {
    try {
      sessionStorage.setItem(KEY, '1');
    } catch {
      /* storage may be unavailable */
    }
    onDone();
  }
  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === 'Escape' && finish();
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const line = INTRO_LINES[i]!;
  return (
    <div className={`title-seq${leaving ? ' leaving' : ''}`}>
      <p className="ts-line" key={i} aria-live="polite">
        <span className="ts-big">{line.big}</span>
        {line.small && <span className="ts-small">{line.small}</span>}
      </p>
      <div className="ts-progress" aria-hidden="true">
        {INTRO_LINES.map((_, k) => (
          <span key={k} className={k <= i ? 'on' : ''} />
        ))}
      </div>
      <button type="button" className="ts-skip" onClick={finish}>
        Skip the opening <span aria-hidden="true">→</span>
      </button>
    </div>
  );
}
