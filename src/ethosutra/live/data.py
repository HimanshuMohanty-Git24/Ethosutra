"""Read-only views of a run for Ethosutra Live: overview, world, societies, individuals, events, stats.

State at any tick is reconstructed by folding the recorded events (``events.reducers.apply_event``) from
in-memory keyframes; nothing is inferred and no provider is ever contacted, so the same views serve live
observation and historical replay. The run's own process remains the only writer (the store is opened
read-only; WAL lets readers proceed while it commits).
"""

from __future__ import annotations

import copy
import json
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any

import yaml

from ethosutra.events.model import Event
from ethosutra.events.reducers import apply_event
from ethosutra.experiments.config import ExperimentConfig
from ethosutra.experiments.runner import RunLock
from ethosutra.simulation.rules import Rules
from ethosutra.simulation.state import ITEMS, SocietyState

KEYFRAME_EVERY = 6  # ticks
EVENT_COLUMNS = "seq, society, sseq, tick, type, v, actor, target, cause, payload"
TERRAIN_NAMES = ("water", "grassland", "forest", "mountain", "fertile", "deposit")


def _load_json(p: Path) -> dict[str, Any]:
    try:
        return dict(json.loads(p.read_text(encoding="utf-8")))
    except (OSError, json.JSONDecodeError, ValueError):
        return {}


def describe_event(ev: Event) -> str:
    """One readable line for the event stream (neutral wording; payload details abbreviated)."""
    p, a, t = ev.payload, ev.actor or "", ev.type
    if t == "decision_made":
        steps = ", ".join(str(s.get("type")) for s in p.get("plan") or []) or "no new steps"
        r = p.get("routine")
        return f"{a} decided: {p.get('goal') or '—'} ({steps}{'; routine ' + str(r.get('name')) if r else ''})"
    if t == "message_sent":
        return f"{a} → {', '.join(map(str, p.get('recipients', [])))}: {str(p.get('text', ''))[:160]}"
    if t == "action_completed":
        return f"{a} finished {p.get('kind')}"
    if t == "action_rejected":
        step = p.get("step") or {}
        return f"{a} could not {step.get('type')}: {p.get('reason')}"
    if t == "agent_died":
        return f"{a} died ({p.get('cause')})"
    if t == "belief_formed":
        return f"{a} came to believe: {str((p.get('belief') or {}).get('statement', ''))[:160]}"
    if t == "belief_revised":
        return f"{a} revised a belief ({p.get('status')}): {str(p.get('reason', ''))[:140]}"
    if t == "transferred":
        return f"{a} gave {ev.target} {p.get('amount')} {p.get('item')}"
    if t == "group_formed":
        return f"{a} formed group {(p.get('group') or {}).get('name', '')}"
    if t == "proposal_created":
        return f"{a} proposed: {str((p.get('proposal') or {}).get('text', ''))[:140]}"
    if t == "vote_cast":
        return f"{a} voted {p.get('vote')} on {p.get('proposal')}"
    if t == "structure_completed":
        return f"a {(p.get('structure') or {}).get('kind', 'structure')} was completed"
    if t == "routine_adopted":
        return f"{a} adopted routine {(p.get('routine') or {}).get('name')}"
    if t == "routine_ended":
        return f"{a}'s routine ended ({p.get('reason')})"
    if t == "memory_recorded":
        return f"{a} remembers: {str((p.get('memory') or {}).get('text', ''))[:140]}"
    return f"{a} {t.replace('_', ' ')}" if a else t.replace("_", " ")


def _newest_usage(prog: dict[str, Any], act: dict[str, Any]) -> dict[str, Any] | None:
    """Provider usage of the running session: whichever file was written last (the activity log per request,
    progress per tick). A resumed session starts its counters at zero, so the older file is the previous
    session's and must not win on a larger count."""
    a = (act.get("state") or {}).get("usage")
    p = prog.get("provider_usage")
    if a and p:
        newer_act = float(act.get("updated_unix") or 0) >= float(prog.get("updated_unix") or 0)
        return dict(a if newer_act else p)
    best = a or p
    return dict(best) if best else None


QUIET_EVENTS = {"hour_elapsed", "moved", "memory_recorded", "notification", "action_started", "items_spoiled"}


class RunView:
    def __init__(self, run_dir: Path) -> None:
        self.run_dir = Path(run_dir)
        self._lock = threading.Lock()
        self._keyframes: dict[str, list[tuple[int, int, SocietyState]]] = {}  # sid -> [(tick, sseq, state)]
        self._latest: dict[str, tuple[int, SocietyState]] = {}  # sid -> (sseq, state)
        self._cfg: ExperimentConfig | None = None

    # -- files -----------------------------------------------------------------------------------------
    @property
    def run_id(self) -> str:
        return self.run_dir.name

    def manifest(self) -> dict[str, Any]:
        return _load_json(self.run_dir / "manifest.json")

    def config(self) -> ExperimentConfig:
        if self._cfg is None:
            self._cfg = ExperimentConfig.from_yaml(self.run_dir / "config.yaml")
        return self._cfg

    def rules(self) -> Rules:
        return Rules(self.config().world.physics)

    def connect(self) -> sqlite3.Connection:
        uri = "file:" + (self.run_dir / "events.sqlite").resolve().as_posix() + "?mode=ro"
        return sqlite3.connect(uri, uri=True, check_same_thread=False)

    def overview(self, *, researcher: bool = True) -> dict[str, Any]:
        m = self.manifest()
        prog = _load_json(self.run_dir / "live" / "progress.json")
        sup = _load_json(self.run_dir / "live" / "supervisor.json")
        act = _load_json(self.run_dir / "live" / "activity.json")
        holder = RunLock(self.run_dir).holder()
        societies = [
            {"society_id": a["society_id"], **({"treatment": a.get("treatment")} if researcher else {})}
            for a in m.get("societies", [])
        ]
        return {
            "run_id": m.get("run_id", self.run_id),
            "dir": self.run_dir.name,
            "universe": m.get("universe"),
            "status": m.get("status"),
            "status_reason": m.get("status_reason"),
            "active": bool(holder),
            "engineering_test_data": m.get("engineering_test_data"),
            "model": m.get("model"),
            "routines": m.get("routines"),
            "horizon_days": m.get("horizon_days"),
            "simulated_days": m.get("simulated_days"),
            "ticks_per_day": m.get("ticks_per_day", 24),
            "societies": societies,
            "progress": prog,
            "supervisor": sup,
            "provider": {
                "usage": _newest_usage(prog, act) or m.get("provider_usage"),
                "usage_total": m.get("provider_usage_total"),
                "limits": (act.get("state") or {}).get("provider_limits"),
                "throttle": {
                    k: v for k, v in (act.get("state") or {}).items() if k not in ("provider_limits", "usage")
                },
                "inflight": act.get("inflight", []),
                "recent": act.get("recent", [])[-40:],
            },
            "guard": self._guard((m.get("model") or {}).get("provider")),
            "cognition_usage": prog.get("usage") or m.get("usage"),
            "pauses": m.get("pauses", []),
            "stops": m.get("stops", []),
            "updated_unix": time.time(),
        }

    def _guard(self, provider: str | None) -> dict[str, Any]:
        """The allowance ceilings the provider is held to (configs/providers.yaml), for the meters."""
        if not provider:
            return {}
        from ethosutra.experiments.factory import providers_config_path  # noqa: PLC0415
        from ethosutra.gateway.registry import load_operational  # noqa: PLC0415

        try:
            return dict(load_operational(providers_config_path()).get(provider, {}).get("guard") or {})
        except (OSError, ValueError, yaml.YAMLError):
            return {}

    # -- state reconstruction ---------------------------------------------------------------------------
    def _events(self, conn: sqlite3.Connection, sid: str, after_sseq: int, upto_tick: int | None) -> list[Event]:
        q = f"SELECT {EVENT_COLUMNS} FROM events WHERE society=? AND sseq>?"
        args: list[Any] = [sid, after_sseq]
        if upto_tick is not None:
            q += " AND tick<=?"
            args.append(upto_tick)
        q += " ORDER BY sseq"
        return [
            Event(
                type=r[4],
                tick=r[3],
                payload=json.loads(r[9]),
                actor=r[6],
                target=r[7],
                cause=r[8],
                v=r[5],
                society=r[1],
                seq=r[0],
                sseq=r[2],
            )
            for r in conn.execute(q, args)
        ]

    def state_at(self, sid: str, tick: int | None = None) -> SocietyState:
        """The society after every recorded event up to and including ``tick`` (latest when None)."""
        rules = self.rules()
        with self._lock:
            conn = self.connect()
            try:
                frames = self._keyframes.setdefault(sid, [])
                base_tick, base_sseq, base = -1, 0, None
                if tick is None and sid in self._latest:
                    base_sseq, base = self._latest[sid]
                else:
                    for kt, ks, kstate in reversed(frames):
                        if tick is None or kt <= tick:
                            base_tick, base_sseq, base = kt, ks, kstate
                            break
                state = copy.deepcopy(base) if base is not None else SocietyState(society_id=sid)
                last = base_sseq
                for ev in self._events(conn, sid, base_sseq, tick):
                    apply_event(state, ev, rules)
                    last = int(ev.sseq or last)
                    if state.tick % KEYFRAME_EVERY == 0 and state.tick > (frames[-1][0] if frames else -1):
                        frames.append((state.tick, last, copy.deepcopy(state)))
                _ = base_tick
                if tick is None:
                    self._latest[sid] = (last, copy.deepcopy(state))
                return state
            finally:
                conn.close()

    def societies(self) -> list[str]:
        conn = self.connect()
        try:
            return [r[0] for r in conn.execute("SELECT DISTINCT society FROM events ORDER BY society")]
        finally:
            conn.close()

    def max_tick(self) -> int:
        conn = self.connect()
        try:
            row = conn.execute("SELECT MIN(t) FROM (SELECT MAX(tick) AS t FROM events GROUP BY society)").fetchone()
            return int(row[0] or 0)
        finally:
            conn.close()

    # -- views ----------------------------------------------------------------------------------------------
    def world(self) -> dict[str, Any]:
        socs = self.societies()
        if not socs:
            return {}
        st = self.state_at(socs[0], 0)
        return {
            "width": st.width,
            "height": st.height,
            "terrain": [int(x) for x in st.terrain.flatten().tolist()],
            "terrain_names": list(TERRAIN_NAMES),
            "spawn": list(st.spawn),
        }

    def society_view(self, sid: str, tick: int | None = None, *, resources: bool = False) -> dict[str, Any]:
        st = self.state_at(sid, tick)
        tpd = self.rules().ticks_per_day
        agents = []
        for aid, a in sorted(st.agents.items()):
            agents.append(
                {
                    "id": aid,
                    "name": a.name,
                    "x": a.x,
                    "y": a.y,
                    "alive": a.alive,
                    "health": a.health,
                    "hunger": a.hunger,
                    "thirst": a.thirst,
                    "energy": a.energy,
                    "collapsed": a.collapsed,
                    "action": a.action.kind if a.action else None,
                    "goal": a.goal,
                    "routine": (a.routine or {}).get("name"),
                    "inventory": {i: a.inventory.get(i, 0) for i in ITEMS},
                    "groups": list(a.groups),
                    "death_cause": a.death_cause,
                }
            )
        out: dict[str, Any] = {
            "society": sid,
            "tick": st.tick,
            "day": st.tick // tpd + 1,
            "hour": st.tick % tpd,
            "agents": agents,
            "structures": [s.to_dict() for _, s in sorted(st.structures.items())],
            "sites": [s.to_dict() for _, s in sorted(st.sites.items())],
            "plots": [p.to_dict() for _, p in sorted(st.plots.items())],
            "groups": [g.to_dict() for _, g in sorted(st.groups.items())],
            "offers_open": sum(1 for o in st.offers.values() if getattr(o, "status", "open") == "open"),
            "ground": [{"tile": k, **v} for k, v in sorted(st.ground.items())],
            "shocks": list(st.active_shocks),
        }
        if resources:
            out["food"] = [int(x) for x in st.food.flatten().tolist()]
            out["wood"] = [int(x) for x in st.wood.flatten().tolist()]
        return out

    def agent_view(self, sid: str, aid: str, tick: int | None = None) -> dict[str, Any]:
        st = self.state_at(sid, tick)
        a = st.agents.get(aid)
        if a is None:
            return {}
        d = a.to_dict(include_memories=True)
        d["memories"] = d.get("memories", [])[-60:]
        d["places_known"] = len(a.places)
        d.pop("places", None)
        d.pop("seen", None)
        d["tick"] = st.tick
        return d

    def events(
        self,
        sid: str | None,
        after_seq: int = 0,
        limit: int = 200,
        *,
        include_quiet: bool = False,
        agent: str | None = None,
        before_seq: int | None = None,
        upto_tick: int | None = None,
    ) -> list[dict[str, Any]]:
        conn = self.connect()
        try:
            q = "SELECT seq, society, sseq, tick, type, v, actor, target, cause, payload FROM events WHERE seq>?"
            args: list[Any] = [after_seq]
            if before_seq is not None:
                q += " AND seq<?"
                args.append(before_seq)
            if upto_tick is not None:
                q += " AND tick<=?"
                args.append(upto_tick)
            if sid:
                q += " AND society=?"
                args.append(sid)
            if agent:
                q += " AND (actor=? OR target=?)"
                args += [agent, agent]
            if not include_quiet:
                q += " AND type NOT IN (" + ",".join("?" * len(QUIET_EVENTS)) + ")"
                args += sorted(QUIET_EVENTS)
            newest = before_seq is not None or after_seq == 0 or upto_tick is not None
            q += " ORDER BY seq DESC LIMIT ?" if newest else " ORDER BY seq LIMIT ?"
            args.append(limit)
            rows = list(conn.execute(q, args))
        finally:
            conn.close()
        rows.sort(key=lambda r: r[0])
        out = []
        for r in rows:
            ev = Event(
                type=r[4],
                tick=r[3],
                payload=json.loads(r[9]),
                actor=r[6],
                target=r[7],
                cause=r[8],
                v=r[5],
                society=r[1],
                seq=r[0],
                sseq=r[2],
            )
            out.append(
                {
                    "seq": ev.seq,
                    "society": ev.society,
                    "tick": ev.tick,
                    "type": ev.type,
                    "actor": ev.actor,
                    "target": ev.target,
                    "text": describe_event(ev),
                }
            )
        return out

    def last_seq(self) -> int:
        conn = self.connect()
        try:
            return int(conn.execute("SELECT COALESCE(MAX(seq), 0) FROM events").fetchone()[0])
        finally:
            conn.close()

    def stats(self) -> list[dict[str, Any]]:
        conn = self.connect()
        try:
            rows = conn.execute("SELECT society, day, stats FROM daily_stats ORDER BY society, day").fetchall()
        finally:
            conn.close()
        return [{"society": s, "day": d, **json.loads(js)} for s, d, js in rows]

    def inference(
        self, sid: str | None, agent: str | None, limit: int = 50, *, upto_tick: int | None = None
    ) -> list[dict[str, Any]]:
        conn = self.connect()
        try:
            q = (
                "SELECT id, society, agent, tick, purpose, attempt, model, raw_output, valid, error, tokens_in, "
                "tokens_out, latency_ms, created_unix FROM inference WHERE 1=1"
            )
            args: list[Any] = []
            if upto_tick is not None:
                q += " AND tick<=?"
                args.append(upto_tick)
            if sid:
                q += " AND society=?"
                args.append(sid)
            if agent:
                q += " AND agent=?"
                args.append(agent)
            q += " ORDER BY tick DESC, created_unix DESC LIMIT ?"
            args.append(limit)
            cols = [
                "id",
                "society",
                "agent",
                "tick",
                "purpose",
                "attempt",
                "model",
                "raw_output",
                "valid",
                "error",
                "tokens_in",
                "tokens_out",
                "latency_ms",
                "created_unix",
            ]
            return [dict(zip(cols, r, strict=True)) for r in conn.execute(q, args)]
        finally:
            conn.close()


def list_runs(root: Path) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    if not root.exists():
        return out
    for d in sorted(root.iterdir()):
        if not (d / "manifest.json").exists() or not (d / "events.sqlite").exists():
            continue
        m = _load_json(d / "manifest.json")
        out.append(
            {
                "dir": d.name,
                "run_id": m.get("run_id", d.name),
                "universe": m.get("universe"),
                "status": m.get("status"),
                "simulated_days": m.get("simulated_days"),
                "horizon_days": m.get("horizon_days"),
                "model": (m.get("model") or {}).get("model_id"),
                "provider": (m.get("model") or {}).get("provider"),
                "engineering_test_data": m.get("engineering_test_data"),
                "updated_unix": m.get("updated_unix"),
                "active": bool(RunLock(d).holder()),
            }
        )
    out.sort(key=lambda r: -(r.get("updated_unix") or 0))
    return out
