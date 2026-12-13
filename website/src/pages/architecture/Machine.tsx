// The first viewport of /architecture: the hierarchy of the machine as one animated figure. Natural law at the top,
// the MANAS router, the local rules, Laya in shadow beside them, the language-model service levels behind the Codex CLI
// gateway, the policies they write, and the hash-chained record with its replay loop. Every number on the figure is a
// recorded total of the chosen world (run.json, conversations.json); the year clock and the sparks are drawn at each
// year's recorded rates, scaled down so they can be seen (one spark is not one decision).
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { usePrefersReducedMotion } from '../../components/Bits';
import { Claim } from '../../components/Claim';
import type { Manifest, Reply, RunData } from '../../lib/data';
import { fmt } from '../../lib/format';
import { RUNS, RUN_BY_ID, type RunId } from '../../lib/runs';
import { ADR } from '../lab/archmap';
import {
  TIERS,
  TIER_COLOR,
  TIER_INFO,
  extTier,
  localCount,
  requestsByYear,
  shadowAbstained,
  shadowCount,
  situationTotal,
  situationsByYear,
  tiersByYear,
  type Tier,
} from './routing';

// ------------------------------------------------------------------------------------------ geometry
type P = [number, number];
type Seg = [P, P, P, P];
const VB_W = 800;
const VB_H = 940;
const WORLD = { x: 30, y: 24, w: 700, h: 118 };
const MANAS: P = [380, 238];
const LOCAL = { x: 30, y: 350, w: 320, h: 128 };
const GATE = { x: 410, y: 340, w: 320, h: 76 };
const LAMP_Y = 488;
const LAMP_R = 30;
const LAMP_X: Record<Tier, number> = { luna: 452, terra: 542, sol: 632, astra: 722 };
const POLICY = { x: 410, y: 600, w: 320, h: 86 };
const LAYA = { x: 30, y: 566, w: 320, h: 120 };
const RECORD = { x: 30, y: 772, w: 700, h: 146 };

const bez = (s: Seg, t: number): P => {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return [a * s[0][0] + b * s[1][0] + c * s[2][0] + d * s[3][0], a * s[0][1] + b * s[1][1] + c * s[2][1] + d * s[3][1]];
};
const line = (a: P, b: P): Seg => [a, [a[0] + (b[0] - a[0]) / 3, a[1] + (b[1] - a[1]) / 3], [a[0] + (2 * (b[0] - a[0])) / 3, a[1] + (2 * (b[1] - a[1])) / 3], b];
const d = (s: Seg) => `M${s[0][0]},${s[0][1]} C${s[1][0]},${s[1][1]} ${s[2][0]},${s[2][1]} ${s[3][0]},${s[3][1]}`;

const M_TOP: P = [MANAS[0], MANAS[1] - 46];
const M_LEFT: P = [MANAS[0] - 50, MANAS[1]];
const M_RIGHT: P = [MANAS[0] + 50, MANAS[1]];
const S_TO_LOCAL: Seg = [M_LEFT, [270, 238], [190, 282], [190, 350]];
const GX = 690;
const S_TO_GATE: Seg = [M_RIGHT, [560, 238], [GX, 270], [GX, 340]];
const S_GATE_DOWN: Seg = line([GX, 340], [GX, 416]);
const sToLamp = (t: Tier): Seg => [
  [GX, 416],
  [GX, 444],
  [LAMP_X[t], 434],
  [LAMP_X[t], LAMP_Y - LAMP_R],
];
const sLampToPolicy = (t: Tier): Seg => [
  [LAMP_X[t], 566],
  [LAMP_X[t], 584],
  [570, 578],
  [570, POLICY.y],
];
const S_POLICY_TO_LOCAL: Seg = [
  [POLICY.x, 643],
  [376, 643],
  [384, 470],
  [LOCAL.x + LOCAL.w, 452],
];
const S_TO_LAYA: Seg = line([190, LOCAL.y + LOCAL.h], [190, LAYA.y]);
const S_REPLAY: Seg = [
  [RECORD.x + RECORD.w, 845],
  [792, 845],
  [792, 83],
  [WORLD.x + WORLD.w, 83],
];

// ------------------------------------------------------------------------------------------ node descriptions
type NodeId = 'world' | 'manas' | 'local' | 'laya' | 'gateway' | 'tiers' | 'policy' | 'record' | 'drishti' | 'replay';
interface NodeText {
  kicker: string;
  title: string;
  body: string;
  docs: { label: string; path: string }[];
}
const NODE_TEXT: Record<NodeId, NodeText> = {
  world: {
    kicker: 'Prakriti · the natural law',
    title: 'A deterministic world',
    body: 'Every change is an event; state holds only integers, so a hash means the same on any machine. Randomness is a hash of the seed and a namespace, with no generator state, so matched worlds get the same land and the same shocks. One integer day clock (a 360-day year) jumps from event to event, and hunger, growth, birth and death are computed in closed form. The law decides nothing: it raises situations.',
    docs: [
      { label: 'ADR 0001 events', path: ADR.events },
      { label: 'ADR 0002 randomness', path: ADR.rng },
      { label: 'ADR 0009 engine', path: ADR.engine },
    ],
  },
  manas: {
    kicker: 'MANAS · the router',
    title: 'Who should answer?',
    body: 'Each situation is scored from features that never see the curriculum: a category base plus ⌊(stakes − 50) / 4⌋ plus ⌊(novelty − 50) / 5⌋. MANAS picks the shallowest layer the score requires and the society’s envelope still allows. It reads only world state, so a resumed run routes exactly as an uninterrupted one.',
    docs: [{ label: 'ADR 0010 MANAS', path: ADR.manas }],
  },
  local: {
    kicker: 'Local policy · the rules',
    title: 'Ordinary life, by rule',
    body: 'The household planner and the social rules decide the weekly work, sharing, unions, moves, institutions and every situation not sent out. They carry out each person’s current policy. They read traits, policies and stores, never belief text.',
    docs: [
      { label: 'ADR 0010 layers', path: ADR.manas },
      { label: 'Final report §1', path: ADR.report },
    ],
  },
  laya: {
    kicker: 'Laya · in shadow',
    title: 'A scorer that decided nothing',
    body: 'Laya (convaiinnovations/laya, Apache-2.0) is a non-autoregressive decision model: a ModernBERT-large encoder with a head that scores the options of a multiple-choice question, run on the laptop’s CPU (421,293,827 parameters). It writes no free text. In its evaluation, its accept rate for a teaching varied by source tradition from 0.633 to 1.000, so belief stance ran in shadow: scored, recorded, never applied. It was allowed to act on conflict responses, but no conflict ever reached it: no authoritative decision in any run.',
    docs: [
      { label: 'ADR 0011 Laya', path: ADR.laya },
      { label: 'Laya evaluation', path: ADR.laya_eval },
      { label: 'Final report §7', path: `${ADR.report} §7` },
    ],
  },
  gateway: {
    kicker: 'Gateway · the Codex CLI',
    title: 'The only door to a language model',
    body: 'A request leaves the world only through the Codex CLI in its non-interactive mode. Each one is isolated: ephemeral, a read-only sandbox in an empty folder, web search off, the reply forced into a strict JSON schema. Calls are paced 24 seconds apart, two at a time, inside a fixed budget of 600 requests per run, and the run pauses rather than exceed it.',
    docs: [
      { label: 'ADR 0007 gateway', path: ADR.gateway },
      { label: 'ADR 0010 limits', path: ADR.manas },
    ],
  },
  tiers: {
    kicker: 'Service levels · four names',
    title: 'Luna, Terra, Sol, Astra',
    body: 'A higher score may use a deeper level, if the society’s share of it is not spent. Luna is gpt-5.6-luna at low effort (score ≥ 45); Terra is gpt-5.6-terra at low effort (≥ 60); Sol is gpt-5.6-sol at medium effort (≥ 75); Astra is the same Sol model at high effort (≥ 92), because no larger model was available. Every founder’s education used Luna, so all six curricula were taught at the same level. The records give no model sizes.',
    docs: [
      { label: 'ADR 0010 levels', path: ADR.manas },
      { label: 'Final report §1', path: ADR.report },
    ],
  },
  policy: {
    kicker: 'Policy · data, not code',
    title: 'A reply is never an action',
    body: 'The model writes a bounded personal policy: priorities, sharing, risk, authority, conflict style, when to reconsider, and free-text goals and commitments. It is parsed and checked against schemas, then carried out by the local rules for years. Invalid output falls back to a local decision, recorded as such.',
    docs: [{ label: 'ADR 0010 §4', path: ADR.manas }],
  },
  record: {
    kicker: 'The record · hash-chained',
    title: 'Nothing unrecorded',
    body: 'Every event is chained to the hash of the one before it. Every routed decision is stored with its prompt hash and raw output, Laya’s shadow scores beside it and labelled. Every year the full state is checkpointed with its hash. Nine integrity gates passed in all five worlds.',
    docs: [
      { label: 'ADR 0001 events', path: ADR.events },
      { label: 'Final report §2', path: `${ADR.report} §2` },
    ],
  },
  drishti: {
    kicker: 'DRISHTI · the observatory',
    title: 'Reads, never writes',
    body: 'The observatory opens the archive read-only, makes no inference and contacts no provider. Every answer is labelled recorded, interval or frame, and anything drawn between two frames is marked interpolated. This website follows the same rule.',
    docs: [{ label: 'ADR 0012 DRISHTI', path: ADR.drishti }],
  },
  replay: {
    kicker: 'Replay · from day 0',
    title: 'The century, again, exactly',
    body: 'A rerun from day 0 serves each recorded reply only when the rebuilt prompt’s hash matches, and refuses any new request. The Experiment was replayed for all 100 years with identical yearly state hashes.',
    docs: [
      { label: 'ADR 0010 §5', path: ADR.manas },
      { label: 'Final report §2', path: `${ADR.report} §2` },
    ],
  },
};

// ------------------------------------------------------------------------------------------ sparks
type Kind = 'local' | 'model' | 'laya';
interface Spark {
  kind: Kind;
  tier?: Tier;
  segs: Seg[];
  durs: number[];
  start: number;
  total: number;
}
const POOL = 150;
const YEAR_MS = 520;
const END_PAUSE_MS = 2600;

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

function sparksForYear(y: number, now: number, loc: number, req: number, tiers: Record<Tier, number>, shadow: boolean, rand: () => number): Spark[] {
  const out: Spark[] = [];
  const nLocal = loc > 0 ? Math.min(28, Math.max(1, Math.round(Math.sqrt(loc) / 1.3))) : 0;
  const cap = 24;
  const tierList: Tier[] = [];
  const tierTotal = TIERS.reduce((a, t) => a + tiers[t], 0);
  if (req > 0 && tierTotal > 0) {
    const scale = req > cap ? cap / req : 1;
    for (const t of TIERS) {
      const n = tiers[t] > 0 ? Math.max(1, Math.round(tiers[t] * scale)) : 0;
      for (let i = 0; i < n; i++) tierList.push(t);
    }
  }
  const from = (): Seg => {
    const x0 = WORLD.x + 90 + rand() * (WORLD.w - 180);
    return [[x0, WORLD.y + WORLD.h], [x0, 172], [MANAS[0], 160], M_TOP];
  };
  const into = (a: P, box: { x: number; y: number; w: number; h: number }): Seg => line(a, [box.x + 24 + rand() * (box.w - 48), box.y + 30 + rand() * (box.h - 50)]);
  for (let i = 0; i < nLocal; i++) {
    const j = (rand() - 0.5) * 80;
    const segs: Seg[] = [from(), line(M_TOP, M_LEFT), [S_TO_LOCAL[0], S_TO_LOCAL[1], S_TO_LOCAL[2], [190 + j, 350]], into([190 + j, 350], LOCAL)];
    const durs = [760, 220, 820, 700];
    out.push({ kind: 'local', segs, durs, start: now + rand() * YEAR_MS, total: durs.reduce((a, b) => a + b, 0) });
  }
  for (const t of tierList) {
    const segs: Seg[] = [from(), line(M_TOP, M_RIGHT), S_TO_GATE, S_GATE_DOWN, sToLamp(t), line([LAMP_X[t], LAMP_Y - LAMP_R], [LAMP_X[t], 566]), sLampToPolicy(t), S_POLICY_TO_LOCAL];
    const durs = [760, 220, 820, 380, 520, 260, 520, 1100];
    out.push({ kind: 'model', tier: t, segs, durs, start: now + rand() * YEAR_MS, total: durs.reduce((a, b) => a + b, 0) });
  }
  if (shadow && y % 2 === 0) {
    const segs: Seg[] = [S_TO_LAYA, into([190, LAYA.y], LAYA)];
    const durs = [900, 900];
    out.push({ kind: 'laya', segs, durs, start: now + rand() * YEAR_MS, total: 1800 });
  }
  return out;
}

// ------------------------------------------------------------------------------------------ component
export interface MachineProps {
  byId: Partial<Record<RunId, RunData>>;
  runId: RunId;
  setRunId: (id: RunId) => void;
  replies: Reply[] | undefined;
  manifest: Manifest | undefined;
  docLink: (path: string, label: string) => ReactNode;
  children?: ReactNode;
}

export function Machine({ byId, runId, setRunId, replies, manifest, docLink, children }: MachineProps) {
  const run = byId[runId];
  const reduced = usePrefersReducedMotion();
  const [sel, setSel] = useState<NodeId>('manas');
  const [year, setYear] = useState(1);
  const [playing, setPlaying] = useState(true);
  const [visible, setVisible] = useState(true);
  const figRef = useRef<HTMLDivElement>(null);
  const circles = useRef<(SVGCircleElement | null)[]>([]);
  const lamps = useRef<Partial<Record<Tier, SVGCircleElement | null>>>({});
  const blocks = useRef<SVGGElement>(null);
  const yearRef = useRef(1);
  const hybrid = RUN_BY_ID[runId].cognition === 'hybrid';

  const series = useMemo(() => {
    if (!run) return null;
    const sit = situationsByYear(run);
    const req = requestsByYear(run);
    const tby = replies && replies.length ? tiersByYear(replies.filter((r) => !r.branch_only || runId === 'v3-chronicles-002-contact')) : null;
    const total = { luna: extTier(run, 'luna'), terra: extTier(run, 'terra'), sol: extTier(run, 'sol'), astra: extTier(run, 'astra') };
    const sumT = TIERS.reduce((a, t) => a + total[t], 0);
    const tiersAt = (i: number): Record<Tier, number> => {
      if (tby) return { luna: tby.luna[i] ?? 0, terra: tby.terra[i] ?? 0, sol: tby.sol[i] ?? 0, astra: tby.astra[i] ?? 0 };
      // before the verbatim replies load: share the year's requests by the world's overall tier mix
      const r = req[i] ?? 0;
      return Object.fromEntries(TIERS.map((t) => [t, sumT ? Math.round((r * total[t]) / sumT) : 0])) as Record<Tier, number>;
    };
    const seqAt = (i: number) => Math.max(...Object.values(run.annual.summary_seq).map((xs) => xs[i] ?? 0));
    return { sit, req, tiersAt, exact: !!tby, seqAt };
  }, [run, replies, runId]);

  // pause the clock when the figure is off screen
  useEffect(() => {
    const el = figRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setVisible(!!e?.isIntersecting), { threshold: 0.05 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const animate = playing && visible && !reduced && !!series;

  useEffect(() => {
    if (!animate || !series || !run) return;
    let raf = 0;
    const pool = circles.current;
    const lampEls = lamps.current;
    const rand = rng(1213 + RUN_BY_ID[runId].code.charCodeAt(0));
    const sparks: Spark[] = [];
    const flash: Partial<Record<Tier, number>> = {};
    let y = yearRef.current;
    let yearStart = performance.now();
    let endPause = 0;
    const shadow = shadowCount(run) > 0;
    const emit = (yy: number, now: number) => {
      const i = yy - 1;
      const req = series.req[i] ?? 0;
      const loc = Math.max(0, (series.sit[i] ?? 0) - req);
      sparks.push(...sparksForYear(yy, now, loc, req, series.tiersAt(i), shadow, rand));
    };
    emit(y, yearStart);
    const frame = (now: number) => {
      // the year clock
      if (endPause) {
        if (now - endPause > END_PAUSE_MS) {
          endPause = 0;
          y = 1;
          yearStart = now;
          yearRef.current = 1;
          setYear(1);
          emit(1, now);
        }
      } else if (now - yearStart > YEAR_MS) {
        if (y >= 100) endPause = now;
        else {
          y += 1;
          yearStart = now;
          yearRef.current = y;
          setYear(y);
          emit(y, now);
        }
      }
      // move the sparks
      let slot = 0;
      for (let k = sparks.length - 1; k >= 0; k--) {
        const s = sparks[k]!;
        const age = now - s.start;
        if (age > s.total) {
          sparks.splice(k, 1);
          continue;
        }
        if (age < 0 || slot >= POOL) continue;
        let a = age;
        let seg = 0;
        while (seg < s.segs.length - 1 && a > s.durs[seg]!) a -= s.durs[seg++]!;
        const t = Math.min(1, a / s.durs[seg]!);
        const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
        const [x, yy] = bez(s.segs[seg]!, e);
        if (s.kind === 'model' && seg === 5 && s.tier) flash[s.tier] = now;
        const c = pool[slot++];
        if (!c) continue;
        const fadeIn = Math.min(1, age / 160);
        const fadeOut = Math.min(1, (s.total - age) / 380);
        c.setAttribute('cx', x.toFixed(1));
        c.setAttribute('cy', yy.toFixed(1));
        c.setAttribute('r', s.kind === 'model' ? '4.2' : s.kind === 'laya' ? '4' : '2.8');
        c.setAttribute('class', `mx-spark ${s.kind}${s.tier ? ` t-${s.tier}` : ''}`);
        c.style.opacity = String(Math.min(fadeIn, fadeOut) * (s.kind === 'local' ? 0.9 : 1));
      }
      for (; slot < POOL; slot++) {
        const c = pool[slot];
        if (c) c.style.opacity = '0';
      }
      for (const t of TIERS) {
        const l = lampEls[t];
        const f = flash[t];
        if (l) l.style.opacity = f ? String(Math.max(0, 1 - (now - f) / 900)) : '0';
      }
      if (blocks.current) blocks.current.setAttribute('transform', `translate(${-(((now - yearStart) / YEAR_MS) * 26) % 26},0)`);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      for (const c of pool) if (c) c.style.opacity = '0';
      for (const t of TIERS) {
        const l = lampEls[t];
        if (l) l.style.opacity = '0';
      }
    };
  }, [animate, series, run, runId]);

  if (!run || !series) return <div className="mx-hero-loading" aria-busy="true" />;

  const sitTotal = situationTotal(run);
  const local = localCount(run);
  const tierN = Object.fromEntries(TIERS.map((t) => [t, extTier(run, t)])) as Record<Tier, number>;
  const requests = TIERS.reduce((a, t) => a + tierN[t], 0);
  const shadow = shadowCount(run);
  const abst = shadowAbstained(run);
  const oneIn = requests ? Math.round(sitTotal / requests) : null;
  const i = year - 1;
  const yReq = series.req[i] ?? 0;
  const ySit = series.sit[i] ?? 0;
  const yTiers = series.tiersAt(i);
  const chainHead = manifest?.sources[runId]?.chain_head;
  const meta = RUN_BY_ID[runId];
  const theWorld = meta.title.replace(/^The /, 'the ');
  const pick = (id: NodeId) => () => setSel(id);
  const key = (id: NodeId) => (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setSel(id);
    }
  };
  const node = (id: NodeId) => ({
    className: `mx-node${sel === id ? ' sel' : ''}`,
    tabIndex: 0,
    role: 'button',
    'aria-pressed': sel === id,
    onClick: pick(id),
    onKeyDown: key(id),
  });
  const w = (n: number) => (n <= 0 ? 0.6 : Math.max(1.2, Math.min(16, Math.log10(n + 1) * 3.4)));
  const txt = NODE_TEXT[sel];

  return (
    <section className="mx-hero" aria-labelledby="mx-title">
      <div className="mx-copy">
        {children}
        <h1 id="mx-title" className="mx-title">
          Law below. Rules between. <em>A voice, rarely.</em>
        </h1>
        <p className="mx-lead">
          {hybrid ? (
            <>
              In {theWorld}, the world raised <b>{fmt(sitTotal)}</b> situations. The rules answered <b>{fmt(local)}</b>. A language model, reached
              through the Codex CLI, answered <b>{fmt(requests)}</b>: about one in {oneIn}. Laya scored <b>{fmt(shadow)}</b> beliefs in shadow and decided
              nothing.
            </>
          ) : (
            <>
              In {theWorld}, the world raised <b>{fmt(sitTotal)}</b> situations and the rules answered every one. No language model was asked anything.
              Laya scored <b>{fmt(shadow)}</b> beliefs in shadow and decided nothing.
            </>
          )}
        </p>

        <div className="seg mx-worlds" role="group" aria-label="World">
          {RUNS.map((r) => (
            <button key={r.id} type="button" aria-pressed={runId === r.id} onClick={() => setRunId(r.id)} title={r.title}>
              <span className="rdot" style={{ background: r.color }} /> {r.short}
            </button>
          ))}
        </div>

        <div className="mx-clock">
          <div className="mx-clock-head">
            <span className="mx-year">
              <span className="micro faint mono">Year</span> <b className="numeral">{year}</b>
            </span>
            {!reduced && (
              <button type="button" className="btn small" onClick={() => setPlaying((p) => !p)} aria-pressed={!playing}>
                {playing ? 'Pause' : 'Play'} the century
              </button>
            )}
          </div>
          <input
            type="range"
            min={1}
            max={100}
            value={year}
            aria-label="Century year"
            aria-valuetext={`Year ${year}`}
            onChange={(e) => {
              const v = Number(e.target.value);
              yearRef.current = v;
              setYear(v);
              setPlaying(false);
            }}
          />
          <p className="mx-yearline small" aria-live="polite">
            <b>{fmt(ySit)}</b> situations · <b>{fmt(Math.max(0, ySit - yReq))}</b> answered by rules ·{' '}
            {yReq > 0 ? (
              <>
                <b>{fmt(yReq)}</b> to a model{' '}
                <span className="faint">
                  (
                  {TIERS.filter((t) => yTiers[t] > 0)
                    .map((t) => `${t} ${fmt(yTiers[t])}`)
                    .join(', ')}
                  {series.exact ? '' : ', mix estimated until the replies load'})
                </span>
              </>
            ) : (
              <span className="faint">no model request</span>
            )}{' '}
            · event counter at year’s end <b className="mono">{fmt(series.seqAt(i))}</b>
          </p>
        </div>

        <article className="mx-detail" aria-live="polite">
          <p className="eyebrow plain">{txt.kicker}</p>
          <h2 className="mx-detail-title">{txt.title}</h2>
          <p>{txt.body}</p>
          <p className="micro mx-docs">
            {txt.docs.map((x, k) => (
              <span key={x.label}>
                {k > 0 && ' · '}
                {docLink(x.path, x.label)}
              </span>
            ))}
          </p>
        </article>
      </div>

      <div className="mx-figure" ref={figRef}>
        <svg viewBox={`0 0 ${VB_W} ${VB_H}`} role="group" aria-label={`The machinery of the ${meta.title}, from natural law to the record. Select a layer to read about it.`}>
          <defs>
            <marker id="mx-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
              <path d="M0,0 L8,4 L0,8 z" className="mx-arrowhead" />
            </marker>
            {TIERS.map((t) => (
              <radialGradient key={t} id={`mx-glow-${t}`}>
                <stop offset="0" stopColor={TIER_COLOR[t]} stopOpacity="0.8" />
                <stop offset="1" stopColor={TIER_COLOR[t]} stopOpacity="0" />
              </radialGradient>
            ))}
            <linearGradient id="mx-law" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#6f8a5b" stopOpacity="0.28" />
              <stop offset="1" stopColor="#6f8a5b" stopOpacity="0.06" />
            </linearGradient>
          </defs>

          {/* flows: widths follow the recorded totals on a log scale */}
          <g className="mx-flows" aria-hidden="true">
            <path d={`M${WORLD.x + 120},${WORLD.y + WORLD.h} C${WORLD.x + 120},180 ${MANAS[0]},160 ${MANAS[0]},${MANAS[1] - 44}`} style={{ strokeWidth: w(sitTotal) * 0.45 }} />
            <path d={`M${WORLD.x + WORLD.w - 120},${WORLD.y + WORLD.h} C${WORLD.x + WORLD.w - 120},180 ${MANAS[0]},160 ${MANAS[0]},${MANAS[1] - 44}`} style={{ strokeWidth: w(sitTotal) * 0.45 }} />
            <path d={d(S_TO_LOCAL)} style={{ strokeWidth: w(local) }} markerEnd="url(#mx-arrow)" />
            <path d={d(S_TO_GATE)} className={requests ? 'gold' : 'off'} style={{ strokeWidth: w(requests) }} markerEnd="url(#mx-arrow)" />
            <path d={d(S_GATE_DOWN)} className={requests ? 'gold' : 'off'} style={{ strokeWidth: w(requests) }} />
            {TIERS.map((t) => (
              <path key={t} d={d(sToLamp(t))} className={tierN[t] ? 'gold' : 'off'} style={{ strokeWidth: w(tierN[t]) }} />
            ))}
            {TIERS.map((t) => (
              <path key={`p${t}`} d={d(sLampToPolicy(t))} className={tierN[t] ? 'gold faint' : 'off'} style={{ strokeWidth: w(tierN[t]) * 0.6 }} />
            ))}
            <path d={d(S_POLICY_TO_LOCAL)} className={requests ? 'gold' : 'off'} style={{ strokeWidth: w(requests) * 0.7 }} markerEnd="url(#mx-arrow)" />
            <path d={d(S_TO_LAYA)} className="ghost" />
            <path d={`M${LOCAL.x + 22},${LOCAL.y + LOCAL.h} V${RECORD.y}`} className="rec" markerEnd="url(#mx-arrow)" />
            <path d={`M570,${POLICY.y + POLICY.h} V${RECORD.y}`} className={requests ? 'rec' : 'off'} markerEnd="url(#mx-arrow)" />
            <path d={`M${LAYA.x + LAYA.w - 40},${LAYA.y + LAYA.h} V${RECORD.y}`} className="ghost" markerEnd="url(#mx-arrow)" />
            <path d={d(S_REPLAY)} className="replay" markerEnd="url(#mx-arrow)" />
          </g>

          {/* natural law */}
          <g {...node('world')} transform={`translate(${WORLD.x},${WORLD.y})`}>
            <rect width={WORLD.w} height={WORLD.h} rx={14} className="mx-box law" style={{ fill: 'url(#mx-law)' }} />
            <text x={24} y={32} className="mx-kicker">
              PRAKRITI · THE NATURAL LAW
            </text>
            <text x={24} y={68} className="mx-name">
              A deterministic world
            </text>
            <text x={24} y={96} className="mx-sub">
              integer state · seeded randomness · one day clock · seed {run.seed}
            </text>
            <text x={WORLD.w - 24} y={64} className="mx-count" textAnchor="end">
              {fmt(run.status.events)}
            </text>
            <text x={WORLD.w - 24} y={90} className="mx-sub" textAnchor="end">
              events in 100 years
            </text>
          </g>

          {/* MANAS */}
          <g {...node('manas')}>
            <polygon points={`${MANAS[0]},${MANAS[1] - 46} ${MANAS[0] + 50},${MANAS[1]} ${MANAS[0]},${MANAS[1] + 46} ${MANAS[0] - 50},${MANAS[1]}`} className="mx-box manas" />
            <text x={MANAS[0]} y={MANAS[1] + 5} textAnchor="middle" className="mx-name small">
              MANAS
            </text>
            <text x={MANAS[0] + 64} y={MANAS[1] - 30} className="mx-count small">
              {fmt(sitTotal)}
            </text>
            <text x={MANAS[0] + 64} y={MANAS[1] - 10} className="mx-sub">
              situations scored and routed
            </text>
            <text x={MANAS[0] - 62} y={MANAS[1] - 14} textAnchor="end" className="mx-sub italic">
              who should answer?
            </text>
          </g>

          {/* local rules */}
          <g {...node('local')} transform={`translate(${LOCAL.x},${LOCAL.y})`}>
            <rect width={LOCAL.w} height={LOCAL.h} rx={10} className="mx-box rules" />
            <text x={22} y={30} className="mx-kicker">
              LOCAL POLICY · RULES
            </text>
            <text x={22} y={70} className="mx-count">
              {fmt(local)}
            </text>
            <text x={22} y={96} className="mx-sub">
              situations answered by rule,
            </text>
            <text x={22} y={114} className="mx-sub">
              plus every weekly household plan
            </text>
          </g>

          {/* Laya, in shadow */}
          <g {...node('laya')} transform={`translate(${LAYA.x},${LAYA.y})`}>
            <rect width={LAYA.w} height={LAYA.h} rx={10} className="mx-box laya" />
            <text x={22} y={30} className="mx-kicker laya">
              LAYA · SHADOW, NOT AUTHORITATIVE
            </text>
            <text x={22} y={68} className="mx-count laya">
              {fmt(shadow)}
            </text>
            <text x={22} y={92} className="mx-sub">
              belief stances scored, {fmt(abst)} abstained
            </text>
            <text x={22} y={110} className="mx-sub strong">
              0 applied · 0 authoritative decisions
            </text>
            <g transform={`translate(${LAYA.w - 46},${48})`} className="mx-never">
              <circle r={15} />
              <line x1={-10} y1={10} x2={10} y2={-10} />
            </g>
          </g>

          {/* gateway */}
          <g {...node('gateway')} transform={`translate(${GATE.x},${GATE.y})`}>
            <rect width={GATE.w} height={GATE.h} rx={10} className={`mx-box gate${requests ? '' : ' off'}`} />
            <text x={20} y={28} className="mx-kicker">
              GATEWAY · CODEX CLI
            </text>
            <text x={20} y={56} className="mx-sub">
              {hybrid ? `${fmt(requests)} of ${fmt(run.external_budget)} requests · 24 s apart` : 'closed in this world: no requests'}
            </text>
          </g>

          {/* service levels */}
          <g {...node('tiers')}>
            {TIERS.map((t) => (
              <g key={t} transform={`translate(${LAMP_X[t]},${LAMP_Y})`} className={`mx-lamp${tierN[t] ? '' : ' off'}`} style={{ color: TIER_COLOR[t] }}>
                <circle r={LAMP_R * 1.9} className="mx-lamp-glow" fill={`url(#mx-glow-${t})`} ref={(el) => void (lamps.current[t] = el)} style={{ opacity: 0 }} />
                <circle r={LAMP_R} className="mx-lamp-disc" />
                <text y={-6} textAnchor="middle" className="mx-lamp-name">
                  {t}
                </text>
                <text y={15} textAnchor="middle" className="mx-lamp-n">
                  {fmt(tierN[t])}
                </text>
                <text y={LAMP_R + 20} textAnchor="middle" className="mx-sub tiny">
                  {TIER_INFO[t].model.replace('gpt-5.6-', '')} · {TIER_INFO[t].effort}
                </text>
                <text y={LAMP_R + 36} textAnchor="middle" className="mx-sub tiny faint">
                  score ≥ {TIER_INFO[t].min}
                </text>
              </g>
            ))}
          </g>

          {/* policies */}
          <g {...node('policy')} transform={`translate(${POLICY.x},${POLICY.y})`}>
            <rect width={POLICY.w} height={POLICY.h} rx={10} className={`mx-box policy${requests ? '' : ' off'}`} />
            <text x={20} y={28} className="mx-kicker">
              POLICY · DATA, NOT CODE
            </text>
            <text x={20} y={54} className="mx-sub">
              {hybrid ? `${fmt(run.cognition.replies)} replies, each validated, then` : 'no replies in this world'}
            </text>
            <text x={20} y={72} className="mx-sub">
              {hybrid ? 'carried out by the rules for years' : 'every policy is the founders’ default'}
            </text>
          </g>

          {/* the record */}
          <g {...node('record')} transform={`translate(${RECORD.x},${RECORD.y})`}>
            <rect width={RECORD.w} height={RECORD.h} rx={14} className="mx-box record" />
            <text x={24} y={32} className="mx-kicker">
              THE RECORD · HASH-CHAINED
            </text>
            <text x={24} y={64} className="mx-name small">
              {run.status.chain_ok ? 'Chain intact' : 'Chain broken'} · {run.gates.all_ok ? 'all gates pass' : 'a gate failed'}
            </text>
            <text x={24} y={88} className="mx-sub mono">
              head {chainHead ? `${chainHead.slice(0, 16)}…` : '…'} · {fmt(run.gates.checkpoints_checked)} checkpoints checked
            </text>
            <svg x={24} y={100} width={RECORD.w - 180} height={34} aria-hidden="true" style={{ overflow: 'hidden' }}>
              <g ref={blocks}>
                {Array.from({ length: 24 }, (_, k) => (
                  <g key={k} transform={`translate(${k * 26},4)`}>
                    <rect width={18} height={18} rx={3} className="mx-block" />
                    <line x1={18} y1={9} x2={26} y2={9} className="mx-link" />
                  </g>
                ))}
              </g>
            </svg>
          </g>
          <g {...node('drishti')} transform={`translate(${RECORD.x + RECORD.w - 130},${RECORD.y + 34})`}>
            <rect x={-14} y={-12} width={126} height={92} rx={10} className="mx-box eye" />
            <path d="M8,30 C30,6 70,6 92,30 C70,54 30,54 8,30 Z" className="mx-eye" />
            <circle cx={50} cy={30} r={9} className="mx-pupil" />
            <text x={50} y={70} textAnchor="middle" className="mx-sub tiny">
              DRISHTI · read-only
            </text>
          </g>

          {/* replay */}
          <g {...node('replay')}>
            <path d={d(S_REPLAY)} className="mx-hit" />
            <text transform="translate(784,470) rotate(90)" textAnchor="middle" className="mx-sub replay-label">
              replay from day 0 · identical yearly hashes
            </text>
          </g>

          {/* sparks */}
          <g className="mx-sparks" aria-hidden="true">
            {Array.from({ length: POOL }, (_, k) => (
              <circle key={k} ref={(el) => void (circles.current[k] = el)} r={0} style={{ opacity: 0 }} />
            ))}
          </g>
        </svg>
        <p className="micro faint mx-caption">
          <Claim kind="recorded" compact /> Every number is a recorded total of this world. <Claim kind="artistic" compact /> Sparks are drawn at each year’s
          recorded rate, scaled so they can be seen: a white spark is a share of the situations the rules answered, a coloured one a model request (up to 24 a
          year), a violet ghost a Laya shadow score. One spark is not one decision. <Link to="/voices">What the models wrote →</Link>
        </p>
      </div>

      <ol className="mx-legend" aria-label={`The layers of the ${meta.title}`}>
        <li className="law">
          <b>Natural law</b> {fmt(run.status.events)} events in 100 years, seed {run.seed}
        </li>
        <li className="manas">
          <b>MANAS</b> {fmt(sitTotal)} situations scored and routed
        </li>
        <li className="rules">
          <b>Local rules</b> answered {fmt(local)}
        </li>
        <li className="model">
          <b>Language model</b>{' '}
          {requests
            ? `${fmt(requests)} of ${fmt(run.external_budget)} requests through the Codex CLI: ${TIERS.map((t) => `${t} ${fmt(tierN[t])}`).join(', ')}`
            : 'none: no request in this world'}
        </li>
        <li className="laya">
          <b>Laya, in shadow</b> {fmt(shadow)} belief stances scored, none applied, no authoritative decision
        </li>
        <li className="record">
          <b>The record</b> {run.status.chain_ok ? 'chain intact' : 'chain broken'}, {run.gates.all_ok ? 'all gates pass' : 'a gate failed'}; replayable from day 0
        </li>
      </ol>
    </section>
  );
}
