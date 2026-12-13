import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { usePageMeta } from '../components/Layout';
import { Caveat, ErrorState, Loading, ModelQuote, PageHero, RegionTag, RunBadge } from '../components/Bits';
import { Claim } from '../components/Claim';
import { Cite, Evidence } from '../components/Evidence';
import { PersonGlyph } from '../components/Glyph';
import { useData, runPath, FLAG, type BeliefsFile, type ConversationsFile, type PeopleDetailFile, type PersonDetail, type Reply, type RunData } from '../lib/data';
import { RUN_BY_ID, curriculumOf, type RunMeta } from '../lib/runs';
import { cap, dayOfYear, fmt, stamp, techName, yearOf } from '../lib/format';
import { describe, type DescribedEvent } from './people/events';
import LifeAmongLives from './people/LifeAmongLives';
import { FLAG_LABELS, descendants, personPath, runFromSlug, usePeopleArchive, type PeopleArchive, type Person as PersonT } from './people/model';
import '../styles/pages/people.css';

const TONES: { key: DescribedEvent['tone'] | 'all'; label: string }[] = [
  { key: 'all', label: 'Everything' },
  { key: 'family', label: 'Family' },
  { key: 'knowledge', label: 'Knowledge' },
  { key: 'society', label: 'Institutions' },
  { key: 'mind', label: 'Beliefs & decisions' },
  { key: 'health', label: 'Health' },
];

function policySource(src: string | null, a: PeopleArchive): { text: string; model: boolean } {
  if (!src || src === 'none') return { text: 'No policy of their own was recorded (they did not come of age)', model: false };
  if (src === 'default') return { text: 'The engine’s default policy for founders (local rules)', model: false };
  if (src.startsWith('deliberation:')) return { text: `Decided by a language model (${cap(src.slice(13))} tier)`, model: true };
  if (src.startsWith('imitation:')) {
    const id = src.slice(10);
    return { text: `Copied from ${a.byId.get(id)?.name ?? id} (${id}) by the local rules`, model: false };
  }
  return { text: src, model: false };
}

function PersonLink({ id, a, runSlug, note }: { id: string; a: PeopleArchive; runSlug: string; note?: string }) {
  const p = a.byId.get(id);
  if (!p) return <code>{id}</code>;
  return (
    <Link to={personPath(runSlug, id)} className="plink">
      <PersonGlyph id={p.id} region={p.region} generation={p.gen} lifeShare={((p.deathT ?? 36000) - Math.max(0, p.birthT)) / 36000} alive={p.alive} founder={p.founder} size={30} />
      <span>
        <b>{p.name}</b> <code>{p.id}</code>
        <span className="plink-sub">
          {p.birthT < 0 ? 'founder' : `born Y${yearOf(p.birthT)}`} · {p.alive ? 'alive at the end' : `died Y${yearOf(p.deathT!)} at ${p.age}`}
          {note ? ` · ${note}` : ''}
        </span>
      </span>
    </Link>
  );
}

function Bars({ values, label }: { values: Record<string, number> | null; label: string }) {
  if (!values) return <p className="small faint">Not recorded.</p>;
  const entries = Object.entries(values).sort((a, b) => b[1] - a[1]);
  return (
    <ul className="mini-bars" aria-label={label}>
      {entries.map(([k, v]) => (
        <li key={k}>
          <span className="mb-k">{k.replace(/_/g, ' ')}</span>
          <span className="mb-track">
            <span style={{ width: `${Math.max(0, Math.min(100, v))}%` }} />
          </span>
          <span className="mb-v mono">{v}</span>
        </li>
      ))}
    </ul>
  );
}

function summary(p: PersonT, d: PersonDetail, a: PeopleArchive, run: RunMeta): string {
  const parts: string[] = [];
  if (p.founder) parts.push(`${p.name} was one of the twenty founders of region ${p.region}, aged ${Math.floor(-p.birthT / 360)} on the first day.`);
  else {
    const par = [p.pa, p.pb].filter(Boolean).map((x) => a.byId.get(x!)?.name ?? x);
    parts.push(`${p.name} was born in year ${yearOf(p.birthT)} in region ${p.region}${par.length ? ` to ${par.join(' and ')}` : ''}.`);
  }
  if (d.partners.length) parts.push(`${d.partners.length === 1 ? 'One union is' : `${d.partners.length} unions are`} recorded.`);
  if (p.children) parts.push(`${p.children === 1 ? 'One child was' : `${p.children} children were`} born to them.`);
  if (p.deathT === null) parts.push(`At the end of the century (day 36,000) ${p.sex === 'f' ? 'she' : 'he'} was alive, aged ${p.age}.`);
  else parts.push(`${p.sex === 'f' ? 'She' : 'He'} died in year ${yearOf(p.deathT)}, aged ${p.age}${p.cause ? `, of ${p.cause}` : ''}.`);
  if (run.cognition === 'local') parts.push('In this world every decision was made by local rules.');
  return parts.join(' ');
}

export default function Person() {
  const params = useParams();
  const run = runFromSlug(params.run);
  const runSlug = run?.slug ?? 'experiment';
  const id = params.id ?? '';
  const region = /^r[1-6]-/.test(id) ? id.slice(0, 2) : null;
  const { archive, loading, error } = usePeopleArchive(run?.id ?? null);
  const det = useData<PeopleDetailFile>(run && region ? runPath(run.id, `people/${region}.json`) : null);
  const bel = useData<BeliefsFile>(run ? runPath(run.id, 'beliefs.json') : null);
  const conv = useData<ConversationsFile>(run && run.cognition === 'hybrid' ? runPath(run.id, 'conversations.json') : null);
  const runData = useData<RunData>(run ? runPath(run.id, 'run.json') : null);
  const [tone, setTone] = useState<DescribedEvent['tone'] | 'all'>('all');

  const p = archive?.byId.get(id);
  const d = det.data?.people[id];
  usePageMeta(p ? `${p.name} (${p.id})` : 'A life in the archive', p ? `The recorded life of ${p.name}, ${p.id}, in ${run?.title ?? 'Ethosutra'}: family, events, beliefs and decisions.` : undefined);

  const instName = useMemo(() => {
    const m = new Map<string, { name: string | null; year: number }>();
    for (const i of runData.data?.institutions ?? []) m.set(i.iid, { name: i.name, year: i.year });
    return m;
  }, [runData.data]);

  const replies = useMemo<Reply[]>(() => (conv.data ? conv.data.replies.filter((r) => r.person === id) : []), [conv.data, id]);
  const desc = useMemo(() => (archive && p ? descendants(archive, p.id) : null), [archive, p]);

  const events = useMemo<DescribedEvent[]>(() => {
    if (!d || !det.data || !archive) return [];
    const ctx = {
      name: (x: string) => archive.byId.get(x)?.name ?? x,
      institution: (iid: string) => {
        const n = instName.get(iid)?.name;
        return n ? `${n} (${iid})` : `institution ${iid}`;
      },
      belief: (bid: string) => bel.data?.beliefs[bid]?.[4] ?? null,
    };
    return d.events.map((e) => describe(e, det.data!.event_codes, ctx));
  }, [d, det.data, archive, instName, bel.data]);

  const textOf = (e: DescribedEvent) => (e.ref && e.text.includes('@@') ? e.text.replace('@@', archive?.byId.get(e.ref.id)?.name ?? e.ref.id) : e.text);

  if (!run) {
    return <NotFoundPerson text={`There is no world called “${params.run}”.`} />;
  }
  if (error || det.error) {
    return (
      <div className="page wrap section">
        <ErrorState error={error ?? det.error} what="this life" />
      </div>
    );
  }
  if (loading || det.loading || !archive || (region && !det.data)) {
    return (
      <div className="page">
        <Loading label="Opening this life" />
      </div>
    );
  }
  if (!p || !d) return <NotFoundPerson text={`No one with the id “${id}” was ever alive in ${run.title}.`} runSlug={runSlug} />;

  const code = RUN_BY_ID[run.id].code;
  const curriculum = curriculumOf(run, p.region);
  const living = desc ? [...desc].filter((x) => archive.byId.get(x)?.alive).length : 0;
  const siblings = archive.people.filter((q) => q.id !== p.id && ((p.pa && (q.pa === p.pa || q.pb === p.pa)) || (p.pb && (q.pa === p.pb || q.pb === p.pb))));
  const shown = tone === 'all' ? events : events.filter((e) => e.tone === tone || e.tone === 'end' || e.kind === 'founder' || e.kind === 'born');
  const firstSeq = d.events[0]?.[0];
  const branchT = runData.data?.branch_from_t ?? null;
  const replyBySituation = new Map(replies.map((r) => [r.id, r]));
  const lifeShare = ((p.deathT ?? 36000) - Math.max(0, p.birthT)) / 36000;

  return (
    <div className="page person-page">
      <header className="bio-hero">
        <div className="bio-head wrap full">
          <nav aria-label="Breadcrumb" className="breadcrumbs">
            <Link to="/">Ethosutra</Link>
            <span aria-hidden="true">/</span>
            <Link to={`/people?run=${runSlug}`}>Hall of Individuals</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page">{p.id}</span>
          </nav>
          <div className="bio-top">
            <div className="bio-name">
              <p className="eyebrow">{`Hall of Individuals · ${code} · ${run.title}`}</p>
              <h1>{p.name}</h1>
              <div className="row bio-tags">
                <code className="ph-id">{p.id}</code>
                <RunBadge run={run.id} />
                <RegionTag run={run.id} region={p.region} />
                {FLAG_LABELS.filter((f) => p.flags & FLAG[f.key]).map((f) => (
                  <span key={f.key} className={`ptag ptag-${f.key}`}>
                    {f.label}
                  </span>
                ))}
              </div>
            </div>
            <div className="bio-glyph">
              <PersonGlyph id={p.id} region={p.region} generation={p.gen} lifeShare={lifeShare} alive={p.alive} founder={p.founder} size={112} />
              <p className="micro faint">Abstract identity mark, not a portrait</p>
            </div>
          </div>
          <p className="bio-summary">
            <Claim kind="recorded" compact /> {summary(p, d, archive, run)}
          </p>
          <dl className="bio-facts">
            <div>
              <dt>Born</dt>
              <dd>
                {p.birthT < 0 ? 'Before the founding' : `Year ${yearOf(p.birthT)}`}
                <small>{p.birthT < 0 ? `aged ${Math.floor(-p.birthT / 360)} on day 0` : `day ${dayOfYear(p.birthT)} · ${p.sex === 'f' ? 'female' : 'male'}`}</small>
              </dd>
            </div>
            <div>
              <dt>{p.alive ? 'At the end' : 'Died'}</dt>
              <dd>
                {p.alive ? (
                  <span>
                    <span className="alive-dot" /> Alive
                  </span>
                ) : (
                  `Year ${yearOf(p.deathT!)}`
                )}
                <small>
                  {p.alive ? `aged ${p.age} on day 36,000` : `aged ${p.age}${p.cause ? ` · ${p.cause}` : ''}`}
                  {!p.alive && d.death?.seq ? (
                    <>
                      {' '}
                      <Cite code={code} seq={d.death.seq} />
                    </>
                  ) : null}
                </small>
              </dd>
            </div>
            <div>
              <dt>Generation</dt>
              <dd>
                {p.gen}
                <small>{p.gen === 0 ? 'founder' : `${cap(curriculum)} region`}</small>
              </dd>
            </div>
            <div>
              <dt>Children</dt>
              <dd>
                {fmt(p.children)}
                <small>{d.partners.length ? `${d.partners.length} ${d.partners.length === 1 ? 'partner' : 'partners'}` : 'no union recorded'}</small>
              </dd>
            </div>
            <div>
              <dt>Descendants</dt>
              <dd>
                {fmt(desc?.size ?? 0)}
                <small>{fmt(living)} alive at the end</small>
              </dd>
            </div>
            <div>
              <dt>Curriculum</dt>
              <dd className="bio-cur">
                {cap(curriculum)}
                <small>{p.founder ? 'studied on day 0' : 'of their region’s founders'}</small>
              </dd>
            </div>
          </dl>
          <div className="row bio-actions">
            <Evidence
              spec={{
                id: `person-${run.slug}-${p.id}`,
                title: `The record of ${p.name}`,
                claim: 'recorded',
                definition: 'The life record of one simulated person: the final checkpoint’s person record (day 36,000, which keeps everyone ever alive) and every recorded event naming them.',
                runs: [run.id],
                timeRange: 'Day 0 – day 36,000',
                source: (
                  <>
                    <code>people/index.json</code>, <code>people/{p.region}.json</code>
                    {run.cognition === 'hybrid' ? (
                      <>
                        , <code>conversations.json</code>
                      </>
                    ) : null}
                    , exported read-only from the run’s archive.sqlite (events and the last checkpoint).
                  </>
                ),
                limitations: [
                  'The memory log keeps at most the last 40 entries.',
                  'Appearance, voice and inner life are not simulated; nothing here is a biography beyond the record.',
                  'Bracketed numbers are event sequence numbers in the run’s hash-chained event log.',
                ],
                downloads: [
                  { label: 'people index', path: runPath(run.id, 'people/index.json') },
                  { label: `${p.region} life records`, path: runPath(run.id, `people/${p.region}.json`) },
                ],
              }}
            />
            {p.id === 'r3-p0011' && (run.slug === 'experiment' || run.slug === 'neutral') && (
              <Link className="btn small" to="/bovi">
                Bovi’s two lives →
              </Link>
            )}
          </div>
        </div>
        <div className="wrap full bio-chart">
          <LifeAmongLives p={p} d={d} events={events} archive={archive} runSlug={runSlug} textOf={textOf} branchT={branchT} />
        </div>
      </header>

      <section className="wrap person-summary">
        <CrossWorld p={p} run={run} branchT={branchT} />
      </section>

      <section className="wrap section tight person-grid">
        <div className="pg-main">
          <div className="pg-head">
            <h2 className="pg-title">Life, as recorded</h2>
            <div className="seg" role="group" aria-label="Show events">
              {TONES.map((t) => (
                <button key={t.key} type="button" aria-pressed={tone === t.key} onClick={() => setTone(t.key)}>
                  {t.label}
                </button>
              ))}
            </div>
          </div>
          <ol className="ptimeline">
            {shown.map((e, i) => {
              const prevYear = i > 0 ? yearOf(shown[i - 1]!.t) : null;
              const y = yearOf(e.t);
              const reply = e.ref?.kind === 'reply' ? replyBySituation.get(e.ref.id) : undefined;
              return (
                <li key={`${e.seq}-${i}`} id={`ev-${e.seq}`} className={`pt-${e.tone}`}>
                  {y !== prevYear && <span className="pt-year">{e.t < 0 ? 'before Y1' : `Year ${y}`}</span>}
                  <span className="pt-dot" aria-hidden="true" />
                  <div className="pt-body">
                    <span className="pt-stamp mono">{stamp(Math.max(0, e.t))}</span>
                    <span className="pt-text">
                      {e.text.includes('@@') && e.ref ? (
                        <>
                          {e.text.split('@@')[0]}
                          {archive.byId.has(e.ref.id) ? <Link to={personPath(runSlug, e.ref.id)}>{archive.byId.get(e.ref.id)!.name}</Link> : <code>{e.ref.id}</code>}
                          {e.text.split('@@')[1]}
                        </>
                      ) : reply ? (
                        <>
                          {e.text} <a href={`#reply-${reply.seq}`}>Read the reply ↓</a>
                        </>
                      ) : (
                        e.text
                      )}{' '}
                      <Cite code={code} seq={e.seq} />
                    </span>
                    {e.quote && (
                      <q className="pt-quote">
                        {e.quote}
                      </q>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
          {firstSeq === undefined && <p className="muted">No events naming this person were recorded.</p>}
        </div>

        <aside className="pg-side">
          <div className="pside-block">
            <h3 className="h4">Family</h3>
            {d.parents.length > 0 ? (
              <>
                <p className="pside-label">Parents</p>
                {d.parents.map((x) => (
                  <PersonLink key={x} id={x} a={archive} runSlug={runSlug} />
                ))}
              </>
            ) : (
              <p className="small faint">{p.founder ? 'A founder: no parents in the world.' : 'Parents not recorded.'}</p>
            )}
            {d.partners.length > 0 && (
              <>
                <p className="pside-label">Partners</p>
                {d.partners.map((x) => (
                  <PersonLink key={x} id={x} a={archive} runSlug={runSlug} note={d.partner === x ? 'partner at the end of their life' : undefined} />
                ))}
              </>
            )}
            {d.children.length > 0 && (
              <>
                <p className="pside-label">Children ({d.children.length})</p>
                <div className="pside-scroll">
                  {d.children.map((x) => (
                    <PersonLink key={x} id={x} a={archive} runSlug={runSlug} />
                  ))}
                </div>
              </>
            )}
            {siblings.length > 0 && (
              <>
                <p className="pside-label">Siblings and half-siblings ({siblings.length})</p>
                <div className="pside-scroll">
                  {siblings.map((s) => (
                    <PersonLink key={s.id} id={s.id} a={archive} runSlug={runSlug} />
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="pside-block">
            <h3 className="h4">Knowledge</h3>
            <p className="small">
              {d.literate ? 'Literate.' : 'Not literate.'} {d.techs.length ? `Knew ${d.techs.length} techniques:` : 'Knew no techniques.'}
            </p>
            <div className="tech-chips">
              {d.techs.map((t) => (
                <span key={t} className="ptag">
                  {techName(t)}
                </span>
              ))}
            </div>
          </div>

          {d.institutions.length > 0 && (
            <div className="pside-block">
              <h3 className="h4">Institutions</h3>
              <ul className="inst-list">
                {d.institutions.map((iid) => (
                  <li key={iid}>
                    <b>{instName.get(iid)?.name ?? 'Unnamed institution'}</b> <code>{iid}</code>
                    {instName.get(iid) && <span className="faint small"> · founded year {instName.get(iid)!.year}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="pside-block">
            <h3 className="h4">Traits</h3>
            <p className="micro faint">Engine traits, 0–100, fixed at birth.</p>
            <Bars values={d.traits} label="Traits" />
          </div>
          <div className="pside-block">
            <h3 className="h4">Skills at the end of life</h3>
            <Bars values={d.skills} label="Skills" />
          </div>
        </aside>
      </section>

      <MindSection p={p} d={d} archive={archive} run={run} runSlug={runSlug} bel={bel.data} replies={replies} code={code} />

      <section className="wrap section tight">
        <Caveat title="What is not recorded">
          <p>
            The archive holds what the engine recorded: dates, family links, events, policies, beliefs and, in the hybrid
            worlds, the words a language model wrote when it decided for this person. There is no appearance, voice or inner
            life, and no biography beyond these records. {p.name} was a simulated agent, not a conscious being.
          </p>
        </Caveat>
      </section>
    </div>
  );
}

function CrossWorld({ p, run, branchT }: { p: PersonT; run: RunMeta; branchT: number | null }) {
  const links: { slug: string; text: string }[] = [];
  if (p.founder) {
    for (const r of ['experiment', 'neutral', 'local-twin', 'local-neutral', 'contact'])
      if (r !== run.slug) links.push({ slug: r, text: RUN_BY_ID[runFromSlug(r)!.id].title });
  } else if (run.slug === 'contact' && branchT !== null && p.birthT < branchT) {
    links.push({ slug: 'experiment', text: 'The Experiment (same person until day 21,240)' });
  } else if (run.slug === 'experiment' && p.birthT < 21240) {
    links.push({ slug: 'contact', text: 'The Contact Branch (same person until day 21,240)' });
  } else if (run.slug === 'local-twin' || run.slug === 'local-neutral') {
    links.push({ slug: run.slug === 'local-twin' ? 'local-neutral' : 'local-twin', text: `${run.slug === 'local-twin' ? 'The Local Neutral World' : 'The Local Twin'} (identical events through year 99)` });
  }
  if (!links.length) return null;
  return (
    <p className="small muted crossworld">
      {p.founder ? 'The same founder, with the same traits, in the other worlds: ' : 'The same id in another world: '}
      {links.map((l, i) => (
        <span key={l.slug}>
          {i > 0 && ' · '}
          <Link to={personPath(l.slug, p.id)}>{l.text}</Link>
        </span>
      ))}
      {!p.founder && run.cognition === 'hybrid' && '. Elsewhere, an id names a different person: ids are given in birth order.'}
    </p>
  );
}

function MindSection({
  p,
  d,
  archive,
  run,
  runSlug,
  bel,
  replies,
  code,
}: {
  p: PersonT;
  d: PersonDetail;
  archive: PeopleArchive;
  run: RunMeta;
  runSlug: string;
  bel: BeliefsFile | undefined;
  replies: Reply[];
  code: string;
}) {
  const src = policySource(d.policy_src, archive);
  const pol = d.policy as Record<string, unknown>;
  const rationale = typeof pol.rationale === 'string' ? pol.rationale : '';
  const goals = Array.isArray(pol.long_term_goals) ? (pol.long_term_goals as string[]) : [];
  const commitments = Array.isArray(pol.commitments) ? (pol.commitments as string[]) : [];
  return (
    <section className="parchment person-mind section" aria-labelledby="mind-title">
      <div className="wrap">
        <p className="eyebrow">The mind, as far as it was recorded</p>
        <h2 id="mind-title">Policies, beliefs and decisions</h2>
        <div className="mind-grid">
          <div>
            <h3 className="h4">Policy history</h3>
            {d.policies.length ? (
              <div className="table-wrap" tabIndex={0} role="region" aria-label="Policy history, scrollable">
                <table className="data-table policy-table">
                  <thead>
                    <tr>
                      <th scope="col">When</th>
                      <th scope="col">Decided by</th>
                      <th scope="col" title="Honesty, 0–10">Hon.</th>
                      <th scope="col" title="Sharing with neighbours, 0–10">Nbr.</th>
                      <th scope="col" title="Sharing with strangers, 0–10">Str.</th>
                      <th scope="col" title="Food reserve target, days">Food</th>
                      <th scope="col">Seeks partner</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.policies.map((x) => {
                      const s = policySource(x[2], archive);
                      return (
                        <tr key={x[0]}>
                          <th scope="row" style={{ fontWeight: 400 }}>
                            {stamp(x[1])} <Cite code={code} seq={x[0]} />
                          </th>
                          <td className="pol-src">
                            {s.model && <span className="ptag ptag-consulted_model">model</span>} {s.text}
                          </td>
                          <td>{x[3] ?? '—'}</td>
                          <td>{x[4] ?? '—'}</td>
                          <td>{x[5] ?? '—'}</td>
                          <td>{x[6] ?? '—'}</td>
                          <td className={x[7] === false ? 'seek-no' : undefined}>{x[7] === null ? '—' : x[7] ? 'yes' : 'no'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="small">{src.text}.</p>
            )}
            <p className="small muted" style={{ marginTop: '0.8rem' }}>
              Final policy: {src.text}
              {d.policy_t !== null && d.policy_t !== undefined ? `, from ${stamp(d.policy_t)}` : ''}.
            </p>
            {(rationale || goals.length > 0) && (
              <div className="policy-words">
                <p className="mq-label">Model-written · the rationale of the final policy</p>
                {rationale && <p className="pw-rationale">“{rationale}”</p>}
                {goals.length > 0 && (
                  <>
                    <p className="pside-label">Long-term goals</p>
                    <ul>
                      {goals.map((g) => (
                        <li key={g}>{g}</li>
                      ))}
                    </ul>
                  </>
                )}
                {commitments.length > 0 && (
                  <>
                    <p className="pside-label">Commitments</p>
                    <ul>
                      {commitments.map((g) => (
                        <li key={g}>{g}</li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            )}
          </div>

          <div>
            <h3 className="h4">Beliefs held ({d.beliefs.length})</h3>
            {d.beliefs.length === 0 && <p className="small">No beliefs were recorded for this person.</p>}
            <ul className="belief-list">
              {d.beliefs.map(([bid, stance, via, t, conf]) => {
                const b = bel?.beliefs[bid];
                const author = b?.[0];
                const origin = b?.[2];
                const modelWritten = run.cognition === 'hybrid';
                return (
                  <li key={`${bid}-${t}`}>
                    <p className="bl-text">{b ? b[4] : <code>{bid}</code>}</p>
                    <p className="bl-meta micro">
                      <span className={modelWritten ? 'mq-label' : 'bl-local'}>
                        {modelWritten ? 'Model-written' : origin === 'education' ? 'Passage excerpt adopted by local rules' : 'Recorded text'}
                      </span>{' '}
                      · {stance} · via {via} · {stamp(Math.max(0, t))} · confidence {Math.round(conf / 10)} %
                      {author && author !== p.id && (
                        <>
                          {' '}
                          · first held by <Link to={personPath(runSlug, author)}>{archive.byId.get(author)?.name ?? author}</Link>
                        </>
                      )}
                      {origin && ` · origin: ${origin}`}
                    </p>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>

        {d.memories.length > 0 && (
          <div className="memories">
            <h3 className="h4">Memory log ({d.memories.length})</h3>
            <p className="micro muted">The person’s recorded memory, capped at the last 40 entries. Reflections are model-written; other lines are written by the engine from events.</p>
            <ol className="memory-list">
              {d.memories.map(([t, kind, text], i) => (
                <li key={i} className={kind === 'reflection' ? 'mem-reflection' : undefined}>
                  <span className="mono micro">{stamp(t)}</span>
                  <span className="mem-kind">{kind === 'reflection' ? 'reflection · model-written' : kind}</span>
                  <span className="mem-text">{text}</span>
                </li>
              ))}
            </ol>
          </div>
        )}

        {replies.length > 0 && (
          <div className="person-replies">
            <h3 className="h4">Decisions written by a language model ({replies.length})</h3>
            <p className="small muted">
              When a situation scored high enough, the engine asked a language model to decide for this person. These are its
              replies, verbatim. <Claim kind="recorded" compact /> They are a model’s words, not the person’s.
            </p>
            {replies.map((r) => (
              <div key={r.id} id={r.seq ? `reply-${r.seq}` : undefined} className="reply-card">
                <p className="rc-head micro">
                  <b>{cap(r.category)}</b> situation · {stamp(r.t)} · {cap(r.tier)} tier ({r.model}) · score {r.score ?? '—'} ·{' '}
                  {r.applied ? 'applied' : 'not applied'}
                  {r.branch_only && <span className="tag-exploratory">branch only</span>}
                </p>
                {r.reflection && (
                  <ModelQuote id={r.id} tier={r.tier} run={run.id} seq={r.seq} who={`${p.name}, ${p.id}`}>
                    {r.reflection}
                  </ModelQuote>
                )}
                <div className="rc-cols">
                  {r.beliefs.length > 0 && (
                    <div>
                      <p className="pside-label">Beliefs it wrote</p>
                      <ul>
                        {r.beliefs.map((b, i) => (
                          <li key={i}>
                            {b.text} <span className="faint micro">(confidence {b.confidence}/5)</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <div>
                    <p className="pside-label">Policy it set</p>
                    <dl className="kv rc-kv">
                      {(['honesty', 'share_neighbors', 'share_strangers', 'food_reserve_days', 'seek_partner', 'risk_tolerance', 'conflict_style'] as const).map((k) =>
                        k in r.policy ? (
                          <div key={k} style={{ display: 'contents' }}>
                            <dt>{k.replace(/_/g, ' ')}</dt>
                            <dd className={k === 'seek_partner' && r.policy[k] === false ? 'seek-no' : undefined}>{String(r.policy[k])}</dd>
                          </div>
                        ) : null,
                      )}
                    </dl>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function NotFoundPerson({ text, runSlug = 'experiment' }: { text: string; runSlug?: string }) {
  usePageMeta('Not in the archive');
  return (
    <div className="page person-page">
      <PageHero eyebrow="Hall of Individuals" title={<>Not in the <em>record.</em></>} lead={text} crumbs={[{ to: '/people', label: 'Hall of Individuals' }, { label: 'Not found' }]}>
        <div className="row" style={{ marginTop: '1.5rem' }}>
          <Link className="btn primary" to={`/people?run=${runSlug}`}>
            Search the hall →
          </Link>
          <Link className="btn" to="/people/experiment/r3-p0011">
            Meet Bovi
          </Link>
        </div>
      </PageHero>
    </div>
  );
}
