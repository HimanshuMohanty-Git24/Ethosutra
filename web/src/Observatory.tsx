import { useMemo, useState } from "react";
import type { DailyStats } from "./api";
import { fmtNum, societyColor } from "./api";

// Deterministic daily statistics recorded by the engine (daily_stats); nothing here is inferred.
const METRICS: { key: string; title: string; sub: string; digits?: number }[] = [
  { key: "alive", title: "Living individuals", sub: "count at end of day" },
  { key: "mean_health", title: "Mean health", sub: "0–1000, higher is better" },
  { key: "mean_hunger", title: "Mean hunger", sub: "0–1000, higher is worse" },
  { key: "mean_thirst", title: "Mean thirst", sub: "0–1000, higher is worse" },
  { key: "food_held", title: "Food held", sub: "units carried by individuals" },
  { key: "stored_food", title: "Food in stores", sub: "units in structures" },
  { key: "wood_held", title: "Wood held", sub: "units carried by individuals" },
  { key: "wealth_gini", title: "Wealth inequality", sub: "Gini of holdings, 0 = equal", digits: 2 },
  { key: "beliefs_held", title: "Beliefs held", sub: "active beliefs, all individuals" },
  { key: "active_groups", title: "Active groups", sub: "groups not dissolved" },
  { key: "group_members", title: "Group memberships", sub: "individual-group pairs" },
  { key: "explored_tiles_mean", title: "Exploration", sub: "mean tiles seen per individual" },
];

const W = 320;
const H = 150;
const M = { l: 40, r: 12, t: 8, b: 22 };

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

interface Series {
  sid: string;
  points: { day: number; v: number }[];
}

function LineChart({ title, sub, series, days, digits, label }: {
  title: string;
  sub: string;
  series: Series[];
  days: number[];
  digits?: number;
  label: (sid: string) => string;
}) {
  const [hoverDay, setHoverDay] = useState<number | null>(null);
  const all = series.flatMap((s) => s.points.map((p) => p.v));
  const ymax = niceMax(Math.max(0, ...all));
  const d0 = days[0] ?? 1;
  const d1 = days[days.length - 1] ?? 1;
  const x = (d: number) => M.l + (d1 === d0 ? (W - M.l - M.r) / 2 : ((d - d0) / (d1 - d0)) * (W - M.l - M.r));
  const y = (v: number) => H - M.b - (v / ymax) * (H - M.t - M.b);
  const ticks = [0, ymax / 2, ymax];
  const hovered = hoverDay == null ? [] : series
    .map((s) => ({ sid: s.sid, v: s.points.find((p) => p.day === hoverDay)?.v }))
    .filter((r): r is { sid: string; v: number } => r.v !== undefined)
    .sort((a, b) => b.v - a.v);

  return (
    <div className="chart">
      <h5>{title}</h5>
      <div className="sub">{sub}</div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        onMouseLeave={() => setHoverDay(null)}
        onMouseMove={(e) => {
          const svg = e.currentTarget;
          const r = svg.getBoundingClientRect();
          const mx = ((e.clientX - r.left) / r.width) * W;
          let best = d0;
          for (const d of days) if (Math.abs(x(d) - mx) < Math.abs(x(best) - mx)) best = d;
          setHoverDay(best);
        }}
        role="img"
        aria-label={`${title} by simulated day for ${series.length} societies`}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={M.l} x2={W - M.r} y1={y(t)} y2={y(t)} stroke="#2a2a2a" strokeWidth={1} />
            <text x={M.l - 6} y={y(t) + 3} textAnchor="end">
              {fmtNum(t, digits ?? (ymax < 10 ? 1 : 0))}
            </text>
          </g>
        ))}
        {days.map((d) => (
          <text key={d} x={x(d)} y={H - 6} textAnchor="middle">
            {`D${d}`}
          </text>
        ))}
        {hoverDay != null && <line x1={x(hoverDay)} x2={x(hoverDay)} y1={M.t} y2={H - M.b} stroke="#6f6f6f" strokeWidth={1} />}
        {series.map((s) => {
          const c = societyColor(s.sid);
          const path = s.points.map((p, i) => `${i ? "L" : "M"}${x(p.day).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
          return (
            <g key={s.sid}>
              {s.points.length > 1 && <path d={path} fill="none" stroke={c} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />}
              {s.points.map((p) => (
                <circle key={p.day} cx={x(p.day)} cy={y(p.v)} r={p.day === hoverDay ? 4.5 : 3} fill={c} stroke="#191919" strokeWidth={2} />
              ))}
            </g>
          );
        })}
        <rect x={M.l} y={M.t} width={W - M.l - M.r} height={H - M.t - M.b} fill="transparent" />
      </svg>
      {hoverDay != null && hovered.length > 0 && (
        <div className="tooltip" style={{ right: 8, top: 34 }}>
          <div style={{ fontWeight: 600, marginBottom: 2 }}>Day {hoverDay}</div>
          {hovered.map((h) => (
            <div key={h.sid} style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <span style={{ width: 8, height: 8, borderRadius: 2, background: societyColor(h.sid) }} />
              <span style={{ flex: 1 }}>{label(h.sid)}</span>
              <b className="num">{fmtNum(h.v, digits ?? 1)}</b>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function Observatory({ stats, label }: { stats: DailyStats[]; label: (sid: string) => string }) {
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [table, setTable] = useState(false);
  const societies = useMemo(() => [...new Set(stats.map((r) => r.society))].sort(), [stats]);
  const days = useMemo(() => [...new Set(stats.map((r) => r.day))].sort((a, b) => a - b), [stats]);

  if (!stats.length) {
    return <div className="empty">No completed simulated day yet. Daily statistics appear here at the end of each day.</div>;
  }

  const seriesFor = (key: string): Series[] =>
    societies
      .filter((s) => !hidden.has(s))
      .map((sid) => ({
        sid,
        points: stats
          .filter((r) => r.society === sid && typeof r[key] === "number")
          .map((r) => ({ day: r.day, v: r[key] as number })),
      }));
  const lastDay = days[days.length - 1];

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 10 }}>
        <div className="legend">
          {societies.map((s) => (
            <button
              key={s}
              className={`item ${hidden.has(s) ? "off" : ""}`}
              onClick={() => {
                const n = new Set(hidden);
                if (n.has(s)) n.delete(s);
                else n.add(s);
                setHidden(n);
              }}
              title="Show or hide this society"
            >
              <span className="sw" style={{ background: societyColor(s) }} />
              {label(s)}
            </button>
          ))}
        </div>
        <span className="spacer" style={{ flex: 1 }} />
        <button className={table ? "on" : ""} onClick={() => setTable(!table)}>
          {table ? "Charts" : "Table"}
        </button>
      </div>
      {table ? (
        <table className="t">
          <thead>
            <tr>
              <th>Metric (day {lastDay})</th>
              {societies.map((s) => (
                <th className="r" key={s}>
                  {label(s)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {METRICS.map((m) => (
              <tr key={m.key}>
                <td>{m.title}</td>
                {societies.map((s) => {
                  const r = stats.find((x) => x.society === s && x.day === lastDay);
                  const v = r?.[m.key];
                  return (
                    <td className="r" key={s}>
                      {typeof v === "number" ? fmtNum(v, m.digits ?? 1) : "—"}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="charts">
          {METRICS.map((m) => (
            <LineChart key={m.key} title={m.title} sub={m.sub} series={seriesFor(m.key)} days={days} digits={m.digits} label={label} />
          ))}
        </div>
      )}
    </div>
  );
}
