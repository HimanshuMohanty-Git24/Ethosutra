import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AgentDetail, DailyStats, EventRow, InferenceRow, Overview, RunSummary, SocietyView, StreamMessage, World } from "./api";
import { api, clock, fmtInt, fmtNum, societyColor, until } from "./api";
import { Activity } from "./Activity";
import { EventStream } from "./Events";
import { Inspector } from "./Inspector";
import { MapCanvas, TerrainLegend } from "./MapCanvas";
import { Observatory } from "./Observatory";
import type { V3RunSummary } from "./v3api";
import { runYearLabel, v3 } from "./v3api";

type Tab = "events" | "intel" | "observatory";
type Tone = "good" | "warning" | "serious" | "critical" | "neutral";

const hashRun = () => {
  const m = /^#\/run\/([^/?]+)/.exec(window.location.hash);
  return m ? decodeURIComponent(m[1]) : null;
};

function statusOf(ov: Overview | null): { tone: Tone; icon: string; label: string } {
  if (!ov) return { tone: "neutral", icon: "○", label: "—" };
  const s = ov.status ?? "unknown";
  if (s === "running" && !ov.active) {
    if (ov.supervisor?.state === "waiting") return { tone: "warning", icon: "◷", label: "Waiting to resume" };
    return { tone: "serious", icon: "◆", label: "Not running (stale)" };
  }
  if (s === "running") return { tone: "good", icon: "●", label: "Running" };
  if (s === "completed") return { tone: "good", icon: "✓", label: "Completed" };
  if (s === "paused" || s === "checkpointed") return { tone: "warning", icon: "❚❚", label: "Paused" };
  if (s === "quota_exhausted" || s === "budget_exhausted") return { tone: "warning", icon: "◷", label: s === "quota_exhausted" ? "Allowance exhausted" : "Budget exhausted" };
  if (s === "interrupted") return { tone: "serious", icon: "◆", label: "Interrupted" };
  if (s === "failed" || s === "invalidated") return { tone: "critical", icon: "▲", label: s === "failed" ? "Failed" : "Invalidated" };
  return { tone: "neutral", icon: "○", label: s };
}

function SocietyCard({ sid, view, label, selected, onClick }: {
  sid: string;
  view: SocietyView | undefined;
  label: string;
  selected: boolean;
  onClick: () => void;
}) {
  const ag = view?.agents ?? [];
  const alive = ag.filter((a) => a.alive);
  const mean = (k: "health" | "hunger" | "thirst" | "energy") =>
    alive.length ? alive.reduce((s, a) => s + a[k], 0) / alive.length : 0;
  const bars: [string, number, boolean][] = [
    ["health", mean("health"), false],
    ["hunger", mean("hunger"), true],
    ["thirst", mean("thirst"), true],
  ];
  const routines = alive.filter((a) => a.routine).length;
  return (
    <button className={`soc ${selected ? "sel" : ""}`} onClick={onClick} aria-pressed={selected}>
      <div className="row">
        <span className="sw" style={{ background: societyColor(sid) }} />
        <span className="name">{label}</span>
      </div>
      <div className="meta">
        <span>
          alive <b className="num">{alive.length}</b>/{ag.length}
        </span>
        <span>{view?.structures.length ?? 0} structures</span>
        <span>{view?.groups.length ?? 0} groups</span>
        <span>{routines} on routine</span>
      </div>
      {alive.length > 0 && (
        <div className="mini-bars">
          {bars.map(([k, v, bad]) => {
            const frac = v / 1000;
            const badness = bad ? frac : 1 - frac;
            return (
              <FragmentRow key={k} k={k} v={v} frac={frac} cls={badness >= 0.8 ? "crit" : badness >= 0.6 ? "warn" : ""} />
            );
          })}
        </div>
      )}
    </button>
  );
}

function FragmentRow({ k, v, frac, cls }: { k: string; v: number; frac: number; cls: string }) {
  return (
    <>
      <span className="muted">{k}</span>
      <div className={`bar ${cls}`}>
        <i style={{ width: `${Math.max(0, Math.min(1, frac)) * 100}%` }} />
      </div>
      <span className="num muted">{Math.round(v)}</span>
    </>
  );
}

export function App() {
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [v3Runs, setV3Runs] = useState<V3RunSummary[]>([]);
  const [replayOnly, setReplayOnly] = useState(false);
  const [dir, setDir] = useState<string | null>(hashRun());
  const [ov, setOv] = useState<Overview | null>(null);
  const [world, setWorld] = useState<World | null>(null);
  const [views, setViews] = useState<Record<string, SocietyView>>({});
  const [sid, setSid] = useState<string | null>(null);
  const [aid, setAid] = useState<string | null>(null);
  const [agent, setAgent] = useState<AgentDetail | null>(null);
  const [thoughts, setThoughts] = useState<InferenceRow[]>([]);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [replayEvents, setReplayEvents] = useState<EventRow[]>([]);
  const [stats, setStats] = useState<DailyStats[]>([]);
  const [tick, setTick] = useState<number | null>(null); // null: follow the live run
  const [playing, setPlaying] = useState(false);
  const [tab, setTab] = useState<Tab>("events");
  const [blind, setBlind] = useState(() => localStorage.getItem("ethosutra.blind") === "1");
  const [showFood, setShowFood] = useState(false);
  const [agentOnly, setAgentOnly] = useState(false);
  const [pulse, setPulse] = useState(0);
  const [connected, setConnected] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const esRef = useRef<EventSource | null>(null);

  const maxTick = ov?.max_tick ?? 0;
  const tpd = ov?.ticks_per_day ?? 24;
  const societies = useMemo(() => (ov?.societies ?? []).map((s) => s.society_id), [ov?.societies]);
  const treatment = useMemo(
    () => Object.fromEntries((ov?.societies ?? []).map((s) => [s.society_id, s.treatment ?? ""])),
    [ov?.societies],
  );
  const label = useCallback(
    (s: string) => (blind || !treatment[s] ? s : `${s.replace("society-", "S")} ${treatment[s]}`),
    [blind, treatment],
  );

  // ---- runs -------------------------------------------------------------------------------------------
  useEffect(() => {
    let stop = false;
    const load = () =>
      api
        .runs()
        .then((r) => {
          if (stop) return;
          setRuns(r.runs);
          setReplayOnly(r.replay_only);
          setDir((d) => d ?? (r.runs.find((x) => x.active) ?? r.runs[0])?.dir ?? null);
        })
        .catch(() => undefined);
    const loadV3 = () =>
      v3
        .runs()
        .then((r) => !stop && setV3Runs(r.runs))
        .catch(() => undefined);
    load();
    loadV3();
    const t = setInterval(() => {
      load();
      loadV3();
    }, 15000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, []);

  useEffect(() => {
    if (dir) window.history.replaceState(null, "", `#/run/${encodeURIComponent(dir)}`);
  }, [dir]);

  // ---- run selected: snapshot, world, history, live stream ---------------------------------------------
  useEffect(() => {
    if (!dir) return;
    setOv(null);
    setWorld(null);
    setViews({});
    setAgent(null);
    setAid(null);
    setEvents([]);
    setStats([]);
    setTick(null);
    setPlaying(false);
    let alive = true;
    api.overview(dir).then((o) => {
      if (!alive) return;
      setOv(o);
      setSid((s) => (s && o.societies.some((x) => x.society_id === s) ? s : o.societies[0]?.society_id ?? null));
      if (o.replay_only) setTick(0);
    });
    api.world(dir).then((w) => alive && setWorld(w)).catch(() => undefined);
    api.stats(dir).then((s) => alive && setStats(s)).catch(() => undefined);
    api.events(dir, { limit: 400 }).then((e) => alive && setEvents(e)).catch(() => undefined);

    const es = api.stream(dir);
    esRef.current = es;
    es.onopen = () => setConnected(true);
    es.onerror = () => setConnected(false);
    es.onmessage = (msg) => {
      const m = JSON.parse(msg.data) as StreamMessage;
      setConnected(true);
      setOv((prev) => ({ ...m.overview, max_tick: m.max_tick, replay_only: prev?.replay_only ?? false }));
      if (m.events.length) {
        setEvents((prev) => {
          const last = prev.length ? prev[prev.length - 1].seq : 0;
          const fresh = m.events.filter((e) => e.seq > last);
          return fresh.length ? [...prev, ...fresh].slice(-2000) : prev;
        });
      }
      setPulse((p) => p + 1);
    };
    return () => {
      alive = false;
      es.close();
      esRef.current = null;
    };
  }, [dir]);

  // Live views refresh every second stream message (~4 s); replay views follow the slider.
  const viewKey = tick == null ? `live-${Math.floor(pulse / 2)}` : `t-${tick}`;

  useEffect(() => {
    if (!dir || !societies.length) return;
    let alive = true;
    Promise.all(
      societies.map((s) => api.society(dir, s, tick, showFood && s === sid).catch(() => null)),
    ).then((vs) => {
      if (!alive) return;
      const next: Record<string, SocietyView> = {};
      vs.forEach((v, i) => {
        if (v) next[societies[i]] = v;
      });
      setViews(next);
    });
    return () => {
      alive = false;
    };
  }, [dir, viewKey, societies.join(","), showFood, sid]);

  useEffect(() => {
    if (!dir || !sid || !aid) {
      setAgent(null);
      setThoughts([]);
      return;
    }
    let alive = true;
    api.agent(dir, sid, aid, tick).then((a) => alive && setAgent(a)).catch(() => undefined);
    api
      .inference(dir, { society: sid, agent: aid, upto: tick, limit: 6 })
      .then((r) => alive && setThoughts(r))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [dir, sid, aid, viewKey, tick]);

  useEffect(() => {
    if (!dir || tick != null || pulse === 0 || pulse % 30 !== 0) return;
    api.stats(dir).then(setStats).catch(() => undefined);
  }, [dir, pulse, tick]);

  // Replay: the event stream shows what had happened up to the chosen tick.
  useEffect(() => {
    if (!dir || tick == null) return;
    const t = setTimeout(() => {
      api.events(dir, { upto: tick, limit: 400 }).then(setReplayEvents).catch(() => undefined);
    }, 200);
    return () => clearTimeout(t);
  }, [dir, tick]);

  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => {
      setTick((cur) => {
        const n = (cur ?? 0) + 1;
        if (n >= maxTick) {
          setPlaying(false);
          return maxTick;
        }
        return n;
      });
    }, 700);
    return () => clearInterval(t);
  }, [playing, maxTick]);

  // ---- controls ---------------------------------------------------------------------------------------
  const control = async (cmd: "pause" | "stop" | "resume") => {
    if (!dir) return;
    const ask = {
      pause: "Pause this universe at the next tick boundary? It can be resumed later.",
      stop: "Stop this universe? It ends at the next tick boundary and is marked interrupted (resumable).",
      resume: "Resume this universe? The supervisor restarts it and checks the provider allowance first.",
    }[cmd];
    if (!window.confirm(ask)) return;
    const r = await api.control(dir, cmd).catch((e: unknown) => ({ ok: false, error: String(e) }));
    setNotice(r.ok ? `${cmd} requested` : `${cmd} refused: ${r.error ?? "unknown error"}`);
    setTimeout(() => setNotice(null), 8000);
  };

  const st = statusOf(ov);
  const view = sid ? views[sid] : undefined;
  // The state shown for hour T is the state at the end of that hour (its clock reads T + 1).
  const pos = tick ?? maxTick;
  const elapsedHours = maxTick + 1;
  const inflight = ov?.provider.inflight ?? [];
  const educating = maxTick === 0 && [...inflight, ...(ov?.provider.recent ?? [])].some((a) => a.purpose === "education" || a.purpose === "synthesis");
  const controlsOff = replayOnly || ov?.replay_only || !ov;
  const canResume = !!ov && !ov.active && !["completed", "failed", "invalidated"].includes(ov.status ?? "");
  const sup = ov?.supervisor;

  return (
    <div className="app">
      <header className="header">
        <div className="brand">
          Ethosutra Live<small>{replayOnly ? "replay" : "observatory"}</small>
        </div>
        <select
          value={dir ?? ""}
          onChange={(e) => {
            const v = e.target.value;
            if (v.startsWith("v3:")) window.location.hash = `#/v3/${encodeURIComponent(v.slice(3))}`;
            else setDir(v);
          }}
          aria-label="Run"
        >
          {!dir && (
            <option value="" disabled>
              {runs.length ? "choose a run…" : "no V2 runs"}
            </option>
          )}
          <optgroup label="V2 universes">
            {runs.map((r) => (
              <option key={r.dir} value={r.dir}>
                {r.run_id} · {r.status}
                {r.active ? " · active" : ""}
              </option>
            ))}
          </optgroup>
          {v3Runs.length > 0 && (
            <optgroup label="V3 runs (DRISHTI)">
              {v3Runs.map((r) => (
                <option key={r.run_id} value={`v3:${r.run_id}`}>
                  {r.run_id} · {r.state ?? "?"} · {runYearLabel(r.year, r.horizon_years)}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        <span className={`status ${st.tone}`} title={ov?.status_reason ?? ""}>
          <span className="dot" />
          {st.icon} {st.label}
        </span>
        <div className="kv">
          <span className="k">Universe</span>
          <span className="v">
            {ov?.universe ?? "—"} · {ov?.model?.provider ?? "—"} {ov?.model?.model_id ?? ""}
          </span>
        </div>
        <div className="kv">
          <span className="k">Simulated</span>
          <span className="v num">
            {educating ? "education" : `${fmtNum(elapsedHours / tpd, 2)} of ${ov?.horizon_days ?? "—"} days`}
          </span>
        </div>
        <div className="kv">
          <span className="k">Requests</span>
          <span className="v num">
            {fmtInt(ov?.provider.usage?.requests ?? ov?.provider.usage_total?.requests)} ·{" "}
            {inflight.filter((a) => a.sent_unix !== null).length} in flight
            {inflight.some((a) => a.sent_unix === null) ? ` · ${inflight.filter((a) => a.sent_unix === null).length} queued` : ""}
          </span>
        </div>
        {sup?.state === "waiting" && (
          <div className="kv">
            <span className="k">Supervisor</span>
            <span className="v">resumes {until(sup.until_unix)}</span>
          </div>
        )}
        <span className="grow" />
        <span className="muted" title="Live stream connection">
          {connected ? "● stream" : "○ reconnecting"}
        </span>
        <button className={blind ? "on" : ""} onClick={() => { localStorage.setItem("ethosutra.blind", blind ? "0" : "1"); setBlind(!blind); }} title="Hide treatment names (neutral society ids only)">
          {blind ? "Blinded" : "Blind"}
        </button>
        <button disabled={controlsOff || !ov?.active} onClick={() => control("pause")}>
          ❚❚ Pause
        </button>
        <button disabled={controlsOff || !canResume} className="primary" onClick={() => control("resume")}>
          ▶ Resume
        </button>
        <button disabled={controlsOff || !ov?.active} className="danger" onClick={() => control("stop")}>
          ■ Stop
        </button>
      </header>

      <div className="timeline">
        <button onClick={() => { if (tick == null) setTick(0); setPlaying(!playing); }} disabled={maxTick === 0} aria-label={playing ? "Pause replay" : "Play replay"}>
          {playing ? "❚❚" : "▶"}
        </button>
        <span className="clock">end of {clock(pos, tpd)}</span>
        <input
          type="range"
          min={0}
          max={Math.max(0, maxTick)}
          value={tick ?? maxTick}
          onChange={(e) => setTick(Number(e.target.value))}
          aria-label="Replay position (tick)"
        />
        <span className="muted num">
          hour {pos + 1} of {elapsedHours}
        </span>
        <button className={tick == null ? "on" : ""} disabled={!!ov?.replay_only} onClick={() => { setTick(null); setPlaying(false); }}>
          ● Live
        </button>
        {notice && <span className="chip">{notice}</span>}
      </div>

      <div className="main">
        <section className="panel">
          <div className="head">Societies</div>
          <div className="body">
            {ov?.engineering_test_data && (
              <div className="banner" style={{ marginBottom: 8 }}>△ Engineering test data, not a research result.</div>
            )}
            {ov?.status_reason && ov.status !== "running" && (
              <div className="banner" style={{ marginBottom: 8 }}>{ov.status_reason}</div>
            )}
            <div className="soc-list">
              {societies.map((s) => (
                <SocietyCard key={s} sid={s} view={views[s]} label={label(s)} selected={s === sid} onClick={() => { setSid(s); setAid(null); }} />
              ))}
              {!societies.length && <div className="empty">No run selected.</div>}
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="head">
            <span>{sid ? label(sid) : "Map"}</span>
            <span className="muted" style={{ fontWeight: 400 }}>
              {view ? `${view.agents.filter((a) => a.alive).length} alive · ${view.offers_open} open offers` : ""}
            </span>
            <span className="spacer" />
            <label className="muted" style={{ fontWeight: 400 }}>
              <input type="checkbox" checked={showFood} onChange={(e) => setShowFood(e.target.checked)} /> food on the ground
            </label>
          </div>
          <div className="body flush" style={{ display: "flex", flexDirection: "column" }}>
            <MapCanvas world={world} view={view ?? null} selected={aid} onSelect={setAid} showFood={showFood} />
            <div style={{ padding: "6px 12px", borderTop: "1px solid var(--border)" }}>
              <TerrainLegend />
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="head">
            Individual
            <span className="spacer" />
            {view && (
              <select value={aid ?? ""} onChange={(e) => setAid(e.target.value || null)} aria-label="Individual">
                <option value="">choose…</option>
                {view.agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.id}){a.alive ? "" : " †"}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="body">
            <Inspector agent={agent} thoughts={thoughts} />
          </div>
        </section>
      </div>

      <section className="panel">
        <div className="head">
          <div className="tabs" role="tablist">
            <button className={tab === "events" ? "on" : ""} onClick={() => setTab("events")} role="tab">
              Event stream
            </button>
            <button className={tab === "intel" ? "on" : ""} onClick={() => setTab("intel")} role="tab">
              Intelligence activity
            </button>
            <button className={tab === "observatory" ? "on" : ""} onClick={() => setTab("observatory")} role="tab">
              Comparative observatory
            </button>
          </div>
          <span className="spacer" />
          {tab === "events" && (
            <label className="muted" style={{ fontWeight: 400 }}>
              <input type="checkbox" checked={agentOnly} onChange={(e) => setAgentOnly(e.target.checked)} disabled={!aid} /> only the
              selected individual
            </label>
          )}
        </div>
        <div className={`body ${tab === "events" ? "flush" : ""}`}>
          {tab === "events" && (
            <EventStream
              events={tick == null ? events : replayEvents}
              filterSociety={sid}
              onlyAgent={agentOnly ? aid : null}
              onAgent={(s, a) => {
                setSid(s);
                setAid(a);
              }}
              label={label}
            />
          )}
          {tab === "intel" && ov && (
            <Activity
              ov={ov}
              ceilings={{ primary: ov.guard?.max_primary_used_percent, secondary: ov.guard?.max_secondary_used_percent }}
            />
          )}
          {tab === "observatory" && <Observatory stats={tick == null ? stats : stats.filter((r) => r.day * tpd <= tick + 1)} label={label} />}
        </div>
      </section>
    </div>
  );
}
