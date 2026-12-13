// Decision provenance: one recorded reply, followed from the situation the engine raised to its replay. Every field
// is read from conversations.json (the run's verbatim replies) and run.json; the router arithmetic is recomputed
// from the documented formula and checked against the recorded score.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { usePrefersReducedMotion } from '../../components/Bits';
import { Claim } from '../../components/Claim';
import type { Reply, RunData } from '../../lib/data';
import { fmt } from '../../lib/format';
import { RUN_BY_ID, type RunId } from '../../lib/runs';
import { CATEGORY_BY_ID, TIER_COLOR, TIER_INFO, TIER_MIN, categoryLabel, routerScore, type CategoryId, type Tier } from './routing';

const STEPS = ['Raised', 'Scored', 'Routed', 'Asked', 'Answered', 'Recorded', 'Replayed'] as const;
const STEP_MS = 2600;
const BANDS = [...TIER_MIN].reverse().map((t, i, a) => ({ tier: t.tier as Tier, from: t.min, to: a[i + 1]?.min ?? 100 }));

interface Pick {
  key: string;
  label: string;
  reply: Reply;
}

function curated(replies: Reply[], runId: RunId): Pick[] {
  const sorted = [...replies].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  const first = (f: (r: Reply) => boolean) => sorted.find(f);
  const out: Pick[] = [];
  const add = (key: string, label: string, r: Reply | undefined) => r && !out.some((p) => p.reply.id === r.id) && out.push({ key, label, reply: r });
  if (runId === 'v3-chronicles-002-contact') {
    add('astra', 'Meeting strangers · astra', first((r) => r.tier === 'astra'));
    add('sol', 'Meeting strangers · sol', first((r) => r.tier === 'sol'));
  }
  add('education', 'A founder’s education', first((r) => r.category === 'education'));
  add('famine', 'A famine', first((r) => r.category === 'famine'));
  add('coming_of_age', 'Coming of age', first((r) => r.category === 'coming_of_age'));
  add('decade', 'A decade’s reflection', first((r) => r.category === 'decade'));
  add('institution', 'An institution · terra', first((r) => r.tier === 'terra' && r.category === 'institution'));
  add('leadership', 'Leadership · terra', first((r) => r.category === 'leadership'));
  add('migration', 'After a move', first((r) => r.category === 'migration'));
  return out;
}

function wantedTier(category: string, score: number): Tier | 'local' {
  if (category === 'education') return 'luna';
  return (TIER_MIN.find((t) => score >= t.min)?.tier as Tier | undefined) ?? 'local';
}

function dayOf(t: number) {
  const y = Math.floor(t / 360) + 1;
  const d = t - (y - 1) * 360;
  return { y, month: Math.floor(d / 30) + 1, day: (d % 30) + 1 };
}

const POLICY_FIELDS: [string, string][] = [
  ['priorities', 'Priorities'],
  ['long_term_goals', 'Long-term goals'],
  ['commitments', 'Commitments'],
  ['reconsider_when', 'Reconsider when'],
  ['conflict_style', 'Conflict style'],
  ['authority_preference', 'Authority'],
  ['reciprocity', 'Reciprocity'],
];
const show = (v: unknown): string => {
  if (Array.isArray(v)) return v.map(show).join(v.every((x) => typeof x === 'string' && /[.!?]$/.test(x)) ? ' ' : '; ');
  if (v === null || v === undefined) return '—';
  if (typeof v === 'object') {
    const e = Object.entries(v as Record<string, unknown>);
    if (e.every(([, x]) => typeof x === 'number'))
      return (e as [string, number][])
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([k, x]) => `${k.replace(/_/g, ' ')} ${x}`)
        .join(' · ');
    return e.map(([k, x]) => `${k.replace(/_/g, ' ')}: ${show(x)}`).join('; ');
  }
  return String(v).replace(/_/g, ' ');
};

export function Provenance({ run, replies, loading }: { run: RunData | undefined; replies: Reply[] | undefined; loading: boolean }) {
  const runId = run?.run;
  const reduced = usePrefersReducedMotion();
  const all = useMemo(() => (replies ? [...replies].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0)) : []), [replies]);
  const picks = useMemo(() => (runId && replies ? curated(replies, runId) : []), [replies, runId]);
  const [idx, setIdx] = useState(0);
  const [step, setStep] = useState(0);
  const [auto, setAuto] = useState(true);
  const [inView, setInView] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const first = picks[0]?.reply.id;
    const i = first ? all.findIndex((r) => r.id === first) : 0;
    setIdx(Math.max(0, i));
    setStep(0);
  }, [picks, all]);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setInView(!!e?.isIntersecting), { threshold: 0.3 });
    io.observe(el);
    return () => io.disconnect();
  }, [all.length]);

  useEffect(() => {
    if (!auto || reduced || !inView || !all.length) return;
    const id = window.setInterval(() => setStep((s) => (s + 1) % STEPS.length), STEP_MS);
    return () => window.clearInterval(id);
  }, [auto, reduced, inView, all.length]);

  if (!run) return null;
  const meta = RUN_BY_ID[run.run];
  if (meta.cognition !== 'hybrid')
    return (
      <p className="prov-empty">
        No language model was asked anything in the {meta.title}: its rules answered every situation, so there is no reply to follow. Choose the Experiment,
        the Neutral World or the Contact Branch above.
      </p>
    );
  if (loading || !replies) return <p className="prov-empty" aria-busy="true">Opening the {fmt(run.cognition.replies)} recorded replies…</p>;
  const r = all[idx];
  if (!r) return null;

  const cat = (CATEGORY_BY_ID as Record<string, (typeof CATEGORY_BY_ID)[CategoryId] | undefined>)[r.category];
  const stakes = r.features?.stakes ?? cat?.stakes ?? null;
  const novelty = r.features?.novelty ?? cat?.novelty ?? null;
  const calc = cat && stakes !== null && novelty !== null ? routerScore(cat.base, stakes, novelty) : null;
  const matches = calc && r.score !== null ? calc.score === r.score : null;
  const tier = r.tier as Tier;
  const want = r.score !== null ? wantedTier(r.category, r.score) : null;
  const fell = want && want !== 'local' && want !== tier;
  const when = dayOf(r.t);
  const tierCfg = run.tiers[tier];
  const go = (i: number) => {
    setIdx((i + all.length) % all.length);
    setStep(0);
  };
  const setActive = (s: number) => {
    setStep(s);
    setAuto(false);
  };
  const cls = (s: number) => `prov-step${s === step ? ' on' : ''}${s < step ? ' done' : ''}`;

  return (
    <div className="prov" ref={ref}>
      <div className="prov-bar">
        <div className="seg prov-picks" role="group" aria-label="Recorded decisions to follow">
          {picks.map((p) => (
            <button key={p.key} type="button" aria-pressed={p.reply.id === r.id} onClick={() => go(all.findIndex((x) => x.id === p.reply.id))}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="prov-nav">
          <button type="button" className="btn small" onClick={() => go(idx - 1)} aria-label="Previous recorded decision">
            ←
          </button>
          <span className="mono small prov-count">
            reply {fmt(idx + 1)} of {fmt(all.length)}
          </span>
          <button type="button" className="btn small" onClick={() => go(idx + 1)} aria-label="Next recorded decision">
            →
          </button>
          {!reduced && (
            <button type="button" className="btn small" aria-pressed={!auto} onClick={() => setAuto((a) => !a)}>
              {auto ? 'Hold' : 'Play'}
            </button>
          )}
        </div>
      </div>

      <div className="prov-body">
        <ol className="prov-rail" aria-label="Steps of this decision">
          {STEPS.map((s, i) => (
            <li key={s}>
              <button type="button" className={cls(i)} aria-current={i === step ? 'step' : undefined} onClick={() => setActive(i)}>
                <span className="prov-n mono">{String(i + 1).padStart(2, '0')}</span> {s}
              </button>
            </li>
          ))}
        </ol>

        <div className="prov-cards">
          <section className={cls(0)} aria-label="Raised">
            <p className="eyebrow plain">01 · Raised by the engine</p>
            <h3>
              {categoryLabel(r.category)} · {r.name ?? r.person}
            </h3>
            <p>
              Year {when.y}, month {when.month}, day {when.day} (world day {fmt(r.t)}). Region {r.region}.{' '}
              <Link to={`/people/${meta.slug}/${r.person}`}>{r.name ?? r.person}’s recorded life →</Link>
            </p>
            {cat && <p className="small muted">{cat.trigger}</p>}
          </section>

          <section className={cls(1)} aria-label="Scored">
            <p className="eyebrow plain">02 · Scored by MANAS</p>
            {calc && cat && stakes !== null && novelty !== null ? (
              <p className="prov-formula mono">
                {cat.base} {calc.ds < 0 ? '−' : '+'} {Math.abs(calc.ds)} {calc.dn < 0 ? '−' : '+'} {Math.abs(calc.dn)} = <b>{calc.score}</b>
              </p>
            ) : (
              <p className="prov-formula mono">
                score <b>{r.score ?? '—'}</b>
              </p>
            )}
            <p className="small muted">
              base {cat?.base ?? '—'} for {categoryLabel(r.category).toLowerCase()}; stakes {stakes ?? '—'}, novelty {novelty ?? '—'} (recorded features).{' '}
              {matches === true && <>Recomputed score equals the recorded score {r.score}. ✓</>}
              {matches === false && <>The recorded score is {r.score}.</>}
            </p>
          </section>

          <section className={cls(2)} aria-label="Routed">
            <p className="eyebrow plain">03 · Routed</p>
            <div className="prov-scale" aria-hidden="true">
              {BANDS.map((b) => (
                <span key={b.tier} className="prov-band" style={{ left: `${b.from}%`, width: `${b.to - b.from}%`, color: TIER_COLOR[b.tier] }}>
                  {b.tier}
                </span>
              ))}
              {BANDS.map((b) => (
                <span key={`t${b.tier}`} className="prov-tick" style={{ left: `${b.from}%` }}>
                  {b.from}
                </span>
              ))}
              {r.score !== null && (
                <span className="prov-score" style={{ left: `${r.score}%` }}>
                  <b>{r.score}</b>
                </span>
              )}
            </div>
            <p>
              Sent to <b style={{ color: TIER_COLOR[tier] }}>{tier}</b>.{' '}
              {r.category === 'education'
                ? 'Every founder’s education goes to luna, so all curricula are taught at one level.'
                : fell
                  ? `The score asked for ${want}; this society’s share of ${want} was already used, so the request fell to ${tier}.`
                  : `${tier} is the deepest level this score reaches.`}
            </p>
          </section>

          <section className={cls(3)} aria-label="Asked">
            <p className="eyebrow plain">04 · Asked through the Codex CLI</p>
            <p>
              <span className="mono">{r.model}</span> at {tierCfg?.reasoning_effort ?? TIER_INFO[tier]?.effort ?? '—'} reasoning effort.
            </p>
            <p className="small muted">
              Prompt hash <span className="mono">{r.prompt_hash ? `${r.prompt_hash.slice(0, 24)}…` : '—'}</span>. The prompt text is not stored: it is rebuilt from the
              recorded state, and must hash to this value.
            </p>
          </section>

          <section className={cls(4)} aria-label="Answered">
            <p className="eyebrow plain">
              05 · Answered <span className="faint">· written by a language model for a simulated person</span>
            </p>
            {r.reflection && <blockquote className="prov-quote">“{r.reflection}”</blockquote>}
            {r.beliefs.length > 0 && (
              <ul className="prov-beliefs">
                {r.beliefs.slice(0, 3).map((b) => (
                  <li key={b.text}>
                    {b.text} <span className="mono faint">confidence {b.confidence}</span>
                  </li>
                ))}
                {r.beliefs.length > 3 && <li className="faint">and {r.beliefs.length - 3} more</li>}
              </ul>
            )}
            {Object.keys(r.policy ?? {}).length > 0 && (
              <dl className="prov-policy">
                {POLICY_FIELDS.filter(([k]) => r.policy[k] !== undefined)
                  .slice(0, 4)
                  .map(([k, label]) => (
                    <div key={k}>
                      <dt>{label}</dt>
                      <dd>{show(r.policy[k])}</dd>
                    </div>
                  ))}
              </dl>
            )}
          </section>

          <section className={cls(5)} aria-label="Recorded">
            <p className="eyebrow plain">06 · Applied and recorded</p>
            <p>
              {r.applied ? 'Validated and applied' : 'Not applied: the local answer stood'} · archive event <b className="mono">#{r.seq !== null ? fmt(r.seq) : '—'}</b>,
              chained to the hash of the event before it.
            </p>
            <p className="small muted">The rules carry out the policy from now on, month after month, until a situation asks again.</p>
          </section>

          <section className={cls(6)} aria-label="Replayed">
            <p className="eyebrow plain">07 · Replayed</p>
            <p>
              A replay from day 0 rebuilds this prompt, finds the same hash, and serves this reply without asking anyone. A different hash would be a failure, not a
              new question.
            </p>
            <p className="small muted">
              <Claim kind="recorded" compact /> All fields are read from the run’s recorded replies.{' '}
              <Link to="/voices">Read the rest in The Voices →</Link>
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
