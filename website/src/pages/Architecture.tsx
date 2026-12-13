import { useMemo, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router';
import { Caveat, ErrorState, Loading, SectionTitle } from '../components/Bits';
import { Claim } from '../components/Claim';
import { usePageMeta } from '../components/Layout';
import { useData, useDataMany, type ConversationsFile, type Manifest, type RunData } from '../lib/data';
import { fmt } from '../lib/format';
import { REGIONS, RUNS, RUN_BY_ID, type RunId } from '../lib/runs';
import { destination } from '../lib/site';
import { ADR, BANDS, EDGES, NODES, NODE_BY_ID, NODE_H, NODE_W, type ArchNode } from './lab/archmap';
import { repoHref } from './lab/links';
import { useHashScroll } from './lab/hash';
import { CenturyOfAsking, WhoDecided } from './architecture/Flows';
import { Machine } from './architecture/Machine';
import { Provenance } from './architecture/Provenance';
import { CATEGORIES, TIER_MIN, extTier, localCount } from './architecture/routing';
import '../styles/pages/architecture.css';

// ------------------------------------------------------------------------------------------ helpers

function useArchivedDocs(): Set<string> {
  const idx = useData<{ documents: { path: string }[] }>('docs/index.json');
  return useMemo(() => new Set(idx.data?.documents.map((d) => d.path) ?? []), [idx.data]);
}

export function DocRef({ path, archived, label: given }: { path: string; archived: Set<string>; label?: string }) {
  const [file, section] = path.split(' §');
  const label = given ?? file!.split('/').pop()!.replace(/\.md$/, '') + (section ? ` §${section}` : '');
  if (archived.has(file!)) return <Link to={`/archive#doc=${encodeURIComponent(file!)}`}>{label}</Link>;
  const href = repoHref(file!);
  if (href)
    return (
      <a href={href} target="_blank" rel="noreferrer noopener">
        {label}
      </a>
    );
  return (
    <code title={file} className="arch-path">
      {file}
      {section ? ` §${section}` : ''}
    </code>
  );
}

function FileRef({ f }: { f: string }) {
  const bare = f.split(' ')[0]!;
  const isPath = bare.includes('/') || /\.(py|tsx?|json|sqlite)$/.test(bare);
  const full = !isPath ? null : bare.startsWith('src/') || bare.startsWith('web/') || bare.startsWith('website/') || bare.startsWith('corpora/') || bare.startsWith('artifacts/') ? bare : `src/ethosutra/v3/${bare}`;
  const href = full && !full.includes('<') ? repoHref(full) : null;
  const text = full ? f.replace(bare, full) : f;
  return href ? (
    <a href={href} target="_blank" rel="noreferrer noopener" className="mono">
      {text}
    </a>
  ) : (
    <code>{text}</code>
  );
}

// ------------------------------------------------------------------------------------------ 01 map

function ComponentMap({ archived }: { archived: Set<string> }) {
  const [sel, setSel] = useState('manas');
  const [hover, setHover] = useState<string | null>(null);
  const focus = hover ?? sel;
  const node = NODE_BY_ID[sel]!;
  const linked = useMemo(() => {
    const s = new Set<string>([focus]);
    for (const e of EDGES) if (e.from === focus || e.to === focus) s.add(e.from).add(e.to);
    return s;
  }, [focus]);
  const onKey = (id: string) => (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setSel(id);
    }
  };

  return (
    <div className="arch-map">
      <figure className="arch-figure">
        <svg viewBox="0 0 1200 680" role="group" aria-label="Component map of the Ethosutra engine. Select a component to read how it is implemented.">
          <defs>
            <marker id="arch-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0,0 L8,4 L0,8 z" className="arch-arrowhead" />
            </marker>
          </defs>
          {BANDS.map((b) => (
            <g key={b.id} className={`arch-band band-${b.id}`}>
              <rect x={40} y={b.y} width={1150} height={b.h} rx={10} />
              <text x={30} y={b.y + b.h / 2} transform={`rotate(-90 30 ${b.y + b.h / 2})`} textAnchor="middle" className="arch-band-label">
                {b.label}
              </text>
            </g>
          ))}
          {EDGES.map((e) => {
            const on = e.from === focus || e.to === focus;
            return (
              <g key={e.id} className={`arch-edge${on ? ' on' : ''}${e.kind === 'record' ? ' record' : ''}`}>
                <path d={e.d} markerEnd="url(#arch-arrow)" />
                {e.label && (
                  <text x={e.lx} y={e.ly} className="arch-edge-label">
                    {e.label}
                  </text>
                )}
              </g>
            );
          })}
          {NODES.map((n) => {
            const w = n.w ?? NODE_W;
            const h = n.h ?? NODE_H;
            const wide = n.id === 'engine';
            const cls = ['arch-node', `band-${n.band}`, sel === n.id ? 'sel' : '', linked.has(n.id) ? 'linked' : 'dim'].join(' ');
            return (
              <g
                key={n.id}
                className={cls}
                transform={`translate(${n.x},${n.y})`}
                tabIndex={0}
                role="button"
                aria-pressed={sel === n.id}
                onClick={() => setSel(n.id)}
                onKeyDown={onKey(n.id)}
                onMouseEnter={() => setHover(n.id)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(n.id)}
                onBlur={() => setHover(null)}
              >
                <rect width={w} height={h} rx={7} />
                {wide ? (
                  <>
                    <text x={18} y={29} className="arch-kicker">
                      {n.kicker}
                    </text>
                    <text x={88} y={29} className="arch-title small">
                      {n.title}
                    </text>
                  </>
                ) : (
                  <>
                    <text x={14} y={24} className="arch-kicker">
                      {n.kicker}
                    </text>
                    <text x={14} y={47} className="arch-title">
                      {n.label ?? n.title}
                    </text>
                    <text x={14} y={63} className="arch-file">
                      {n.files[0]!.split(' ')[0]!.split('/').pop()}
                    </text>
                  </>
                )}
              </g>
            );
          })}
          <g className="arch-legend" transform="translate(80,400)">
            <rect width={340} height={72} rx={7} />
            <line x1={16} y1={24} x2={56} y2={24} className="arch-legend-flow" markerEnd="url(#arch-arrow)" />
            <text x={66} y={28}>
              what the world asks and does
            </text>
            <line x1={16} y1={50} x2={56} y2={50} className="arch-legend-record" markerEnd="url(#arch-arrow)" />
            <text x={66} y={54}>
              what is written to the record
            </text>
          </g>
        </svg>
        <figcaption className="micro faint">
          Select a component (click, or Tab then Enter). Arrows show the main flows; the documents describe every one of them.
        </figcaption>
      </figure>

      <div className="arch-chips" role="group" aria-label="Components">
        {BANDS.map((b) => (
          <div key={b.id} className="arch-chip-band">
            <p className="eyebrow plain">{b.label}</p>
            <div className="arch-chip-row">
              {NODES.filter((n) => n.band === b.id).map((n) => (
                <button key={n.id} type="button" aria-pressed={sel === n.id} className={`arch-chip band-${n.band}`} onClick={() => setSel(n.id)}>
                  <span className="mono micro">{n.kicker}</span> {n.id === 'engine' ? 'Deterministic engine' : n.title}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      <NodeDetail node={node} archived={archived} />
    </div>
  );
}

function NodeDetail({ node, archived }: { node: ArchNode; archived: Set<string> }) {
  return (
    <article className={`arch-detail band-${node.band}`} aria-live="polite">
      <header>
        <p className="eyebrow plain">
          {node.kicker}
          {node.aka && <span className="faint"> · {node.aka}</span>}
        </p>
        <h3>{node.id === 'engine' ? 'The deterministic engine' : node.title}</h3>
      </header>
      <p className="arch-summary">{node.summary}</p>
      <ul className="arch-facts">
        {node.facts.map((f) => (
          <li key={f}>{f}</li>
        ))}
      </ul>
      <dl className="kv arch-kv">
        <dt>Code</dt>
        <dd>
          <ul className="arch-refs">
            {node.files.map((f) => (
              <li key={f}>
                <FileRef f={f} />
              </li>
            ))}
          </ul>
        </dd>
        {node.docs.length > 0 && (
          <>
            <dt>Read</dt>
            <dd>
              <ul className="arch-refs">
                {node.docs.map((d) => (
                  <li key={d}>
                    <DocRef path={d} archived={archived} />
                  </li>
                ))}
              </ul>
            </dd>
          </>
        )}
      </dl>
    </article>
  );
}

// ------------------------------------------------------------------------------------------ 02 journey

function Journey({ run }: { run: RunData | undefined }) {
  const [cat, setCat] = useState<(typeof CATEGORIES)[number]['id']>('famine');
  const c = CATEGORIES.find((x) => x.id === cat)!;
  const ds = Math.floor((c.stakes - 50) / 4);
  const dn = Math.floor((c.novelty - 50) / 5);
  const score = Math.max(0, Math.min(100, c.base + ds + dn));
  const wanted = c.id === 'education' ? 'luna' : (TIER_MIN.find((t) => score >= t.min)?.tier ?? 'local');
  const chain = c.id === 'education' ? ['luna'] : TIER_MIN.filter((t) => score >= t.min).map((t) => t.tier);
  const raised = run ? REGIONS.reduce((a, r) => a + (run.cognition.situations_by_category[r]?.[c.id] ?? 0), 0) : null;
  const meta = run ? RUN_BY_ID[run.run] : null;

  return (
    <div className="journey">
      <div className="seg journey-cats" role="group" aria-label="Situation category">
        {CATEGORIES.map((x) => (
          <button key={x.id} type="button" aria-pressed={x.id === cat} onClick={() => setCat(x.id)}>
            {x.label}
          </button>
        ))}
      </div>
      <ol className="journey-steps">
        <li>
          <span className="journey-n">1</span>
          <h4>Raised</h4>
          <p>{c.trigger}</p>
          {raised !== null && meta && (
            <p className="micro faint">
              {fmt(raised)} raised in {meta.title}
            </p>
          )}
        </li>
        <li>
          <span className="journey-n">2</span>
          <h4>Scored</h4>
          <p className="journey-formula mono">
            {c.base} {ds < 0 ? '−' : '+'} {Math.abs(ds)} {dn < 0 ? '−' : '+'} {Math.abs(dn)} = <b>{score}</b>
          </p>
          <p className="micro faint">
            base {c.base}; stakes {c.stakes} → ⌊({c.stakes} − 50) / 4⌋; novelty {c.novelty} → ⌊({c.novelty} − 50) / 5⌋. Stakes and novelty are fixed per category, so each category has one score.
          </p>
        </li>
        <li>
          <span className="journey-n">3</span>
          <h4>Routed</h4>
          <p>
            {c.pool} pool → wants <b className={`tier-${wanted}`}>{wanted}</b>
          </p>
          <p className="micro faint">
            {c.id === 'education'
              ? 'Education always goes to luna, up to 20 per society.'
              : `If the society’s share of ${wanted} is used, it falls ${chain.length > 1 ? `to ${chain.slice(1).join(', then ')}, then ` : ''}to the local rules. ${c.pool === 'life' ? 'A life call also needs the month’s slot and released envelope.' : 'Contact draws on a reserve of 10 per society.'}`}
          </p>
        </li>
        <li>
          <span className="journey-n">4</span>
          <h4>Answered</h4>
          <p>By a language model at that service level, or by the local rules when no pool or tier is free (or the world is local-only).</p>
        </li>
        <li>
          <span className="journey-n">5</span>
          <h4>Applied</h4>
          <p>A reflection, up to a few beliefs, and optionally a new personal policy or institution charter, each re-validated against its schema. Invalid output falls back to the local answer.</p>
        </li>
        <li>
          <span className="journey-n">6</span>
          <h4>Recorded</h4>
          <p>A decision record with the prompt hash and raw reply, and a decision event in the hash chain. The prompt text is not stored; it can be rebuilt from the state.</p>
        </li>
      </ol>
    </div>
  );
}

// ------------------------------------------------------------------------------------------ 03 ladder

interface Rung {
  name: string;
  kind: string;
  does: string;
  config: string;
  value: (d: RunData) => number | null;
  unit: (d: RunData) => string;
  tone: string;
  metaphor?: boolean;
}

const RUNGS: Rung[] = [
  {
    name: 'Prakriti',
    kind: 'deterministic processes',
    does: 'Physical and biological processes: growth, hunger, birth, disease, death. It makes no decisions.',
    config: 'engine.py · CHRONOS, PRAKRITI, JIVA',
    value: (d) => d.status.events,
    unit: () => 'events in the history (all layers)',
    tone: 'prakriti',
  },
  {
    name: 'Local policy',
    kind: 'rules',
    does: 'Ordinary behaviour: the weekly household plan, sharing, unions, migration, institutions, conflict, and every situation not sent out.',
    config: 'economy.py · society.py · manas.local_resolve',
    value: (d) => localCount(d),
    unit: () => 'situations resolved locally (plus every weekly plan)',
    tone: 'local',
  },
  {
    name: 'Laya',
    kind: 'local typed decisions',
    does: 'Multiple-choice questions inside two social rules: dispute response (acting), belief stance (shadow, never applied).',
    config: 'convaiinnovations/laya @ 55cf4c4 · acts at confidence ≥ 0.6',
    value: (d) => d.cognition.laya.belief_stance?.shadow ?? 0,
    unit: () => 'shadow evaluations · 0 authoritative',
    tone: 'laya',
  },
  {
    name: 'Luna',
    kind: 'service level',
    does: 'Contextual deliberation: education, coming of age, famine, migration, new institutions, decades.',
    config: 'gpt-5.6-luna · low effort · score ≥ 45',
    value: (d) => extTier(d, 'luna'),
    unit: () => 'requests',
    tone: 'luna',
  },
  {
    name: 'Terra',
    kind: 'service level',
    does: 'More complex personal reasoning: institutions and leadership.',
    config: 'gpt-5.6-terra · low effort · score ≥ 60 · 60 per run',
    value: (d) => extTier(d, 'terra'),
    unit: () => 'requests',
    tone: 'terra',
  },
  {
    name: 'Sol',
    kind: 'service level',
    does: 'Deeper reasoning: conflict, and contact when astra is used.',
    config: 'gpt-5.6-sol · medium effort · score ≥ 75 · 30 per run',
    value: (d) => extTier(d, 'sol'),
    unit: () => 'requests',
    tone: 'sol',
  },
  {
    name: 'Astra',
    kind: 'service level',
    does: 'Exceptional deliberation: meeting a settlement of another people. The Sol model at high reasoning effort.',
    config: 'gpt-5.6-sol · high effort · score ≥ 92 · 6 per run',
    value: (d) => extTier(d, 'astra'),
    unit: () => 'requests',
    tone: 'astra',
  },
  {
    name: 'Brahman',
    kind: 'metaphor, not in the code',
    does: 'A name for what lies outside the world: the people and tools that wrote its rules, launched its runs and read its archive. It decides nothing inside any history.',
    config: 'no file, no model, no counter',
    value: () => null,
    unit: () => 'outside the world',
    tone: 'brahman',
    metaphor: true,
  },
];

function Ladder({ run }: { run: RunData }) {
  const vals = RUNGS.map((r) => r.value(run));
  const max = Math.max(...vals.map((v) => v ?? 0), 1);
  return (
    <ol className="ladder">
      {RUNGS.map((r, i) => {
        const v = vals[i] ?? null;
        const pct = v === null ? 0 : v === 0 ? 0 : Math.max(2, (Math.log10(v + 1) / Math.log10(max + 1)) * 100);
        return (
          <li key={r.name} className={`rung rung-${r.tone}${r.metaphor ? ' metaphor' : ''}`}>
            <div className="rung-name">
              <span className="rung-title">{r.name}</span>
              <span className="rung-kind">{r.kind}</span>
            </div>
            <div className="rung-body">
              <p>{r.does}</p>
              <p className="rung-config mono">{r.config}</p>
            </div>
            <div className="rung-count">
              {v === null ? (
                <span className="rung-null">
                  <Claim kind="artistic" compact /> —
                </span>
              ) : (
                <span className="numeral rung-num">{fmt(v)}</span>
              )}
              <span className="rung-unit">{r.unit(run)}</span>
              <span className="rung-bar" aria-hidden="true">
                <i style={{ width: `${pct}%` }} />
              </span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

// ------------------------------------------------------------------------------------------ 04 envelopes

function Envelope() {
  const cells = Array.from({ length: 100 }, (_, i) => (i < 20 ? 'edu' : i < 30 ? 'contact' : 'life'));
  return (
    <figure className="envelope" aria-label="One society's envelope: 100 requests, 20 for education, 10 reserved for contact, 70 for life">
      <div className="envelope-grid" aria-hidden="true">
        {cells.map((c, i) => (
          <i key={i} className={`env-${c}`} style={i >= 30 ? { opacity: 0.45 + 0.55 * (Math.floor((i - 30) / 7) + 1) / 10 } : undefined} />
        ))}
      </div>
      <figcaption>
        <span>
          <i className="env-edu" /> 20 education (day 0, luna)
        </span>
        <span>
          <i className="env-contact" /> 10 contact reserve
        </span>
        <span>
          <i className="env-life" /> 70 life, released 7 per decade, ≤ 1 per month
        </span>
      </figcaption>
    </figure>
  );
}

function EnvelopeTable({ run }: { run: RunData }) {
  const rows = REGIONS.map((r) => {
    const t = run.cognition.decisions_by_layer_tier[r] ?? {};
    const luna = t['external/luna'] ?? 0;
    const terra = t['external/terra'] ?? 0;
    const sol = t['external/sol'] ?? 0;
    const astra = t['external/astra'] ?? 0;
    return { r, luna, terra, sol, astra, total: luna + terra + sol + astra, local: t['local/None'] ?? 0 };
  });
  const sum = (k: keyof (typeof rows)[number]) => rows.reduce((a, x) => a + (x[k] as number), 0);
  return (
    <div className="table-wrap" tabIndex={0} role="region" aria-label="Situations by region and layer, scrollable">
      <table className="data-table">
        <caption className="micro faint">
          {RUN_BY_ID[run.run].title}: situations by region of birth and the layer that answered them (run.json, cognition.decisions_by_layer_tier). Caps per society:
          terra 10, sol 5, astra 1.
        </caption>
        <thead>
          <tr>
            <th scope="col">Region</th>
            <th scope="col">luna</th>
            <th scope="col">terra</th>
            <th scope="col">sol</th>
            <th scope="col">astra</th>
            <th scope="col">model total / 100</th>
            <th scope="col">local</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((x) => (
            <tr key={x.r}>
              <th scope="row">
                <span className="rdot" style={{ background: `var(--${x.r})` }} /> {x.r}
              </th>
              <td>{fmt(x.luna)}</td>
              <td>{fmt(x.terra)}</td>
              <td>{fmt(x.sol)}</td>
              <td>{fmt(x.astra)}</td>
              <td>
                <b>{fmt(x.total)}</b>
              </td>
              <td className="faint">{fmt(x.local)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">All</th>
            <td>{fmt(sum('luna'))}</td>
            <td>{fmt(sum('terra'))}</td>
            <td>{fmt(sum('sol'))}</td>
            <td>{fmt(sum('astra'))}</td>
            <td>
              <b>{fmt(sum('total'))}</b> / 600
            </td>
            <td className="faint">{fmt(sum('local'))}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

// ------------------------------------------------------------------------------------------ page

const RUN_IDS = RUNS.map((r) => r.id);

export default function Architecture() {
  const d = destination('/architecture');
  usePageMeta(d?.title ?? 'Architecture', d?.description);
  useHashScroll();
  const archived = useArchivedDocs();
  const runs = useDataMany<RunData>(RUN_IDS.map((r) => `runs/${r}/run.json`));
  const manifest = useData<Manifest>('manifest.json');
  const [runId, setRunId] = useState<RunId>('v3-chronicles-002');
  const byId = useMemo(() => Object.fromEntries((runs.data ?? []).map((r) => [r.run, r])) as Partial<Record<RunId, RunData>>, [runs.data]);
  const run = byId[runId];
  const hybrid = (id: RunId) => RUN_BY_ID[id].cognition === 'hybrid';
  const unique = runs.data ? (byId['v3-chronicles-002']?.cognition.replies ?? 0) + (byId['v3-null-hybrid']?.cognition.replies ?? 0) + (byId['v3-chronicles-002-contact']?.cognition.replies_branch_only ?? 0) : null;

  const RunPicker = ({ only }: { only?: (id: RunId) => boolean }) => (
    <div className="seg run-picker" role="group" aria-label="World">
      {RUNS.filter((r) => !only || only(r.id)).map((r) => (
        <button key={r.id} type="button" aria-pressed={runId === r.id} onClick={() => setRunId(r.id)}>
          <span className="rdot" style={{ background: r.color }} /> {r.code} · {r.short}
        </button>
      ))}
    </div>
  );

  const conv = useData<ConversationsFile>(hybrid(runId) ? `runs/${runId}/conversations.json` : null);
  const replies = conv.data?.run === runId ? conv.data.replies : undefined;
  const docLink = (path: string, label: string) => <DocRef path={path} archived={archived} label={label} />;

  return (
    <div className="page arch">
      <Machine byId={byId} runId={runId} setRunId={setRunId} replies={replies} manifest={manifest.data} docLink={docLink}>
        <nav aria-label="Breadcrumb" className="breadcrumbs">
          <Link to="/">Ethosutra</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page">{d?.title ?? 'Architecture'}</span>
        </nav>
        <p className="eyebrow mx-eyebrow">{`${d?.num ?? 'IX'} · Architecture`}</p>
      </Machine>
      {runs.error && (
        <div className="wrap">
          <ErrorState error={runs.error} what="the run summaries" />
        </div>
      )}

      <section className="section tight wrap" aria-labelledby="journey-title">
        <SectionTitle num="01" kicker="Decision provenance" id="situation">
          <span id="journey-title">Follow one recorded decision, from the moment it was raised to its replay.</span>
        </SectionTitle>
        <p className="lead arch-lead">
          The engine asks only at moments its rules define. Each step below is read from the archive of the world chosen above: the situation, the
          router’s arithmetic, the service level, the model’s words, the event that recorded them.
        </p>
        <Provenance run={run} replies={replies} loading={conv.loading} />
        <details className="arch-more">
          <summary>Every category’s route, with the documented numbers</summary>
          {runs.loading && !run ? <Loading /> : <Journey run={run} />}
        </details>
      </section>

      <section className="section tight wrap" aria-labelledby="flows-title">
        <SectionTitle num="02" kicker="The hierarchy, measured" id="flows">
          <span id="flows-title">Rules answered almost everything. The model spoke at the turning points.</span>
        </SectionTitle>
        <div className="flows-grid">
          <WhoDecided byId={byId} />
          <CenturyOfAsking run={run} replies={replies} />
        </div>
      </section>

      <section className="section tight wrap" aria-labelledby="ladder-title">
        <SectionTitle num="03" kicker="Cognitive levels" id="levels">
          <span id="ladder-title">Eight names, and what each one did.</span>
        </SectionTitle>
        <div className="split arch-split">
          <div className="prose">
            <p>
              Season One gave names to the ways a decision can be made. They are <b>Ethosutra service levels and layers, not separate minds</b>: the same
              simulated person may have a famine answered by luna in one month and by the local rules in the next.
            </p>
            <p>
              They are not one escalation ladder either. The router sends each situation either to a model or to the local rules, and never to Laya, which is
              asked only from inside two social rules. Astra is not a separate model: it is the Sol model at high reasoning effort.
            </p>
          </div>
          <Caveat title="What the counts are">
            <p>
              Counts are read from each run’s archive summary. Laya’s shadow evaluations were never applied, and Laya made no authoritative decision in any
              run. “Local” counts only situations; the weekly household plans, which run for every household, are not counted.
            </p>
          </Caveat>
        </div>
        <RunPicker />
        {runs.error && <ErrorState error={runs.error} what="the run summaries" />}
        {run ? <Ladder run={run} /> : <Loading />}
      </section>

      <section className="section tight wrap" aria-labelledby="env-title">
        <SectionTitle num="04" kicker="Equal envelopes" id="envelopes">
          <span id="env-title">Every society had the same hundred requests.</span>
        </SectionTitle>
        <div className="split arch-split">
          <div>
            <Envelope />
            <div className="prose">
              <p>
                A run had 600 requests: 100 per society. Envelopes and tier shares are per society, so no society could spend another’s requests, and
                routing depends only on the world’s own counters, so a resumed run routes exactly as before. Tier caps for the run: terra 60, sol 30, astra 6,
                shared equally.
              </p>
            </div>
          </div>
          <div className="unique">
            <p className="eyebrow plain">Requests actually sent across Season One</p>
            <p className="numeral unique-num">{unique !== null ? fmt(unique) : '…'}</p>
            <ul className="unique-sum">
              <li>
                <span className="rdot" style={{ background: RUN_BY_ID['v3-chronicles-002'].color }} /> {fmt(byId['v3-chronicles-002']?.cognition.replies)} in the
                Experiment
              </li>
              <li>
                <span className="rdot" style={{ background: RUN_BY_ID['v3-null-hybrid'].color }} /> {fmt(byId['v3-null-hybrid']?.cognition.replies)} in the Neutral
                World
              </li>
              <li>
                <span className="rdot" style={{ background: RUN_BY_ID['v3-chronicles-002-contact'].color }} />{' '}
                {fmt(byId['v3-chronicles-002-contact']?.cognition.replies_branch_only)} made by the Contact Branch after year 60
              </li>
            </ul>
            <p className="small muted">
              The branch’s own total of {fmt(byId['v3-chronicles-002-contact']?.status.external_used)} includes the{' '}
              {fmt((byId['v3-chronicles-002-contact']?.status.external_used ?? 0) - (byId['v3-chronicles-002-contact']?.cognition.replies_branch_only ?? 0))} it
              shares with the Experiment before the branch point; they are counted once. The two local worlds sent none.
            </p>
          </div>
        </div>
        <RunPicker only={hybrid} />
        {run && hybrid(runId) ? <EnvelopeTable run={run} /> : <p className="small muted">The local worlds sent no model requests. Choose a hybrid world to see its envelopes.</p>}
        {runId === 'v3-chronicles-002-contact' && (
          <p className="small muted arch-note">
            <Claim kind="interpretation" compact /> The branch’s 14 contact situations match its 6 astra and 8 sol requests: contact asks for astra, each society’s
            astra share is one, and the next request falls to sol. This branch is exploratory and carries the resume defect.
          </p>
        )}
      </section>

      <section className="section tight wrap" aria-labelledby="map-title">
        <SectionTitle num="05" kicker="Component map" id="map">
          <span id="map-title">Every part, with its code and the decision that shaped it.</span>
        </SectionTitle>
        <ComponentMap archived={archived} />
      </section>

      <section className="section tight wrap" aria-labelledby="record-title">
        <SectionTitle num="06" kicker="The record" id="record">
          <span id="record-title">Nothing is shown that the archive does not hold.</span>
        </SectionTitle>
        <div className="record-chain">
          {[
            ['Event', 'Every change is an event, hash-chained to the one before it.'],
            ['Decision', 'Every situation is recorded with the hash of the prompt that was built for it.'],
            ['Checkpoint', 'Every year, the complete state and its hash; a resume must reproduce it.'],
            ['Replay', 'A rerun from day 0 serves recorded replies and refuses any new request.'],
            ['Observatory', 'Read-only views label each answer recorded, interval or frame.'],
          ].map(([t, s], i) => (
            <div key={t} className="record-link">
              <span className="record-n mono">{String(i + 1).padStart(2, '0')}</span>
              <b>{t}</b>
              <span className="small muted">{s}</span>
            </div>
          ))}
        </div>
        {runs.data && manifest.data && (
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Run records, scrollable">
            <table className="data-table record-table">
              <caption className="micro faint">From run.json (status, gates, sessions, hashes) and manifest.json (chain heads). Sessions are code versions that ran part of the history.</caption>
              <thead>
                <tr>
                  <th scope="col">World</th>
                  <th scope="col">Events</th>
                  <th scope="col">Chain</th>
                  <th scope="col">Chain head</th>
                  <th scope="col">Checkpoints checked</th>
                  <th scope="col">Sessions (commit from day)</th>
                  <th scope="col">Gates</th>
                </tr>
              </thead>
              <tbody>
                {RUNS.map((m) => {
                  const r = byId[m.id];
                  if (!r) return null;
                  const src = manifest.data!.sources[m.id];
                  return (
                    <tr key={m.id}>
                      <th scope="row">
                        <span className="rdot" style={{ background: m.color }} /> {m.code} · {m.short}
                      </th>
                      <td>{fmt(r.status.events)}</td>
                      <td>{r.status.chain_ok ? '✓ intact' : '✕'}</td>
                      <td className="mono" title={src?.chain_head}>
                        {src?.chain_head.slice(0, 12)}…
                      </td>
                      <td>{fmt(r.gates.checkpoints_checked)}</td>
                      <td className="mono small">{r.sessions.map((s) => `${s.git_commit} @${fmt(s.resumed_from_t ?? 0)}`).join(' · ')}</td>
                      <td>{r.gates.all_ok ? '✓ all pass' : '✕'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="split arch-split" style={{ marginTop: '2rem' }}>
          <div className="prose">
            <p>
              All five worlds stand on the same generated land: their atlas hashes are identical ({byId['v3-chronicles-002']?.hashes.atlas?.slice(0, 12)}…). The
              Neutral World’s two sessions both start at day 0: it was restarted from genesis and reused 94 stored replies, which the replay rules allow when the
              rebuilt prompt hash matches.
            </p>
            <p>
              The replay check runs separately from the evaluation. Before the Neutral World was launched, the Experiment was replayed from day 0 for all 100
              years with identical yearly hashes; the Neutral World was then replayed for its first 10 years.
            </p>
          </div>
          <Caveat title="A defect the gates missed">
            <p>
              A resumed checkpoint reproduces its own hash, and the replay re-runs from day 0 without resuming, so neither gate saw that a resume changed the order
              of some random draws. The defect touched the Local Twin’s year 100 and the whole Contact Branch; it was fixed in commit 9639250 and those histories
              are kept as recorded. <Link to="/methodology#limitations">Limitations →</Link>
            </p>
          </Caveat>
        </div>
        <p className="small muted" style={{ marginTop: '2rem' }}>
          Decisions in depth: <DocRef path={ADR.engine} archived={archived} /> · <DocRef path={ADR.manas} archived={archived} /> ·{' '}
          <DocRef path={ADR.laya} archived={archived} /> · <DocRef path={ADR.drishti} archived={archived} /> · <DocRef path={ADR.branch} archived={archived} /> ·{' '}
          <DocRef path={ADR.gateway} archived={archived} />. To run any of it yourself, see the <Link to="/reproduce">Reproduction Laboratory</Link>.
        </p>
      </section>
    </div>
  );
}
