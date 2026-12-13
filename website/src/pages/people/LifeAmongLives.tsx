// "A life among lives": one person's recorded life on the century axis, with the lifelines of their parents,
// partners and children around it. Connectors mark the recorded births and unions; markers on the person's own line
// are their recorded events, each a link to the event in the timeline below. Nothing is drawn that is not recorded.

import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { REGION_COLOR } from '../../lib/runs';
import { stamp, yearOf } from '../../lib/format';
import type { PersonDetail } from '../../lib/data';
import type { DescribedEvent } from './events';
import { personPath, type PeopleArchive, type Person } from './model';

const W = 1000;
const LABEL = 178;
const PLOT_R = 988;
const T_END = 36000;

type Row = { kind: 'parent' | 'self' | 'partner' | 'child'; p: Person; y: number; h: number };

const STRUCTURAL = new Set(['born', 'founder', 'died', 'union', 'child']);

export default function LifeAmongLives({
  p,
  d,
  events,
  archive,
  runSlug,
  textOf,
  branchT = null,
}: {
  p: Person;
  d: PersonDetail;
  events: DescribedEvent[];
  archive: PeopleArchive;
  runSlug: string;
  /** the event text with @@ resolved to a name */
  textOf: (e: DescribedEvent) => string;
  /** the day an exploratory branch began from its parent world, if this world is one */
  branchT?: number | null;
}) {
  const [hot, setHot] = useState<DescribedEvent | null>(null);

  const g = useMemo(() => {
    const parents = d.parents.map((id) => archive.byId.get(id)).filter((x): x is Person => !!x);
    const unionT = new Map<string, number>();
    for (const e of events) if (e.kind === 'union' && e.ref && !unionT.has(e.ref.id)) unionT.set(e.ref.id, e.t);
    const partners = d.partners
      .map((id) => archive.byId.get(id))
      .filter((x): x is Person => !!x)
      .sort((a, b) => (unionT.get(a.id) ?? 1e9) - (unionT.get(b.id) ?? 1e9));
    const children = d.children
      .map((id) => archive.byId.get(id))
      .filter((x): x is Person => !!x)
      .sort((a, b) => a.birthT - b.birthT);
    const shown = [...parents, p, ...partners, ...children];
    const t0 = Math.min(-8 * 360, ...shown.map((x) => x.birthT)) - 360;
    const X = (t: number) => LABEL + ((Math.min(T_END, Math.max(t0, t)) - t0) / (T_END - t0)) * (PLOT_R - LABEL);
    const childH = children.length > 14 ? 11 : 17;
    const rows: Row[] = [];
    let y = 40;
    for (const q of parents) {
      rows.push({ kind: 'parent', p: q, y, h: 20 });
      y += 22;
    }
    y += parents.length ? 12 : 0;
    const selfY = y + 18;
    rows.push({ kind: 'self', p, y: selfY, h: 36 });
    y = selfY + 30;
    for (const q of partners) {
      rows.push({ kind: 'partner', p: q, y, h: 20 });
      y += 22;
    }
    y += partners.length ? 8 : 0;
    for (const q of children) {
      rows.push({ kind: 'child', p: q, y, h: childH });
      y += childH + 2;
    }
    const H = y + 10;
    const marks = events.filter((e) => !STRUCTURAL.has(e.kind));
    return { parents, partners, children, rows, X, H, selfY, t0, unionT, marks, childH };
  }, [archive, d, events, p]);

  const self = g.rows.find((r) => r.kind === 'self')!;
  const rowOf = (id: string) => g.rows.find((r) => r.p.id === id && r.kind !== 'self');
  const axisYears = [0, 25, 50, 75, 100];
  const toneY = (tone: DescribedEvent['tone']) => (tone === 'knowledge' || tone === 'society' ? -8 : tone === 'mind' ? 8 : tone === 'health' ? 8 : 0);
  const lifeEnd = (q: Person) => q.deathT ?? T_END;
  const label = (r: Row) => (r.kind === 'parent' ? 'parent' : r.kind === 'partner' ? 'partner' : r.kind === 'child' ? 'child' : '');
  const reader = hot ? `${hot.t < 0 ? 'Before year 1' : stamp(hot.t)} · ${textOf(hot)}` : null;

  return (
    <figure className="lal">
      <svg viewBox={`0 0 ${W} ${g.H}`} role="group" aria-label={`The life of ${p.name} on the century axis, with ${g.parents.length} parents, ${g.partners.length} partners and ${g.children.length} children`}>
        {axisYears.map((yy) => (
          <g key={yy} aria-hidden="true">
            <line x1={g.X(yy * 360)} x2={g.X(yy * 360)} y1={18} y2={g.H - 4} className="lal-grid" />
            <text x={g.X(yy * 360)} y={11} textAnchor="middle" className="lal-axis">
              {yy === 0 ? 'day 0' : `year ${yy}`}
            </text>
          </g>
        ))}
        {branchT !== null && (
          <g className="lal-branch">
            <line x1={g.X(branchT)} x2={g.X(branchT)} y1={18} y2={g.H - 4} />
            <text x={g.X(branchT) + 5} y={28}>
              branch begins, year {yearOf(branchT)}
            </text>
          </g>
        )}
        {/* lifelines */}
        {g.rows.map((r) => {
          const x0 = g.X(r.p.birthT);
          const x1 = g.X(lifeEnd(r.p));
          const isSelf = r.kind === 'self';
          const thick = isSelf ? 7 : r.kind === 'child' && g.childH < 14 ? 3 : 4;
          return (
            <g key={`${r.kind}-${r.p.id}`} className={`lal-row lal-${r.kind}${r.p.alive ? ' alive' : ''}`}>
              {isSelf ? (
                <text x={LABEL - 12} y={r.y + 5} textAnchor="end" className="lal-name self">
                  {r.p.name}
                </text>
              ) : (
                <Link to={personPath(runSlug, r.p.id)} aria-label={`${label(r)}: ${r.p.name}`}>
                  <text x={LABEL - 12} y={r.y + 4} textAnchor="end" className="lal-name">
                    <tspan className="lal-kind">{label(r)} · </tspan>
                    {r.p.name}
                  </text>
                </Link>
              )}
              <line x1={x0} x2={x1} y1={r.y} y2={r.y} strokeWidth={thick} strokeLinecap="round" style={{ stroke: isSelf ? REGION_COLOR[r.p.region] : undefined }} className="lal-life" />
              {r.p.birthT < g.t0 + 360 && <circle cx={x0} cy={r.y} r={thick / 2 + 1.5} className="lal-before" />}
              {r.p.deathT !== null ? <line x1={x1} x2={x1} y1={r.y - thick - 2} y2={r.y + thick + 2} className="lal-death" /> : <circle cx={x1} cy={r.y} r={thick / 2 + 1.5} className="lal-alive" />}
            </g>
          );
        })}
        {/* parents to self at birth */}
        {g.parents.map((q) => {
          const r = rowOf(q.id);
          if (!r || p.birthT < g.t0) return null;
          const x = g.X(p.birthT);
          return <line key={`pb-${q.id}`} x1={x} x2={x} y1={r.y} y2={self.y} className="lal-link birth" />;
        })}
        {/* unions */}
        {g.partners.map((q) => {
          const r = rowOf(q.id);
          const t = g.unionT.get(q.id);
          if (!r || t === undefined) return null;
          const x = g.X(t);
          return (
            <g key={`u-${q.id}`} className="lal-union">
              <line x1={x} x2={x} y1={self.y} y2={r.y} className="lal-link union" />
              <circle cx={x} cy={r.y} r={3.2} />
              <circle cx={x} cy={self.y} r={3.2} />
            </g>
          );
        })}
        {/* children born */}
        {g.children.map((q) => {
          const r = rowOf(q.id);
          if (!r) return null;
          const x = g.X(q.birthT);
          return <line key={`c-${q.id}`} x1={x} x2={x} y1={self.y} y2={r.y} className="lal-link birth" />;
        })}
        {/* recorded events on the person's own line */}
        {g.marks.map((e, i) => {
          const x = g.X(e.t);
          const y = self.y + toneY(e.tone);
          const text = `${e.t < 0 ? 'Before year 1' : `Year ${yearOf(e.t)}`}: ${textOf(e)}`;
          return (
            <a
              key={`${e.seq}-${i}`}
              href={`#ev-${e.seq}`}
              className={`lal-mark t-${e.tone}`}
              aria-label={text}
              onMouseEnter={() => setHot(e)}
              onMouseLeave={() => setHot((h) => (h === e ? null : h))}
              onFocus={() => setHot(e)}
              onBlur={() => setHot((h) => (h === e ? null : h))}
            >
              <rect x={x - 5} y={y - 7} width={10} height={14} className="lal-hit" />
              {e.tone === 'knowledge' ? (
                <rect x={x - 3.4} y={y - 3.4} width={6.8} height={6.8} transform={`rotate(45 ${x} ${y})`} />
              ) : e.tone === 'society' ? (
                <rect x={x - 3.2} y={y - 3.2} width={6.4} height={6.4} />
              ) : e.tone === 'health' ? (
                <path d={`M${x - 3.5},${y}h7M${x},${y - 3.5}v7`} className="lal-cross" />
              ) : (
                <circle cx={x} cy={y} r={2.8} />
              )}
            </a>
          );
        })}
      </svg>
      <figcaption className="lal-cap">
        <span className="lal-reader" aria-live="polite">
          {reader ?? 'Hover or tab through the marks on the life line to read each recorded event.'}
        </span>
        <span className="lal-legend micro">
          <i className="lg k" /> knowledge <i className="lg s" /> society <i className="lg m" /> mind and decisions <i className="lg h" /> health
          <i className="lg u" /> union <i className="lg b" /> birth
        </span>
      </figcaption>
    </figure>
  );
}
