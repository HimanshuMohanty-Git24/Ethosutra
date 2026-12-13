import type { AgentDetail, InferenceRow } from "./api";
import { fmtInt, shortClock } from "./api";

const NEED_MAX = 1000;

function Need({ label, value, invert }: { label: string; value: number; invert?: boolean }) {
  // health/energy: high is good. hunger/thirst: high is bad. Colour is backed by a textual flag.
  const frac = Math.max(0, Math.min(1, value / NEED_MAX));
  const badness = invert ? frac : 1 - frac;
  const cls = badness >= 0.8 ? "crit" : badness >= 0.6 ? "warn" : "";
  const flag = badness >= 0.8 ? "▲ critical" : badness >= 0.6 ? "△ high" : "";
  return (
    <>
      <span className="muted">{label}</span>
      <div className={`bar ${cls}`} title={`${label} ${value} / ${NEED_MAX}`}>
        <i style={{ width: `${frac * 100}%` }} />
      </div>
      <span className="num" style={{ fontSize: 12 }}>
        {value} {flag && <span style={{ color: badness >= 0.8 ? "var(--critical)" : "var(--warning)" }}>{flag.split(" ")[0]}</span>}
      </span>
    </>
  );
}

interface Parsed {
  thought?: string;
  goal?: string;
  plan?: { type?: string }[];
  message?: string;
  statement?: string;
  [k: string]: unknown;
}

function parse(raw: string): Parsed | null {
  try {
    const v = JSON.parse(raw);
    return v && typeof v === "object" ? (v as Parsed) : null;
  } catch {
    return null;
  }
}

function Thought({ row }: { row: InferenceRow }) {
  const p = parse(row.raw_output);
  const insights = Array.isArray(p?.insights) ? (p.insights as { text?: string }[]).map((i) => i.text).join(" · ") : "";
  const text =
    (p?.thought as string) ||
    (p?.interpretation as string) ||
    (p?.outlook as string) ||
    insights ||
    row.raw_output.slice(0, 400);
  return (
    <div className="thought">
      <div className="meta">
        {shortClock(row.tick)} · {row.purpose}
        {row.attempt ? ` · retry ${row.attempt}` : ""} · {row.valid ? "valid" : `invalid${row.error ? ` (${row.error.slice(0, 60)})` : ""}`} ·{" "}
        {fmtInt(row.latency_ms)} ms
      </div>
      <div>{String(text).slice(0, 700)}</div>
      {typeof p?.stance === "string" && (
        <div style={{ marginTop: 4 }}>
          <span className="muted">{String(p.stance)} · </span>
          {String(p.belief ?? "")}
        </div>
      )}
      {p?.goal && (
        <div style={{ marginTop: 4 }}>
          <span className="muted">goal </span>
          {String(p.goal)}
        </div>
      )}
      {Array.isArray(p?.plan) && p.plan.length > 0 && (
        <div className="chips" style={{ marginTop: 4 }}>
          {p.plan.map((s, i) => (
            <span className="chip" key={i}>
              {String(s?.type ?? "?")}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function Inspector({ agent, thoughts }: { agent: AgentDetail | null; thoughts: InferenceRow[] }) {
  if (!agent || !agent.id) return <div className="empty">Select an individual on the map or in the event stream.</div>;
  const inv = Object.entries(agent.inventory).filter(([, n]) => n > 0);
  const beliefs = Object.values(agent.beliefs ?? {}).sort((a, b) => b.created_tick - a.created_tick);
  const rel = Object.entries(agent.relationships ?? {});
  return (
    <div>
      <div className="sect">
        <div style={{ fontSize: 16, fontWeight: 700 }}>
          {agent.name} <span className="muted mono">{agent.id}</span>
        </div>
        <div className="muted">
          {agent.alive ? "alive" : `died — ${agent.death_cause ?? "unknown cause"}`} · at ({agent.x}, {agent.y}) ·{" "}
          {agent.decisions_today} decisions today · knows {agent.places_known} places
        </div>
      </div>
      <div className="sect">
        <h4>Needs</h4>
        <div className="needs">
          <Need label="health" value={agent.health} />
          <Need label="energy" value={agent.energy} />
          <Need label="hunger" value={agent.hunger} invert />
          <Need label="thirst" value={agent.thirst} invert />
        </div>
      </div>
      <div className="sect">
        <h4>Now</h4>
        <div>
          <span className="muted">goal </span>
          {agent.goal || "—"}
        </div>
        <div>
          <span className="muted">action </span>
          {agent.action ? `${agent.action.kind} (${agent.action.remaining} h left)` : "idle"}
        </div>
        {agent.plan.length > 0 && (
          <div className="chips" style={{ marginTop: 4 }}>
            <span className="muted" style={{ fontSize: 12 }}>
              plan
            </span>
            {agent.plan.map((s, i) => (
              <span className="chip" key={i}>
                {String(s.type ?? "?")}
              </span>
            ))}
          </div>
        )}
        {agent.routine && (
          <div style={{ marginTop: 4 }}>
            <span className="muted">routine </span>
            <b>{agent.routine.name}</b>{" "}
            <span className="muted">({agent.routine.steps.map((s) => String(s.type ?? "?")).join(" → ")})</span>
          </div>
        )}
      </div>
      <div className="sect">
        <h4>Inventory</h4>
        {inv.length ? (
          <div className="chips">
            {inv.map(([k, n]) => (
              <span className="chip" key={k}>
                {k} <b className="num">{n}</b>
              </span>
            ))}
          </div>
        ) : (
          <span className="muted">empty</span>
        )}
      </div>
      <div className="sect">
        <h4>Latest model replies</h4>
        {thoughts.length ? thoughts.map((t) => <Thought key={t.id + t.attempt} row={t} />) : <span className="muted">none recorded</span>}
      </div>
      <div className="sect">
        <h4>Beliefs ({beliefs.length})</h4>
        {beliefs.length === 0 && <span className="muted">none</span>}
        {beliefs.slice(0, 12).map((b) => (
          <div className="belief" key={b.id}>
            <div>{b.statement}</div>
            <div className="st">
              {b.status} · {b.origin} · since {shortClock(b.created_tick)}
              {b.conviction != null ? ` · conviction ${b.conviction}` : ""}
              {b.revisions.length ? ` · revised ${b.revisions.length}×` : ""}
            </div>
          </div>
        ))}
      </div>
      <div className="sect">
        <h4>Relationships ({rel.length})</h4>
        {rel.length === 0 && <span className="muted">none yet</span>}
        <table className="t">
          <tbody>
            {rel.map(([other, r]) => (
              <tr key={other}>
                <td className="mono">{other}</td>
                <td className="r">✉ {r.messages_sent}/{r.messages_received}</td>
                <td className="r">
                  gifts {r.gifts_given}/{r.gifts_received}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="sect">
        <h4>
          Memories (last {agent.memories.length} of {agent.memory_count})
        </h4>
        {[...agent.memories].reverse().map((m) => (
          <div className="mem" key={m.id}>
            <span className="t">{shortClock(m.tick)}</span>
            {m.text}
          </div>
        ))}
      </div>
    </div>
  );
}
