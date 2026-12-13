import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { SOCIETY_COLORS, fmtInt } from "./api";
import type { EvKind, V3Atlas, V3BeliefNode, V3Conversation, V3Decision, V3Event, V3Frame, V3Overview, V3Status, V3Tech } from "./v3api";
import { evText, isPid, regionColor, regionKey, regionOfId, regionOfKey, short, v3, yearLabel, yearOf } from "./v3api";

// ---- shared pieces -----------------------------------------------------------------------------------------------

export interface PanelProps {
  run: string;
  t: number; // the recorded frame day the panels describe
  ov: V3Overview;
  seasons: string[];
  label: (r: number) => string;
  onPerson: (pid: string) => void;
}

const EV_TITLE: Record<EvKind, string> = {
  recorded: "Recorded: events from the archive's event log, or state read from a yearly checkpoint",
  frame: "Recorded monthly frame: a derived snapshot stored by the engine for display (the event log is the history)",
  interval: "Interval: aggregated routine records (interval.month), not individual events",
  interpolated: "Interpolated: client-side animation between two recorded frames; positions shown are not recorded",
};
const EV_ICON: Record<EvKind, string> = { recorded: "●", frame: "◼", interval: "≡", interpolated: "◇" };

/** Evidence badge: every panel says what kind of evidence it shows. */
export function Ev({ kind, ck, children }: { kind: EvKind; ck?: number | null; children?: ReactNode }) {
  return (
    <span className={`ev-badge ${kind}`} title={EV_TITLE[kind]}>
      {EV_ICON[kind]} {kind === "frame" ? "recorded frame" : kind}
      {ck != null && <span className="ck"> · state at checkpoint year {yearOf(ck)} (day {ck})</span>}
      {children}
    </span>
  );
}

export function useApi<T>(f: () => Promise<T>, deps: unknown[]) {
  const [st, setSt] = useState<{ data: T | null; err: string | null; loading: boolean }>({ data: null, err: null, loading: true });
  useEffect(() => {
    let alive = true;
    setSt((s) => ({ ...s, loading: true }));
    f()
      .then((data) => alive && setSt({ data, err: null, loading: false }))
      .catch((e: unknown) => alive && setSt((s) => ({ data: s.data, err: String(e), loading: false })));
    return () => {
      alive = false;
    };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return st;
}

function Loading({ st }: { st: { err: string | null; loading: boolean; data: unknown } }) {
  if (st.err) return <div className="banner">Could not load: {st.err}</div>;
  if (st.loading && !st.data) return <div className="empty">Loading…</div>;
  return null;
}

export function PidLink({ pid, name, onPerson }: { pid: string; name?: string | null; onPerson: (p: string) => void }) {
  return (
    <a className="pid" onClick={() => onPerson(pid)} title={`Inspect ${pid}`}>
      {name ? `${name} (${pid})` : pid}
    </a>
  );
}

function Actors({ actors, onPerson }: { actors: string[]; onPerson: (p: string) => void }) {
  return (
    <span className="actors">
      {actors.map((a) => (isPid(a) ? <PidLink key={a} pid={a} onPerson={onPerson} /> : <span key={a} className="mono faint">{a}</span>))}
    </span>
  );
}

function When({ t, seasons }: { t: number; seasons: string[] }) {
  return (
    <span className="when" title={`day ${t}`}>
      {yearLabel(t, seasons)}
    </span>
  );
}

function RegionTag({ r, label }: { r: number; label: (r: number) => string }) {
  if (r < 0) return <span className="faint">world</span>;
  return (
    <span className="rtag">
      <span className="sw" style={{ background: regionColor(r) }} />
      {label(r)}
    </span>
  );
}

function Bar({ frac, color }: { frac: number; color?: string }) {
  return (
    <div className="bar">
      <i style={{ width: `${Math.max(0, Math.min(1, frac)) * 100}%`, background: color }} />
    </div>
  );
}

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}
const fmt = (v: number, d = 0) => v.toLocaleString("en-US", { maximumFractionDigits: d });

interface LSeries {
  key: string;
  label: string;
  color: string;
  points: [number, number][];
}

export function LineChart({ title, sub, series, xName = "Year", digits = 0, marker }: {
  title: string;
  sub?: string;
  series: LSeries[];
  xName?: string;
  digits?: number;
  marker?: number | null;
}) {
  const [hx, setHx] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const W = 480;
  const H = 170;
  const M = { l: 48, r: 12, t: 10, b: 22 };
  const xs = useMemo(() => [...new Set(series.flatMap((s) => s.points.map((p) => p[0])))].sort((a, b) => a - b), [series]);
  const ymax = niceMax(Math.max(0, ...series.flatMap((s) => s.points.map((p) => p[1]))));
  const x0 = xs[0] ?? 0;
  const x1 = xs[xs.length - 1] ?? 1;
  const X = (v: number) => M.l + (x1 === x0 ? (W - M.l - M.r) / 2 : ((v - x0) / (x1 - x0)) * (W - M.l - M.r));
  const Y = (v: number) => H - M.b - (v / ymax) * (H - M.t - M.b);
  const xt = xs.length <= 8 ? xs : [...new Set(Array.from({ length: 6 }, (_, i) => xs[Math.round((i * (xs.length - 1)) / 5)]))];
  const hov = hx == null ? [] : series
    .map((s) => ({ s, v: s.points.find((p) => p[0] === hx)?.[1] }))
    .filter((r): r is { s: LSeries; v: number } => r.v !== undefined)
    .sort((a, b) => b.v - a.v);
  return (
    <div className="chart">
      <div className="chart-head">
        <h5>{title}</h5>
        <span className="spacer" />
        <button className="ghost mini" onClick={() => setTable(!table)}>
          {table ? "chart" : "table"}
        </button>
      </div>
      {sub && <div className="sub">{sub}</div>}
      {series.length > 1 && (
        <div className="legend" style={{ margin: "0 4px 4px" }}>
          {series.map((s) => (
            <span key={s.key} className="item">
              <span className="sw" style={{ background: s.color }} />
              {s.label}
            </span>
          ))}
        </div>
      )}
      {!xs.length ? (
        <div className="empty">No recorded values yet.</div>
      ) : table ? (
        <div style={{ maxHeight: 220, overflow: "auto" }}>
          <table className="t">
            <thead>
              <tr>
                <th>{xName}</th>
                {series.map((s) => (
                  <th key={s.key} className="r">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {xs.map((x) => (
                <tr key={x}>
                  <td>{x}</td>
                  {series.map((s) => {
                    const v = s.points.find((p) => p[0] === x)?.[1];
                    return (
                      <td key={s.key} className="r">
                        {v == null ? "—" : fmt(v, digits)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <svg
          viewBox={`0 0 ${W} ${H}`}
          onMouseLeave={() => setHx(null)}
          onMouseMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const mx = ((e.clientX - r.left) / r.width) * W;
            let best = xs[0];
            for (const x of xs) if (Math.abs(X(x) - mx) < Math.abs(X(best) - mx)) best = x;
            setHx(best);
          }}
          role="img"
          aria-label={`${title}: ${series.length} series over ${xs.length} values of ${xName}`}
        >
          {[0, ymax / 2, ymax].map((v) => (
            <g key={v}>
              <line x1={M.l} x2={W - M.r} y1={Y(v)} y2={Y(v)} stroke="#2a2a2a" />
              <text x={M.l - 6} y={Y(v) + 3} textAnchor="end">
                {fmt(v, ymax < 10 ? 1 : 0)}
              </text>
            </g>
          ))}
          {xt.map((x) => (
            <text key={x} x={X(x)} y={H - 6} textAnchor="middle">
              {xName === "Year" ? `Y${x}` : x}
            </text>
          ))}
          {marker != null && marker >= x0 && marker <= x1 && (
            <line x1={X(marker)} x2={X(marker)} y1={M.t} y2={H - M.b} stroke="#9c9c9c" strokeDasharray="3 3" />
          )}
          {hx != null && <line x1={X(hx)} x2={X(hx)} y1={M.t} y2={H - M.b} stroke="#6f6f6f" />}
          {series.map((s) => (
            <g key={s.key}>
              {s.points.length > 1 && (
                <path
                  d={s.points.map((p, i) => `${i ? "L" : "M"}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join("")}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={2}
                  strokeLinejoin="round"
                />
              )}
              {(s.points.length <= 40 || hx != null) &&
                s.points
                  .filter((p) => s.points.length <= 40 || p[0] === hx)
                  .map((p) => <circle key={p[0]} cx={X(p[0])} cy={Y(p[1])} r={p[0] === hx ? 4.5 : 2.5} fill={s.color} stroke="#191919" strokeWidth={1.5} />)}
            </g>
          ))}
          <rect x={M.l} y={M.t} width={W - M.l - M.r} height={H - M.t - M.b} fill="transparent" />
        </svg>
      )}
      {!table && hx != null && hov.length > 0 && (
        <div className="tooltip" style={{ right: 8, top: 30 }}>
          <div style={{ fontWeight: 600, marginBottom: 2 }}>
            {xName} {hx}
          </div>
          {hov.map((h) => (
            <div key={h.s.key} style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <span style={{ width: 8, height: 8, borderRadius: 2, background: h.s.color }} />
              <span style={{ flex: 1 }}>{h.s.label}</span>
              <b className="num">{fmt(h.v, digits)}</b>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const regionKeys = (o: Record<string, unknown>) => Object.keys(o).sort((a, b) => regionOfKey(a) - regionOfKey(b));

// ---- Demography --------------------------------------------------------------------------------------------------

function Pyramid({ f, m, color }: { f: number[]; m: number[]; color: string }) {
  const W = 460;
  const rowH = 13;
  const H = 17 * rowH + 22;
  const mid = W / 2;
  const half = mid - 30;
  const max = Math.max(1, ...f, ...m);
  const bands = Array.from({ length: 17 }, (_, i) => (i === 16 ? "80+" : `${i * 5}–${i * 5 + 4}`));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ maxWidth: 520, margin: "0 auto" }} role="img" aria-label="Age pyramid in five-year bands, female left, male right">
      <text x={mid - 26} y={10} textAnchor="end">
        female
      </text>
      <text x={mid + 26} y={10} textAnchor="start">
        male
      </text>
      {bands.map((b, i) => {
        const y = H - (i + 1) * rowH;
        const wf = (f[i] / max) * (half - 20);
        const wm = (m[i] / max) * (half - 20);
        return (
          <g key={b}>
            <text x={mid} y={y + rowH / 2 + 3} textAnchor="middle">
              {b}
            </text>
            <rect x={mid - 24 - wf} y={y + 1} width={wf} height={rowH - 2} rx={2} fill={color}>
              <title>{`${b}: ${f[i]} female`}</title>
            </rect>
            <rect x={mid + 24} y={y + 1} width={wm} height={rowH - 2} rx={2} fill={color} opacity={0.75}>
              <title>{`${b}: ${m[i]} male`}</title>
            </rect>
            {f[i] > 0 && (
              <text x={mid - 28 - wf} y={y + rowH / 2 + 3} textAnchor="end">
                {f[i]}
              </text>
            )}
            {m[i] > 0 && (
              <text x={mid + 28 + wm} y={y + rowH / 2 + 3}>
                {m[i]}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

export function DemographyPanel({ run, t, ov, label }: PanelProps) {
  const ys = ov.year_series ?? {};
  // Fields of the year.summary payloads are discovered at runtime: numbers are charted, lists by their length.
  const fields = useMemo(() => {
    const out = new Map<string, "num" | "list">();
    for (const rows of Object.values(ys))
      for (const p of rows)
        for (const [k, v] of Object.entries(p)) {
          if (k === "year") continue;
          if (typeof v === "number") out.set(k, "num");
          else if (Array.isArray(v) && !out.has(k)) out.set(k, "list");
        }
    return [...out.entries()].sort((a, b) => (a[0] === "population" ? -1 : b[0] === "population" ? 1 : a[0].localeCompare(b[0])));
  }, [ys]);
  const [field, setField] = useState("population");
  const kind = fields.find((f) => f[0] === field)?.[1] ?? "num";
  // The year-end summaries stop a year before the end of the horizon; for population, the last point comes from
  // the run's last checkpoint (the end state), so final counts are never the year-99 summary.
  const endPop = field === "population" ? ov.end_population ?? null : null;
  const series: LSeries[] = regionKeys(ys).map((k) => {
    const pts = ys[k]
      .map((p) => {
        const v = p[field];
        return [Number(p.year), kind === "list" ? (Array.isArray(v) ? v.length : NaN) : typeof v === "number" ? v : NaN] as [number, number];
      })
      .filter((p) => !Number.isNaN(p[1]))
      .sort((a, b) => a[0] - b[0]);
    const last = pts.length ? pts[pts.length - 1][0] : 0;
    const end = endPop?.population[k];
    if (endPop && end != null && endPop.year > last) pts.push([endPop.year, end]);
    return { key: k, label: label(regionOfKey(k)), color: regionColor(regionOfKey(k)), points: pts };
  });

  const demo = useApi(() => v3.demography(run, t), [run, t]);
  const [pr, setPr] = useState("all");
  const d = demo.data;
  const pyr = useMemo(() => {
    if (!d) return null;
    if (pr !== "all") return d.pyramid_5y[pr] ?? { female: Array(17).fill(0), male: Array(17).fill(0) };
    const f = Array(17).fill(0) as number[];
    const m = Array(17).fill(0) as number[];
    for (const v of Object.values(d.pyramid_5y))
      v.female.forEach((n, i) => (f[i] += n)), v.male.forEach((n, i) => (m[i] += n));
    return { female: f, male: m };
  }, [d, pr]);
  const births: LSeries[] = useMemo(() => {
    if (!d) return [];
    const by = new Map<number, [number, number][]>();
    for (const [r, yi, n] of d.births_by_year) by.set(r, [...(by.get(r) ?? []), [yi + 1, n]]);
    return [...by.keys()].sort((a, b) => a - b).map((r) => ({
      key: String(r),
      label: label(r),
      color: regionColor(r),
      points: (by.get(r) ?? []).sort((a, b) => a[0] - b[0]),
    }));
  }, [d, label]);
  const deaths = useMemo(() => {
    const causes = new Map<string, Map<number, number>>();
    for (const [r, c, n] of d?.deaths_by_cause ?? []) {
      const k = c ?? "(unrecorded)";
      const m = causes.get(k) ?? new Map<number, number>();
      m.set(r, (m.get(r) ?? 0) + n);
      causes.set(k, m);
    }
    const regions = [...new Set((d?.deaths_by_cause ?? []).map((x) => x[0]))].sort((a, b) => a - b);
    const rows = [...causes.entries()].map(([c, m]) => ({ c, m, total: [...m.values()].reduce((a, b) => a + b, 0) })).sort((a, b) => b.total - a.total);
    return { regions, rows, max: Math.max(1, ...rows.map((r) => r.total)) };
  }, [d]);

  return (
    <div>
      <div className="sect">
        <div className="sect-head">
          <h4>Regions over time</h4>
          <Ev kind="recorded">
            <span className="ck"> · year.summary events</span>
          </Ev>
          <span className="spacer" />
          <select value={field} onChange={(e) => setField(e.target.value)} aria-label="Field of the yearly summaries">
            {fields.map(([k, kd]) => (
              <option key={k} value={k}>
                {k}
                {kd === "list" ? " (count of listed)" : ""}
              </option>
            ))}
          </select>
        </div>
        <LineChart
          title={`${field}${kind === "list" ? " (number listed)" : ""} by region`}
          sub={
            endPop
              ? `end-of-year summaries recorded by the engine; the last point (year ${endPop.year}) is the end state at the last checkpoint (day ${endPop.t}); dashed line marks the playback year`
              : "end-of-year summaries recorded by the engine; dashed line marks the playback year"
          }
          series={series}
          marker={yearOf(t)}
        />
      </div>
      <Loading st={demo} />
      {d && pyr && (
        <>
          <div className="sect">
            <div className="sect-head">
              <h4>Age pyramid</h4>
              <Ev kind="recorded" ck={d.checkpoint_t} />
              <span className="spacer" />
              <select value={pr} onChange={(e) => setPr(e.target.value)} aria-label="Region of the pyramid">
                <option value="all">all regions</option>
                {regionKeys(d.pyramid_5y).map((k) => (
                  <option key={k} value={k}>
                    {label(regionOfKey(k))}
                  </option>
                ))}
              </select>
            </div>
            <div className="chart">
              <div className="sub">
                living residents by five-year age band, ages at the checkpoint ({fmtInt(pyr.female.reduce((a, b) => a + b, 0) + pyr.male.reduce((a, b) => a + b, 0))}{" "}
                people)
              </div>
              <Pyramid f={pyr.female} m={pyr.male} color={pr === "all" ? "#9c9c9c" : regionColor(regionOfKey(pr))} />
            </div>
          </div>
          <div className="sect">
            <div className="sect-head">
              <h4>Births per year</h4>
              <Ev kind="recorded">
                <span className="ck"> · person.born events up to day {t}</span>
              </Ev>
            </div>
            <LineChart title="Births by region" series={births} marker={yearOf(t)} />
          </div>
          <div className="sect">
            <div className="sect-head">
              <h4>Deaths by cause</h4>
              <Ev kind="recorded">
                <span className="ck"> · person.died events up to day {t}</span>
              </Ev>
            </div>
            {deaths.rows.length ? (
              <table className="t">
                <thead>
                  <tr>
                    <th>cause</th>
                    {deaths.regions.map((r) => (
                      <th key={r} className="r">
                        {regionKey(r)}
                      </th>
                    ))}
                    <th className="r">total</th>
                    <th style={{ width: 90 }} />
                  </tr>
                </thead>
                <tbody>
                  {deaths.rows.map((row) => (
                    <tr key={row.c}>
                      <td>{row.c}</td>
                      {deaths.regions.map((r) => (
                        <td key={r} className="r">
                          {row.m.get(r) ?? "·"}
                        </td>
                      ))}
                      <td className="r">
                        <b>{row.total}</b>
                      </td>
                      <td>
                        <Bar frac={row.total / deaths.max} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="empty">No deaths recorded up to this day.</div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// ---- Individual inspector ----------------------------------------------------------------------------------------

function KvBars({ o, max = 100 }: { o: Record<string, number>; max?: number }) {
  return (
    <div className="kvbars">
      {Object.entries(o).map(([k, v]) => (
        <div key={k} className="kvrow">
          <span className="muted">{k}</span>
          <Bar frac={v / max} />
          <span className="num">{v}</span>
        </div>
      ))}
    </div>
  );
}

export function PersonPanel({ run, t, seasons, label, onPerson, pid, frame, atlas }: PanelProps & {
  pid: string | null;
  frame: V3Frame | null;
  atlas: V3Atlas | null;
}) {
  const [input, setInput] = useState(pid ?? "");
  useEffect(() => setInput(pid ?? ""), [pid]);
  const st = useApi(() => (pid ? v3.person(run, pid, t) : Promise.resolve(null)), [run, pid, t]);
  const d = st.data;
  const fp = frame?.persons.find((p) => p[0] === pid);
  const p = d?.person;
  const hh = d?.household as Record<string, unknown> | null | undefined;
  return (
    <div>
      <form
        className="row-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (input.trim()) onPerson(input.trim());
        }}
      >
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="person id, e.g. r1-p0001 (or click a dot on the atlas)" aria-label="Person id" />
        <button type="submit">Inspect</button>
      </form>
      {!pid && <div className="empty">Click a person on the atlas, or enter a person id.</div>}
      {pid && <Loading st={st} />}
      {pid && d?.error && (
        <div className="banner">
          {pid}: {d.error} (checkpoint day {d.checkpoint_t}). A person born after the checkpoint appears only from the next checkpoint.
        </div>
      )}
      {fp && (
        <div className="sect">
          <div className="sect-head">
            <h4>In the frame</h4>
            <Ev kind="frame">
              <span className="ck"> · day {frame?.t}</span>
            </Ev>
          </div>
          <div className="chips">
            <span className="chip">{atlas?.activity_codes[fp[2]] ?? fp[2]}</span>
            <span className="chip">tile {fp[1]}{atlas && fp[1] >= 0 ? ` (${atlas.region[fp[1]] >= 0 ? regionKey(atlas.region[fp[1]]) : `link ${atlas.link[fp[1]] + 1}`})` : ""}</span>
            <span className="chip">age {fp[3]}</span>
            <span className="chip">reserve {fp[7]} days</span>
            {fp[8] ? <span className="chip">sick</span> : null}
          </div>
        </div>
      )}
      {p && d && (
        <>
          <div className="sect">
            <div className="sect-head">
              <h4>
                {p.name} <span className="mono faint">{p.pid}</span>
              </h4>
              <Ev kind="recorded" ck={d.checkpoint_t} />
            </div>
            <div className="chips">
              <span className="chip">{p.sex}</span>
              <span className="chip">{p.alive ? `age ${d.age_years}` : `† day ${p.death_t} (${p.death_cause ?? "?"})`}</span>
              <span className="chip">generation {p.generation}</span>
              {p.region0 != null && <span className="chip">born in {label(p.region0)}</span>}
              <span className="chip">household {p.household ?? "—"}</span>
              {p.literate && <span className="chip">literate</span>}
              {p.reputation != null && <span className="chip">reputation {p.reputation}</span>}
              {p.disease?.s && <span className="chip">disease state {p.disease.s}</span>}
              {Object.entries(p.lineage ?? {}).map(([k, v]) => (
                <span className="chip" key={k}>
                  lineage {k} {v / 10}%
                </span>
              ))}
            </div>
            <div className="muted" style={{ marginTop: 6 }}>
              mother {p.mother ? <PidLink pid={p.mother} onPerson={onPerson} /> : "—"} · father{" "}
              {p.father ? <PidLink pid={p.father} onPerson={onPerson} /> : "—"} · partner {p.partner ? <PidLink pid={p.partner} onPerson={onPerson} /> : "—"}
              {p.children?.length ? (
                <>
                  {" "}
                  · children{" "}
                  {p.children.map((c) => (
                    <PidLink key={c} pid={c} onPerson={onPerson} />
                  ))}
                </>
              ) : null}
            </div>
            <div className="faint" style={{ marginTop: 4 }}>
              {d.note}
            </div>
          </div>
          <div className="two-col">
            <div className="sect">
              <h4>Traits</h4>
              <KvBars o={p.traits ?? {}} />
            </div>
            <div className="sect">
              <h4>Skills</h4>
              <KvBars o={p.skills ?? {}} />
            </div>
          </div>
          <div className="sect">
            <h4>Techniques known</h4>
            <div className="chips">
              {(p.techs ?? []).map((x) => (
                <span key={x} className="chip">
                  {x}
                </span>
              ))}
            </div>
          </div>
          <div className="sect">
            <h4>Beliefs ({d.beliefs?.length ?? 0})</h4>
            {(d.beliefs ?? [])
              .slice()
              .sort((a, b) => b.c - a.c)
              .map((b) => (
                <div key={b.id} className="belief">
                  <div className="kvrow" style={{ gridTemplateColumns: "92px 1fr 60px" }}>
                    <span className="muted">confidence</span>
                    <Bar frac={b.c / 1000} />
                    <span className="num">{b.c}‰</span>
                  </div>
                  <div>“{short(b.text, 260)}”</div>
                  <div className="st">
                    {b.id} · {b.stance} · via {b.via} · origin {b.origin}
                    {b.parent ? ` · from ${b.parent}` : ""} · adopted {b.t != null ? yearLabel(b.t, seasons) : "?"}
                    {b.r != null ? ` · reinforced day ${b.r}` : ""}
                  </div>
                </div>
              ))}
          </div>
          <div className="sect">
            <h4>Relationships (strongest {d.relationships?.length ?? 0})</h4>
            <table className="t">
              <thead>
                <tr>
                  <th>person</th>
                  <th className="r">affinity</th>
                  <th className="r">trust</th>
                </tr>
              </thead>
              <tbody>
                {(d.relationships ?? []).map(([id, name, aff, tr]) => (
                  <tr key={id}>
                    <td>
                      <PidLink pid={id} name={name} onPerson={onPerson} />
                    </td>
                    <td className="r">{aff}</td>
                    <td className="r">{tr}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {hh && (
            <div className="sect">
              <h4>Household {String(hh.hid ?? "")}</h4>
              <div className="chips">
                <span className="chip">food mode {String(hh.food_mode ?? "—")}</span>
                <span className="chip">consumption {String(hh.consumption ?? "—")}/day</span>
                {hh.founded_t != null && <span className="chip">founded day {String(hh.founded_t)}</span>}
                {Object.entries((hh.flows ?? {}) as Record<string, number>).map(([k, v]) => (
                  <span key={k} className="chip">
                    {k} {v}/day
                  </span>
                ))}
              </div>
              <div style={{ marginTop: 4 }}>
                members:{" "}
                {((hh.members ?? []) as string[]).map((m) => (
                  <PidLink key={m} pid={m} onPerson={onPerson} />
                ))}
              </div>
            </div>
          )}
          {!!p.memories?.length && (
            <div className="sect">
              <h4>Memories</h4>
              {p.memories.map((m, i) => (
                <div key={i} className="mem">
                  <span className="t">{yearLabel(m.t, seasons)}</span>
                  <span className="faint">{m.k}</span> {m.x}
                </div>
              ))}
            </div>
          )}
          <div className="sect">
            <div className="sect-head">
              <h4>Events since the checkpoint ({d.events_since?.length ?? 0})</h4>
              <Ev kind="recorded" />
            </div>
            {(d.events_since ?? []).map((e) => (
              <div key={e.seq} className="mem">
                <span className="t">{yearLabel(e.t, seasons)}</span>
                <span className="faint">{e.type}</span> {evText(e)}
              </div>
            ))}
          </div>
          <div className="sect">
            <div className="sect-head">
              <h4>Cognitive decisions (last {d.decisions?.length ?? 0})</h4>
              <Ev kind="recorded" />
            </div>
            {d.decisions?.length ? (
              <table className="t">
                <thead>
                  <tr>
                    <th>when</th>
                    <th>category</th>
                    <th className="r">score</th>
                    <th>layer</th>
                    <th>tier</th>
                    <th>model</th>
                    <th>applied</th>
                  </tr>
                </thead>
                <tbody>
                  {d.decisions
                    .slice()
                    .reverse()
                    .map((x) => (
                      <tr key={x.id} title={[x.text, x.validation_error].filter(Boolean).join(" · ")}>
                        <td>
                          <When t={x.t} seasons={seasons} />
                        </td>
                        <td>{x.category}</td>
                        <td className="r">{x.score ?? "—"}</td>
                        <td>{x.layer ?? "—"}</td>
                        <td>{x.tier ?? "—"}</td>
                        <td>{x.model ?? "—"}</td>
                        <td>{x.applied ? "yes" : x.validation_error ? `no: ${short(x.validation_error, 40)}` : "no"}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            ) : (
              <div className="empty">No decisions recorded for this person up to this day.</div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// ---- Family tree -------------------------------------------------------------------------------------------------

export function FamilyPanel({ run, t, label, onPerson, pid }: PanelProps & { pid: string | null }) {
  const st = useApi(() => (pid ? v3.family(run, pid, t) : Promise.resolve(null)), [run, pid, t]);
  const d = st.data;
  const BW = 136;
  const BH = 40;
  const GX = 14;
  const GY = 54;
  const lay = useMemo(() => {
    const nodes = d?.nodes ?? [];
    const pos = new Map<string, { x: number; y: number }>();
    const gens = [...new Set(nodes.map((n) => n.generation))].sort((a, b) => a - b);
    gens.forEach((g, gi) => {
      const row = nodes.filter((n) => n.generation === g);
      const want = new Map<string, number | null>();
      for (const n of row) {
        const ps = [n.mother, n.father].map((x) => (x ? pos.get(x)?.x : undefined)).filter((x): x is number => x !== undefined);
        want.set(n.pid, ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : null);
      }
      for (const n of row)
        if (want.get(n.pid) == null && n.partner && want.get(n.partner) != null) want.set(n.pid, (want.get(n.partner) as number) + 0.5);
      const order = row.slice().sort((a, b) => {
        const wa = want.get(a.pid);
        const wb = want.get(b.pid);
        if (wa != null && wb != null && wa !== wb) return wa - wb;
        if ((wa == null) !== (wb == null)) return wa == null ? 1 : -1;
        const ka = [a.partner, a.pid].filter(Boolean).sort()[0] as string;
        const kb = [b.partner, b.pid].filter(Boolean).sort()[0] as string;
        return ka === kb ? a.pid.localeCompare(b.pid) : ka.localeCompare(kb);
      });
      let cursor = -Infinity;
      for (const n of order) {
        const w = want.get(n.pid);
        const x = w != null ? Math.max(w, cursor) : Number.isFinite(cursor) ? cursor : 0;
        pos.set(n.pid, { x, y: gi * (BH + GY) });
        cursor = x + BW + GX;
      }
    });
    const minX = Math.min(0, ...[...pos.values()].map((p) => p.x));
    for (const p of pos.values()) p.x -= minX;
    const w = Math.max(BW, ...[...pos.values()].map((p) => p.x + BW));
    return { pos, w: w + 4, h: gens.length * (BH + GY) - GY + 4 };
  }, [d]);
  if (!pid) return <div className="empty">Select a person (atlas or inspector) to draw their family.</div>;
  return (
    <div>
      <div className="sect-head">
        <h4>Family of {pid}</h4>
        {d && <Ev kind="recorded" ck={d.checkpoint_t} />}
      </div>
      <Loading st={st} />
      {d?.error && <div className="banner">{d.error} at the checkpoint (day {d.checkpoint_t}).</div>}
      {d?.nodes && (
        <>
          <div className="faint" style={{ margin: "4px 0 8px" }}>
            Ancestors up to three generations, descendants up to three, and partners. Rows are generations; solid lines run parent → child,
            dashed lines join partners. Click a box to inspect that person.
          </div>
          <div style={{ overflow: "auto" }}>
            <svg className="fam" width={lay.w} height={lay.h} role="img" aria-label={`Family tree of ${pid} with ${d.nodes.length} people`}>
              {d.nodes.flatMap((n) => {
                const c = lay.pos.get(n.pid);
                if (!c) return [];
                return [n.mother, n.father]
                  .filter((x): x is string => !!x && lay.pos.has(x))
                  .map((par) => {
                    const q = lay.pos.get(par)!;
                    const my = (q.y + BH + c.y) / 2;
                    return (
                      <path
                        key={`${par}>${n.pid}`}
                        d={`M${q.x + BW / 2},${q.y + BH} V${my} H${c.x + BW / 2} V${c.y}`}
                        fill="none"
                        stroke="#6f6f6f"
                        strokeWidth={1.5}
                      />
                    );
                  });
              })}
              {d.nodes
                .filter((n) => n.partner && n.pid < n.partner && lay.pos.has(n.partner))
                .map((n) => {
                  const a = lay.pos.get(n.pid)!;
                  const b = lay.pos.get(n.partner as string)!;
                  return (
                    <line key={`${n.pid}=${n.partner}`} x1={a.x + BW / 2} y1={a.y + BH / 2} x2={b.x + BW / 2} y2={b.y + BH / 2} stroke="#9c9c9c" strokeDasharray="4 3" />
                  );
                })}
              {d.nodes.map((n) => {
                const c = lay.pos.get(n.pid);
                if (!c) return null;
                const root = n.pid === d.root;
                return (
                  <g key={n.pid} transform={`translate(${c.x},${c.y})`} onClick={() => onPerson(n.pid)} style={{ cursor: "pointer" }} opacity={n.death_t != null ? 0.6 : 1}>
                    <rect width={BW} height={BH} rx={6} fill="#222" stroke={root ? "#ffffff" : regionColor(regionOfId(n.pid))} strokeWidth={root ? 2 : 1.5} />
                    <text x={8} y={16} className="fam-name">
                      {n.death_t != null ? "† " : ""}
                      {n.name} {n.sex === "female" ? "♀" : "♂"}
                    </text>
                    <text x={8} y={31}>
                      {n.pid} · b. Y{yearOf(n.birth_t)}
                      {n.death_t != null ? ` · d. Y${yearOf(n.death_t)}` : ""}
                    </text>
                    <title>{`${n.name} (${n.pid}), generation ${n.generation}, ${label(regionOfId(n.pid))}; lineage ${Object.entries(n.lineage)
                      .map(([k, v]) => `${k} ${v / 10}%`)
                      .join(", ")}`}</title>
                  </g>
                );
              })}
            </svg>
          </div>
        </>
      )}
    </div>
  );
}

// ---- Belief lineage ----------------------------------------------------------------------------------------------

function HolderBar({ h, max, width = 84 }: { h: Record<string, number>; max: number; width?: number }) {
  const ks = regionKeys(h);
  return (
    <span className="hbar" style={{ width }} title={ks.map((k) => `${k} ${h[k]}`).join(" · ") || "no living holders"}>
      {ks.map((k) => (
        <i key={k} style={{ width: Math.max(2, (h[k] / Math.max(1, max)) * width - 1), background: regionColor(regionOfKey(k)) }} />
      ))}
    </span>
  );
}

export function BeliefsPanel({ run, t, seasons, label, onPerson }: PanelProps) {
  const [region, setRegion] = useState<number | null>(null);
  const [q, setQ] = useState("");
  const [origin, setOrigin] = useState("");
  const st = useApi(() => v3.beliefs(run, t, region), [run, t, region]);
  const d = st.data;
  const ROW = 44;
  const view = useMemo(() => {
    const list = d?.beliefs ?? [];
    const ids = new Map(list.map((b) => [b.bid, b]));
    const kids = new Map<string, V3BeliefNode[]>();
    const roots: V3BeliefNode[] = [];
    for (const b of list) {
      if (b.parent && ids.has(b.parent)) kids.set(b.parent, [...(kids.get(b.parent) ?? []), b]);
      else roots.push(b);
    }
    const rows: { b: V3BeliefNode; depth: number; parent: string | null; orphan: boolean }[] = [];
    const walk = (b: V3BeliefNode, depth: number, parent: string | null) => {
      rows.push({ b, depth, parent, orphan: depth === 0 && !!b.parent });
      for (const c of kids.get(b.bid) ?? []) walk(c, depth + 1, b.bid);
    };
    roots.forEach((r) => walk(r, 0, null));
    const ql = q.toLowerCase();
    const shown = rows.filter((r) => (!origin || r.b.origin === origin) && (!ql || r.b.text.toLowerCase().includes(ql) || r.b.bid.includes(ql)));
    const origins = new Map<string, number>();
    for (const b of list) origins.set(b.origin, (origins.get(b.origin) ?? 0) + 1);
    return { shown, origins, max: Math.max(1, ...list.map((b) => b.alive_holders)), maxDepth: Math.max(0, ...rows.map((r) => r.depth)) };
  }, [d, q, origin]);
  const index = new Map(view.shown.map((r, i) => [r.b.bid, i]));
  const gutter = 12 + view.maxDepth * 16;
  return (
    <div>
      <div className="sect-head">
        <h4>Belief lineage</h4>
        {d && <Ev kind="recorded" ck={d.checkpoint_t} />}
        <span className="spacer" />
        <select value={region ?? ""} onChange={(e) => setRegion(e.target.value === "" ? null : Number(e.target.value))} aria-label="Region of origin">
          <option value="">all regions of origin</option>
          {[0, 1, 2, 3, 4, 5].map((r) => (
            <option key={r} value={r}>
              {label(r)}
            </option>
          ))}
        </select>
        <select value={origin} onChange={(e) => setOrigin(e.target.value)} aria-label="Origin type">
          <option value="">all origins</option>
          {[...view.origins.keys()].sort().map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="search text" style={{ width: 120 }} aria-label="Search beliefs" />
      </div>
      <Loading st={st} />
      {d && (
        <>
          <div className="muted" style={{ margin: "6px 0" }}>
            {d.total} beliefs {region != null ? `originating in ${label(region)}` : ""} · {d.beliefs.length} returned (most held first) · {view.shown.length} shown · origins:{" "}
            {[...view.origins.entries()].map(([o, n]) => `${o} ${n}`).join(", ")}. Bars: living holders per region (colour = region). Lines join a
            belief to the beliefs derived from it (parent → child).
          </div>
          <div className="lineage" style={{ height: view.shown.length * ROW }}>
            <svg width={gutter} height={view.shown.length * ROW} className="lineage-svg" aria-hidden>
              {view.shown.map((r, i) => {
                const pi = r.parent ? index.get(r.parent) : undefined;
                if (pi === undefined) return null;
                const x0 = 6 + (r.depth - 1) * 16;
                return <path key={r.b.bid} d={`M${x0},${pi * ROW + ROW / 2} V${i * ROW + ROW / 2} H${x0 + 12}`} fill="none" stroke="#6f6f6f" strokeWidth={1.5} />;
              })}
              {view.shown.map((r, i) => (
                <circle key={r.b.bid} cx={6 + r.depth * 16} cy={i * ROW + ROW / 2} r={3.5} fill={regionColor(r.b.region0)} />
              ))}
            </svg>
            {view.shown.map((r, i) => (
              <div key={r.b.bid} className="lrow" style={{ top: i * ROW, left: gutter, height: ROW }} title={r.b.text}>
                <div className="l1">
                  <HolderBar h={r.b.holders} max={view.max} />
                  <b className="num">{r.b.alive_holders}</b>
                  <span className="chip">{r.b.origin}</span>
                  <span className="mono faint">{r.b.bid}</span>
                  <span className="faint">
                    by <PidLink pid={r.b.author} onPerson={onPerson} /> · {yearLabel(r.b.created_t, seasons)}
                    {r.orphan ? ` · parent ${r.b.parent} not listed` : ""}
                  </span>
                </div>
                <div className="l2">“{r.b.text}”</div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ---- Technology graph --------------------------------------------------------------------------------------------

export function TechPanel({ run, t, seasons, label, onPerson }: PanelProps) {
  const st = useApi(() => v3.techs(run, t), [run, t]);
  const d = st.data;
  const [sel, setSel] = useState<string | null>(null);
  const BW = 176;
  const BH = 58;
  const CX = 36;
  const RY = 10;
  const g = useMemo(() => {
    const techs = d?.techs ?? [];
    const by = new Map(techs.map((x) => [x.id, x]));
    const depth = new Map<string, number>();
    const dep = (id: string, seen = new Set<string>()): number => {
      if (depth.has(id)) return depth.get(id)!;
      if (seen.has(id)) return 0;
      seen.add(id);
      const x = by.get(id);
      const v = x && x.prereqs.length ? 1 + Math.max(...x.prereqs.map((p) => dep(p, seen))) : 0;
      depth.set(id, v);
      return v;
    };
    techs.forEach((x) => dep(x.id));
    const cols: V3Tech[][] = [];
    for (const x of techs) (cols[depth.get(x.id)!] ??= []).push(x);
    const pos = new Map<string, { x: number; y: number }>();
    cols.forEach((col, ci) => {
      const bary = (x: V3Tech) => (x.prereqs.length ? x.prereqs.reduce((s, p) => s + (pos.get(p)?.y ?? 0), 0) / x.prereqs.length : -1);
      col.sort((a, b) => bary(a) - bary(b) || Number(b.basic) - Number(a.basic) || a.name.localeCompare(b.name));
      col.forEach((x, i) => pos.set(x.id, { x: ci * (BW + CX), y: i * (BH + RY) }));
    });
    const first = new Map<string, { t: number; region: number; by: string }>();
    for (const e of d?.discoveries ?? []) if (!first.has(e.tech)) first.set(e.tech, e);
    const maxK = Math.max(1, ...techs.flatMap((x) => Object.values(x.knowers)));
    return {
      techs, pos, first, maxK,
      w: cols.length * (BW + CX) - CX + 4,
      h: Math.max(...cols.map((c) => c.length)) * (BH + RY) + 4,
    };
  }, [d]);
  const cur = g.techs.find((x) => x.id === sel);
  return (
    <div>
      <div className="sect-head">
        <h4>Technology graph</h4>
        {d && <Ev kind="recorded" ck={d.checkpoint_t} />}
      </div>
      <Loading st={st} />
      {d && (
        <>
          <div className="faint" style={{ margin: "4px 0 8px" }}>
            Columns: prerequisite depth; arrows run prerequisite → technique. Cells under each name: living people who know it, per region of
            residence, in order r1…r6 (cell colour = region; state at the checkpoint). Discoveries are recorded events up to day {t}. Click a technique for details.
          </div>
          <div style={{ overflow: "auto" }}>
            <svg width={g.w} height={g.h} className="dag" role="img" aria-label={`Technology prerequisite graph with ${g.techs.length} techniques`}>
              {g.techs.flatMap((x) =>
                x.prereqs.map((p) => {
                  const a = g.pos.get(p);
                  const b = g.pos.get(x.id);
                  if (!a || !b) return null;
                  const x0 = a.x + BW;
                  const y0 = a.y + BH / 2;
                  const x1 = b.x;
                  const y1 = b.y + BH / 2;
                  return (
                    <path key={`${p}>${x.id}`} d={`M${x0},${y0} C${x0 + CX / 2},${y0} ${x1 - CX / 2},${y1} ${x1 - 3},${y1}`} fill="none" stroke="#6f6f6f" strokeWidth={1.5} markerEnd="url(#arr)" />
                  );
                }),
              )}
              <defs>
                <marker id="arr" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="6" markerHeight="6" orient="auto">
                  <path d="M0,0 L6,3 L0,6 z" fill="#6f6f6f" />
                </marker>
              </defs>
              {g.techs.map((x) => {
                const p = g.pos.get(x.id)!;
                const f = g.first.get(x.id);
                const known = Object.values(x.knowers).some((n) => n > 0);
                return (
                  <g key={x.id} transform={`translate(${p.x},${p.y})`} onClick={() => setSel(x.id)} style={{ cursor: "pointer" }}>
                    <rect width={BW} height={BH} rx={6} fill="#222" stroke={sel === x.id ? "#fff" : known ? "#8a8a8a" : "#3a3a3a"} strokeWidth={sel === x.id ? 2 : 1} />
                    <text x={8} y={15} className="fam-name" opacity={known ? 1 : 0.6}>
                      {x.name}
                    </text>
                    <text x={8} y={29}>
                      {x.basic ? "basic (known to founders)" : f ? `first: ${yearLabel(f.t, seasons).replace(",", "")} ${regionKey(f.region)}` : "not yet discovered"}
                    </text>
                    {[0, 1, 2, 3, 4, 5].map((r) => {
                      const n = x.knowers[regionKey(r)] ?? 0;
                      return (
                        <g key={r} transform={`translate(${6 + r * 27},36)`}>
                          <rect width={25} height={16} rx={3} fill={n ? regionColor(r) : "#2c2c2c"} opacity={n ? 0.35 + 0.65 * (n / g.maxK) : 1} />
                          <text x={12.5} y={12} textAnchor="middle" className="cell">
                            {n || "·"}
                          </text>
                        </g>
                      );
                    })}
                  </g>
                );
              })}
            </svg>
          </div>
          {cur && (
            <div className="sect" style={{ marginTop: 8 }}>
              <h4>{cur.name}</h4>
              <div>{cur.description}</div>
              <div className="muted">
                prerequisites: {cur.prereqs.join(", ") || "none"} · effort {cur.effort_days} days · materials{" "}
                {Object.entries(cur.materials)
                  .map(([k, v]) => `${k} ${v}`)
                  .join(", ") || "none"}
              </div>
              <div className="muted">
                knowers: {[0, 1, 2, 3, 4, 5].map((r) => `${label(r)} ${cur.knowers[regionKey(r)] ?? 0}`).join(" · ")}
              </div>
            </div>
          )}
          <div className="sect" style={{ marginTop: 8 }}>
            <div className="sect-head">
              <h4>Discovery events ({d.discoveries.length})</h4>
              <Ev kind="recorded" />
            </div>
            <table className="t">
              <thead>
                <tr>
                  <th>when</th>
                  <th>region</th>
                  <th>technique</th>
                  <th>by</th>
                </tr>
              </thead>
              <tbody>
                {d.discoveries.map((e, i) => (
                  <tr key={i}>
                    <td>
                      <When t={e.t} seasons={seasons} />
                    </td>
                    <td>
                      <RegionTag r={e.region} label={label} />
                    </td>
                    <td>{e.tech}</td>
                    <td>
                      <PidLink pid={e.by} onPerson={onPerson} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

// ---- Trade -------------------------------------------------------------------------------------------------------

export function TradePanel({ run, t, label }: PanelProps) {
  const st = useApi(() => v3.trade(run, t), [run, t]);
  const [region, setRegion] = useState("");
  const rows = (st.data?.exchanges ?? []).filter((x) => region === "" || x.region === Number(region));
  const venues = [...new Set((st.data?.exchanges ?? []).map((x) => x.venue ?? "(none)"))].sort();
  const series: LSeries[] = venues.map((v, i) => {
    const by = new Map<number, number>();
    for (const x of rows) if ((x.venue ?? "(none)") === v) by.set(x.year, (by.get(x.year) ?? 0) + x.n);
    return { key: v, label: v, color: SOCIETY_COLORS[i % SOCIETY_COLORS.length], points: [...by.entries()].sort((a, b) => a[0] - b[0]) };
  });
  const regions = [...new Set((st.data?.exchanges ?? []).map((x) => x.region))].sort((a, b) => a - b);
  const between = rows.filter((x) => x.between_peoples).reduce((s, x) => s + x.n, 0);
  return (
    <div>
      <div className="sect-head">
        <h4>Exchanges</h4>
        <Ev kind="recorded">
          <span className="ck"> · exchange events up to day {t}</span>
        </Ev>
        <span className="spacer" />
        <select value={region} onChange={(e) => setRegion(e.target.value)} aria-label="Region">
          <option value="">all regions</option>
          {regions.map((r) => (
            <option key={r} value={r}>
              {label(r)}
            </option>
          ))}
        </select>
      </div>
      <Loading st={st} />
      {st.data && (
        <>
          <div className="chips" style={{ margin: "6px 0" }}>
            <span className="chip">{fmtInt(rows.reduce((s, x) => s + x.n, 0))} exchanges</span>
            <span className="chip">{fmtInt(between)} between peoples</span>
          </div>
          <LineChart title="Exchanges per year by venue" series={series} />
          <table className="t" style={{ marginTop: 10 }}>
            <thead>
              <tr>
                <th>region</th>
                {venues.map((v) => (
                  <th key={v} className="r">
                    {v}
                  </th>
                ))}
                <th className="r">between peoples</th>
                <th className="r">total</th>
              </tr>
            </thead>
            <tbody>
              {regions.map((r) => {
                const rr = (st.data?.exchanges ?? []).filter((x) => x.region === r);
                return (
                  <tr key={r}>
                    <td>
                      <RegionTag r={r} label={label} />
                    </td>
                    {venues.map((v) => (
                      <td key={v} className="r">
                        {rr.filter((x) => (x.venue ?? "(none)") === v).reduce((s, x) => s + x.n, 0) || "·"}
                      </td>
                    ))}
                    <td className="r">{rr.filter((x) => x.between_peoples).reduce((s, x) => s + x.n, 0) || "·"}</td>
                    <td className="r">
                      <b>{rr.reduce((s, x) => s + x.n, 0)}</b>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}

// ---- Institutions ------------------------------------------------------------------------------------------------

export function InstitutionsPanel({ run, t, seasons, label, onPerson }: PanelProps) {
  const st = useApi(() => v3.institutions(run, t), [run, t]);
  const d = st.data;
  const rule = (r: Record<string, unknown>, k: string) => (Array.isArray(r[k]) ? (r[k] as unknown[]).join(", ") || "—" : r[k] == null ? "—" : String(r[k]));
  return (
    <div>
      <div className="sect-head">
        <h4>Institutions</h4>
        {d && <Ev kind="recorded" ck={d.checkpoint_t} />}
      </div>
      <Loading st={st} />
      {d && !d.institutions.length && <div className="empty">No institution existed at the checkpoint.</div>}
      {d && d.institutions.length > 0 && (
        <div style={{ overflow: "auto" }}>
          <table className="t">
            <thead>
              <tr>
                <th>institution</th>
                <th>region</th>
                <th>founded</th>
                <th>founder</th>
                <th className="r">members</th>
                <th>leaders</th>
                <th>leadership</th>
                <th className="r">contribution ‰</th>
                <th>provisions</th>
                <th>sanction</th>
                <th>inheritance</th>
                <th>builds</th>
                <th className="r">treasury food</th>
                <th>status</th>
              </tr>
            </thead>
            <tbody>
              {d.institutions.map((i) => (
                <tr key={i.iid} style={{ opacity: i.dissolved_t != null ? 0.6 : 1 }}>
                  <td style={{ minWidth: 260 }}>
                    {i.name} <span className="mono faint">{i.iid}</span>
                    {i.purpose && <div className="faint">{i.purpose}</div>}
                  </td>
                  <td>
                    <RegionTag r={i.region} label={label} />
                  </td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <When t={i.founded_t} seasons={seasons} />
                  </td>
                  <td>
                    <PidLink pid={i.founder} name={i.founder_name} onPerson={onPerson} />
                  </td>
                  <td className="r">{i.members}</td>
                  <td>{i.leaders.join(", ") || "—"}</td>
                  <td>{rule(i.rules, "leadership")}</td>
                  <td className="r">{rule(i.rules, "contribution_permille")}</td>
                  <td style={{ whiteSpace: "nowrap" }}>{rule(i.rules, "provisions")}</td>
                  <td>{rule(i.rules, "sanction")}</td>
                  <td>{rule(i.rules, "inheritance")}</td>
                  <td style={{ whiteSpace: "nowrap" }}>{rule(i.rules, "build")}</td>
                  <td className="r">{fmtInt(i.treasury_food)}</td>
                  <td>{i.dissolved_t != null ? `dissolved ${yearLabel(i.dissolved_t, seasons)}` : "active"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ---- Diplomacy and contact ---------------------------------------------------------------------------------------

export function DiplomacyPanel({ run, t, seasons, label, onPerson, frame, atlas }: PanelProps & { frame: V3Frame | null; atlas: V3Atlas | null }) {
  const st = useApi(() => v3.diplomacy(run, t), [run, t]);
  const evs = st.data?.events ?? [];
  const counts = new Map<string, number>();
  for (const e of evs) counts.set(e.type, (counts.get(e.type) ?? 0) + 1);
  const cross = evs.filter((e) => e.payload?.cross_people || e.payload?.between_peoples).length;
  return (
    <div>
      <div className="sect">
        <div className="sect-head">
          <h4>Contact state</h4>
          <Ev kind="frame">
            <span className="ck"> · day {frame?.t ?? "—"}</span>
          </Ev>
        </div>
        <div className="chips">
          <span className="chip">links and sea {frame?.links_open ? "open" : "closed"}</span>
          {atlas && <span className="chip">pre-specified contact year {atlas.contact_year}</span>}
          <span className="chip">contacts: {frame && Object.keys(frame.contacts).length ? short(frame.contacts, 200) : "none"}</span>
          {!!frame?.shocks.length && <span className="chip">active shocks: {frame.shocks.join(", ")}</span>}
        </div>
      </div>
      <div className="sect">
        <div className="sect-head">
          <h4>Contact and conflict events</h4>
          <Ev kind="recorded">
            <span className="ck"> · up to day {t}</span>
          </Ev>
        </div>
        <Loading st={st} />
        {st.data && (
          <>
            <div className="chips" style={{ marginBottom: 6 }}>
              {[...counts.entries()].map(([k, n]) => (
                <span key={k} className="chip">
                  {k} {n}
                </span>
              ))}
              <span className="chip">flagged between peoples {cross}</span>
            </div>
            {!evs.length ? (
              <div className="empty">No contact or conflict events recorded up to this day.</div>
            ) : (
              <table className="t">
                <thead>
                  <tr>
                    <th>when</th>
                    <th>region</th>
                    <th>type</th>
                    <th>what</th>
                  </tr>
                </thead>
                <tbody>
                  {evs
                    .slice()
                    .reverse()
                    .map((e) => (
                      <tr key={e.seq}>
                        <td>
                          <When t={e.t} seasons={seasons} />
                        </td>
                        <td>
                          <RegionTag r={e.region} label={label} />
                        </td>
                        <td className="mono">{e.type}</td>
                        <td>
                          {evText(e)} <Actors actors={((e.payload?.deaths as string[] | undefined) ?? []).filter(isPid)} onPerson={onPerson} />
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// ---- Cognition and budgets ---------------------------------------------------------------------------------------

// Laya's role in one evaluation: only an acting category without an abstention changes the world.
function layaRole(x: V3Decision): string {
  if (!x.acting) return "shadow (recorded, never applied)";
  return x.abstained ? "acting category, abstained (the local rule decided)" : "authoritative (applied)";
}

// Laya's run-status counters, named so that authoritative decisions are never read as shadow evaluations.
const LAYA_STATUS_LABEL: Record<string, string> = {
  acted: "authoritative (applied)",
  evaluated: "evaluated (shadow + acting)",
  abstained: "abstained (any role)",
};
const LAYA_STATUS_HELP: Record<string, string> = {
  acted: "Laya's choice replaced the local rule: acting category only, confidence at or above the threshold",
  evaluated: "every Laya evaluation made by this session, shadow and acting; shadow scores are never applied",
  abstained: "evaluations below the confidence threshold, in either role; the local rule decided",
  replayed: "evaluations reused from the archive when the run resumed",
  seconds: "time spent in Laya",
};
const layaRoleShort = (x: V3Decision) => (!x.acting ? "shadow" : x.abstained ? "abstained" : "authoritative");

export function CognitionPanel({ run, t, ov, seasons, label, onPerson, live }: PanelProps & { live: V3Status | null }) {
  const st = useApi(() => v3.cognition(run, t), [run, t]);
  const d = st.data;
  const status = live ?? d?.status ?? ov.status;
  const budget = ov.external_budget ?? status.external_budget ?? 0;
  const used = status.external_used ?? 0;
  const layers = [...new Set(Object.values(d?.by_region ?? {}).flatMap((m) => Object.keys(m)))].sort();
  const regs = regionKeys(d?.by_region ?? {});
  const maxRow = Math.max(1, ...regs.map((k) => Object.values(d?.by_region[k] ?? {}).reduce((a, b) => a + b, 0)));
  const laya = [["manifest", ov.laya], ["status", status.laya]] as const;
  return (
    <div>
      <div className="sect">
        <div className="sect-head">
          <h4>Budgets and tiers</h4>
          <Ev kind="recorded">
            <span className="ck"> · run status now (not at the playback day)</span>
          </Ev>
        </div>
        <div className="meter">
          <div className="lbl">
            <span>external calls (whole run)</span>
            <span className="num">
              {fmtInt(used)} / {fmtInt(budget)}
            </span>
          </div>
          <div className="track">
            <div className="fill" style={{ width: `${budget ? Math.min(100, (used / budget) * 100) : 0}%` }} />
          </div>
        </div>
        <table className="t">
          <thead>
            <tr>
              <th>tier</th>
              <th>model</th>
              <th>effort</th>
              <th className="r">used</th>
              <th className="r">cap</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(ov.tiers ?? {}).map(([k, v]) => (
              <tr key={k}>
                <td>{k}</td>
                <td className="mono">{v.model ?? "—"}</td>
                <td>{v.reasoning_effort ?? "—"}</td>
                <td className="r">{fmtInt(status.tiers_used?.[k] ?? 0)}</td>
                <td className="r">{fmtInt(ov.tier_caps?.[k])}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="chips" style={{ marginTop: 6 }}>
          <span className="chip">cognition mode {ov.cognition_mode ?? "—"}</span>
          {Object.entries(status.router ?? {}).map(([k, v]) => (
            <span key={k} className="chip">
              router {k} {v}
            </span>
          ))}
        </div>
        <div style={{ marginTop: 6 }}>
          {laya.map(([k, v]) => (
            <div key={k} className="muted" style={{ marginBottom: 4 }}>
              Laya ({k === "manifest" ? "run manifest" : "run status"}):{" "}
              {v == null ? (
                "none recorded"
              ) : typeof v === "object" && !Array.isArray(v) ? (
                <span className="chips" style={{ display: "inline-flex" }}>
                  {Object.entries(v as Record<string, unknown>).map(([kk, vv]) => (
                    <span
                      key={kk}
                      className="chip mono"
                      title={(k !== "manifest" && LAYA_STATUS_HELP[kk]) || JSON.stringify(vv)}
                    >
                      {(k !== "manifest" && LAYA_STATUS_LABEL[kk]) || kk}{" "}
                      {typeof vv === "number" && !Number.isInteger(vv)
                        ? vv.toFixed(1)
                        : short(typeof vv === "object" && vv !== null ? JSON.stringify(vv) : vv, 80)}
                    </span>
                  ))}
                </span>
              ) : (
                <span className="mono">{short(v, 300)}</span>
              )}
            </div>
          ))}
        </div>
      </div>
      <Loading st={st} />
      {d && (
        <>
          <div className="sect">
            <div className="sect-head">
              <h4>Decisions by region and layer / tier</h4>
              <Ev kind="recorded">
                <span className="ck"> · decisions up to day {t}</span>
              </Ev>
            </div>
            <table className="t">
              <thead>
                <tr>
                  <th>region</th>
                  {layers.map((l) => (
                    <th key={l} className="r">
                      {l}
                    </th>
                  ))}
                  <th className="r">total</th>
                  <th style={{ width: 120 }} />
                </tr>
              </thead>
              <tbody>
                {regs.map((k) => {
                  const m = d.by_region[k];
                  const tot = Object.values(m).reduce((a, b) => a + b, 0);
                  return (
                    <tr key={k}>
                      <td>{k === "r0" ? "world" : <RegionTag r={regionOfKey(k)} label={label} />}</td>
                      {layers.map((l) => (
                        <td key={l} className="r">
                          {m[l] ?? "·"}
                        </td>
                      ))}
                      <td className="r">
                        <b>{tot}</b>
                      </td>
                      <td>
                        <span className="hbar" style={{ width: 110 }}>
                          {layers.map((l, i) =>
                            m[l] ? <i key={l} title={`${l} ${m[l]}`} style={{ width: Math.max(2, (m[l] / maxRow) * 110 - 1), background: SOCIETY_COLORS[i % 8] }} /> : null,
                          )}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {layers.length > 1 && (
              <div className="legend" style={{ marginTop: 4 }}>
                {layers.map((l, i) => (
                  <span key={l} className="item">
                    <span className="sw" style={{ background: SOCIETY_COLORS[i % 8] }} />
                    {l}
                  </span>
                ))}
              </div>
            )}
          </div>
          <div className="sect">
            <h4>Recent decisions (last {d.recent.length}, newest first)</h4>
            <div style={{ overflow: "auto", maxHeight: 420 }}>
              <table className="t">
                <thead>
                  <tr>
                    <th>when</th>
                    <th>region</th>
                    <th>person</th>
                    <th>category</th>
                    <th className="r">score</th>
                    <th>kind</th>
                    <th>layer</th>
                    <th>tier</th>
                    <th>model</th>
                    <th title="for Laya: authoritative (applied), abstained (the local rule decided) or shadow (recorded, never applied)">
                      applied / Laya
                    </th>
                    <th>choice</th>
                  </tr>
                </thead>
                <tbody>
                  {d.recent
                    .slice()
                    .reverse()
                    .map((x) => (
                      <tr key={x.id} title={x.validation_error ?? ""}>
                        <td>
                          <When t={x.t} seasons={seasons} />
                        </td>
                        <td>{x.region != null ? regionKey(x.region) : "—"}</td>
                        <td>{x.person ? <PidLink pid={x.person} onPerson={onPerson} /> : "—"}</td>
                        <td>{x.category ?? "—"}</td>
                        <td className="r">{x.score ?? "—"}</td>
                        <td>{x.kind ?? "—"}</td>
                        <td>{x.layer ?? "—"}</td>
                        <td>{x.tier ?? "—"}</td>
                        <td className="mono" title={x.model ?? ""}>
                          {x.model ? short(x.model.replace(/^[^/]+\//, ""), 20) : "—"}
                        </td>
                        <td title={x.kind === "laya" ? layaRole(x) : ""}>
                          {x.kind === "laya" ? layaRoleShort(x) : x.applied == null ? "—" : x.applied ? "yes" : "no"}
                        </td>
                        <td className="faint" style={{ whiteSpace: "nowrap" }}>
                          {[x.choice != null && `choice ${short(x.choice, 30)}`, x.local_choice != null && `local ${short(x.local_choice, 30)}`,
                            x.confidence != null && `conf ${x.confidence}`]
                            .filter(Boolean)
                            .join(" · ") || "—"}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// ---- Conversations (external exchanges, live) --------------------------------------------------------------------

const asText = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : JSON.stringify(v));
const asList = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function Outcome({ c }: { c: V3Conversation }) {
  if (c.reply.error) return <span className="chip warn" title={c.reply.error}>⚠ call failed · local fallback</span>;
  if (!c.outcome.recorded) return <span className="chip" title="the parsed outcome is recorded at the end of the step">… received · outcome pending</span>;
  if (c.outcome.applied) return <span className="chip ok">✓ validated and applied</span>;
  return (
    <span className="chip warn" title={c.outcome.validation_error ?? ""}>
      ⚠ not applied{c.outcome.fallback ? ` · ${c.outcome.fallback} fallback` : ""}
    </span>
  );
}

function PolicyView({ p }: { p: Record<string, unknown> }) {
  const pr = (p.priorities ?? {}) as Record<string, number>;
  const top = Object.entries(pr).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const scalar = ["food_reserve_days", "share_kin", "share_neighbors", "share_strangers", "reciprocity", "risk_tolerance",
    "trust_default", "honesty", "conflict_style", "authority_preference", "seek_partner", "teaching_willingness",
    "institution_building"].filter((k) => p[k] !== undefined);
  return (
    <div className="conv-block">
      <div className="faint">policy</div>
      <div className="chips">
        {top.map(([k, v]) => (
          <span key={k} className="chip">
            {k} {v}
          </span>
        ))}
      </div>
      <div className="chips" style={{ marginTop: 4 }}>
        {scalar.map((k) => (
          <span key={k} className="chip mono">
            {k} {asText(p[k])}
          </span>
        ))}
      </div>
      {(["long_term_goals", "commitments", "learning_objectives", "reconsider_when"] as const).map((k) =>
        asList(p[k]).length ? (
          <div key={k} style={{ marginTop: 4 }}>
            <span className="faint">{k.replace(/_/g, " ")}: </span>
            {asList(p[k]).map(asText).join(" · ")}
          </div>
        ) : null,
      )}
      {p.rationale ? (
        <div style={{ marginTop: 4 }}>
          <span className="faint">rationale: </span>
          {asText(p.rationale)}
        </div>
      ) : null}
    </div>
  );
}

function ConversationCard({ c, seasons, label, onPerson }: { c: V3Conversation; seasons: string[]; label: (r: number) => string; onPerson: (p: string) => void }) {
  const r = c.reply.parsed;
  const beliefs = asList(r?.beliefs) as Record<string, unknown>[];
  const dropped = asList(r?.drop_beliefs);
  const inst = r?.institution as Record<string, unknown> | null | undefined;
  const pol = r?.policy as Record<string, unknown> | null | undefined;
  const a = c.asked;
  return (
    <div className="conv">
      <div className="conv-head">
        <When t={c.t} seasons={seasons} />
        <RegionTag r={c.region} label={label} />
        <PidLink pid={c.person} name={c.name} onPerson={onPerson} />
        <span className="chip">{c.category.replace(/_/g, " ")}</span>
        <span className="chip mono">
          {a.tier} · {a.model}
          {a.reasoning_effort ? ` · ${a.reasoning_effort}` : ""}
        </span>
        <Outcome c={c} />
      </div>
      <div className="conv-block">
        <div className="faint">
          asked{a.score != null ? ` · score ${a.score}` : ""}
          {a.features ? ` (${Object.entries(a.features).map(([k, v]) => `${k} ${v}`).join(", ")})` : ""}
          {a.prompt_tokens != null ? ` · prompt ${fmtInt(a.prompt_tokens)} tokens` : ""}
        </div>
        <div className="muted">{a.situation ?? "—"}</div>
      </div>
      <div className="conv-block">
        <div className="faint">
          replied
          {c.reply.latency_ms != null ? ` · ${(c.reply.latency_ms / 1000).toFixed(1)} s` : ""}
          {c.reply.output_tokens != null ? ` · ${fmtInt(c.reply.output_tokens)} output tokens` : ""}
          {c.reply.reasoning_tokens ? ` (${fmtInt(c.reply.reasoning_tokens)} reasoning)` : ""} · the model's own words, shown as received
        </div>
        {c.reply.error ? <div className="warn-text">{c.reply.error}</div> : null}
        {r?.reflection ? <blockquote className="conv-quote">{asText(r.reflection)}</blockquote> : null}
        {beliefs.length > 0 && (
          <div>
            <div className="faint">beliefs formed</div>
            {beliefs.map((x, i) => (
              <div key={i} className="belief">
                {asText(x.text)}
                {x.confidence != null ? <span className="faint"> · confidence {asText(x.confidence)}</span> : null}
              </div>
            ))}
          </div>
        )}
        {dropped.length > 0 && <div className="faint">beliefs dropped: {dropped.map(asText).join(", ")}</div>}
        {pol ? <PolicyView p={pol} /> : null}
        {inst ? (
          <div className="conv-block">
            <div className="faint">proposed institution</div>
            <b>{asText(inst.name)}</b> — {asText(inst.purpose)}
          </div>
        ) : null}
        {!r && c.reply.text ? <div className="faint">the reply could not be parsed as JSON (see raw reply)</div> : null}
        <details>
          <summary className="faint">raw reply{a.prompt_sha256 ? ` · prompt sha256 ${a.prompt_sha256.slice(0, 12)}…` : ""}</summary>
          <pre className="conv-raw">{c.reply.text ?? ""}</pre>
        </details>
      </div>
    </div>
  );
}

export function ConversationsPanel({ run, seasons, label, onPerson, live }: PanelProps & { live: V3Status | null }) {
  const [items, setItems] = useState<V3Conversation[]>([]);
  const [total, setTotal] = useState(0);
  const [sent, setSent] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [follow, setFollow] = useState(true);
  const [older, setOlder] = useState(true);
  const running = (live?.state ?? "") === "running";

  useEffect(() => {
    setItems([]);
    setOlder(true);
  }, [run]);

  useEffect(() => {
    let stop = false;
    const tick = async () => {
      try {
        const d = await v3.conversations(run, 30, null);
        if (stop) return;
        setErr(null);
        setTotal(d.total);
        setSent(d.requests_sent);
        setItems((cur) => {
          const seen = new Map(cur.map((x) => [x.seq, x]));
          for (const x of d.conversations) seen.set(x.seq, x); // newer copies carry the recorded outcome
          return [...seen.values()].sort((a, b) => b.seq - a.seq);
        });
      } catch (e) {
        if (!stop) setErr(String(e));
      }
    };
    void tick();
    if (!follow) return () => void (stop = true);
    const h = window.setInterval(tick, running ? 4000 : 15000);
    return () => {
      stop = true;
      window.clearInterval(h);
    };
  }, [run, follow, running]);

  const loadOlder = async () => {
    const min = items.length ? Math.min(...items.map((x) => x.seq)) : null;
    try {
      const d = await v3.conversations(run, 30, min);
      if (d.conversations.length < 30) setOlder(false);
      setItems((cur) => {
        const seen = new Map(cur.map((x) => [x.seq, x]));
        for (const x of d.conversations) if (!seen.has(x.seq)) seen.set(x.seq, x);
        return [...seen.values()].sort((a, b) => b.seq - a.seq);
      });
    } catch (e) {
      setErr(String(e));
    }
  };

  return (
    <div>
      <div className="sect">
        <div className="sect-head">
          <h4>Conversations with the external models</h4>
          <Ev kind="recorded">
            <span className="ck"> · run now (not at the playback day)</span>
          </Ev>
        </div>
        <div className="muted" style={{ marginBottom: 6 }}>
          Each card is one external request: what the person was asked and the reply, stored the moment it arrived.
          Prompts themselves are not stored (only their SHA-256); the situation wording shown is the engine's fixed
          text. Replies are model output: untrusted, validated before use, shown here as received.
        </div>
        <div className="chips">
          <span className="chip">
            {fmtInt(total)} replies stored · {fmtInt(sent)} requests sent ·{" "}
            {running ? "live" : live?.state ?? "—"}
          </span>
          <label className="chip" style={{ cursor: "pointer" }}>
            <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> follow new replies
          </label>
        </div>
      </div>
      {err && <div className="banner">Could not load: {err}</div>}
      {!err && items.length === 0 && <div className="muted">No external replies recorded yet.</div>}
      {items.map((c) => (
        <ConversationCard key={c.seq} c={c} seasons={seasons} label={label} onPerson={onPerson} />
      ))}
      {items.length > 0 && older && (
        <button onClick={() => void loadOlder()}>
          older replies
        </button>
      )}
    </div>
  );
}

// ---- Timeline ----------------------------------------------------------------------------------------------------

const ROUTINE = "interval.month";

// Rare, consequential event types: a quick way through a century without the routine traffic.
const MILESTONES = [
  "settlement.founded",
  "settlement.abandoned",
  "discovery",
  "text.written",
  "institution.founded",
  "institution.dissolved",
  "shock.started",
  "epidemic.started",
  "contact.opening",
  "contact.first",
  "conflict.raid",
];
const MILESTONES_KEY = "__milestones";

export function TimelinePanel({ run, t, ov, seasons, label, onPerson }: PanelProps) {
  const [win, setWin] = useState<"year" | "upto" | "all">("year");
  const [type, setType] = useState("");
  const [region, setRegion] = useState("");
  const [routine, setRoutine] = useState(false);
  const [offset, setOffset] = useState(0);
  const LIMIT = 200;
  useEffect(() => setOffset(0), [win, type, region, routine, run]);
  const types = Object.keys(ov.event_counts ?? {}).sort();
  // Hiding interval.month: ask for every other type explicitly so pages stay full and exact.
  const typesParam =
    type === MILESTONES_KEY
      ? MILESTONES.join(",")
      : type || (routine ? undefined : types.filter((x) => x !== ROUTINE).join(","));
  const q = {
    t0: win === "year" ? (yearOf(t) - 1) * 360 : undefined,
    t1: win === "all" ? undefined : t + 1,
    types: typesParam,
    region: region === "" ? undefined : region,
    routine: routine && !type ? 1 : undefined,
    limit: LIMIT,
    offset,
  };
  const st = useApi(() => v3.events(run, q), [run, JSON.stringify(q)]);
  const evs: V3Event[] = st.data?.events ?? [];
  return (
    <div>
      <div className="sect-head" style={{ flexWrap: "wrap" }}>
        <h4>Timeline</h4>
        <Ev kind="recorded" />
        {routine && <Ev kind="interval" />}
        <span className="spacer" />
        <select value={win} onChange={(e) => setWin(e.target.value as typeof win)} aria-label="Time window">
          <option value="year">this year, up to the playback day</option>
          <option value="upto">from the start to the playback day</option>
          <option value="all">whole run</option>
        </select>
        <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Event type">
          <option value="">all types{routine ? "" : " (except interval.month)"}</option>
          <option value={MILESTONES_KEY}>
            milestones ({fmtInt(MILESTONES.reduce((n, x) => n + (ov.event_counts[x] ?? 0), 0))}): settlements, discoveries, texts,
            institutions, shocks, epidemics, contact, raids
          </option>
          {types
            .filter((x) => routine || x !== ROUTINE)
            .map((x) => (
              <option key={x} value={x}>
                {x} ({fmtInt(ov.event_counts[x])})
              </option>
            ))}
        </select>
        <select value={region} onChange={(e) => setRegion(e.target.value)} aria-label="Region">
          <option value="">all regions</option>
          <option value="-1">world (no region)</option>
          {[0, 1, 2, 3, 4, 5].map((r) => (
            <option key={r} value={r}>
              {label(r)}
            </option>
          ))}
        </select>
        <label className="muted">
          <input
            type="checkbox"
            checked={routine}
            onChange={(e) => {
              setRoutine(e.target.checked);
              if (!e.target.checked && type === ROUTINE) setType("");
            }}
          />{" "}
          show interval.month
        </label>
      </div>
      <div className="pager">
        <button disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - LIMIT))}>
          ◀ earlier
        </button>
        <span className="muted num">
          events {offset + 1}–{offset + evs.length} {win === "all" ? "of the whole run" : `up to ${yearLabel(t, seasons)} (day ${t})`}
        </span>
        <button disabled={evs.length < LIMIT} onClick={() => setOffset(offset + LIMIT)}>
          later ▶
        </button>
      </div>
      <Loading st={st} />
      {st.data && !evs.length && <div className="empty">No events match.</div>}
      <div className="tl">
        {evs.map((e) => (
          <div key={e.seq} className={`tlrow ${e.kind === "interval" ? "interval" : ""}`}>
            <span>
              <When t={e.t} seasons={seasons} />
              <span className="mono faint tlseq" title="event sequence number in the run's archive (cite it as evidence)">
                #{e.seq}
              </span>
            </span>
            <span title={EV_TITLE[e.kind ?? "recorded"]}>{EV_ICON[e.kind ?? "recorded"]}</span>
            <RegionTag r={e.region} label={label} />
            <span className="mono ty">{e.type}</span>
            <span className="txt">
              {evText(e)} <Actors actors={e.actors.filter(isPid)} onPerson={onPerson} />
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
