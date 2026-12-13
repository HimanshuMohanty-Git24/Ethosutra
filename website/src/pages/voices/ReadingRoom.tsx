import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { Reply } from '../../lib/data';
import { fmt, stamp } from '../../lib/format';
import { CURRICULA, REGION_COLOR, RUN_BY_ID, curriculumOf, type Region, type RunId } from '../../lib/runs';
import { CATEGORY_LABEL, CATEGORY_ORDER, REGION_NAMES, TIERS, TIER_COLOR, VOICE_RUNS, ownReplies, personHref, type Tier, type VoicesBundle } from './data';

export interface Target {
  run: RunId;
  id: string;
  nonce: number;
}

const PAGE = 18;

export function ReadingRoom({ bundle, target }: { bundle: VoicesBundle; target: Target | null }) {
  const [run, setRun] = useState<RunId>('v3-chronicles-002');
  const [region, setRegion] = useState<Region | 'all'>('all');
  const [cat, setCat] = useState<string>('all');
  const [tier, setTier] = useState<Tier | 'all'>('all');
  const [q, setQ] = useState('');
  const [order, setOrder] = useState<'early' | 'late'>('early');
  const [shown, setShown] = useState(PAGE);
  const [highlight, setHighlight] = useState<string | null>(null);
  const listRef = useRef<HTMLOListElement>(null);

  const all = useMemo(() => ownReplies(bundle.worlds[run]), [bundle, run]);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const out = all.filter(
      (r) =>
        (region === 'all' || r.region === region) &&
        (cat === 'all' || r.category === cat) &&
        (tier === 'all' || r.tier === tier) &&
        (!needle ||
          (r.reflection ?? '').toLowerCase().includes(needle) ||
          (r.name ?? '').toLowerCase().includes(needle) ||
          r.beliefs.some((b) => b.text.toLowerCase().includes(needle))),
    );
    out.sort((a, b) => (order === 'early' ? a.t - b.t || (a.seq ?? 0) - (b.seq ?? 0) : b.t - a.t || (b.seq ?? 0) - (a.seq ?? 0)));
    return out;
  }, [all, region, cat, tier, q, order]);

  // a pick from the observatory: show that reply
  useEffect(() => {
    if (!target) return;
    const w = bundle.worlds[target.run];
    const r = w.replies.find((x) => x.id === target.id);
    if (!r) return;
    const home: RunId = r.branch_only === false ? 'v3-chronicles-002' : target.run;
    setRun(home);
    setRegion('all');
    setCat('all');
    setTier('all');
    setQ('');
    setOrder('early');
    const idx = ownReplies(bundle.worlds[home])
      .slice()
      .sort((a, b) => a.t - b.t || (a.seq ?? 0) - (b.seq ?? 0))
      .findIndex((x) => x.id === r.id);
    setShown(Math.max(PAGE, idx + 4));
    setHighlight(`${home}:${r.id}`);
  }, [target, bundle]);

  useEffect(() => {
    if (!highlight) return;
    const el = document.getElementById(`reply-${highlight.replace(/[^a-z0-9-]/gi, '-')}`);
    if (el) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      (el as HTMLElement).focus({ preventScroll: true });
    }
  }, [highlight, shown, list]);

  const cats = CATEGORY_ORDER.filter((c) => all.some((r) => r.category === c));
  const tiers = TIERS.filter((t) => all.some((r) => r.tier === t));
  const meta = RUN_BY_ID[run];

  return (
    <div className="room">
      <form className="room-filters" onSubmit={(e) => e.preventDefault()} aria-label="Filter the replies">
        <label className="field">
          <span>World</span>
          <select
            className="input"
            value={run}
            onChange={(e) => {
              setRun(e.target.value as RunId);
              setShown(PAGE);
              setCat('all');
              setTier('all');
            }}
          >
            {VOICE_RUNS.map((r) => (
              <option key={r} value={r}>
                {RUN_BY_ID[r].title}
                {RUN_BY_ID[r].exploratory ? ' (own replies, years 60–100)' : ''}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Region</span>
          <select className="input" value={region} onChange={(e) => (setRegion(e.target.value as Region | 'all'), setShown(PAGE))}>
            <option value="all">All six</option>
            {REGION_NAMES.map((r) => (
              <option key={r} value={r}>
                {r} · {CURRICULA[curriculumOf(meta, r)].name.toLowerCase()}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Situation</span>
          <select className="input" value={cat} onChange={(e) => (setCat(e.target.value), setShown(PAGE))}>
            <option value="all">Every kind</option>
            {cats.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABEL[c] ?? c}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Service level</span>
          <select className="input" value={tier} onChange={(e) => (setTier(e.target.value as Tier | 'all'), setShown(PAGE))}>
            <option value="all">Any</option>
            {tiers.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <label className="field room-q">
          <span>Words</span>
          <input className="input" type="search" value={q} placeholder="hunger, strangers, a name…" onChange={(e) => (setQ(e.target.value), setShown(PAGE))} />
        </label>
        <label className="field">
          <span>Order</span>
          <select className="input" value={order} onChange={(e) => setOrder(e.target.value as 'early' | 'late')}>
            <option value="early">Earliest first</option>
            <option value="late">Latest first</option>
          </select>
        </label>
      </form>
      <p className="room-count mono micro" aria-live="polite">
        {fmt(list.length)} of {fmt(all.length)} replies
        {meta.exploratory ? ' · the branch’s years 1–59 are the experiment’s own replies and are read there' : ''}
      </p>

      <ol className="room-list" ref={listRef}>
        {list.slice(0, shown).map((r) => (
          <ReplyCard key={r.id} r={r} run={run} hot={highlight === `${run}:${r.id}`} />
        ))}
      </ol>
      {list.length === 0 && <p className="small muted">No reply matches. Remove a filter or try another word.</p>}
      {shown < list.length && (
        <button type="button" className="btn room-more" onClick={() => setShown((s) => s + PAGE)}>
          Show {Math.min(PAGE, list.length - shown)} more <span className="faint">· {fmt(list.length - shown)} left</span>
        </button>
      )}
    </div>
  );
}

function ReplyCard({ r, run, hot }: { r: Reply; run: RunId; hot: boolean }) {
  const meta = RUN_BY_ID[run];
  const tier = (r.tier as Tier) in TIER_COLOR ? (r.tier as Tier) : 'luna';
  const p = r.policy as Record<string, unknown>;
  const inst = r.institution as { name?: string; purpose?: string } | null;
  return (
    <li id={`reply-${`${run}:${r.id}`.replace(/[^a-z0-9-]/gi, '-')}`} className={`rcard${hot ? ' hot' : ''}`} tabIndex={-1}>
      <header>
        <p className="rcard-meta mono micro">
          <span className="rcard-tier" style={{ ['--c' as string]: TIER_COLOR[tier] }}>
            {r.tier}
          </span>
          {stamp(r.t)} · {CATEGORY_LABEL[r.category] ?? r.category} · score {r.score ?? '—'}
        </p>
        <p className="rcard-who">
          <Link to={personHref(run, r.person)}>{r.name ?? r.person}</Link>
          <span className="rcard-reg" style={{ ['--c' as string]: REGION_COLOR[r.region] }}>
            {r.region} · {CURRICULA[curriculumOf(meta, r.region)].name.toLowerCase()}
          </span>
        </p>
      </header>
      <blockquote>
        <p>{r.reflection}</p>
      </blockquote>
      {r.beliefs.length > 0 && (
        <ul className="rcard-beliefs">
          {r.beliefs.map((b, i) => (
            <li key={i}>
              <span className="mono micro faint" aria-label={`confidence ${b.confidence} of 5`}>
                {b.confidence}/5
              </span>{' '}
              {b.text}
            </li>
          ))}
        </ul>
      )}
      {inst?.name && (
        <p className="small rcard-inst">
          <span className="mono micro faint">Institution proposed</span> <b>{inst.name}</b>
          {inst.purpose ? ` — ${inst.purpose}` : ''}
        </p>
      )}
      <details className="rcard-policy">
        <summary className="mono micro">Policy written</summary>
        <dl>
          {[
            ['honesty', `${p.honesty ?? '—'} / 10`],
            ['food reserve', `${p.food_reserve_days ?? '—'} days`],
            ['conflict', String(p.conflict_style ?? '—')],
            ['authority', String(p.authority_preference ?? '—')],
            ['reciprocity', p.reciprocity === true ? 'yes' : p.reciprocity === false ? 'no' : '—'],
            ['goals', ((p.long_term_goals as string[]) ?? []).join(' · ') || '—'],
            ['commitments', ((p.commitments as string[]) ?? []).join(' · ') || '—'],
            ['reconsider when', ((p.reconsider_when as string[]) ?? []).join(', ') || '—'],
          ].map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </details>
      <footer className="mono micro faint">
        model-written · {r.model} · {r.applied ? 'applied' : 'not applied'} · {meta.code} #{r.seq ?? '—'} · reply:{r.id}
      </footer>
    </li>
  );
}
