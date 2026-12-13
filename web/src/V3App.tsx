import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fmtInt } from "./api";
import type { TilePick } from "./V3Atlas";
import { TERRAIN_V3, V3AtlasCanvas, geometry } from "./V3Atlas";
import {
  CognitionPanel, ConversationsPanel, DemographyPanel, DiplomacyPanel, Ev, FamilyPanel, InstitutionsPanel, PersonPanel, BeliefsPanel, TechPanel,
  TimelinePanel, TradePanel,
} from "./V3Panels";
import type { PanelProps } from "./V3Panels";
import type { V3Atlas, V3Event, V3Frame, V3Overview, V3RunSummary, V3Status, V3Stream } from "./v3api";
import {
  ACTIVITY_FAMILIES,
  activityFamily,
  dayLabel,
  evText,
  regionColor,
  runYearLabel,
  statusDayLabel,
  v3,
  yearLabel,
  yearOf,
} from "./v3api";

const TABS = [
  ["demography", "Demography"],
  ["person", "Individual"],
  ["family", "Family tree"],
  ["beliefs", "Belief lineage"],
  ["techs", "Technology"],
  ["trade", "Trade"],
  ["institutions", "Institutions"],
  ["diplomacy", "Diplomacy"],
  ["cognition", "Cognition & budgets"],
  ["conversations", "Conversations"],
  ["timeline", "Timeline"],
] as const;
type Tab = (typeof TABS)[number][0];

const SPEEDS = [1, 4, 12]; // months (= recorded frames) per second

function tone(state: string | undefined): { tone: string; icon: string } {
  if (state === "running") return { tone: "good", icon: "●" };
  if (state === "completed") return { tone: "good", icon: "✓" };
  if (state === "paused" || state === "checkpointed") return { tone: "warning", icon: "❚❚" };
  if (state === "stopped" || state === "interrupted") return { tone: "serious", icon: "◆" };
  if (state === "failed" || state === "extinct") return { tone: "critical", icon: "▲" };
  return { tone: "neutral", icon: "○" };
}

/** Throttle a value: at most one update per `ms` (the last value always lands). */
function useThrottled<T>(v: T, ms: number): T {
  const [s, setS] = useState(v);
  const latest = useRef(v);
  const timer = useRef<number | null>(null);
  latest.current = v;
  useEffect(() => {
    if (timer.current != null) return;
    timer.current = window.setTimeout(() => {
      timer.current = null;
      setS(latest.current);
    }, ms);
  }, [v, ms]);
  useEffect(
    () => () => {
      if (timer.current != null) clearTimeout(timer.current);
      timer.current = null;
    },
    [],
  );
  return s;
}

export function V3App({ hash }: { hash: string }) {
  const m = /^#\/v3\/([^/?]+)/.exec(hash);
  const runId = m ? decodeURIComponent(m[1]) : null;
  const [runs, setRuns] = useState<V3RunSummary[]>([]);
  const [replayOnly, setReplayOnly] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let stop = false;
    const load = () =>
      v3
        .runs()
        .then((r) => {
          if (stop) return;
          setRuns(r.runs);
          setReplayOnly(r.replay_only);
          setLoaded(true);
        })
        .catch(() => setLoaded(true));
    load();
    const h = setInterval(load, 15000);
    return () => {
      stop = true;
      clearInterval(h);
    };
  }, []);
  useEffect(() => {
    if (!runId && runs.length) window.location.replace(`#/v3/${encodeURIComponent(runs[0].run_id)}`);
  }, [runId, runs]);
  if (!runId)
    return (
      <div className="v3app">
        <header className="header">
          <div className="brand">
            DRISHTI<small>Ethosutra V3 observatory</small>
          </div>
          <a className="pid" href="#/">
            V2 runs
          </a>
        </header>
        <div className="empty">{loaded ? "No V3 runs under the runs root (expected <runs root>/v3/<run>/archive.sqlite)." : "Loading runs…"}</div>
      </div>
    );
  return <V3Run key={runId} runId={runId} runs={runs} replayOnly={replayOnly} />;
}

function V3Run({ runId, runs, replayOnly }: { runId: string; runs: V3RunSummary[]; replayOnly: boolean }) {
  const [ov, setOv] = useState<V3Overview | null>(null);
  const [atlas, setAtlas] = useState<V3Atlas | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [live, setLive] = useState<V3Status | null>(null);
  const [fresh, setFresh] = useState<V3Event[]>([]);
  const [freshN, setFreshN] = useState(0);
  const [connected, setConnected] = useState(false);
  const [blind, setBlind] = useState(() => localStorage.getItem("ethosutra.blind") === "1");
  const [tab, setTab] = useState<Tab>("demography");
  const [pid, setPid] = useState<string | null>(null);
  const [pick, setPick] = useState<TilePick | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [yearInput, setYearInput] = useState("");

  // ---- playback: A is the recorded frame shown, B the next one; fracRef is the animation position between them --
  const [A, setAState] = useState<V3Frame | null>(null);
  const [B, setBState] = useState<V3Frame | null>(null);
  const aRef = useRef<V3Frame | null>(null);
  const bRef = useRef<V3Frame | null>(null);
  const fracRef = useRef(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(4);
  const [animate, setAnimate] = useState(true);
  const [follow, setFollow] = useState(false);
  const cache = useRef(new Map<number, V3Frame>());
  const pending = useRef(new Map<number, Promise<V3Frame>>());
  const token = useRef(0);
  const setA = (f: V3Frame | null) => {
    aRef.current = f;
    setAState(f);
  };
  const setB = (f: V3Frame | null) => {
    bRef.current = f;
    setBState(f);
  };

  const loadFrame = useCallback(
    (t: number): Promise<V3Frame> => {
      const hit = cache.current.get(t);
      if (hit) return Promise.resolve(hit);
      const p0 = pending.current.get(t);
      if (p0) return p0;
      const p = v3.frame(runId, t).then(
        (f) => {
          pending.current.delete(t);
          // The latest frame of a live run is not cached: its next_t will change.
          if (f.t != null && f.next_t != null) {
            cache.current.set(f.t, f);
            if (cache.current.size > 120) cache.current.delete(cache.current.keys().next().value as number);
          }
          return f;
        },
        (e: unknown) => {
          pending.current.delete(t);
          throw e;
        },
      );
      pending.current.set(t, p);
      return p;
    },
    [runId],
  );
  const prefetch = (t: number | null | undefined, n: number) => {
    if (t == null || n <= 0) return;
    loadFrame(t)
      .then((f) => prefetch(f.next_t, n - 1))
      .catch(() => undefined);
  };
  const seek = (t: number, then?: () => void) => {
    const my = ++token.current;
    fracRef.current = 0;
    loadFrame(t)
      .then((f) => {
        if (my !== token.current) return;
        if (f.t == null) {
          setErr("This run has no recorded frames yet.");
          return;
        }
        setA(f);
        setB(null);
        then?.();
        if (f.next_t != null)
          loadFrame(f.next_t)
            .then((g) => {
              if (my === token.current) setB(g);
              prefetch(g.next_t, 2);
            })
            .catch(() => undefined);
      })
      .catch((e: unknown) => setErr(String(e)));
  };
  const advance = () => {
    const b = bRef.current;
    if (!b) return;
    const my = ++token.current;
    setA(b);
    setB(null);
    fracRef.current = 0;
    if (b.next_t != null)
      loadFrame(b.next_t)
        .then((g) => {
          if (my === token.current) setB(g);
          prefetch(g.next_t, Math.max(3, speed));
        })
        .catch(() => undefined);
  };
  const advanceRef = useRef(advance);
  advanceRef.current = advance;

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      const a = aRef.current;
      const b = bRef.current;
      if (a && a.next_t == null) {
        fracRef.current = 0;
        setPlaying(false);
        return;
      }
      if (a?.t != null && b?.t != null) {
        fracRef.current += (dt * speed * 30) / Math.max(1, b.t - a.t);
        if (fracRef.current >= 1) advanceRef.current();
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed]);

  // ---- run data -----------------------------------------------------------------------------------------------
  const refreshOverview = useCallback(
    () =>
      v3
        .overview(runId)
        .then((o) => {
          setOv(o);
          return o;
        })
        .catch((e: unknown) => {
          setErr(String(e));
          return null;
        }),
    [runId],
  );
  useEffect(() => {
    refreshOverview().then((o) => {
      if (!o?.frame_t) return;
      setFollow(o.status?.state === "running");
      seek(o.frame_t[1]);
    });
    v3.atlas(runId).then(setAtlas).catch((e: unknown) => setErr(`atlas: ${String(e)}`));
    const es = v3.stream(runId);
    es.onopen = () => setConnected(true);
    es.onerror = () => setConnected(false);
    es.onmessage = (msg) => {
      const d = JSON.parse(msg.data) as V3Stream;
      setConnected(true);
      setLive(d.status);
      if (d.events.length) {
        setFresh((prev) => [...prev, ...d.events].slice(-50));
        setFreshN((n) => n + d.events.length);
      }
    };
    return () => es.close();
  }, [runId]); // eslint-disable-line react-hooks/exhaustive-deps

  const state = live?.state ?? ov?.status?.state;
  useEffect(() => {
    if (state !== "running") return;
    const h = setInterval(() => {
      refreshOverview().then((o) => {
        if (o?.frame_t && follow && !playing && aRef.current?.t !== o.frame_t[1]) seek(o.frame_t[1]);
      });
    }, 10000);
    return () => clearInterval(h);
  }, [state, follow, playing, refreshOverview]); // eslint-disable-line react-hooks/exhaustive-deps

  const geo = useMemo(() => (atlas ? geometry(atlas) : null), [atlas]);
  const seasons = ov?.calendar?.seasons ?? ["spring", "summer", "autumn", "winter"];
  const treat = useMemo(() => ov?.treatments_by_region ?? {}, [ov?.treatments_by_region]);
  const label = useCallback((r: number) => (r < 0 ? "world" : blind || !treat[`r${r + 1}`] ? `r${r + 1}` : `r${r + 1} · ${treat[`r${r + 1}`]}`), [blind, treat]);
  const onPerson = useCallback((p: string) => {
    setPid(p);
    setTab((t) => (t === "family" ? t : "person"));
  }, []);
  const tq = useThrottled(A?.t ?? null, playing ? 1500 : 250);

  const first = ov?.frame_t?.[0] ?? 0;
  const lastT = ov?.frame_t?.[1] ?? 0;
  const regular = !!ov?.frame_t && (lastT - first) % 30 === 0 && ov.n_frames === (lastT - first) / 30 + 1;
  const interpolating = playing && animate && !!B;
  const stop = () => {
    setPlaying(false);
    fracRef.current = 0;
  };
  const play = () => {
    setFollow(false);
    if (playing) return stop();
    if (A?.next_t == null) seek(first, () => setPlaying(true));
    else setPlaying(true);
  };

  const control = async (cmd: "pause" | "stop" | "resume") => {
    const ask = {
      pause: "Pause this V3 run? It takes effect at the next month boundary (with a checkpoint).",
      stop: "Stop this V3 run? It takes effect at the next month boundary (with a checkpoint).",
      resume: "Resume this V3 run in a new background process?",
    }[cmd];
    if (!window.confirm(ask)) return;
    const r = await v3.control(runId, cmd).catch((e: unknown) => ({ http: 0, ok: false, error: String(e) }));
    setNotice(`${cmd} → HTTP ${r.http}: ${JSON.stringify(Object.fromEntries(Object.entries(r).filter(([k]) => k !== "http")))}`);
  };

  const st = tone(state);
  const status = live ?? ov?.status;
  const famCounts = useMemo(() => {
    const c = new Map<string, number>();
    for (const p of A?.persons ?? []) {
      const f = activityFamily(atlas?.activity_codes[p[2]] ?? "idle");
      c.set(f, (c.get(f) ?? 0) + 1);
    }
    return c;
  }, [A, atlas]);
  const props: PanelProps | null = ov && tq != null ? { run: runId, t: tq, ov, seasons, label, onPerson } : null;
  const finished = state === "completed" || state === "extinct";

  return (
    <div className="v3app">
      <header className="header">
        <div className="brand">
          DRISHTI<small>Ethosutra V3 observatory</small>
        </div>
        <select
          value={runId}
          onChange={(e) => {
            window.location.hash = `#/v3/${encodeURIComponent(e.target.value)}`;
          }}
          aria-label="V3 run"
        >
          {!runs.some((r) => r.run_id === runId) && <option value={runId}>{runId}</option>}
          {runs.map((r) => (
            <option key={r.run_id} value={r.run_id}>
              {r.run_id} · {r.state ?? "?"} · {runYearLabel(r.year, r.horizon_years)}
            </option>
          ))}
        </select>
        <a className="pid" href="#/" title="Back to the V2 universes">
          V2 runs
        </a>
        <span className={`status ${st.tone}`}>
          <span className="dot" />
          {st.icon} {state ?? "—"}
        </span>
        <div className="kv">
          <span className="k">Profile · cognition</span>
          <span className="v">
            {ov?.profile ?? "—"} · {ov?.cognition_mode ?? "—"}
          </span>
        </div>
        <div className="kv">
          <span className="k">Run status</span>
          <span className="v num">
            {status?.t != null ? `day ${status.t} (${statusDayLabel(status.t, status.horizon_years, seasons)})` : "—"} · horizon {status?.horizon_years ?? "—"} y
          </span>
        </div>
        <div className="kv">
          <span className="k">Population</span>
          <span className="v num">{fmtInt(status?.population)}</span>
        </div>
        <div className="kv">
          <span className="k">External calls</span>
          <span className="v num">
            {fmtInt(status?.external_used)} / {fmtInt(ov?.external_budget ?? status?.external_budget)}
          </span>
        </div>
        <div className="kv">
          <span className="k">Events</span>
          <span className="v num">{fmtInt(status?.events)}</span>
        </div>
        <span className="grow" />
        <button
          className={blind ? "on" : ""}
          onClick={() => {
            localStorage.setItem("ethosutra.blind", blind ? "0" : "1");
            setBlind(!blind);
          }}
          title="Hide treatment labels (region ids only)"
        >
          {blind ? "Blinded" : "Blind"}
        </button>
        <button disabled={replayOnly || state !== "running"} onClick={() => control("pause")} title={replayOnly ? "replay mode: controls disabled" : ""}>
          ❚❚ Pause
        </button>
        <button disabled={replayOnly || state === "running" || finished} className="primary" onClick={() => control("resume")}>
          ▶ Resume
        </button>
        <button disabled={replayOnly || state !== "running"} className="danger" onClick={() => control("stop")}>
          ■ Stop
        </button>
      </header>

      <div className="timeline v3play">
        <button onClick={() => seek(first)} disabled={!A} title="First frame" aria-label="First frame">
          ⏮
        </button>
        <button onClick={() => A?.t != null && (stop(), setFollow(false), seek(Math.max(first, A.t - 30)))} disabled={!A || A.t === first} aria-label="Previous frame">
          ◀
        </button>
        <button className="primary" onClick={play} disabled={!A} aria-label={playing ? "Pause playback" : "Play"}>
          {playing ? "❚❚" : "▶"}
        </button>
        <button onClick={() => A?.next_t != null && (stop(), setFollow(false), seek(A.next_t))} disabled={A?.next_t == null} aria-label="Next frame">
          ▶|
        </button>
        <button onClick={() => (setFollow(state === "running"), seek(lastT))} disabled={!A} title="Latest frame" aria-label="Latest frame">
          ⏭
        </button>
        <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} aria-label="Speed">
          {SPEEDS.map((s) => (
            <option key={s} value={s}>
              {s} month{s > 1 ? "s" : ""}/s
            </option>
          ))}
        </select>
        <label className="muted" title="Animate people between monthly frames. Interpolated positions are not recorded and are labelled as such.">
          <input type="checkbox" checked={animate} onChange={(e) => setAnimate(e.target.checked)} /> interpolate movement
        </label>
        <span className="clock">{A?.t != null ? dayLabel(A.t, seasons) : "—"}</span>
        <input
          type="range"
          min={first}
          max={lastT}
          step={regular ? 30 : 1}
          value={A?.t ?? first}
          onChange={(e) => {
            setFollow(false);
            seek(Number(e.target.value));
          }}
          disabled={!ov?.frame_t}
          aria-label="Playback position (day)"
        />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const n = parseInt(yearInput, 10);
            if (Number.isNaN(n)) return;
            setFollow(false);
            seek(Math.max(first, Math.min(lastT, (n - 1) * 360)));
          }}
          className="row-form"
        >
          <input value={yearInput} onChange={(e) => setYearInput(e.target.value)} placeholder="year" style={{ width: 56 }} aria-label="Jump to year" />
          <button type="submit">Go</button>
        </form>
        <span className="muted num">
          {ov?.n_frames ?? 0} frames · Y{yearOf(first)}–Y{yearOf(lastT)}
        </span>
        {state === "running" && (
          <label className="muted">
            <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> follow live
          </label>
        )}
      </div>

      <div className="v3main">
        <section className="panel">
          <div className="head">
            <span>Atlas</span>
            {interpolating ? <Ev kind="interpolated" /> : <Ev kind="frame" />}
            <span className="muted" style={{ fontWeight: 400 }}>
              {A?.t != null ? `${yearLabel(A.t, seasons)} · day ${A.t}` : ""} · {A?.persons.length ?? 0} people · {A?.settlements.length ?? 0} settlements
            </span>
          </div>
          <div className="body flush" style={{ display: "flex", flexDirection: "column" }}>
            {ov?.engineering_test_data && <div className="banner flat">△ Engineering test data, not a research result.</div>}
            {err && <div className="banner flat">{err}</div>}
            <div style={{ position: "relative", flex: 1, minHeight: 0, display: "flex" }}>
              {atlas && geo ? (
                <V3AtlasCanvas
                  atlas={atlas}
                  geo={geo}
                  a={A}
                  b={B}
                  fracRef={fracRef}
                  interpolating={interpolating}
                  selected={pid}
                  regionLabel={label}
                  onPerson={onPerson}
                  onPick={setPick}
                />
              ) : (
                <div className="empty">Loading atlas…</div>
              )}
              {interpolating && (
                <div className="interp-banner">
                  ◇ INTERPOLATED ANIMATION between recorded frames day {A?.t} → {B?.t}: positions in between are not recorded (pause for a
                  recorded frame)
                </div>
              )}
            </div>
            <div className="v3legend">
              <div className="legend">
                {[0, 1, 2, 3, 4, 5].map((r) => {
                  const reg = A?.regions[r];
                  return (
                    <span key={r} className="item" title="population and households from the recorded frame">
                      <span className="sw" style={{ background: regionColor(r) }} />
                      <b>{label(r)}</b>
                      <span className="num">
                        {reg ? `${reg.population} people · ${reg.households} hh · ${A?.settlements.filter((s) => s[0].startsWith(`r${r + 1}-`)).length ?? 0} settl.` : ""}
                      </span>
                    </span>
                  );
                })}
              </div>
              <div className="legend">
                <span className="faint">activity:</span>
                {ACTIVITY_FAMILIES.map((f) => (
                  <span key={f.name} className="item">
                    <span className="sw" style={{ background: f.color, borderRadius: "50%" }} />
                    {f.name} <span className="num faint">{famCounts.get(f.name) ?? 0}</span>
                  </span>
                ))}
                <span className="item">
                  <span className="sw" style={{ border: "1.5px solid #dc3c3d", borderRadius: "50%" }} />
                  sick
                </span>
                <span className="item">
                  <span className="sw" style={{ border: "1.5px solid #efefef", borderRadius: "50%" }} />
                  settlement (size ∝ √population)
                </span>
              </div>
              <div className="legend">
                <span className="faint">terrain:</span>
                {Object.entries(TERRAIN_V3).map(([k, c]) => (
                  <span key={k} className="item">
                    <span className="sw" style={{ background: c, border: "1px solid #555" }} />
                    {k}
                  </span>
                ))}
                <span className="item">
                  <span className="sw" style={{ background: "#3277b3" }} />
                  river
                </span>
              </div>
              <div className="muted pickline">
                {pick && atlas ? (
                  pick.settlement ? (
                    <>
                      Settlement <b>{pick.settlement[0]}</b> (recorded frame): population {pick.settlement[2]}, {pick.settlement[3]} households, structures{" "}
                      {Object.entries(pick.settlement[4].reduce<Record<string, number>>((o, k) => ((o[k] = (o[k] ?? 0) + 1), o), {}))
                        .map(([k, n]) => `${k} ×${n}`)
                        .join(", ") || "none"}
                    </>
                  ) : (
                    <>
                      Tile {pick.tile}: {atlas.region[pick.tile] >= 0 ? label(atlas.region[pick.tile]) : `link ${atlas.link[pick.tile] + 1}`} local (
                      {atlas.lx[pick.tile]}, {atlas.ly[pick.tile]}) · <b>{atlas.terrain_names[atlas.terrain[pick.tile]]}</b>
                      {atlas.river[pick.tile] ? " · river" : ""} · elevation {atlas.elevation[pick.tile]}
                      {atlas.founding_sites.includes(pick.tile) ? " · founding site" : ""}
                    </>
                  )
                ) : (
                  "Click a tile for its terrain, a settlement for its details, a person to inspect them. Wheel to zoom, drag to pan."
                )}
              </div>
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="head">
            <div className="tabs v3tabs" role="tablist">
              {TABS.map(([k, name]) => (
                <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)} role="tab">
                  {name}
                </button>
              ))}
            </div>
          </div>
          <div className="body">
            {!props && <div className="empty">Loading run…</div>}
            {props && (
              <>
                <div className="faint" style={{ marginBottom: 8 }}>
                  Panels describe {yearLabel(props.t, seasons)} (day {props.t}){playing ? "; while playing they refresh every 1.5 s" : ""}.
                </div>
                {tab === "demography" && <DemographyPanel {...props} />}
                {tab === "person" && <PersonPanel {...props} pid={pid} frame={A} atlas={atlas} />}
                {tab === "family" && <FamilyPanel {...props} pid={pid} />}
                {tab === "beliefs" && <BeliefsPanel {...props} />}
                {tab === "techs" && <TechPanel {...props} />}
                {tab === "trade" && <TradePanel {...props} />}
                {tab === "institutions" && <InstitutionsPanel {...props} />}
                {tab === "diplomacy" && <DiplomacyPanel {...props} frame={A} atlas={atlas} />}
                {tab === "cognition" && <CognitionPanel {...props} live={live} />}
                {tab === "conversations" && <ConversationsPanel {...props} live={live} />}
                {tab === "timeline" && <TimelinePanel {...props} />}
              </>
            )}
          </div>
        </section>
      </div>

      <div className="timeline livebar">
        <span className={connected ? "" : "muted"} title="Server-sent event stream of the run's status and new recorded events">
          {connected ? "● stream" : "○ reconnecting"}
        </span>
        <Ev kind="recorded" />
        <span className="num">
          {state ?? "—"} · {runYearLabel(live?.year, status?.horizon_years)} · population {fmtInt(live?.population)} · {fmtInt(live?.events)} events · chain{" "}
          {live?.chain_ok == null ? "—" : live.chain_ok ? "ok" : "BROKEN"} · {freshN} new since opened
        </span>
        <span className="ticker">
          {fresh
            .slice(-3)
            .reverse()
            .map((e) => (
              <span key={e.seq} className="chip" title={evText(e)}>
                {yearLabel(e.t, seasons)} · {e.type}
              </span>
            ))}
        </span>
        <span className="grow" />
        {notice && (
          <span className="chip" title={notice}>
            {notice.length > 140 ? `${notice.slice(0, 139)}…` : notice}
          </span>
        )}
        {notice && (
          <button className="ghost" onClick={() => setNotice(null)} aria-label="Dismiss">
            ✕
          </button>
        )}
      </div>
    </div>
  );
}
