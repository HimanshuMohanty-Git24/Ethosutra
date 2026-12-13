// The opening exhibit of the Bovi page: her recorded line in the experiment beside the same founder in the neutral
// world, on the same scale, played forward through the century. Distance from the centre is time (the day each person
// was born); the angle is only a layout of family branches. Every thread joins a recorded parent to a recorded child
// inside her line; partners from outside the line are not drawn, and nothing is interpolated between records.

import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { useNavigate } from 'react-router';
import { stratify, tree, type HierarchyPointNode } from 'd3-hierarchy';
import { usePrefersReducedMotion } from '../../components/Bits';
import { Claim } from '../../components/Claim';
import { REGION_COLOR, RUN_BY_ID, type RunId } from '../../lib/runs';
import { fmt, yearOf } from '../../lib/format';
import { descendants, personPath, type PeopleArchive, type Person } from '../people/model';

const T_END = 36000;
const R = 440; // disc radius in viewBox units (viewBox is 1000 wide)
const R0 = 34; // the founder's own circle; the century starts here
const PLAY_SECONDS = 20;

/** Distance from the centre for a day of the century: early years get a little more room than late ones. */
export const radiusOf = (t: number) => R0 + (R - R0) * Math.pow(Math.min(1, Math.max(0, t) / T_END), 0.82);

interface GNode {
  p: Person;
  theta: number;
  r: number;
  x: number;
  y: number;
  primary: string | null;
  second: string | null;
}
interface GEdge {
  from: string;
  to: string;
  d: string;
  second: boolean;
}

const polar = (theta: number, r: number): [number, number] => [Math.cos(theta - Math.PI / 2) * r, Math.sin(theta - Math.PI / 2) * r];

function layoutLine(a: PeopleArchive, root: string) {
  const desc = descendants(a, root);
  const inLine = (id: string | null): id is string => !!id && (id === root || desc.has(id));
  const rows = [root, ...[...desc].sort((x, y) => a.byId.get(x)!.birthT - a.byId.get(y)!.birthT)].map((id) => {
    const p = a.byId.get(id)!;
    const parents = [p.pa, p.pb].filter(inLine);
    return { id, primary: id === root ? null : (parents[0] ?? root), second: parents[1] ?? null };
  });
  const h = stratify<(typeof rows)[number]>()
    .id((d) => d.id)
    .parentId((d) => d.primary)(rows);
  h.sort((x, y) => a.byId.get(x.data.id)!.birthT - a.byId.get(y.data.id)!.birthT);
  const laid = tree<(typeof rows)[number]>()
    .size([Math.PI * 2, 1])
    .separation((x, y) => (x.parent === y.parent ? 1 : 1.7) / Math.max(1, x.depth))(h);
  const nodes = new Map<string, GNode>();
  laid.each((n: HierarchyPointNode<(typeof rows)[number]>) => {
    const p = a.byId.get(n.data.id)!;
    const r = n.data.id === root ? 0 : radiusOf(p.birthT);
    const [x, y] = polar(n.x, r);
    nodes.set(n.data.id, { p, theta: n.x, r, x, y, primary: n.data.primary, second: n.data.second });
  });
  const link = (from: GNode, to: GNode) => {
    const rm = from.r + (to.r - from.r) * 0.55;
    // from the founder at the centre, threads leave straight outwards towards each child
    const [c1x, c1y] = polar(from.r === 0 ? to.theta : from.theta, from.r === 0 ? rm * 0.5 : rm);
    const [c2x, c2y] = polar(to.theta, rm);
    return `M${from.x.toFixed(1)},${from.y.toFixed(1)}C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${to.x.toFixed(1)},${to.y.toFixed(1)}`;
  };
  const edges: GEdge[] = [];
  for (const n of nodes.values()) {
    if (n.primary) edges.push({ from: n.primary, to: n.p.id, d: link(nodes.get(n.primary)!, n), second: false });
    if (n.second) edges.push({ from: n.second, to: n.p.id, d: link(nodes.get(n.second)!, n), second: true });
  }
  const ordered = [...nodes.values()].filter((n) => n.p.id !== root).sort((x, y) => x.p.birthT - y.p.birthT);
  return { nodes, edges, ordered, desc };
}

const Rings = memo(function Rings({ idPrefix }: { idPrefix: string }) {
  return (
    <g className="bf-rings" aria-hidden="true">
      {[25, 50, 75, 100].map((y) => {
        const r = radiusOf(y * 360);
        return (
          <g key={y}>
            <circle r={r} className="bf-ring" />
            <path id={`${idPrefix}-ring-${y}`} d={`M${-r},0 A${r},${r} 0 0 1 ${r},0`} fill="none" stroke="none" />
            <text className="bf-ring-label">
              <textPath href={`#${idPrefix}-ring-${y}`} startOffset="50%" textAnchor="middle">
                {y === 100 ? 'year 100 · the end' : `year ${y}`}
              </textPath>
            </text>
          </g>
        );
      })}
      <circle r={R0} className="bf-ring bf-ring-zero" />
    </g>
  );
});

/** The present of the animation, on its own small layer so the genealogy itself repaints only at births and deaths. */
function NowRing({ t }: { t: number }) {
  return (
    <svg className="bf-now-layer" viewBox="-500 -500 1000 1000" aria-hidden="true">
      {t > 0 && <circle r={radiusOf(t)} className="bf-now" />}
    </svg>
  );
}

type Line = ReturnType<typeof layoutLine>;
const stateOf = (p: Person, t: number) => (p.birthT > t ? 'unborn' : p.deathT === null || p.deathT > t ? 'alive' : 'dead');

/** Threads and people of the line as they stood at day tq (always the day of the latest birth or death shown). */
const LineLayer = memo(function LineLayer({
  line,
  tq,
  hover,
  slug,
  onOpen,
  onHover,
  describe,
}: {
  line: Line;
  tq: number;
  hover: string | null;
  slug: string;
  onOpen: (id: string, e: MouseEvent) => void;
  onHover: (id: string | null, leaving?: boolean) => void;
  describe: (p: Person) => string;
}) {
  return (
    <>
      <g className="bf-edges" aria-hidden="true">
        {line.edges.map((e) => {
          const s = stateOf(line.nodes.get(e.to)!.p, tq);
          if (s === 'unborn') return null;
          const lit = hover && (hover === e.to || hover === e.from);
          return <path key={`${e.from}>${e.to}`} d={e.d} pathLength={1} className={`bf-edge ${s}${e.second ? ' second' : ''}${lit ? ' lit' : ''}`} />;
        })}
      </g>
      <g className="bf-nodes">
        {line.ordered.map((n) => {
          const s = stateOf(n.p, tq);
          if (s === 'unborn') return null;
          return (
            <a
              key={n.p.id}
              href={personPath(slug, n.p.id)}
              className={`bf-node ${s}${hover === n.p.id ? ' hot' : ''}`}
              aria-label={describe(n.p)}
              onClick={(e) => onOpen(n.p.id, e)}
              onMouseEnter={() => onHover(n.p.id)}
              onMouseLeave={() => onHover(n.p.id, true)}
              onFocus={() => onHover(n.p.id)}
              onBlur={() => onHover(n.p.id, true)}
            >
              <circle cx={n.x} cy={n.y} r={14} className="bf-hit" />
              <circle cx={n.x} cy={n.y} r={s === 'alive' ? 5.2 : 3.6} className="bf-dot" />
            </a>
          );
        })}
      </g>
    </>
  );
});

export interface ButterflyProps {
  exp: PeopleArchive;
  neu: PeopleArchive;
  root: string;
  expRun: RunId;
  neuRun: RunId;
  expSlug: string;
  neuSlug: string;
  /** seek_partner as written in each world's day-120 reply */
  forkExp: boolean;
  forkNeu: boolean;
  /** people alive in the founder's region at the start of each elapsed year 0..100, per world */
  regionAliveExp: number[];
  regionAliveNeu: number[];
  /** no union was ever recorded for the founder in the neutral world */
  noUnionNeu: boolean;
}

export default function Butterfly(props: ButterflyProps) {
  const { exp, neu, root, expRun, neuRun, expSlug, neuSlug } = props;
  const navigate = useNavigate();
  const reduced = usePrefersReducedMotion();
  const line = useMemo(() => layoutLine(exp, root), [exp, root]);
  const founderE = exp.byId.get(root)!;
  const founderN = neu.byId.get(root)!;
  const region = founderE.region;

  const [year, setYear] = useState(() => (reduced ? 100 : 0));
  const [playing, setPlaying] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const started = useRef(false);
  const stage = useRef<HTMLDivElement>(null);
  const raf = useRef(0);

  // play once when the exhibit first comes into view (never under reduced motion)
  useEffect(() => {
    const el = stage.current;
    if (!el || reduced) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting && !started.current) {
          started.current = true;
          setYear(0);
          setPlaying(true);
        }
      },
      { threshold: 0.35 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [reduced]);
  useEffect(() => {
    if (reduced) setPlaying(false);
  }, [reduced]);

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.4, (now - last) / 1000);
      last = now;
      setYear((y) => {
        const next = y + (dt * 100) / PLAY_SECONDS;
        if (next >= 100) {
          setPlaying(false);
          return 100;
        }
        return next;
      });
      raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf.current);
  }, [playing]);

  const t = year * 360;
  // every day on which the drawing of the line changes: a birth or a death in it
  const changes = useMemo(() => {
    const ts = new Set<number>();
    for (const n of line.ordered) {
      ts.add(n.p.birthT);
      if (n.p.deathT !== null) ts.add(n.p.deathT);
    }
    return [...ts].sort((a, b) => a - b);
  }, [line]);
  const tq = useMemo(() => {
    let lo = -1;
    let hi = changes.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (changes[mid]! <= t) lo = mid;
      else hi = mid - 1;
    }
    return lo >= 0 ? changes[lo]! : -Infinity;
  }, [changes, t]);
  const stateAt = useCallback((p: Person) => stateOf(p, tq), [tq]);

  const counts = useMemo(() => {
    let born = 0;
    let alive = 0;
    for (const n of line.ordered) {
      const s = stateAt(n.p);
      if (s !== 'unborn') born++;
      if (s === 'alive') alive++;
    }
    const yi = Math.min(100, Math.floor(year + 1e-6));
    return { born, alive, regionE: props.regionAliveExp[yi] ?? 0, regionN: props.regionAliveNeu[yi] ?? 0 };
  }, [line, stateAt, year, props.regionAliveExp, props.regionAliveNeu]);

  const childTicks = useMemo(() => (exp.kids.get(root) ?? []).map((id) => exp.byId.get(id)!.birthT / 360), [exp, root]);
  const hovered = hover ? line.nodes.get(hover) : null;
  const nameOf = useCallback((id: string | null) => (id ? (exp.byId.get(id)?.name ?? id) : null), [exp]);
  const open = useCallback(
    (id: string, e?: { preventDefault: () => void }) => {
      e?.preventDefault();
      navigate(personPath(expSlug, id));
    },
    [navigate, expSlug],
  );
  const onHover = useCallback((id: string | null, leaving?: boolean) => setHover((h) => (leaving ? (h === id ? null : h) : id)), []);
  const lifeText = useCallback(
    (p: Person) =>
      `${p.name}, born year ${yearOf(Math.max(0, p.birthT))}, ${p.deathT === null ? 'alive at the end' : `died year ${yearOf(p.deathT)}`}, child of ${[p.pa, p.pb]
        .map(nameOf)
        .filter(Boolean)
        .join(' and ')}`,
    [nameOf],
  );

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === ' ' && e.target === e.currentTarget) {
      e.preventDefault();
      setPlaying((p) => !p);
    }
  };

  const founderState = (p: Person) => (p.deathT !== null && p.deathT <= t ? 'dead' : 'alive');
  const yLabel = year >= 100 ? 'End of year 100' : year < 0.34 ? `Day ${Math.round(year * 360)}` : `Year ${Math.floor(year) + 1}`;

  return (
    <div className="bf" ref={stage} onKeyDown={onKey}>
      <div className="bf-stage">
        <figure className="bf-world bf-exp" style={{ ['--c' as string]: RUN_BY_ID[expRun].color }}>
          <div className="bf-disc">
            <figcaption className="bf-cap">
              <span className="bf-code">{RUN_BY_ID[expRun].code}</span>
              <span className="bf-title">{RUN_BY_ID[expRun].title}</span>
            </figcaption>
            <p className="bf-fork">
              day 120
              <br />
              seek_partner <b className={props.forkExp ? 'yes' : 'no'}>{String(props.forkExp)}</b>
            </p>
            <svg viewBox="-500 -500 1000 1000" role="group" aria-label={`Bovi's descendants in ${RUN_BY_ID[expRun].title}, born by ${yLabel.toLowerCase()}: ${counts.born}, of whom ${counts.alive} alive`}>
              <Rings idPrefix="bfe" />
              <LineLayer line={line} tq={tq} hover={hover} slug={expSlug} onOpen={open} onHover={onHover} describe={lifeText} />
              <a href={personPath(expSlug, root)} className={`bf-root ${founderState(founderE)}`} onClick={(e) => open(root, e)} aria-label={`${founderE.name}, founder of ${region}, ${founderE.deathT === null ? 'alive at the end' : `died year ${yearOf(founderE.deathT)}`}`}>
                <circle r={R0 - 12} style={{ stroke: REGION_COLOR[region] }} />
                <text y={5} textAnchor="middle">
                  {founderE.name}
                </text>
              </a>
            </svg>
            <NowRing t={t} />
            {hovered && (
              <div className="bf-tip" style={{ left: `${50 + hovered.x / 10}%`, top: `${50 + hovered.y / 10}%` }} role="status">
                <b>{hovered.p.name}</b> <code>{hovered.p.id}</code>
                <span>
                  Born year {yearOf(Math.max(0, hovered.p.birthT))} · {hovered.p.deathT === null ? 'alive at the end' : `died year ${yearOf(hovered.p.deathT)}, aged ${hovered.p.age}`}
                </span>
                <span>Parents: {[hovered.p.pa, hovered.p.pb].map(nameOf).filter(Boolean).join(' & ') || 'not recorded'}</span>
                <span>
                  Generation {hovered.p.gen} · {hovered.p.children} {hovered.p.children === 1 ? 'child' : 'children'}
                </span>
              </div>
            )}
            <dl className="bf-counts">
            <div className="bf-big">
              <dt>descendants alive</dt>
              <dd className="numeral">{fmt(counts.alive)}</dd>
            </div>
            <div>
              <dt>born so far</dt>
              <dd className="numeral">{fmt(counts.born)}</dd>
            </div>
            <div>
              <dt>alive in {region}</dt>
              <dd className="numeral">{fmt(counts.regionE)}</dd>
            </div>
            </dl>
          </div>
        </figure>

        <figure className="bf-world bf-neu" style={{ ['--c' as string]: RUN_BY_ID[neuRun].color }}>
          <div className="bf-disc">
            <figcaption className="bf-cap">
              <span className="bf-code">{RUN_BY_ID[neuRun].code}</span>
              <span className="bf-title">{RUN_BY_ID[neuRun].title}</span>
            </figcaption>
            <p className="bf-fork">
              day 120
              <br />
              seek_partner <b className={props.forkNeu ? 'yes' : 'no'}>{String(props.forkNeu)}</b>
            </p>
            <svg viewBox="-500 -500 1000 1000" role="group" aria-label={`Bovi in ${RUN_BY_ID[neuRun].title}: no descendants`}>
              <Rings idPrefix="bfn" />
              {props.noUnionNeu && year > 1.5 && (
                <text className="bf-absence" y={radiusOf(36000 * 0.36)} textAnchor="middle">
                  no union recorded · no children
                </text>
              )}
              <a href={personPath(neuSlug, root)} className={`bf-root ${founderState(founderN)}`} onClick={(e) => { e.preventDefault(); navigate(personPath(neuSlug, root)); }} aria-label={`${founderN.name} in the neutral world, ${founderN.deathT === null ? 'alive at the end' : `died year ${yearOf(founderN.deathT)}`}`}>
                <circle r={R0 - 12} style={{ stroke: REGION_COLOR[region] }} />
                <text y={5} textAnchor="middle">
                  {founderN.name}
                </text>
              </a>
            </svg>
            <NowRing t={t} />
            <dl className="bf-counts">
            <div className="bf-big">
              <dt>descendants alive</dt>
              <dd className="numeral">0</dd>
            </div>
            <div>
              <dt>born so far</dt>
              <dd className="numeral">0</dd>
            </div>
            <div>
              <dt>alive in {region}</dt>
              <dd className="numeral">{fmt(counts.regionN)}</dd>
            </div>
            </dl>
          </div>
        </figure>
      </div>

      <div className="bf-controls">
        <button type="button" className="bf-play" onClick={() => {
          if (!playing && year >= 100) setYear(0);
          setPlaying(!playing);
        }} aria-label={playing ? 'Pause the century' : year >= 100 ? 'Replay the century' : 'Play the century'}>
          <span aria-hidden="true">{playing ? '❚❚' : year >= 100 ? '↻' : '▶'}</span>
        </button>
        <div className="bf-scrub">
          <div className="bf-ticks" aria-hidden="true">
            {childTicks.map((y, i) => (
              <span key={i} className="bf-tick child" style={{ left: `${y}%` }} title={`A child of Bovi is born, year ${Math.floor(y) + 1}`} />
            ))}
            <span className="bf-tick fork" style={{ left: `${120 / 360}%` }} title="Day 120: the fork" />
            {founderE.deathT !== null && <span className="bf-tick death e" style={{ left: `${founderE.deathT / 360}%` }} />}
            {founderN.deathT !== null && <span className="bf-tick death n" style={{ left: `${founderN.deathT / 360}%` }} />}
          </div>
          <input
            type="range"
            min={0}
            max={100}
            step={0.25}
            value={year}
            aria-label="Year"
            aria-valuetext={yLabel}
            onChange={(e) => {
              setPlaying(false);
              setYear(Number(e.target.value));
            }}
          />
          <div className="bf-axis" aria-hidden="true">
            <span>day 0</span>
            <span>25</span>
            <span>50</span>
            <span>75</span>
            <span>100</span>
          </div>
        </div>
        <output className="bf-year" aria-live={playing ? 'off' : 'polite'}>
          {yLabel}
        </output>
      </div>
      <p className="bf-note micro">
        <Claim kind="recorded" compact /> Parent links, birth and death days from each run’s final checkpoint.{' '}
        <Claim kind="artistic" compact label="Layout" /> Distance from the centre is the day of birth; the angle only separates family branches. Threads join
        recorded parents and children inside her line; partners from outside it are not drawn. Gold: alive at the year shown.
      </p>
    </div>
  );
}
