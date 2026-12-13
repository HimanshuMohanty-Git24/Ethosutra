// Scroll-linked time for the Century. Each chapter covers a span of recorded time (CHAPTER_TIME); as the reader moves
// through a chapter, the clock advances through its span. The rail shows it beside the text on wide screens; a slim
// chronometer bar does the same on narrow ones. ScrollDraw reveals a time chart up to the reader's position.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { usePrefersReducedMotion } from '../../components/Bits';
import { CHAPTER_TIME } from './time';

export interface ScrollTime {
  chapter: string;
  x: number;
  world: (typeof CHAPTER_TIME)[number]['world'];
  note: string;
  /** reading progress through the whole story, 0..1 */
  progress: number;
  /** true once the chapters (not the opening) fill the screen */
  inStory: boolean;
}

export function useScrollTime(): ScrollTime {
  const [st, setSt] = useState<ScrollTime>({ chapter: CHAPTER_TIME[0]!.id, x: 0, world: 'experiment', note: CHAPTER_TIME[0]!.note, progress: 0, inStory: false });
  useEffect(() => {
    let raf = 0;
    const measure = () => {
      raf = 0;
      const mid = window.innerHeight * 0.45;
      const els = CHAPTER_TIME.map((c) => ({ c, el: document.getElementById(c.id) })).filter((e): e is { c: (typeof CHAPTER_TIME)[number]; el: HTMLElement } => !!e.el);
      if (!els.length) return;
      let pick = els[0]!;
      for (const e of els) if (e.el.getBoundingClientRect().top <= mid) pick = e;
      const r = pick.el.getBoundingClientRect();
      const p = Math.max(0, Math.min(1, (mid - r.top) / Math.max(1, r.height)));
      const first = els[0]!.el.getBoundingClientRect().top + window.scrollY;
      const lastEl = els[els.length - 1]!.el;
      const end = lastEl.getBoundingClientRect().bottom + window.scrollY - window.innerHeight;
      const progress = Math.max(0, Math.min(1, (window.scrollY - first + mid) / Math.max(1, end - first + mid)));
      const x = pick.c.from + (pick.c.to - pick.c.from) * p;
      const inStory = els[0]!.el.getBoundingClientRect().top < window.innerHeight * 0.55 && lastEl.getBoundingClientRect().bottom > window.innerHeight * 0.3;
      setSt((s) =>
        s.chapter === pick.c.id && s.inStory === inStory && Math.abs(s.x - x) < 0.05 && Math.abs(s.progress - progress) < 0.002
          ? s
          : { chapter: pick.c.id, x, world: pick.c.world, note: pick.c.note, progress, inStory },
      );
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener('scroll', on, { passive: true });
    window.addEventListener('resize', on);
    return () => {
      window.removeEventListener('scroll', on);
      window.removeEventListener('resize', on);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);
  return st;
}

export function clockLabel(st: ScrollTime): string {
  if (st.world === 'before') return 'Before day 1';
  if (st.x < 0.5) return 'Day 1';
  if (st.x >= 99.5) return 'Year 100';
  return `Year ${Math.round(st.x)}`;
}
const worldLabel = (w: ScrollTime['world']) =>
  w === 'neutral' ? 'the neutral world' : w === 'branch' ? 'the contact branch' : w === 'all' ? 'all four worlds' : w === 'before' ? 'universes A and A2' : 'the experiment';

export function TimeRail({ st, chapters, totals }: { st: ScrollTime; chapters: { id: string; num: string; title: string }[]; totals?: number[] }) {
  const H = 200;
  const yOf = (x: number) => (x / 100) * H;
  return (
    <nav className={`chapter-rail time-rail ${st.inStory ? 'shown' : ''}`} aria-label="Chapters">
      <div className="tr-clock" aria-hidden="true">
        <span className="tr-year">{clockLabel(st)}</span>
        <span className="tr-world">{worldLabel(st.world)}</span>
      </div>
      <svg className="tr-gauge" width={28} height={H + 16} viewBox={`0 -8 28 ${H + 16}`} aria-hidden="true">
        {totals && <path d={buildSpine(totals, H)} fill="var(--gold)" opacity={0.22} />}
        <line x1={14} x2={14} y1={0} y2={H} stroke="var(--line-2)" />
        {[0, 50, 100].map((v) => (
          <line key={v} x1={8} x2={20} y1={yOf(v)} y2={yOf(v)} stroke="var(--line-2)" />
        ))}
        {st.world !== 'before' && (
          <g transform={`translate(14 ${yOf(Math.max(0, Math.min(100, st.x)))})`}>
            <circle r={4.5} fill="var(--gold-2)" />
            <circle r={8} fill="none" stroke="var(--gold-2)" opacity={0.35} />
          </g>
        )}
      </svg>
      <ol>
        {chapters.map((c) => (
          <li key={c.id} className={st.chapter === c.id ? 'on' : ''}>
            <a href={`#${c.id}`} aria-current={st.chapter === c.id ? 'true' : undefined}>
              <span className="cr-num">{c.num}</span>
              <span className="cr-title">{c.title}</span>
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** A vertical silhouette of the century's population: time flows down. */
function buildSpine(totals: number[], H: number): string {
  const max = Math.max(...totals);
  const y = (i: number) => (i / (totals.length - 1)) * H;
  const right = totals.map((v, i) => `${(14 + (v / max) * 11).toFixed(2)} ${y(i).toFixed(2)}`);
  const left = totals.map((v, i) => `${(14 - (v / max) * 11).toFixed(2)} ${y(i).toFixed(2)}`).reverse();
  return `M ${right.join(' L ')} L ${left.join(' L ')} Z`;
}

export function Chronometer({ st, chapters }: { st: ScrollTime; chapters: { id: string; num: string; title: string }[] }) {
  const c = chapters.find((k) => k.id === st.chapter);
  return (
    <div className={`chronometer ${st.inStory ? 'shown' : ''}`} aria-hidden="true">
      <span className="cm-chapter">
        <span className="cm-num">{c?.num}</span> {c?.title}
      </span>
      <span className="cm-year">{clockLabel(st)}</span>
      <span className="cm-bar">
        <span style={{ transform: `scaleX(${st.progress})` }} />
      </span>
    </div>
  );
}

/** Reveals its child from left to right as it scrolls up to the middle of the screen: time charts draw forward
 * as the reader arrives. Fully visible at once under reduced motion, and to assistive technology always. */
export function ScrollDraw({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = usePrefersReducedMotion();
  const [p, setP] = useState(reduced ? 1 : 0);
  useEffect(() => {
    if (reduced) {
      setP(1);
      return;
    }
    let raf = 0;
    const measure = () => {
      raf = 0;
      const el = ref.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      const start = vh * 0.92;
      const end = vh * 0.62 - r.height / 2;
      const raw = Math.max(0, Math.min(1, (start - r.top) / Math.max(1, start - end)));
      const v = raw > 0.95 ? 1 : raw;
      setP((old) => (v >= 1 || Math.abs(old - v) > 0.004 ? Math.max(old, v) : old));
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener('scroll', on, { passive: true });
    window.addEventListener('resize', on);
    return () => {
      window.removeEventListener('scroll', on);
      window.removeEventListener('resize', on);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [reduced]);
  return (
    <div ref={ref} className="scroll-draw" style={p < 1 ? { clipPath: `inset(-12px ${((1 - p) * 92).toFixed(2)}% -12px 0)` } : undefined}>
      {children}
    </div>
  );
}
