import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Claim } from '../../components/Claim';
import type { RunData } from '../../lib/data';
import { fmt, techName } from '../../lib/format';
import { CURRICULA, REGION_COLOR, RUN_BY_ID, curriculumOf, type Region, type RunId } from '../../lib/runs';
import { ALL_RUNS, REGION_NAMES, personHref, type VoicesBundle } from './data';
import { trim } from './Observatory';

const sumSeries = (s: Record<string, number[]>) => Object.values(s).reduce((a, v) => a + v.reduce((x, y) => x + y, 0), 0);
const regionOf = (id: string) => id.slice(0, 2) as Region;

function ledger(d: RunData) {
  const inst = d.institutions ?? [];
  return {
    trades: sumSeries(d.annual.trades),
    barter: sumSeries(d.annual.barter),
    unions: d.unions_total,
    institutions: inst.length,
    modelNamed: inst.filter((i) => (i.source ?? '').startsWith('deliberation')).length,
    between: sumSeries(d.annual.between_peoples),
    first: d.contact.first.length,
    exchanges: d.contact.exchanges_between_peoples.length,
    techniques: d.contact.technique_between_peoples.length,
    raids: d.raids.length,
  };
}

/** Who dealt with whom: within each people, and (in one exploratory branch) between peoples. */
export function Meetings({ bundle }: { bundle: VoicesBundle }) {
  const rows = ALL_RUNS.map((run) => ({ run, ...ledger(bundle.worlds[run].data) }));
  return (
    <div className="meet">
      <div className="table-wrap" tabIndex={0} role="region" aria-label="Counts over the century, scrollable">
        <table className="data-table meet-table">
          <caption className="micro faint">
            Counts over the century from run.json (annual series, institutions, contact). <Claim kind="recorded" compact />
          </caption>
          <thead>
            <tr>
              <th scope="col">World</th>
              <th scope="col">Trades within a people</th>
              <th scope="col">Barter</th>
              <th scope="col">Unions</th>
              <th scope="col">Institutions (named by a model)</th>
              <th scope="col">Raids</th>
              <th scope="col">Meetings between peoples</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const m = RUN_BY_ID[r.run];
              return (
                <tr key={r.run} className={m.exploratory ? 'meet-br' : ''}>
                  <th scope="row">
                    <span className="meet-dot" style={{ ['--c' as string]: m.color }} aria-hidden="true" />
                    {m.title}
                  </th>
                  <td className="tabular">{fmt(r.trades)}</td>
                  <td className="tabular">{fmt(r.barter)}</td>
                  <td className="tabular">{fmt(r.unions)}</td>
                  <td className="tabular">
                    {fmt(r.institutions)} <span className="faint">({fmt(r.modelNamed)})</span>
                  </td>
                  <td className="tabular">{fmt(r.raids)}</td>
                  <td className={`tabular meet-between${r.first ? ' some' : ''}`}>
                    {r.first ? (
                      <>
                        {r.first} first contacts · {r.exchanges} exchanges · {r.techniques} techniques taught
                      </>
                    ) : (
                      'none'
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ContactRing data={bundle.worlds['v3-chronicles-002-contact'].data} />
      <ContactVoices bundle={bundle} />
    </div>
  );
}

interface Arc {
  key: string;
  a: Region;
  b: Region;
  kind: 'first' | 'exchange' | 'technique';
  n: number;
  lines: string[];
}

function ContactRing({ data }: { data: RunData }) {
  const [sel, setSel] = useState<string | null>(null);
  const meta = RUN_BY_ID['v3-chronicles-002-contact'];
  const arcs = useMemo(() => {
    const out = new Map<string, Arc>();
    const add = (kind: Arc['kind'], a: Region, b: Region, line: string) => {
      const [x, y] = [a, b].sort() as [Region, Region];
      const key = `${kind}:${x}-${y}`;
      const arc = out.get(key) ?? { key, a: x, b: y, kind, n: 0, lines: [] };
      arc.n += 1;
      arc.lines.push(line);
      out.set(key, arc);
    };
    for (const f of data.contact.first) if (f.regions.length >= 2) add('first', f.regions[0]!, f.regions[1]!, `Year ${f.year}: ${f.household} hears of the other people (${f.via})`);
    for (const e of data.contact.exchanges_between_peoples) {
      const [s1, s2] = e.settlements;
      if (!s1 || !s2) continue;
      const got = Object.entries(e.got)
        .map(([k, v]) => `${fmt(v)} ${k}`)
        .join(', ');
      const paid = Object.entries(e.paid)
        .map(([k, v]) => `${fmt(v)} ${k}`)
        .join(', ');
      add('exchange', regionOf(s1), regionOf(s2), `Year ${e.year}, ${e.venue}: ${e.households[0]} got ${got} for ${paid}`);
    }
    for (const t of data.contact.technique_between_peoples)
      add('technique', regionOf(t.learner), regionOf(t.from), `Year ${t.year}: ${t.learner_name} learned ${techName(t.tech)} from ${t.from_name}`);
    return [...out.values()];
  }, [data]);

  const R = 150;
  const pos = (r: Region) => {
    const i = REGION_NAMES.indexOf(r);
    const a = -Math.PI / 2 + (i * Math.PI * 2) / 6;
    return [Math.cos(a) * R, Math.sin(a) * R] as const;
  };
  const chosen = arcs.find((a) => a.key === sel);
  const opening = data.contact.opening[0];

  return (
    <figure className="cring">
      <figcaption>
        <h3>The one world where they met</h3>
        <p className="small muted">
          In the {meta.title.toLowerCase()}, an exploratory branch, the passes and the sea became passable in year {opening?.year ?? 60}. The ring shows every recorded
          first contact, exchange and technique taught between peoples. In the four pre-registered worlds this ring would be empty.
        </p>
      </figcaption>
      <div className="cring-body">
        <svg viewBox="-230 -205 460 410" role="group" aria-label="Six peoples on a ring, with lines for first contacts, exchanges and techniques taught between them in the contact branch.">
          <circle r={R} fill="none" stroke="rgba(241,235,221,0.08)" />
          {arcs.map((arc, i) => {
            const [x1, y1] = pos(arc.a);
            const [x2, y2] = pos(arc.b);
            const bend = arc.kind === 'first' ? 0.25 : arc.kind === 'exchange' ? 0.55 : 0.8;
            const mx = ((x1 + x2) / 2) * (1 - bend);
            const my = ((y1 + y2) / 2) * (1 - bend);
            const on = sel === arc.key;
            return (
              <path
                key={arc.key}
                d={`M${x1},${y1} Q${mx},${my} ${x2},${y2}`}
                className={`cr-arc ${arc.kind}${on ? ' on' : ''}`}
                strokeWidth={arc.kind === 'exchange' ? 1 + arc.n * 0.9 : 1.6}
                tabIndex={0}
                role="button"
                aria-label={`${arc.kind === 'first' ? 'First contact' : arc.kind === 'exchange' ? 'Exchanges' : 'Technique taught'} between ${arc.a} and ${arc.b}: ${arc.n}`}
                onMouseEnter={() => setSel(arc.key)}
                onFocus={() => setSel(arc.key)}
                onClick={() => setSel(arc.key)}
                style={{ animationDelay: `${i * 120}ms` }}
              />
            );
          })}
          {REGION_NAMES.map((r) => {
            const [x, y] = pos(r);
            return (
              <g key={r} transform={`translate(${x},${y})`}>
                <circle r={17} fill="#101411" stroke={REGION_COLOR[r]} strokeWidth={1.6} />
                <text textAnchor="middle" dy="0.35em" className="cr-id">
                  {r}
                </text>
                <text textAnchor="middle" y={y > 0 ? 34 : -27} className="cr-cur">
                  {CURRICULA[curriculumOf(meta, r)].name.toLowerCase()}
                </text>
              </g>
            );
          })}
        </svg>
        <div className="cring-side">
          <ul className="cring-key mono micro">
            <li>
              <i className="k first" /> first contact ({data.contact.first.length})
            </li>
            <li>
              <i className="k exchange" /> exchanges, line width = count ({data.contact.exchanges_between_peoples.length})
            </li>
            <li>
              <i className="k technique" /> technique taught ({data.contact.technique_between_peoples.length})
            </li>
          </ul>
          <div className="cring-detail" aria-live="polite">
            {chosen ? (
              <>
                <p className="mono micro faint">
                  {chosen.a} ↔ {chosen.b} · {chosen.n} recorded
                </p>
                <ul className="small">
                  {chosen.lines.slice(0, 8).map((l, i) => (
                    <li key={i}>{l}</li>
                  ))}
                  {chosen.lines.length > 8 && <li className="faint">and {chosen.lines.length - 8} more</li>}
                </ul>
              </>
            ) : (
              <p className="small muted">Point at a line to read its records.</p>
            )}
          </div>
          <p className="micro faint">{meta.caveat}</p>
        </div>
      </div>
    </figure>
  );
}

function ContactVoices({ bundle }: { bundle: VoicesBundle }) {
  const run: RunId = 'v3-chronicles-002-contact';
  const meta = RUN_BY_ID[run];
  const replies = bundle.worlds[run].replies.filter((r) => r.category === 'contact');
  if (!replies.length) return null;
  const years = [...new Set(replies.map((r) => r.year))].sort((a, b) => a - b);
  const tiers = [...new Set(replies.map((r) => r.tier))];
  return (
    <div className="cvoices">
      <h3>What was written when strangers came</h3>
      <p className="small muted">
        All {replies.length} replies to the arrival of strangers, {years.length === 1 ? `every one in year ${years[0]}` : `in years ${years[0]}–${years[years.length - 1]}`}.
        They were answered at the {tiers.join(' and ')} service levels: the deepest that each society’s equal share of the budget allowed. Each is a model’s answer
        for one person.
      </p>
      <ul className="cv-grid">
        {replies.map((r) => (
          <li key={r.id} className="cv" style={{ ['--c' as string]: REGION_COLOR[r.region] }}>
            <p className="mono micro">
              <b>{r.tier}</b> · {r.region} · {CURRICULA[curriculumOf(meta, r.region)].name.toLowerCase()}
            </p>
            <p className="cv-text">“{trim(r.reflection ?? '', 210)}”</p>
            <p className="micro">
              <Link to={personHref(run, r.person)}>{r.name ?? r.person}</Link> <span className="faint">· {meta.code} #{r.seq}</span>
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
