// Measured flows: who answered, in every world (run.json cognition counters), and how the asking rose and fell across
// the century for the chosen world (annual.situations_by_category, and the verbatim replies' year and tier).
import { useMemo, useState } from 'react';
import { ChartFrame, DataTable, LegendItem, useSize } from '../../charts/core';
import { Claim } from '../../components/Claim';
import type { Reply, RunData } from '../../lib/data';
import { fmt } from '../../lib/format';
import { RUNS, RUN_BY_ID, type RunId } from '../../lib/runs';
import { TIERS, TIER_COLOR, extTier, localCount, requestsByYear, shadowCount, situationTotal, tiersByYear, type Tier } from './routing';

const RULES_COLOR = '#a9b1a4';

// ------------------------------------------------------------------------------------------ who decided
export function WhoDecided({ byId }: { byId: Partial<Record<RunId, RunData>> }) {
  const rows = RUNS.map((m) => {
    const d = byId[m.id];
    if (!d) return null;
    const tiers = Object.fromEntries(TIERS.map((t) => [t, extTier(d, t)])) as Record<Tier, number>;
    const models = TIERS.reduce((a, t) => a + tiers[t], 0);
    return { m, local: localCount(d), tiers, models, total: situationTotal(d), shadow: shadowCount(d), budget: d.external_budget, used: d.status.external_used };
  }).filter((x): x is NonNullable<typeof x> => !!x);
  if (!rows.length) return null;

  return (
    <ChartFrame
      title="Who answered, in each world"
      sub="Every situation the engine raised, by the layer that answered it. The bar is to scale: the model’s share is a sliver."
      claim={<Claim kind="recorded" compact />}
      table={
        <DataTable
          rows={rows}
          caption="run.json, cognition.decisions_by_layer_tier and cognition.laya"
          columns={[
            { key: 'w', label: 'World', value: (x) => x.m.title },
            { key: 's', label: 'Situations', value: (x) => fmt(x.total), num: true },
            { key: 'l', label: 'Rules', value: (x) => fmt(x.local), num: true },
            ...TIERS.map((t) => ({ key: t, label: t, value: (x: (typeof rows)[number]) => fmt(x.tiers[t]), num: true })),
            { key: 'y', label: 'Laya shadow (applied)', value: (x) => `${fmt(x.shadow)} (0)`, num: true },
          ]}
        />
      }
      legend={
        <>
          <LegendItem color={RULES_COLOR} label="Local rules" />
          {TIERS.map((t) => (
            <LegendItem key={t} color={TIER_COLOR[t]} label={t} />
          ))}
          <LegendItem color="#9a88e6" dash label="Laya shadow scores (never applied)" />
        </>
      }
    >
      <div className="who">
        {rows.map((x) => {
          const pctModels = x.total ? (x.models / x.total) * 100 : 0;
          return (
            <div key={x.m.id} className="who-row">
              <div className="who-name">
                <span className="rdot" style={{ background: x.m.color }} /> {x.m.title}
                <span className="micro faint mono"> {fmt(x.total)} situations</span>
              </div>
              <div className="who-bar" role="img" aria-label={`${x.m.title}: rules ${fmt(x.local)}, models ${fmt(x.models)}`}>
                <i className="who-rules" style={{ width: `${100 - pctModels}%` }}>
                  <span>rules {fmt(x.local)}</span>
                </i>
                {x.models > 0 && <i className="who-models" style={{ width: `${Math.max(pctModels, 0.4)}%` }} />}
              </div>
              <div className="who-models-detail">
                {x.models > 0 ? (
                  <>
                    <span className="who-pct">
                      <b>{pctModels.toFixed(1)} %</b> to a model
                    </span>
                    <span className="who-budget" role="img" aria-label={`${fmt(x.models)} model requests of a budget of ${fmt(x.budget)}: ${TIERS.map((t) => `${t} ${x.tiers[t]}`).join(', ')}`}>
                      {TIERS.map((t) => (x.tiers[t] ? <i key={t} style={{ width: `${(x.tiers[t] / x.budget) * 100}%`, background: TIER_COLOR[t] }} title={`${t} ${x.tiers[t]}`} /> : null))}
                    </span>
                    <span className="micro faint">
                      {TIERS.filter((t) => x.tiers[t])
                        .map((t) => `${t} ${fmt(x.tiers[t])}`)
                        .join(' · ')}{' '}
                      of {fmt(x.budget)}
                    </span>
                  </>
                ) : (
                  <span className="micro faint">no language model in this world</span>
                )}
                <span className="micro who-laya">Laya: {fmt(x.shadow)} shadow scores, 0 applied</span>
              </div>
            </div>
          );
        })}
      </div>
    </ChartFrame>
  );
}

// ------------------------------------------------------------------------------------------ a century of asking
const GROUPS: { id: string; label: string; color: string; cats: string[] }[] = [
  { id: 'famine', label: 'Famine', color: '#b5654a', cats: ['famine'] },
  { id: 'coming', label: 'Coming of age', color: '#6a9ab1', cats: ['coming_of_age'] },
  { id: 'decade', label: 'Decade', color: '#c2932b', cats: ['decade'] },
  { id: 'inst', label: 'Institutions and leaders', color: '#6f8a5b', cats: ['new_institution', 'institution', 'leadership'] },
  { id: 'edu', label: 'Education', color: '#d4bc84', cats: ['education'] },
  { id: 'other', label: 'Migration, contact, conflict', color: '#9a88e6', cats: ['migration', 'contact', 'conflict'] },
];

export function CenturyOfAsking({ run, replies }: { run: RunData | undefined; replies: Reply[] | undefined }) {
  const [ref, width] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const data = useMemo(() => {
    if (!run) return null;
    const n = run.annual.years.length;
    const sc = run.annual.situations_by_category;
    const groups = GROUPS.map((g) => {
      const v = new Array<number>(n).fill(0);
      for (const c of g.cats) (sc[c] ?? []).forEach((x, i) => (v[i] = (v[i] ?? 0) + x));
      return v;
    });
    const sit = Array.from({ length: n }, (_, i) => groups.reduce((a, g) => a + g[i]!, 0));
    const own = replies?.filter((r) => !r.branch_only || run.run === 'v3-chronicles-002-contact');
    const tiers = own && own.length ? tiersByYear(own, n) : null;
    const req = requestsByYear(run);
    return { n, groups, sit, tiers, req };
  }, [run, replies]);
  if (!run || !data) return null;
  const meta = RUN_BY_ID[run.run];
  const W = Math.max(320, width || 900);
  const padL = 46;
  const padR = 12;
  const inner = W - padL - padR;
  const bw = inner / data.n;
  const H1 = 190;
  const H2 = 120;
  const gap = 46;
  const maxS = Math.max(...data.sit, 1);
  const maxR = Math.max(...data.req, 1);
  const y1 = (v: number) => (v / maxS) * H1;
  const y2 = (v: number) => (v / maxR) * H2;
  const top2 = H1 + gap;
  const H = top2 + H2 + 30;
  const x = (i: number) => padL + i * bw;
  const tick = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(v % 1000 ? 1 : 0)}k` : String(v));
  const hv = hover;
  const reqSum = data.req.reduce((a, b) => a + b, 0);
  const peak = data.req.indexOf(maxR);

  const rowsForTable = Array.from({ length: data.n }, (_, i) => ({ i }));

  return (
    <ChartFrame
      title={`A century of asking · ${meta.title}`}
      sub="Top: situations the engine raised each year, by kind. Bottom: requests sent to a language model each year, by service level. Separate scales."
      claim={<Claim kind="recorded" compact />}
      table={
        <DataTable
          rows={rowsForTable}
          caption={`${meta.title}: annual.situations_by_category and the replies' year and tier`}
          columns={[
            { key: 'y', label: 'Year', value: (r) => String(r.i + 1) },
            { key: 's', label: 'Situations', value: (r) => fmt(data.sit[r.i]), num: true },
            ...GROUPS.map((g, gi) => ({ key: g.id, label: g.label, value: (r: { i: number }) => fmt(data.groups[gi]![r.i]), num: true })),
            { key: 'm', label: 'Model requests', value: (r) => fmt(data.req[r.i]), num: true },
            ...(data.tiers ? TIERS.map((t) => ({ key: t, label: t, value: (r: { i: number }) => fmt(data.tiers![t][r.i]), num: true })) : []),
          ]}
        />
      }
      legend={
        <>
          {GROUPS.map((g) => (
            <LegendItem key={g.id} color={g.color} label={g.label} />
          ))}
          <span className="legend-sep" aria-hidden="true" />
          {TIERS.map((t) => (
            <LegendItem key={t} color={TIER_COLOR[t]} label={t} />
          ))}
        </>
      }
      card={[
        { k: 'Situations', v: fmt(data.sit.reduce((a, b) => a + b, 0)) },
        { k: 'Model requests', v: fmt(reqSum) },
        { k: 'Busiest year for the model', v: `year ${peak + 1} (${fmt(maxR)})` },
      ]}
    >
      <div className="century" ref={ref} onPointerLeave={() => setHover(null)}>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          width={W}
          height={H}
          role="img"
          aria-label={`${meta.title}: ${fmt(data.sit.reduce((a, b) => a + b, 0))} situations over 100 years and ${fmt(reqSum)} model requests; the busiest year for the model was year ${peak + 1}.`}
          onPointerMove={(e) => {
            const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
            const px = ((e.clientX - r.left) / r.width) * W;
            const i = Math.floor((px - padL) / bw);
            setHover(i >= 0 && i < data.n ? i : null);
          }}
        >
          {[0, 0.5, 1].map((f) => (
            <g key={`a${f}`} className="century-grid">
              <line x1={padL} x2={W - padR} y1={H1 - f * H1} y2={H1 - f * H1} />
              <text x={padL - 8} y={H1 - f * H1 + 4} textAnchor="end">
                {tick(Math.round(maxS * f))}
              </text>
            </g>
          ))}
          {[0, 1].map((f) => (
            <g key={`b${f}`} className="century-grid">
              <line x1={padL} x2={W - padR} y1={top2 + H2 - f * H2} y2={top2 + H2 - f * H2} />
              <text x={padL - 8} y={top2 + H2 - f * H2 + 4} textAnchor="end">
                {tick(Math.round(maxR * f))}
              </text>
            </g>
          ))}
          {Array.from({ length: data.n }, (_, i) => {
            let acc = 0;
            return (
              <g key={i} opacity={hv === null || hv === i ? 1 : 0.45}>
                {data.groups.map((g, gi) => {
                  const v = g[i]!;
                  if (!v) return null;
                  const h = y1(v);
                  const yy = H1 - y1(acc) - h;
                  acc += v;
                  return <rect key={gi} x={x(i) + 0.5} y={yy} width={Math.max(0.6, bw - 1)} height={Math.max(0.6, h)} fill={GROUPS[gi]!.color} />;
                })}
                {(() => {
                  let a2 = 0;
                  if (data.tiers)
                    return TIERS.map((t) => {
                      const v = data.tiers![t][i]!;
                      if (!v) return null;
                      const h = y2(v);
                      const yy = top2 + H2 - y2(a2) - h;
                      a2 += v;
                      return <rect key={t} x={x(i) + 0.5} y={yy} width={Math.max(0.6, bw - 1)} height={Math.max(0.8, h)} fill={TIER_COLOR[t]} />;
                    });
                  const v = data.req[i]!;
                  return v ? <rect x={x(i) + 0.5} y={top2 + H2 - y2(v)} width={Math.max(0.6, bw - 1)} height={Math.max(0.8, y2(v))} fill={TIER_COLOR.luna} /> : null;
                })()}
              </g>
            );
          })}
          <text x={padL} y={H1 + 22} className="century-axis">
            year 1
          </text>
          <text x={W - padR} y={H1 + 22} className="century-axis" textAnchor="end">
            year 100
          </text>
          <text x={padL} y={top2 - 10} className="century-label">
            requests to a language model
          </text>
          {data.req[0]! > 0 && (
            <text x={x(0) + bw + 6} y={top2 + 12} className="century-note">
              year 1: {fmt(data.req[0])} requests, {fmt(data.groups[4]![0])} of them the founders’ education
            </text>
          )}
          {run.run === 'v3-chronicles-002-contact' && (
            <g className="century-contact">
              <line x1={x(59) + bw / 2} x2={x(59) + bw / 2} y1={0} y2={top2 + H2} />
              <text x={x(59) + bw / 2 + 6} y={14}>
                year 60: contact opens in this branch
              </text>
            </g>
          )}
          {hv !== null && <rect x={x(hv)} y={0} width={bw} height={top2 + H2} className="century-hover" />}
        </svg>
        {hv !== null && (
          <div className="century-tip" style={{ left: `${Math.min(85, Math.max(8, ((x(hv) + bw / 2) / W) * 100))}%` }}>
            <b>Year {hv + 1}</b>
            <span>{fmt(data.sit[hv])} situations</span>
            {GROUPS.map((g, gi) => (data.groups[gi]![hv] ? <span key={g.id} className="faint">{`${g.label}: ${fmt(data.groups[gi]![hv])}`}</span> : null))}
            <span>
              {fmt(data.req[hv])} to a model
              {data.tiers && data.req[hv]
                ? ` (${TIERS.filter((t) => data.tiers![t][hv])
                    .map((t) => `${t} ${data.tiers![t][hv]}`)
                    .join(', ')})`
                : ''}
            </span>
          </div>
        )}
      </div>
    </ChartFrame>
  );
}
