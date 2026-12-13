import type { Activity as Act, Overview, Window } from "./api";
import { ago, fmtInt, fmtNum, until } from "./api";

function Meter({ label, w, ceiling }: { label: string; w: Window | null | undefined; ceiling?: number }) {
  if (!w) {
    return (
      <div className="meter">
        <div className="lbl">
          <span>{label}</span>
          <span className="muted">not reported</span>
        </div>
      </div>
    );
  }
  const pct = Math.max(0, Math.min(100, w.usedPercent));
  const near = ceiling != null && pct >= ceiling - 5;
  return (
    <div className="meter">
      <div className="lbl">
        <span>
          {label} <span className="muted">· resets {until(w.resetsAt)}</span>
        </span>
        <span className="num">
          {near && <span style={{ color: "var(--warning)" }}>△ </span>}
          {pct}% used{ceiling != null ? <span className="muted"> / pause at {ceiling}%</span> : null}
        </span>
      </div>
      <div className="track" title={`${pct}% of the ${Math.round(w.windowDurationMins / 60)} h window used`}>
        <div className="fill" style={{ width: `${pct}%`, background: near ? "var(--warning)" : "#8a8a8a" }} />
        {ceiling != null && <div className="ceil" style={{ left: `${ceiling}%` }} title={`guard ceiling ${ceiling}%`} />}
      </div>
    </div>
  );
}

function Row({ a, now }: { a: Act; now: number }) {
  const running = a.finished_unix == null;
  const queued = running && a.sent_unix === null;
  const since = queued || a.sent_unix == null ? a.started_unix : a.sent_unix;
  const state = queued ? "queued (pacing)" : running ? (a.sent_unix ? "sending" : "in flight") : a.ok ? "ok" : (a.error_kind ?? "error");
  return (
    <tr>
      <td className="mono">{a.society ?? "—"}</td>
      <td className="mono">{a.agent ?? "—"}</td>
      <td>{a.purpose ?? "—"}</td>
      <td className="r">{a.tick ?? "—"}</td>
      <td>
        {queued ? "… " : running ? "◌ " : a.ok ? "✓ " : "✕ "}
        {state}
      </td>
      <td className="r">{running ? `${fmtNum(now - since, 0)} s` : `${fmtInt(a.latency_ms)} ms`}</td>
      <td className="r muted">{ago(a.finished_unix ?? a.started_unix, now)}</td>
    </tr>
  );
}

export function Activity({ ov, ceilings }: { ov: Overview; ceilings: { primary?: number; secondary?: number } }) {
  const now = Date.now() / 1000;
  const p = ov.provider;
  const lim = p.limits;
  const u = p.usage ?? p.usage_total ?? {};
  const t = p.throttle ?? {};
  const rows = [...p.inflight, ...[...p.recent].reverse()];
  return (
    <div className="intel">
      <div>
        <div className="sect">
          <h4>Allowance ({ov.model?.provider ?? "provider"}{lim?.plan_type ? ` · ${lim.plan_type}` : ""})</h4>
          {lim ? (
            <>
              <Meter label="5-hour window" w={lim.primary} ceiling={ceilings.primary} />
              <Meter label="Weekly window" w={lim.secondary} ceiling={ceilings.secondary} />
              <div className="muted" style={{ fontSize: 12 }}>
                credits {lim.credits?.hasCredits ? "present (universe pauses)" : "none"} · read {ago(lim.read_unix, now)}
                {lim.rate_limit_reached ? ` · limit reached: ${lim.rate_limit_reached}` : ""}
              </div>
            </>
          ) : (
            <div className="muted">This provider does not report an allowance; the universe pauses when it reports a limit.</div>
          )}
        </div>
        <div className="sect">
          <h4>Pacing</h4>
          <div>
            request interval <b className="num">{fmtNum(t.request_interval_s as number | undefined, 1)} s</b>
          </div>
          <div className="muted">
            {t.throttled_until_unix && (t.throttled_until_unix as number) > now
              ? `cooling down after a throttle, ${until(t.throttled_until_unix as number, now)}`
              : "no cool-down in effect"}
          </div>
        </div>
        <div className="sect">
          <h4>This session</h4>
          <table className="t">
            <tbody>
              <tr><td>requests</td><td className="r">{fmtInt(u.requests)}</td></tr>
              <tr><td>ok / failed</td><td className="r">{fmtInt(u.ok)} / {fmtInt(u.failed)}</td></tr>
              <tr><td>throttled</td><td className="r">{fmtInt(u.throttled)} ({fmtInt(u.throttle_wait_s)} s waited)</td></tr>
              <tr><td>tokens in / out</td><td className="r">{fmtInt(u.tokens_in)} / {fmtInt(u.tokens_out)}</td></tr>
              <tr><td>mean latency</td><td className="r">{u.latency_ms_mean != null ? `${fmtInt(u.latency_ms_mean)} ms` : "—"}</td></tr>
              <tr>
                <td>isolation violations</td>
                <td className="r">{(u.isolation_violations ?? 0) > 0 ? <span style={{ color: "var(--critical)" }}>▲ {u.isolation_violations}</span> : "0"}</td>
              </tr>
            </tbody>
          </table>
          {u.errors_by_kind && Object.keys(u.errors_by_kind).length > 0 && (
            <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
              errors: {Object.entries(u.errors_by_kind).map(([k, n]) => `${k} ${n}`).join(", ")}
            </div>
          )}
        </div>
      </div>
      <div style={{ minHeight: 0, overflow: "auto" }}>
        <table className="t">
          <thead>
            <tr>
              <th>society</th>
              <th>individual</th>
              <th>purpose</th>
              <th className="r">tick</th>
              <th>state</th>
              <th className="r">latency</th>
              <th className="r">when</th>
            </tr>
          </thead>
          <tbody>
            {rows.length ? rows.map((a) => <Row key={a.request_id + (a.finished_unix ?? "")} a={a} now={now} />) : (
              <tr><td colSpan={7} className="muted">No requests recorded in this session.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
