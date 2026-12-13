import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Claim } from '../../components/Claim';
import type { Reply } from '../../lib/data';
import { fmt, stamp } from '../../lib/format';
import { CURRICULA, REGION_COLOR, RUN_BY_ID, curriculumOf, type RunId } from '../../lib/runs';
import { CATEGORY_LABEL, CATEGORY_NOTE, TIER_COLOR, TIER_THRESHOLD, VOICE_RUNS, decisionTotals, personHref, share, situationTotals, type Tier, type VoicesBundle } from './data';

/** Situations raised → put to a model → applied, per world, on one linear scale. */
export function Funnel({ bundle }: { bundle: VoicesBundle }) {
  const rows = VOICE_RUNS.map((run) => {
    const d = bundle.worlds[run].data;
    const s = situationTotals(d);
    const ext = decisionTotals(d).external;
    const applied = bundle.worlds[run].replies.filter((r) => r.applied).length;
    return { run, situations: s.total, famine: s.byCategory.famine ?? 0, ext, applied };
  });
  const max = Math.max(...rows.map((r) => r.situations));
  return (
    <figure className="funnel">
      <figcaption className="funnel-cap">
        <span className="mono micro faint">Situations the engine raised in a century, and how many a model answered</span>
        <Claim kind="recorded" compact />
      </figcaption>
      {rows.map((r) => {
        const m = RUN_BY_ID[r.run];
        return (
          <div className="funnel-row" key={r.run}>
            <p className="funnel-name">
              <span className="funnel-dot" style={{ ['--c' as string]: m.color }} aria-hidden="true" />
              {m.title}
            </p>
            <div className="funnel-bars" role="img" aria-label={`${m.title}: ${fmt(r.situations)} situations raised, ${fmt(r.ext)} decided by a model, ${fmt(r.applied)} replies applied.`}>
              <span className="funnel-all" style={{ width: `${(100 * r.situations) / max}%` }}>
                <span className="funnel-famine" style={{ width: `${(100 * r.famine) / r.situations}%` }} />
              </span>
              <span className="funnel-ext" style={{ width: `max(3px, ${(100 * r.ext) / max}%)` }} />
            </div>
            <p className="funnel-nums mono micro">
              <b>{fmt(r.situations)}</b> raised · <b>{fmt(r.famine)}</b> of them famine · <b className="gold">{fmt(r.ext)}</b> put to a model ({share(r.ext, r.situations, 1)}) · {fmt(r.applied)} applied
            </p>
          </div>
        );
      })}
      <p className="micro faint funnel-key">
        <span className="funnel-k all" /> situations raised <span className="funnel-k famine" /> of which famine <span className="funnel-k ext" /> decided by a language model.
        Every other situation was settled by the local layers. Source: run.json, cognition.
      </p>
    </figure>
  );
}

interface Specimen {
  key: string;
  label: string;
  run: RunId;
  find: (rs: Reply[]) => Reply | undefined;
}

const SPECIMENS: Specimen[] = [
  { key: 'education', label: 'A founder reads', run: 'v3-chronicles-002', find: (rs) => rs.find((r) => r.category === 'education') },
  { key: 'famine', label: 'Hunger', run: 'v3-chronicles-002', find: (rs) => rs.find((r) => r.category === 'famine') },
  { key: 'decade', label: 'Ten years on', run: 'v3-chronicles-002', find: (rs) => rs.find((r) => r.category === 'decade') },
  { key: 'contact', label: 'Strangers (astra)', run: 'v3-chronicles-002-contact', find: (rs) => rs.find((r) => r.tier === 'astra') },
];

const STEPS = [
  ['situation', 'The engine raises a situation', 'Something happens to a simulated person: a famine, a coming of age, the end of a decade. The world’s rules decide when.'],
  ['score', 'The router scores it', 'From features that never read the curriculum: a category base, plus how much is at stake and how new it is. Most situations score too low and are settled by local rules.'],
  ['tier', 'A service level is chosen', 'The shallowest level the score requires and the society’s equal budget allows: luna, terra, sol or astra.'],
  ['reflection', 'The model answers as that person', 'A short reflection in the first person, written by a language model reached through the Codex CLI.'],
  ['beliefs', 'Beliefs are stated', 'A few beliefs in the person’s own words, each with a confidence from 1 to 5. A new belief can replace an old one.'],
  ['policy', 'A policy is written', 'Not an action: bounded settings the local rules then carry out for years. Honesty, food reserve, how to settle conflict, what to learn.'],
  ['record', 'It is validated, applied and chained', 'Checked against a schema, applied through engine functions, and written into the hash-chained archive with its sequence number.'],
] as const;

/** One real reply, taken apart. */
export function Anatomy({ bundle }: { bundle: VoicesBundle }) {
  const [key, setKey] = useState(SPECIMENS[0]!.key);
  const [focus, setFocus] = useState<string | null>(null);
  const spec = SPECIMENS.find((s) => s.key === key)!;
  const world = bundle.worlds[spec.run];
  const reply = useMemo(() => spec.find(world.replies), [spec, world]);
  if (!reply) return null;
  const meta = RUN_BY_ID[spec.run];
  const cur = curriculumOf(meta, reply.region);
  const tier = (reply.tier as Tier) ?? 'luna';
  const tierInfo = world.data.tiers[tier];
  const p = reply.policy as Record<string, unknown>;
  const pri = Object.entries((p.priorities as Record<string, number>) ?? {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);
  const on = (k: string) => (focus === k ? ' on' : '');

  return (
    <div className="anat">
      <div className="anat-pick" role="group" aria-label="Choose a recorded reply to take apart">
        <span className="mono micro faint">Specimen</span>
        <div className="seg">
          {SPECIMENS.map((s) => (
            <button key={s.key} type="button" aria-pressed={s.key === key} onClick={() => setKey(s.key)}>
              {s.label}
            </button>
          ))}
        </div>
      </div>
      <div className="anat-grid">
        <ol className="anat-steps">
          {STEPS.map(([k, t, d], i) => (
            <li key={k} className={`anat-step${on(k)}`} onMouseEnter={() => setFocus(k)} onMouseLeave={() => setFocus(null)}>
              <button type="button" onFocus={() => setFocus(k)} onBlur={() => setFocus(null)} aria-describedby={`anat-d-${k}`}>
                <span className="anat-n mono">{String(i + 1).padStart(2, '0')}</span>
                <span className="anat-t">{t}</span>
              </button>
              <p id={`anat-d-${k}`} className="small muted">
                {d}
              </p>
            </li>
          ))}
        </ol>

        <article className="specimen" aria-label={`Recorded reply for ${reply.name ?? reply.person}, year ${reply.year}`}>
          <header className={`spec-part spec-head${on('situation')}`}>
            <p className="mono micro">
              <span className="spec-world" style={{ ['--c' as string]: meta.color }}>
                {meta.code}
              </span>{' '}
              {stamp(reply.t)} · {CATEGORY_LABEL[reply.category] ?? reply.category}
            </p>
            <h3>
              <Link to={personHref(spec.run, reply.person)}>{reply.name ?? reply.person}</Link>
              <span className="spec-reg" style={{ ['--c' as string]: REGION_COLOR[reply.region] }}>
                {reply.region} · {CURRICULA[cur].name.toLowerCase()}
              </span>
            </h3>
            <p className="small muted">{CATEGORY_NOTE[reply.category] ?? ''}</p>
          </header>

          <div className={`spec-part spec-score${on('score')}`}>
            <dl className="spec-kv">
              <div>
                <dt>Stakes</dt>
                <dd>{reply.features?.stakes ?? '—'}</dd>
              </div>
              <div>
                <dt>Novelty</dt>
                <dd>{reply.features?.novelty ?? '—'}</dd>
              </div>
              <div>
                <dt>Score</dt>
                <dd className="gold">{reply.score ?? '—'}</dd>
              </div>
            </dl>
            <ScoreScale score={reply.score ?? 0} />
          </div>

          <div className={`spec-part spec-tier${on('tier')}`}>
            <span className="spec-tierdot" style={{ ['--c' as string]: TIER_COLOR[tier] }} aria-hidden="true" />
            <span>
              <b>{tier}</b> · <code>{reply.model}</code>
              {tierInfo ? `, ${tierInfo.reasoning_effort} reasoning effort` : ''}
            </span>
          </div>

          <blockquote className={`spec-part spec-refl${on('reflection')}`}>
            <p>{reply.reflection}</p>
          </blockquote>

          <ul className={`spec-part spec-beliefs${on('beliefs')}`}>
            {reply.beliefs.map((b, i) => (
              <li key={i}>
                <span className="conf" role="img" aria-label={`confidence ${b.confidence} of 5`}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <i key={n} className={n <= b.confidence ? 'f' : ''} />
                  ))}
                </span>
                <span>{b.text}</span>
                {b.replaces && <span className="micro faint spec-replaces">replaces: “{b.replaces}”</span>}
              </li>
            ))}
          </ul>

          <dl className={`spec-part spec-policy${on('policy')}`}>
            <div>
              <dt>Honesty</dt>
              <dd>{String(p.honesty ?? '—')} / 10</dd>
            </div>
            <div>
              <dt>Food reserve</dt>
              <dd>{String(p.food_reserve_days ?? '—')} days</dd>
            </div>
            <div>
              <dt>Conflict</dt>
              <dd>{String(p.conflict_style ?? '—')}</dd>
            </div>
            <div>
              <dt>Authority</dt>
              <dd>{String(p.authority_preference ?? '—')}</dd>
            </div>
            <div>
              <dt>First priorities</dt>
              <dd>{pri.map(([k, v]) => `${k} ${v}`).join(' · ')}</dd>
            </div>
            <div>
              <dt>Learn</dt>
              <dd>{((p.learning_objectives as string[]) ?? []).map((s) => s.replace(/_/g, ' ')).join(', ') || '—'}</dd>
            </div>
          </dl>

          <footer className={`spec-part spec-foot${on('record')}`}>
            <span className="mono micro">
              {reply.applied ? '✓ applied' : '✕ not applied'} · archive {meta.code} #{reply.seq ?? '—'} · reply:{reply.id}
            </span>
            {reply.prompt_hash && <span className="mono micro faint">prompt {reply.prompt_hash.slice(0, 12)}…</span>}
          </footer>
        </article>
      </div>
      <p className="micro faint anat-note">
        <Claim kind="recorded" /> Verbatim from conversations.json. The scoring rule and service levels are those of ADR 0010; how a decision travels through the
        layers is drawn on the <Link to="/architecture">Architecture</Link> page.
      </p>
    </div>
  );
}

function ScoreScale({ score }: { score: number }) {
  const tiers = Object.entries(TIER_THRESHOLD) as [Tier, number][];
  return (
    <div className="score-scale" role="img" aria-label={`Score ${score} on the router's 0 to 100 scale; thresholds luna 45, terra 60, sol 75, astra 92.`}>
      <span className="ss-track" />
      {tiers.map(([t, v]) => (
        <span key={t} className="ss-th" style={{ left: `${v}%` }}>
          <i style={{ background: TIER_COLOR[t] }} />
          <em className="mono">{t}</em>
        </span>
      ))}
      <span className="ss-score" style={{ left: `${Math.max(0, Math.min(100, score))}%` }} />
    </div>
  );
}
