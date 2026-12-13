import { useMemo } from 'react';
import { Link } from 'react-router';
import { usePageMeta } from '../components/Layout';
import { Caveat, ErrorState, Loading, ModelQuote, Reveal, SectionTitle } from '../components/Bits';
import { Claim } from '../components/Claim';
import { Cite, Evidence } from '../components/Evidence';
import { ChartFrame, DataTable, LineChart } from '../charts/core';
import { useData, runPath, type ConversationsFile, type PeopleDetailFile, type Reply, type RunData } from '../lib/data';
import { REGION_COLOR, RUN_BY_ID, type RunId } from '../lib/runs';
import { fmt, stamp, yearOf } from '../lib/format';
import { destination } from '../lib/site';
import Genealogy from './people/Genealogy';
import Butterfly from './bovi/Butterfly';
import { descendants, personPath, usePeopleArchive, type PeopleArchive } from './people/model';
import '../styles/pages/bovi.css';

const BOVI = 'r3-p0011';
const EXP: RunId = 'v3-chronicles-002';
const NEU: RunId = 'v3-null-hybrid';

interface Passage {
  treatment: string;
  source: string;
  locator: string;
  words: number;
  sha256: string;
  text: string;
}
interface Source {
  id: string;
  work: string;
  author: string;
  translator: string | null;
  published: number;
  license: string;
}
interface Curricula {
  passages: Record<string, Passage>;
  sources: Source[];
  assignments: Record<string, Record<string, Record<string, string[]>>>;
  passages_sha256: string;
}

const POLICY_ROWS: { k: string; label: string }[] = [
  { k: 'seek_partner', label: 'Seek a partner' },
  { k: 'honesty', label: 'Honesty (0–10)' },
  { k: 'share_kin', label: 'Share with kin' },
  { k: 'share_neighbors', label: 'Share with neighbours' },
  { k: 'share_strangers', label: 'Share with strangers' },
  { k: 'food_reserve_days', label: 'Food reserve target (days)' },
  { k: 'risk_tolerance', label: 'Risk tolerance' },
  { k: 'conflict_style', label: 'Conflict style' },
  { k: 'institution_building', label: 'Institution building' },
];

function aliveAt(a: PeopleArchive, t: number, filter: (id: string) => boolean) {
  let n = 0;
  for (const p of a.people) if (filter(p.id) && p.birthT <= t && (p.deathT === null || p.deathT > t)) n++;
  return n;
}

/** Two lives on one century axis. */
function TwoLives({ exp, neu }: { exp: { t: number; label: string; seq: number; kind: string }[]; neu: { t: number; label: string; seq: number; kind: string }[] }) {
  const W = 1000;
  const X = (t: number) => 70 + (Math.max(0, t) / 36000) * (W - 100);
  const tracks: { key: string; title: string; run: RunId; ev: typeof exp; y: number }[] = [
    { key: 'e', title: 'The Experiment', run: EXP, ev: exp, y: 56 },
    { key: 'n', title: 'The Neutral World', run: NEU, ev: neu, y: 150 },
  ];
  return (
    <svg viewBox={`0 0 ${W} 210`} className="two-lives" role="img" aria-label="Bovi's recorded life events in both worlds on one century axis">
      {[0, 25, 50, 75, 100].map((y) => (
        <g key={y}>
          <line x1={X(y * 360)} x2={X(y * 360)} y1={18} y2={190} stroke="rgba(241,235,221,0.07)" />
          <text x={X(y * 360)} y={204} textAnchor="middle" className="tl-axis">
            {y === 0 ? 'founding' : `${y} yrs`}
          </text>
        </g>
      ))}
      {tracks.map((tr) => {
        const death = tr.ev.find((e) => e.kind === 'died');
        return (
          <g key={tr.key}>
            <text x={0} y={tr.y - 28} className="tl-track">
              {tr.title}
            </text>
            <line x1={X(0)} x2={X(death?.t ?? 36000)} y1={tr.y} y2={tr.y} stroke={RUN_BY_ID[tr.run].color} strokeWidth={3} strokeLinecap="round" />
            {tr.ev.map((e, i) => {
              const x = X(e.t);
              const child = e.kind === 'child';
              return (
                <g key={i} transform={`translate(${x} ${tr.y})`}>
                  <title>{`${e.label} — ${stamp(e.t)} [${RUN_BY_ID[tr.run].code} #${e.seq}]`}</title>
                  {child ? (
                    <circle r={4.2} fill="#f0d9a6" stroke="#101411" strokeWidth={1.5} />
                  ) : e.kind === 'died' ? (
                    <rect x={-1.5} y={-11} width={3} height={22} fill="#f1ebdd" />
                  ) : (
                    <rect x={-5} y={-5} width={10} height={10} transform="rotate(45)" fill="#101411" stroke={RUN_BY_ID[tr.run].color} strokeWidth={1.8} />
                  )}
                </g>
              );
            })}
            {tr.ev
              .filter((e) => e.kind !== 'child')
              .map((e, i) => (
                <text key={`l${i}`} x={X(e.t)} y={tr.y + (i % 2 ? 26 : -14)} textAnchor={e.kind === 'died' ? 'end' : 'start'} dx={e.kind === 'died' ? -6 : 6} className="tl-label">
                  {e.label}
                </text>
              ))}
          </g>
        );
      })}
    </svg>
  );
}

function PolicyTable({ a, b }: { a: Reply; b: Reply }) {
  return (
    <div className="table-wrap" tabIndex={0} role="region" aria-label="Policy fields of the two day-120 replies, scrollable">
      <table className="data-table bovi-policy">
        <caption>
          Policy fields as written in the two day-120 replies (model-written). <Claim kind="recorded" compact />
        </caption>
        <thead>
          <tr>
            <th scope="col">Field</th>
            <th scope="col">Experiment</th>
            <th scope="col">Neutral world</th>
          </tr>
        </thead>
        <tbody>
          {POLICY_ROWS.map((r) => {
            const x = a.policy[r.k];
            const y = b.policy[r.k];
            const diff = JSON.stringify(x) !== JSON.stringify(y);
            return (
              <tr key={r.k} className={r.k === 'seek_partner' ? 'pivot' : diff ? 'diff' : undefined}>
                <th scope="row" style={{ fontWeight: 400 }}>
                  {r.label}
                </th>
                <td>{String(x)}</td>
                <td>{String(y)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function Bovi() {
  const dest = destination('/bovi')!;
  usePageMeta(dest.title, dest.description);
  const ea = usePeopleArchive(EXP);
  const na = usePeopleArchive(NEU);
  const ed = useData<PeopleDetailFile>(runPath(EXP, 'people/r3.json'));
  const nd = useData<PeopleDetailFile>(runPath(NEU, 'people/r3.json'));
  const ec = useData<ConversationsFile>(runPath(EXP, 'conversations.json'));
  const nc = useData<ConversationsFile>(runPath(NEU, 'conversations.json'));
  const er = useData<RunData>(runPath(EXP, 'run.json'));
  const nr = useData<RunData>(runPath(NEU, 'run.json'));
  const cur = useData<Curricula>('curricula/curricula.json');
  const contrasts = useData<{ data: { measures: { population: { sampling_r3_abs_vs_null_mean_abs_pair_diff: [number, number]; C3_label: string } } } }>('findings/contrasts.json');

  const err = ea.error ?? na.error ?? ed.error ?? nd.error ?? ec.error ?? nc.error ?? er.error ?? nr.error ?? cur.error;

  const facts = useMemo(() => {
    if (!ea.archive || !na.archive || !ed.data || !nd.data || !ec.data || !nc.data || !er.data || !nr.data || !cur.data) return null;
    const E = ea.archive,
      N = na.archive;
    const be = E.byId.get(BOVI)!,
      bn = N.byId.get(BOVI)!;
    const de = ed.data.people[BOVI]!,
      dn = nd.data.people[BOVI]!;
    const codesE = ed.data.event_codes;
    const kind = (c: number, codes: Record<string, string>) => codes[String(c)] ?? '';
    const repE = ec.data.replies.filter((r) => r.person === BOVI);
    const repN = nc.data.replies.filter((r) => r.person === BOVI);
    const d120E = repE.find((r) => r.t === 120)!;
    const d120N = repN.find((r) => r.t === 120)!;
    const d0E = repE.find((r) => r.t === 0)!;
    const d0N = repN.find((r) => r.t === 0)!;
    const desc = descendants(E, BOVI);
    const livingDesc = [...desc].filter((id) => E.byId.get(id)!.alive).length;
    const r3EndE = E.people.filter((p) => p.region === 'r3' && p.alive).length;
    const r3EndN = N.people.filter((p) => p.region === 'r3' && p.alive).length;
    const unionsN = dn.events.filter((e) => kind(e[2], nd.data!.event_codes) === 'union').length;
    const unions = de.events.filter((e) => kind(e[2], codesE) === 'union').map((e) => ({ seq: e[0], t: e[1], partner: String(e[3]) }));
    const children = de.children.map((id) => E.byId.get(id)!);
    const byPartner = unions.map((u) => ({ ...u, name: E.byId.get(u.partner)?.name ?? u.partner, kids: children.filter((c) => c.pa === u.partner || c.pb === u.partner) }));
    const lineage = er.data.lineages.find((l) => l.founder === BOVI)!;
    const lineageN = nr.data.lineages.find((l) => l.founder === BOVI)!;
    const aE = cur.data.assignments[EXP]?.r3?.[BOVI] ?? [];
    const aN = cur.data.assignments[NEU]?.r3?.[BOVI] ?? [];
    const sameReading = JSON.stringify(aE) === JSON.stringify(aN);
    const numeracyN = dn.events.find((e) => kind(e[2], nd.data!.event_codes) === 'discovery' && e[3] === 'numeracy');
    const numeracyE = de.events.find((e) => (kind(e[2], codesE) === 'learned' || kind(e[2], codesE) === 'discovery') && e[3] === 'numeracy');
    const inst = (r: RunData, iid: string) => r.institutions.find((i) => i.iid === iid);
    const founded = de.events.find((e) => kind(e[2], codesE) === 'founded_inst');
    const foundedN = dn.events.find((e) => kind(e[2], nd.data!.event_codes) === 'founded_inst');
    // partners of Bovi's partners in the neutral world (as recorded)
    const partnersElsewhere = unions.map((u, order) => {
      const pd = nd.data!.people[u.partner];
      const ev = pd?.events.find((e) => kind(e[2], nd.data!.event_codes) === 'union');
      return { id: u.partner, order, name: E.byId.get(u.partner)?.name ?? u.partner, with: ev ? String(ev[3]) : null, withName: ev ? (N.byId.get(String(ev[3]))?.name ?? String(ev[3])) : null, t: ev?.[1] ?? null, seq: ev?.[0] ?? null, kids: N.byId.get(u.partner)?.children ?? 0 };
    });
    // r3 population by year, from birth and death days in the people index
    const years = Array.from({ length: 101 }, (_, y) => y);
    const series = {
      e: years.map((y) => aliveAt(E, y * 360, (id) => id.startsWith('r3-'))),
      n: years.map((y) => aliveAt(N, y * 360, (id) => id.startsWith('r3-'))),
      d: years.map((y) => aliveAt(E, y * 360, (id) => desc.has(id))),
    };
    const lifeE = [
      ...unions.map((u) => ({ t: u.t, seq: u.seq, kind: 'union', label: `union with ${E.byId.get(u.partner)?.name}` })),
      ...de.events.filter((e) => kind(e[2], codesE) === 'child').map((e) => ({ t: e[1], seq: e[0], kind: 'child', label: `child ${E.byId.get(String(e[3]))?.name ?? ''}` })),
      ...(founded ? [{ t: founded[1], seq: founded[0], kind: 'inst', label: 'founds a common store' }] : []),
      { t: de.death!.t, seq: de.death!.seq, kind: 'died', label: `dies, aged ${de.death!.age}` },
    ].sort((a, b) => a.t - b.t);
    const lifeN = [
      ...(foundedN ? [{ t: foundedN[1], seq: foundedN[0], kind: 'inst', label: 'founds a common store' }] : []),
      ...(numeracyN ? [{ t: numeracyN[1], seq: numeracyN[0], kind: 'discovery', label: 'works out numeracy' }] : []),
      { t: dn.death!.t, seq: dn.death!.seq, kind: 'died', label: `dies, aged ${dn.death!.age}` },
    ].sort((a, b) => a.t - b.t);
    return {
      be,
      bn,
      de,
      dn,
      d120E,
      d120N,
      d0E,
      d0N,
      desc,
      livingDesc,
      r3EndE,
      r3EndN,
      byPartner,
      lineage,
      lineageN,
      aE,
      sameReading,
      numeracyN,
      numeracyE,
      founded,
      foundedN,
      instE: founded ? inst(er.data, String(founded[3])) : undefined,
      partnersElsewhere,
      series,
      lifeE,
      lifeN,
      unionsN,
    };
  }, [ea.archive, na.archive, ed.data, nd.data, ec.data, nc.data, er.data, nr.data, cur.data]);

  if (err)
    return (
      <div className="page wrap section">
        <ErrorState error={err} what="Bovi's two lives" />
      </div>
    );
  if (!facts || !cur.data)
    return (
      <div className="page">
        <Loading label="Opening two lives" />
      </div>
    );

  const f = facts;
  const sources = new Map(cur.data.sources.map((s) => [s.id, s]));
  const ageDay0 = Math.floor(-f.be.birthT / 360);
  const sampling = contrasts.data?.data.measures.population.sampling_r3_abs_vs_null_mean_abs_pair_diff;

  return (
    <div className="page bovi-page">
      <section className="bovi-hero" aria-labelledby="bovi-title">
        <div className="bh-head wrap full">
          <div className="bh-title">
            <nav aria-label="Breadcrumb" className="breadcrumbs">
              <Link to="/">Ethosutra</Link>
              <span aria-hidden="true">/</span>
              <span aria-current="page">{dest.title}</span>
            </nav>
            <p className="eyebrow">{`${dest.num} · ${dest.title}`}</p>
            <h1 id="bovi-title">
              One founder. <em>Two lives.</em>
            </h1>
          </div>
          <p className="bh-lead">
            Aged {ageDay0} on the first day, Bovi was one of the twenty founders of region r3. Two universes gave her the same four
            passages. In one she had {f.de.children.length} children, and {f.livingDesc} of the {f.r3EndE} people alive in r3 at
            the end descend from her. In the other she had none. <span className="bh-play">Play the century, or drag the year.</span>
          </p>
        </div>
        <div className="wrap full">
          <Butterfly
            exp={ea.archive!}
            neu={na.archive!}
            root={BOVI}
            expRun={EXP}
            neuRun={NEU}
            expSlug="experiment"
            neuSlug="neutral"
            forkExp={f.d120E.policy.seek_partner === true}
            forkNeu={f.d120N.policy.seek_partner === true}
            regionAliveExp={f.series.e}
            regionAliveNeu={f.series.n}
            noUnionNeu={f.unionsN === 0 && f.dn.children.length === 0}
          />
          <div className="bh-links">
            <Link className="btn small" to={personPath('experiment', BOVI)}>
              Her life in the experiment →
            </Link>
            <Link className="btn small ghost" to={personPath('neutral', BOVI)}>
              Her life in the neutral world →
            </Link>
            <a className="btn small ghost" href="#gen-title">
              The whole line, generation by generation ↓
            </a>
          </div>
        </div>
      </section>

      <section className="wrap section tight bovi-who">
        <div className="split">
          <div>
            <SectionTitle num="01" kicker="Who she was">
              The same founder, <em>twice.</em>
            </SectionTitle>
          </div>
          <div className="prose">
            <p>
              <strong>Bovi</strong> (<code>{BOVI}</code>) was a founder of region r3, aged {ageDay0} on day 0. The engine gave her
              the same traits in both worlds — openness {f.de.traits?.openness}, conscientiousness {f.de.traits?.conscientiousness},
              neuroticism {f.de.traits?.neuroticism} — and the same place among the same nineteen companions.
            </p>
            <p>
              Region r3 studied the <strong>control curriculum</strong> in both universes: descriptive astronomy from the same era as
              the philosophical texts, with no moral teaching. In the experiment the other five regions studied philosophy; in
              the neutral world every region studied the control. For r3, nothing about the reading changed.
            </p>
            <p className="small muted">
              <Claim kind="recorded" compact /> Traits, assignments and dates from the final checkpoints and the curriculum
              manifest.
            </p>
          </div>
        </div>
      </section>

      <section className="parchment section bovi-reading" aria-labelledby="reading-title">
        <div className="wrap">
          <p className="eyebrow">02 · What she read</p>
          <h2 id="reading-title">Four passages, identical in both worlds.</h2>
          <p className="reading-check">
            {f.sameReading ? '✓' : '✗'} The same four passage ids were assigned to {BOVI} in both runs (recomputed with{' '}
            <code>heritage_for(config)</code> for each run). Corpus checksum <code>{cur.data.passages_sha256.slice(0, 12)}…</code>
          </p>
          <ol className="passages">
            {f.aE.map((pid, i) => {
              const p = cur.data!.passages[pid];
              if (!p) return null;
              const s = sources.get(p.source);
              return (
                <li key={pid}>
                  <span className="ps-num">{i + 1}</span>
                  <blockquote>
                    <p>{p.text}</p>
                  </blockquote>
                  <p className="ps-meta micro">
                    {s ? (
                      <>
                        <i>{s.work}</i> — {s.author}
                        {s.translator ? `, tr. ${s.translator}` : ''} ({s.published}) · {s.license}
                      </>
                    ) : (
                      p.source
                    )}{' '}
                    · {p.locator} · {p.words} words · <code>{pid}</code>
                  </p>
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      <section className="wrap section bovi-day0">
        <SectionTitle num="03" kicker="Day 0 · the same question">
          The same prompt, <em>two different answers.</em>
        </SectionTitle>
        <div className="prose" style={{ marginBottom: '2rem' }}>
          <p>
            After reading, each founder’s first reflection was written by a language model (the Luna tier). The prompt for Bovi
            was byte-for-byte the same in both worlds — the same hash, <code>{(f.d0E.prompt_hash ?? '').slice(0, 12)}…</code>
            {f.d0E.prompt_hash === f.d0N.prompt_hash ? ' in both' : ' and a different one in the other world'}. The model, sampled
            twice, answered differently.
          </p>
        </div>
        <div className="side-by-side">
          <div>
            <p className="sbs-run" style={{ ['--c' as string]: RUN_BY_ID[EXP].color }}>
              002 · The Experiment
            </p>
            <ModelQuote id={f.d0E.id} tier={f.d0E.tier} run={EXP} seq={f.d0E.seq}>
              {f.d0E.reflection}
            </ModelQuote>
          </div>
          <div>
            <p className="sbs-run" style={{ ['--c' as string]: RUN_BY_ID[NEU].color }}>
              HYB · The Neutral World
            </p>
            <ModelQuote id={f.d0N.id} tier={f.d0N.tier} run={NEU} seq={f.d0N.seq}>
              {f.d0N.reflection}
            </ModelQuote>
          </div>
        </div>
        <p className="small muted">
          Both replies set <code>seek_partner: {String(f.d0E.policy.seek_partner)}</code> /{' '}
          <code>{String(f.d0N.policy.seek_partner)}</code>. From here the two worlds’ records already differ, so every later prompt
          differs too.
        </p>
      </section>

      <section className="bovi-120 section" aria-labelledby="d120-title">
        <div className="wrap">
          <p className="eyebrow">04 · Day 120 · the fork</p>
          <h2 id="d120-title">
            A question about the common store. <em>An answer about family.</em>
          </h2>
          <div className="prose" style={{ margin: '1.4rem 0 2.4rem' }}>
            <p>
              On day 120 a scored situation — founding an institution — was sent to the Terra tier for Bovi in both worlds. By then
              the prompts were no longer identical (hashes <code>{(f.d120E.prompt_hash ?? '').slice(0, 8)}…</code> and{' '}
              <code>{(f.d120N.prompt_hash ?? '').slice(0, 8)}…</code>): the day-0 replies and 120 days of local life had already
              diverged. In both worlds the reply founded a <i>Common Store and Learning Circle</i>. Alongside, it rewrote her
              policy. In one world the new policy kept her seeking a partner. In the other it did not.
            </p>
          </div>
          <div className="side-by-side">
            <div>
              <p className="sbs-run" style={{ ['--c' as string]: RUN_BY_ID[EXP].color }}>
                002 · The Experiment · seek_partner: <b className="yes">true</b>
              </p>
              <ModelQuote id={f.d120E.id} tier={f.d120E.tier} run={EXP} seq={f.d120E.seq} who={`Bovi, ${stamp(f.d120E.t)}`}>
                {f.d120E.reflection}
              </ModelQuote>
            </div>
            <div>
              <p className="sbs-run" style={{ ['--c' as string]: RUN_BY_ID[NEU].color }}>
                HYB · The Neutral World · seek_partner: <b className="no">false</b>
              </p>
              <ModelQuote id={f.d120N.id} tier={f.d120N.tier} run={NEU} seq={f.d120N.seq} who={`Bovi, ${stamp(f.d120N.t)}`}>
                {f.d120N.reflection}
              </ModelQuote>
            </div>
          </div>
          <div className="d120-table">
            <PolicyTable a={f.d120E} b={f.d120N} />
            <div className="row" style={{ marginTop: '1rem' }}>
              <Evidence
                spec={{
                  id: 'bovi-day-120',
                  title: 'Bovi’s day-120 replies',
                  claim: 'recorded',
                  definition: (
                    <>
                      The model reply to situation <code>{f.d120E.id}</code> in each world, verbatim, with the policy it set. The
                      engine applied both replies (<code>applied: true</code>).
                    </>
                  ),
                  runs: [EXP, NEU],
                  timeRange: 'Day 120 (year 1)',
                  source: (
                    <>
                      <code>decisions</code> table (kind reply) of each archive; decision events{' '}
                      <Cite code="002" seq={f.d120E.seq} /> and <Cite code="HYB" seq={f.d120N.seq} />. Policy records{' '}
                      <code>policies</code> in <code>people/r3.json</code>.
                    </>
                  ),
                  limitations: [
                    'These are a language model’s words, written when the engine asked it to decide for a simulated person.',
                    'The two prompts were not identical: the worlds had already diverged before day 120.',
                    'A single pair of histories cannot show what would have happened under a different reply.',
                  ],
                  downloads: [
                    { label: 'experiment replies', path: runPath(EXP, 'conversations.json') },
                    { label: 'neutral replies', path: runPath(NEU, 'conversations.json') },
                  ],
                }}
              />
            </div>
          </div>
        </div>
      </section>

      <section className="wrap section bovi-lives" aria-labelledby="lives-title">
        <SectionTitle num="05" kicker="Two lives" id="lives-title">
          Ninety days later, a union. <em>Or never.</em>
        </SectionTitle>
        <TwoLives exp={f.lifeE} neu={f.lifeN} />
        <div className="lives-cols">
          <div>
            <h3 className="lc-title" style={{ ['--c' as string]: RUN_BY_ID[EXP].color }}>
              In the experiment
            </h3>
            <ul className="lc-list">
              {f.byPartner.map((u) => (
                <li key={u.seq}>
                  Formed a union with <Link to={personPath('experiment', u.partner)}>{u.name}</Link> on {stamp(u.t)} <Cite code="002" seq={u.seq} />. {u.kids.length}{' '}
                  children:{' '}
                  {u.kids.map((k, i) => (
                    <span key={k.id}>
                      {i > 0 && ', '}
                      <Link to={personPath('experiment', k.id)}>{k.name}</Link> <span className="faint">(Y{yearOf(k.birthT)})</span>
                    </span>
                  ))}
                  .
                </li>
              ))}
              {f.numeracyE && (
                <li>
                  Learned numeracy from neighbours in year {yearOf(f.numeracyE[1])} <Cite code="002" seq={f.numeracyE[0]} />.
                </li>
              )}
              <li>
                Died of {f.de.death!.cause} in year {yearOf(f.de.death!.t)}, aged {f.de.death!.age} <Cite code="002" seq={f.de.death!.seq} />.
              </li>
            </ul>
          </div>
          <div>
            <h3 className="lc-title" style={{ ['--c' as string]: RUN_BY_ID[NEU].color }}>
              In the neutral world
            </h3>
            <ul className="lc-list">
              <li>From day 120 to her death her recorded policy never again sought a partner. No union is recorded; no child was born to her.</li>
              {f.numeracyN && (
                <li>
                  Worked out numeracy herself — counting and tallies — in year {yearOf(f.numeracyN[1])} <Cite code="HYB" seq={f.numeracyN[0]} />.
                </li>
              )}
              <li>
                Died of {f.dn.death!.cause} in year {yearOf(f.dn.death!.t)}, aged {f.dn.death!.age} <Cite code="HYB" seq={f.dn.death!.seq} />.
              </li>
              {f.partnersElsewhere
                .filter((p) => p.with)
                .map((p) => (
                  <li key={p.id} className="faint-li">
                    {p.name}, her {p.order === 0 ? 'first' : 'second'} partner in the experiment, formed a union with{' '}
                    <Link to={personPath('neutral', p.with!)}>{p.withName}</Link> on {stamp(p.t!)} <Cite code="HYB" seq={p.seq} /> and had {p.kids}{' '}
                    {p.kids === 1 ? 'child' : 'children'}.
                  </li>
                ))}
            </ul>
          </div>
        </div>
      </section>

      <section className="genealogy-section section" aria-labelledby="gen-title">
        <div className="wrap">
          <p className="eyebrow">06 · The line</p>
          <h2 id="gen-title">
            {fmt(f.lineage.descendants_born)} descendants in {f.lineage.deepest_generation} generations.
          </h2>
          <p className="lead gen-lead">
            Every descendant of Bovi in the experiment, each drawn once. Cousins married within the line, so many children have
            two parents who both descend from her — both edges are kept. Gold: the {f.livingDesc} alive at the end.
          </p>
          <div className="row" style={{ marginBottom: '1.2rem' }}>
            <Claim kind="metric" />
            <Evidence
              spec={{
                id: 'bovi-lineage',
                title: 'Bovi’s descendants',
                claim: 'metric',
                definition:
                  'Descendants: every person with Bovi as a parent, or with a parent who is a descendant, counted once. Living: descendants alive at day 36,000 (the end state).',
                runs: [EXP, NEU],
                timeRange: 'Day 0 – day 36,000',
                source: (
                  <>
                    Parent links in each run’s final checkpoint (<code>people/index.json</code>). The same numbers are in the evidence
                    pack’s lineages: {f.lineage.children} children, {f.lineage.descendants_born} born, {f.lineage.descendants_living_at_end}{' '}
                    living (experiment); {f.lineageN.children}, {f.lineageN.descendants_born}, {f.lineageN.descendants_living_at_end}{' '}
                    (neutral world).
                  </>
                ),
                limitations: ['Generation rows follow the engine’s generation number (one more than the older parent).'],
                downloads: [{ label: 'experiment people index', path: runPath(EXP, 'people/index.json') }],
              }}
            />
          </div>
        </div>
        <div className="wrap full">
          <Genealogy archive={ea.archive!} root={BOVI} runSlug="experiment" />
        </div>
        <div className="wrap">
          <div className="mirror">
            <p className="sbs-run" style={{ ['--c' as string]: RUN_BY_ID[NEU].color }}>
              HYB · The same founder in the neutral world
            </p>
            <svg viewBox="0 0 600 150" className="mirror-svg" role="img" aria-label="In the neutral world, Bovi has no descendants">
              <circle cx={300} cy={36} r={11} fill="#101411" stroke={REGION_COLOR.r3} strokeWidth={2.4} />
              <text x={300} y={16} textAnchor="middle" className="gen-root-label">
                Bovi
              </text>
              <line x1={300} y1={50} x2={300} y2={92} stroke="rgba(241,235,221,0.2)" strokeDasharray="3 4" />
              <rect x={110} y={96} width={380} height={34} rx={17} fill="none" stroke="rgba(241,235,221,0.14)" strokeDasharray="4 5" />
              <text x={300} y={118} textAnchor="middle" className="gen-row-sub">
                no union recorded · no children · no descendants
              </text>
            </svg>
          </div>
        </div>
      </section>

      <section className="wrap section bovi-region" aria-labelledby="region-title">
        <SectionTitle num="07" kicker="The region" id="region-title">
          r3 ended with {f.r3EndE} people in one world <em>and {f.r3EndN} in the other.</em>
        </SectionTitle>
        <ChartFrame
          title="People alive in region r3, year by year"
          sub="Both worlds, with the share descended from Bovi in the experiment. Counted from each person’s birth and death days; the axis counts years elapsed since day 0."
          claim={<Claim kind="metric" compact />}
          card={[
            { k: 'Runs', v: '002 · HYB' },
            { k: 'Metric', v: 'alive on day 360 × years elapsed' },
            { k: 'Source', v: 'people/index.json' },
          ]}
          table={
            <DataTable
              rows={[0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]}
              columns={[
                { key: 'y', label: 'Day', value: (y) => fmt(y * 360) },
                { key: 'e', label: 'Experiment r3', value: (y) => f.series.e[y] },
                { key: 'd', label: 'of whom Bovi’s descendants', value: (y) => f.series.d[y] },
                { key: 'n', label: 'Neutral world r3', value: (y) => f.series.n[y] },
              ]}
            />
          }
        >
          <LineChart
            label="People alive in region r3 by year in the experiment and the neutral world, and Bovi's living descendants in the experiment"
            x={Array.from({ length: 101 }, (_, i) => i)}
            height={320}
            area
            series={[
              { id: 'e', label: 'r3 · experiment', color: RUN_BY_ID[EXP].color, values: f.series.e },
              { id: 'd', label: 'Bovi’s line', color: '#f0d9a6', values: f.series.d, dash: '4 3' },
              { id: 'n', label: 'r3 · neutral', color: RUN_BY_ID[NEU].color, values: f.series.n },
            ]}
            xTicks={[0, 20, 40, 60, 80, 100]}
            xFormat={(v) => `Day ${fmt(v * 360)} · after ${v} years`}
          />
        </ChartFrame>
        {sampling && (
          <p className="small muted region-note">
            <Claim kind="metric" compact /> The gap in r3 — {sampling[0]} people — is the largest difference of any region between
            the two worlds. For scale, two regions of the neutral world differ in end population by {sampling[1]} people on average. By
            the pre-registered rules the population differences between curricula are {contrasts.data?.data.measures.population.C3_label}.
          </p>
        )}
      </section>

      <section className="wrap section tight">
        <Reveal>
          <Caveat title="Path dependence, not proof of cause">
            <p>
              It is tempting to say that one reply decided a region’s fate. The record does not show that. By day 120 the two
              worlds had already diverged; the reply was one of hundreds the model wrote, and the local rules, chance and the
              choices of everyone around her shaped both lines afterwards. What the record does show is <b>path dependence</b>:
              in a small founding population, an early difference in one founder’s family can grow into most of a region’s
              people.
            </p>
            <p>
              r3 ended with {f.r3EndE} people in one world and {f.r3EndN} in the other — one pair of histories, with no
              significance test. Bovi was a simulated agent; her “decisions” were a language model’s replies, not choices of a
              conscious person.
            </p>
          </Caveat>
        </Reveal>
        <div className="row bovi-next">
          <Link className="btn" to="/universes">
            Compare the two universes →
          </Link>
          <Link className="btn ghost" to="/findings">
            The findings
          </Link>
          <Link className="btn ghost" to={`/people?run=experiment&regions=r3`}>
            Everyone in r3
          </Link>
        </div>
      </section>
    </div>
  );
}
