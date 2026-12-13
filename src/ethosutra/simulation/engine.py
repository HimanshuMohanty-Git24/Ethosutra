"""Deterministic simulation engine for one society (one isolated world copy).

Tick structure (1 tick = 1 simulated hour), see docs/simulation/scheduling.md:

    pre_decision()     A. daily processes at hour 0 (shocks, regeneration, spoilage,
                          mortality)   B. offer/proposal expiry and resolution
    pending_decisions()/apply_decision()   C. cognition (batched across societies by
                          the orchestrator; up to N rounds per tick)
    post_decision()    D. per-tick action effects in a seeded fair order
                       E. hour_elapsed (metabolism, exposure, action timers)
                       F. deaths, collapse/wake, need alerts, completions and
                          automatic start of the next *already-decided* plan step

The engine never mutates state directly: it emits events that are applied by
the deterministic reducers. All randomness comes from stateless streams keyed
by (seed, "society", slot, purpose, tick), so a run resumed from any tick
boundary continues identically given the same decisions.

Layer-0 automation (path following, shelter assignment, timers, collapse)
executes only physics or steps that an agent already chose; it never makes
philosophically meaningful choices on an agent's behalf.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, ClassVar, Protocol

from ethosutra.actions.validation import (
    Prepared,
    Rejection,
    _group_store_access,
    prepare_step,
    shelter_with_room,
    water_access,
)
from ethosutra.core.rng import seeded_permutation, stochastic_round, stream
from ethosutra.events.model import EVENT_SCHEMAS, Event
from ethosutra.events.reducers import apply_event
from ethosutra.events.sink import EventSink
from ethosutra.institutions.grammar import DEFAULT_RULES, proposal_payload, tally
from ethosutra.simulation.routines import describe_condition, routine_verdict
from ethosutra.simulation.rules import Rules, chebyshev
from ethosutra.simulation.state import ITEMS, Agent, SocietyState

SKILL_FOR = {"food": "foraging", "wood": "woodcutting", "stone": "stonework"}
NEED_ALERTS = (
    ("thirst", 600, "up", "You are becoming dangerously thirsty."),
    ("hunger", 600, "up", "You are becoming very hungry."),
    ("energy", 150, "down", "You are exhausted."),
    ("health", 500, "down", "Your health is failing."),
)


class Heritage(Protocol):
    """Access to a society's founding texts (used by the ``study`` action)."""

    def select(self, topic: str, exclude: set[str]) -> dict[str, Any] | None: ...


@dataclass(frozen=True)
class EngineSettings:
    max_decisions_per_day: int = 16
    max_decision_rounds_per_tick: int = 2
    max_plan_steps: int = 4
    offer_ttl_ticks: int = 24
    private_store_locks: bool = True


@dataclass(frozen=True)
class DecisionRequest:
    society: str
    agent_id: str
    tick: int
    triggers: tuple[str, ...]
    round: int


@dataclass(frozen=True)
class Decision:
    society: str
    agent_id: str
    plan: tuple[dict[str, Any], ...]
    goal: str | None
    continue_current: bool
    policy: str
    reasoning: str = ""
    inference_ref: str | None = None
    extra: dict[str, Any] = field(default_factory=dict)
    routine: dict[str, Any] | None = None  # shape-validated by simulation.routines.parse_routine
    end_routine: bool = False


class SocietySimulation:
    def __init__(
        self,
        *,
        society_id: str,
        slot: int,
        seed: int,
        rules: Rules,
        sink: EventSink,
        settings: EngineSettings | None = None,
        heritage: Heritage | None = None,
        shock_schedule: list[dict[str, Any]] | None = None,
    ) -> None:
        self.state = SocietyState(society_id=society_id)
        self.slot = slot
        self.seed = seed
        self.rules = rules
        self.sink = sink
        self.settings = settings or EngineSettings()
        self.heritage = heritage
        self.shock_schedule = sorted(shock_schedule or [], key=lambda s: (s["start_day"], s["id"]))
        self._outcomes: dict[str, dict[str, Any]] = {}
        self._finish_early: dict[str, str] = {}
        self._rounds: dict[str, int] = {}
        self._needs_before: dict[str, dict[str, int]] = {}
        self.last_events: list[Event] = []

    # ------------------------------------------------------------------
    # event emission
    # ------------------------------------------------------------------
    def emit(
        self,
        type_: str,
        payload: dict[str, Any],
        *,
        actor: str | None = None,
        target: str | None = None,
        cause: int | None = None,
    ) -> Event:
        ev = Event(
            type=type_,
            tick=self.state.tick,
            payload=payload,
            actor=actor,
            target=target,
            cause=cause,
            v=EVENT_SCHEMAS[type_],
            society=self.state.society_id,
        )
        apply_event(self.state, ev, self.rules)
        stored = self.sink.append(ev)
        self.last_events.append(stored)
        return stored

    def rng(self, purpose: str) -> Any:
        return stream(self.seed, "society", self.slot, purpose, self.state.tick)

    def remember(self, agent_id: str, kind: str, text: str, importance: int, refs: list[str] | None = None) -> Event:
        a = self.state.agents[agent_id]
        mem = {
            "id": a.next_id("m"),
            "tick": self.state.tick,
            "kind": kind,
            "text": text[:600],
            "importance": max(1, min(10, importance)),
            "refs": list(refs or []),
        }
        return self.emit("memory_recorded", {"agent": agent_id, "memory": mem}, actor=agent_id)

    def name(self, agent_id: str | None) -> str:
        if agent_id and agent_id in self.state.agents:
            return self.state.agents[agent_id].name
        return "someone"

    # ------------------------------------------------------------------
    # initialization
    # ------------------------------------------------------------------
    def initialize(self, world_payload: dict[str, Any], founders: list[dict[str, Any]]) -> None:
        self.emit("world_initialized", world_payload)
        for f in founders:
            self.emit("agent_created", {"agent": f}, actor=f["id"])

    # ------------------------------------------------------------------
    # phase A/B
    # ------------------------------------------------------------------
    def pre_decision(self) -> None:
        self.last_events = []
        self._outcomes = {}
        self._finish_early = {}
        self._rounds = {}
        if self.state.tick % self.rules.ticks_per_day == 0:
            self._daily()
        self._expire_and_resolve()

    def _daily(self) -> None:
        st = self.state
        day = self.rules.day_of(st.tick)
        for shock in list(st.active_shocks):
            if shock["end_day"] < day:
                self.emit("shock_ended", {"id": shock["id"], "kind": shock["kind"]})
        started = []
        for shock in self.shock_schedule:
            if shock["start_day"] == day:
                self.emit("shock_started", dict(shock))
                started.append(shock)
        self.emit("day_started", {"day": day, "season": self.rules.season_name(st.tick)})
        for shock in started:
            self._shock_effects(shock)
        self._spoilage()
        self._mortality()

    _SHOCK_TEXT: ClassVar[dict[str, str]] = {
        "drought": "A drought has begun; plants are withering and food grows back slowly.",
        "storm": "A violent storm has begun; it is dangerous to be outside without shelter.",
        "blight": "A blight has struck the crops.",
        "harsh_winter": "A bitter cold has set in; nights are dangerous without shelter.",
    }

    def _shock_effects(self, shock: dict[str, Any]) -> None:
        if shock["kind"] == "blight":
            gen = self.rng("blight")
            for tile, plot in sorted(self.state.plots.items()):
                if plot.stage in ("growing", "mature") and int(gen.integers(0, 1000)) < shock["severity"]:
                    self.emit("plot_failed", {"tile": tile, "reason": "blight"})
        for a in self.state.living_agents():
            self.remember(a.id, "observation", self._SHOCK_TEXT[shock["kind"]], 6, [f"shock:{shock['id']}"])
            self.emit("notification", {"kind": "environment", "text": self._SHOCK_TEXT[shock["kind"]]}, actor=a.id)

    def _spoilage(self) -> None:
        res = self.rules.physics.resources
        gen = self.rng("spoilage")
        st = self.state

        def spoiled(n: int, permille: int) -> int:
            if n <= 0 or permille <= 0:
                return 0
            draws = gen.integers(0, 1000, size=n)
            return int((draws < permille).sum())

        for a in st.living_agents():
            k = spoiled(a.inventory.get("food", 0), res.spoilage_permille_per_day)
            if k:
                self.emit(
                    "items_spoiled",
                    {"holder_kind": "agent", "holder": a.id, "item": "food", "amount": k},
                    actor=a.id,
                )
        for sid, s in sorted(st.structures.items()):
            k = spoiled(s.store.get("food", 0), res.stored_spoilage_permille_per_day)
            if k:
                self.emit("items_spoiled", {"holder_kind": "structure", "holder": sid, "item": "food", "amount": k})
        for tile, pile in sorted(st.ground.items()):
            k = spoiled(pile.get("food", 0), res.spoilage_permille_per_day * 2)
            if k:
                self.emit(
                    "items_spoiled",
                    {"holder_kind": "ground", "holder": str(tile), "item": "food", "amount": k},
                )

    def _mortality(self) -> None:
        d = self.rules.physics.demography
        gen = self.rng("mortality")
        for a in self.state.living_agents():
            age = self.rules.age_years(a.birth_tick, self.state.tick)
            hazard = d.mortality_base_per_million_per_day_at_30
            if age > 30:
                hazard <<= min(30, (age - 30) // d.mortality_doubling_years)
            if int(gen.integers(0, 1_000_000)) < hazard:
                self._die(a, "natural causes")

    def _expire_and_resolve(self) -> None:
        st = self.state
        for oid, o in sorted(st.offers.items()):
            if o.status == "open" and o.expires_tick <= st.tick:
                self.emit("offer_resolved", {"offer_id": oid, "status": "expired"})
        for pid, prop in sorted(st.proposals.items()):
            if prop.status != "open":
                continue
            g = st.groups.get(prop.group)
            if g is None or g.dissolved_tick is not None:
                self.emit("proposal_resolved", {"proposal": pid, "status": "invalid"})
                continue
            outcome = tally(st, g, prop)
            if outcome is None and prop.expires_tick <= st.tick:
                outcome = "expired"
            if outcome is None:
                continue
            if outcome == "adopted" and prop.kind == "allocate":
                s = st.structures.get(prop.payload["structure"])
                recipient = st.agents.get(prop.payload["agent"])
                if (
                    s is None
                    or s.store.get(prop.payload["item"], 0) < prop.payload["amount"]
                    or recipient is None
                    or not recipient.alive
                    or not _fits(recipient, {prop.payload["item"]: prop.payload["amount"]}, {}, self.rules)
                ):
                    outcome = "invalid"
            self.emit("proposal_resolved", {"proposal": pid, "status": outcome})
            for m in sorted(set(g.members) | {prop.proposer}):
                if m in st.agents and st.agents[m].alive:
                    self.remember(
                        m,
                        "social",
                        f'The proposal in {g.name} "{prop.text or prop.kind}" was {outcome}.',
                        5,
                        [pid],
                    )

    # ------------------------------------------------------------------
    # phase C: decisions
    # ------------------------------------------------------------------
    def pending_decisions(self) -> list[DecisionRequest]:
        st = self.state
        out = []
        for a in st.living_agents():
            if a.collapsed:
                continue
            idle = a.action is None and not a.plan
            triggers = []
            if idle:
                triggers.append("idle")
            if a.inbox:
                triggers.append("inbox")
            if not triggers:
                continue
            rounds = self._rounds.get(a.id, 0)
            if rounds >= self.settings.max_decision_rounds_per_tick:
                continue
            if a.last_decision_tick == st.tick and "idle" not in triggers and rounds >= 1:
                continue
            if a.decisions_today >= self.settings.max_decisions_per_day:
                if idle:
                    self.apply_decision(
                        Decision(
                            society=st.society_id,
                            agent_id=a.id,
                            plan=({"type": "rest", "hours": 1},),
                            goal=None,
                            continue_current=False,
                            policy="budget_exhausted",
                            reasoning="daily cognitive budget exhausted; neutral rest applied",
                        )
                    )
                continue
            out.append(DecisionRequest(st.society_id, a.id, st.tick, tuple(triggers), rounds))
        return out

    def apply_decision(self, d: Decision) -> None:
        st = self.state
        a = st.agents.get(d.agent_id)
        if a is None or not a.alive or a.collapsed:
            return
        self._rounds[a.id] = self._rounds.get(a.id, 0) + 1
        plan = [dict(s) for s in d.plan[: self.settings.max_plan_steps]]
        busy = a.action is not None
        keep_current = busy and d.continue_current
        replace_plan = bool(plan) or not keep_current
        dec_id = f"d{st.next_counter('decision')}"
        payload: dict[str, Any] = {
            "decision_id": dec_id,
            "policy": d.policy,
            "plan": plan,
            "goal": d.goal,
            "continue_current": keep_current,
            "replace_plan": replace_plan,
            "inbox_consumed": len(a.inbox),
            "reasoning": d.reasoning[:600],
            "inference_ref": d.inference_ref,
            "extra": d.extra,
        }
        if d.routine is not None:  # optional keys keep pre-routine payloads byte-identical
            payload["routine"] = d.routine
        if d.end_routine:
            payload["end_routine"] = True
        self.emit("decision_made", payload, actor=a.id)
        if busy and not keep_current:
            assert a.action is not None
            self.emit(
                "action_interrupted",
                {"action_id": a.action.action_id, "reason": "changed plans", "clear_plan": False},
                actor=a.id,
            )
        if a.routine is not None and (d.end_routine or d.routine is not None):
            self._end_routine(a, "replaced" if d.routine is not None else "ended_by_decision")
        if d.routine is not None:
            self._adopt_routine(a, d.routine, dec_id)
        if a.action is None and a.plan:
            self._start_next(a, dec_id)
        if a.action is None and not a.plan:
            self._advance_routine(a)

    # -- routines -----------------------------------------------------------
    def _adopt_routine(self, a: Agent, routine: dict[str, Any], decision_id: str) -> None:
        r = {
            "id": a.next_id("r"),
            "name": routine["name"],
            "steps": [dict(s) for s in routine["steps"]],
            "repeat": routine["repeat"],
            "max_hours": routine["max_hours"],
            "stop_when": [dict(c) for c in routine["stop_when"]],
            "interrupt_when": [dict(c) for c in routine["interrupt_when"]],
            "adopted_tick": self.state.tick,
            "decision_id": decision_id,
            "cycles_done": 0,
        }
        self.emit("routine_adopted", {"routine": r}, actor=a.id)
        steps = ", then ".join(s["type"].replace("_", " ") for s in r["steps"])
        self.remember(a.id, "action", f'I settled into a routine, "{r["name"]}": {steps}.', 3, [r["id"]])

    def _end_routine(self, a: Agent, reason: str, condition: dict[str, Any] | None = None) -> None:
        r = a.routine
        assert r is not None
        self.emit(
            "routine_ended",
            {"routine_id": r["id"], "reason": reason, "cycles_done": r["cycles_done"], "condition": condition},
            actor=a.id,
        )
        why = reason.replace("_", " ") + (f" ({describe_condition(condition)})" if condition else "")
        self.remember(a.id, "action", f'My routine "{r["name"]}" ended: {why}.', 3, [r["id"]])

    def _advance_routine(self, a: Agent) -> None:
        """At a cycle boundary (idle, nothing planned): end the routine or start its next cycle."""
        r = a.routine
        if r is None or not a.alive or a.collapsed or a.action is not None or a.plan:
            return
        reason, cond = routine_verdict(self.state, a, self.rules)
        if reason is not None:
            self._end_routine(a, reason, cond)
            return
        self.emit("routine_cycle_started", {"routine_id": r["id"], "cycle": r["cycles_done"] + 1}, actor=a.id)
        self._start_next(a, r.get("decision_id"))

    def _start_next(self, a: Agent, decision_id: str | None = None) -> None:
        """Start the agent's next planned step after re-validating it against current state."""
        while a.alive and a.action is None and a.plan:
            step = a.plan[0]
            prepared = prepare_step(self.state, self.rules, a, step, heritage_available=self.heritage is not None)
            if isinstance(prepared, Rejection):
                self.emit(
                    "action_rejected",
                    {"step": step, "reason": prepared.reason, "stage": prepared.stage, "from_plan": True},
                    actor=a.id,
                )
                self.remember(
                    a.id,
                    "action",
                    f"I tried to {step.get('type', 'act')} but could not: {prepared.reason}.",
                    3,
                )
                if a.routine is not None:  # a failed step hands control back to deliberation
                    self._end_routine(a, "step_failed")
                return
            self._begin(a, prepared, decision_id)
            return

    def _begin(self, a: Agent, prep: Prepared, decision_id: str | None) -> None:
        for etype, payload in prep.start_events:
            self.emit(etype, payload, actor=a.id)
        action = {
            "action_id": a.next_id("act"),
            "kind": prep.kind,
            "params": prep.params,
            "started_tick": self.state.tick,
            "remaining": prep.duration,
            "exertion": prep.exertion,
            "progress": dict(prep.progress),
            "decision_id": decision_id,
        }
        self.emit("action_started", {"action": action, "from_plan": True}, actor=a.id)

    # ------------------------------------------------------------------
    # phase D/E/F
    # ------------------------------------------------------------------
    def post_decision(self) -> None:
        st = self.state
        busy = [a.id for a in st.living_agents() if a.action is not None]
        order = seeded_permutation(self.seed, busy, "society", self.slot, "order", st.tick)
        gather_gen = self.rng("gather")
        for aid in order:
            a = st.agents[aid]
            if a.alive and a.action is not None:
                self._effect(a, gather_gen)
        self._needs_before = {
            a.id: {"thirst": a.thirst, "hunger": a.hunger, "energy": a.energy, "health": a.health}
            for a in st.living_agents()
        }
        self.emit("hour_elapsed", {"tick": st.tick})
        self._post_hour()

    def step(self, decide: Any) -> None:
        """Run one full tick for a single society with a callable policy (tests/mock runs)."""
        self.pre_decision()
        for _ in range(self.settings.max_decision_rounds_per_tick):
            reqs = self.pending_decisions()
            if not reqs:
                break
            for d in decide(self, reqs):
                self.apply_decision(d)
        self.post_decision()

    # -- effects ---------------------------------------------------------
    def _effect(self, a: Agent, gather_gen: Any) -> None:
        act = a.action
        assert act is not None
        kind = act.kind
        p = act.params
        elapsed = self.state.tick - act.started_tick  # ticks already spent before this one
        last = act.remaining <= 1
        handler = getattr(self, f"_fx_{kind}", None)
        if handler is not None:
            handler(a, p, elapsed, last, gather_gen)

    def _fail(self, a: Agent, reason: str) -> None:
        self._outcomes[a.id] = {"ok": False, "reason": reason}

    def _ok(self, a: Agent, **info: Any) -> None:
        self._outcomes[a.id] = {"ok": True, **info}

    def _fx_move_to(self, a: Agent, p: dict[str, Any], elapsed: int, last: bool, _g: Any) -> None:
        act = a.action
        assert act is not None
        path, arrive = act.progress["path"], act.progress["arrive"]
        while act.progress.get("steps", 0) < len(path) and arrive[act.progress.get("steps", 0)] <= elapsed + 1:
            nxt = path[act.progress.get("steps", 0)]
            self.emit("moved", {"from": [a.x, a.y], "to": list(nxt)}, actor=a.id)

    _fx_explore = _fx_move_to

    def _fx_gather(self, a: Agent, p: dict[str, Any], elapsed: int, last: bool, gen: Any) -> None:
        st, res_cfg = self.state, self.rules.physics.resources
        res, x, y = p["resource"], p["x"], p["y"]
        if chebyshev((x, y), a.pos()) > self.rules.physics.movement.interaction_radius:
            self._finish_early[a.id] = "moved away"
            return
        grid = getattr(st, res)
        stock = int(grid[y, x])
        room = res_cfg.carry_limit - sum(a.inventory.get(i, 0) for i in ITEMS)
        if stock <= 0:
            self._finish_early[a.id] = "depleted"
            return
        if room <= 0:
            self._finish_early[a.id] = "full"
            return
        if res == "stone":
            density = 1000
        else:
            cap = int((st.food_cap if res == "food" else st.wood_cap)[y, x])
            floor = res_cfg.density_floor_permille
            density = floor + (1000 - floor) * min(stock, cap) // max(cap, 1)
        skill = a.skills.get(SKILL_FOR[res], 0)
        milli = res_cfg.gather_milli_per_hour[res] * density // 1000 * (700 + 6 * skill) // 1000
        if self.rules.is_night(st.tick):
            milli = milli * res_cfg.night_yield_permille // 1000
        amount = min(stochastic_round(gen, milli, 1000), stock, room)
        if amount > 0:
            self.emit("gathered", {"x": x, "y": y, "resource": res, "amount": amount}, actor=a.id)
        if int(grid[y, x]) <= 0:
            self._finish_early[a.id] = "depleted"

    def _fx_drink(self, a: Agent, p: dict[str, Any], elapsed: int, last: bool, _g: Any) -> None:
        if not water_access(self.state, a.x, a.y):
            self._fail(a, "there was no water within reach")
            return
        relief = min(a.thirst, self.rules.physics.resources.drink_thirst_relief)
        self.emit("drank", {"relief": relief}, actor=a.id)
        self._ok(a, relief=relief)

    def _fx_eat(self, a: Agent, p: dict[str, Any], elapsed: int, last: bool, _g: Any) -> None:
        n = min(p["amount"], a.inventory.get("food", 0))
        if n <= 0:
            self._fail(a, "you had no food left")
            return
        self.emit("consumed", {"item": "food", "amount": n}, actor=a.id)
        self._ok(a, amount=n)

    def _fx_give(self, a: Agent, p: dict[str, Any], elapsed: int, last: bool, _g: Any) -> None:
        t = self.state.agents.get(p["to"])
        if t is None or not t.alive:
            self._fail(a, "they are no longer alive")
            return
        if chebyshev(t.pos(), a.pos()) > self.rules.physics.movement.interaction_radius:
            self._fail(a, f"{t.name} had moved out of reach")
            return
        if a.inventory.get(p["item"], 0) < p["amount"]:
            self._fail(a, f"you no longer had {p['amount']} {p['item']}")
            return
        if sum(t.inventory.get(i, 0) for i in ITEMS) + p["amount"] > self.rules.physics.resources.carry_limit:
            self._fail(a, f"{t.name} could not carry that much more")
            return
        self.emit(
            "transferred",
            {"from": a.id, "to": t.id, "item": p["item"], "amount": p["amount"], "kind": "gift"},
            actor=a.id,
            target=t.id,
        )
        self._ok(a)
        self.remember(t.id, "social", f"{a.name} gave me {p['amount']} {p['item']}.", 5, [a.id])

    def _fx_pick_up(self, a: Agent, p: dict[str, Any], elapsed: int, last: bool, _g: Any) -> None:
        tile = self.state.tile_index(a.x, a.y)
        pile = self.state.ground.get(tile, {})
        n = min(p["amount"], pile.get(p["item"], 0))
        if n <= 0:
            self._fail(a, "there was nothing left to pick up")
            return
        self.emit("picked_up", {"tile": tile, "item": p["item"], "amount": n}, actor=a.id)
        self._ok(a, amount=n)

    def _fx_cultivate(self, a: Agent, p: dict[str, Any], elapsed: int, last: bool, _g: Any) -> None:
        plot = self.state.plots.get(p["tile"])
        if plot is None or plot.stage != "tilling" or (a.x, a.y) != (plot.x, plot.y):
            self._finish_early[a.id] = "planted" if plot is not None and plot.stage == "growing" else "stopped"
            return
        self.emit("plot_labor", {"tile": p["tile"], "hours": 1, "phase": "planting"}, actor=a.id)
        if self.state.plots[p["tile"]].stage == "growing":
            self._finish_early[a.id] = "planted"

    def _fx_harvest(self, a: Agent, p: dict[str, Any], elapsed: int, last: bool, _g: Any) -> None:
        st = self.state
        plot = st.plots.get(p["tile"])
        if plot is None or plot.stage != "mature" or (a.x, a.y) != (plot.x, plot.y):
            self._finish_early[a.id] = "crop gone"
            return
        self.emit("plot_labor", {"tile": p["tile"], "hours": 1, "phase": "harvest"}, actor=a.id)
        farming = self.rules.physics.farming
        if st.plots[p["tile"]].harvest_labor >= farming.harvest_labor_hours:
            base = farming.yield_by_terrain[self.rules.terrain_name(int(st.terrain[plot.y, plot.x]))]
            amount = base * (700 + 6 * a.skills.get("farming", 0)) // 1000
            planter = plot.planter
            self.emit("plot_harvested", {"tile": p["tile"], "amount": amount, "planter": planter}, actor=a.id)
            self._ok(a, amount=amount, planter=planter)
            self._finish_early[a.id] = "harvested"
            if planter != a.id and planter in st.agents and st.agents[planter].alive:
                pl = st.agents[planter]
                if chebyshev(pl.pos(), (plot.x, plot.y)) <= self.rules.physics.movement.vision_radius:
                    self.remember(
                        planter,
                        "observation",
                        f"I saw {a.name} harvest the crop I planted at ({plot.x},{plot.y}).",
                        6,
                        [a.id],
                    )

    def _fx_build(self, a: Agent, p: dict[str, Any], elapsed: int, last: bool, _g: Any) -> None:
        st = self.state
        act = a.action
        assert act is not None
        site_id = act.progress["site"]
        site = st.sites.get(site_id)
        if site is None or (a.x, a.y) != (site.x, site.y):
            self._finish_early[a.id] = "site gone"
            return
        self.emit("labor_contributed", {"site": site_id, "hours": 1}, actor=a.id)
        site = st.sites[site_id]
        if site.labor_done >= site.labor_required:
            sid = f"structure{st.next_counter('structure')}"
            contributors = sorted(site.contributors)
            self.emit("structure_completed", {"site": site_id, "structure_id": sid}, actor=a.id)
            for c in contributors:
                if c in st.agents and st.agents[c].alive:
                    self.remember(
                        c,
                        "action",
                        f"The {site.kind} at ({site.x},{site.y}) was completed "
                        f"(built by {', '.join(self.name(x) for x in contributors)}).",
                        5,
                        [sid],
                    )
            for other in st.living_agents():
                if other.action is not None and other.action.progress.get("site") == site_id:
                    self._finish_early[other.id] = "finished"

    def _fx_deposit(self, a: Agent, p: dict[str, Any], elapsed: int, last: bool, _g: Any) -> None:
        s = self.state.structures.get(p["structure"])
        if s is None or (s.x, s.y) != (a.x, a.y) or a.inventory.get(p["item"], 0) < p["amount"]:
            self._fail(a, "the deposit could not be made")
            return
        self.emit("deposited", {"structure": s.id, "item": p["item"], "amount": p["amount"]}, actor=a.id)
        self._ok(a)

    def _fx_withdraw(self, a: Agent, p: dict[str, Any], elapsed: int, last: bool, _g: Any) -> None:
        s = self.state.structures.get(p["structure"])
        if s is None or (s.x, s.y) != (a.x, a.y) or s.store.get(p["item"], 0) < p["amount"]:
            self._fail(a, "the goods were no longer there")
            return
        denied = _group_store_access(self.state, a, s.id)
        if denied:
            self._fail(a, denied)
            return
        self.emit("withdrew", {"structure": s.id, "item": p["item"], "amount": p["amount"]}, actor=a.id)
        self._ok(a)

    def _hearers(self, a: Agent) -> list[Agent]:
        r = self.rules.physics.movement.hearing_radius
        return [o for o in self.state.living_agents() if o.id != a.id and chebyshev(o.pos(), a.pos()) <= r]

    def _fx_talk(self, a: Agent, p: dict[str, Any], elapsed: int, last: bool, _g: Any) -> None:
        if p["to"] == "everyone":
            recipients = [o.id for o in self._hearers(a)]
        else:
            t = self.state.agents.get(p["to"])
            recipients = (
                [t.id]
                if t is not None
                and t.alive
                and chebyshev(t.pos(), a.pos()) <= self.rules.physics.movement.hearing_radius
                else []
            )
        if not recipients:
            self._fail(a, "nobody was close enough to hear")
            return
        self.emit(
            "message_sent",
            {"recipients": recipients, "text": p["message"], "kind": "talk"},
            actor=a.id,
            target=recipients[0] if len(recipients) == 1 else None,
        )
        ref = _act_ref(a)
        who = "everyone nearby" if p["to"] == "everyone" else self.name(recipients[0])
        self.remember(a.id, "social", f'I said to {who}: "{p["message"]}"', 3, [ref])
        for r in recipients:
            prefix = f"{a.name} said to everyone nearby" if p["to"] == "everyone" else f"{a.name} said to me"
            self.remember(r, "social", f'{prefix}: "{p["message"]}"', 4, [ref])
        self._ok(a)

    def _fx_teach(self, a: Agent, p: dict[str, Any], elapsed: int, last: bool, _g: Any) -> None:
        t = self.state.agents.get(p["to"])
        if t is None or not t.alive or chebyshev(t.pos(), a.pos()) > self.rules.physics.movement.hearing_radius:
            self._fail(a, "they were not close enough to listen")
            return
        refs = [f"teacher:{a.id}"]
        belief = a.beliefs.get(p.get("belief_id") or "")
        if belief is not None:
            refs += [f"belief:{belief.id}", *[f"passage:{s}" for s in belief.sources]]
        self.emit(
            "message_sent",
            {"recipients": [t.id], "text": p["message"], "kind": "teaching", "belief_id": p.get("belief_id")},
            actor=a.id,
            target=t.id,
        )
        ref = _act_ref(a)
        self.remember(a.id, "social", f'I taught {t.name}: "{p["message"]}"', 4, [ref])
        self.remember(t.id, "teaching", f'{a.name} taught me: "{p["message"]}"', 6, [ref, *refs])
        self._ok(a)

    def _fx_offer_exchange(self, a: Agent, p: dict[str, Any], elapsed: int, last: bool, _g: Any) -> None:
        st = self.state
        t = st.agents.get(p["to"])
        if t is None or not t.alive:
            self._fail(a, "they are gone")
            return
        if any(a.inventory.get(i, 0) < n for i, n in p["give"].items()):
            self._fail(a, "you no longer had the goods you offered")
            return
        oid = f"offer{st.next_counter('offer')}"
        offer = {
            "id": oid,
            "sender": a.id,
            "recipient": t.id,
            "give": dict(p["give"]),
            "receive": dict(p["receive"]),
            "created_tick": st.tick,
            "expires_tick": st.tick + self.settings.offer_ttl_ticks,
            "status": "open",
            "note": p.get("note", ""),
        }
        self.emit("offer_created", {"offer": offer}, actor=a.id, target=t.id)
        desc = _offer_text(a.name, t.name, p["give"], p["receive"])
        self.remember(a.id, "social", f"I offered {t.name} an exchange: {desc}.", 4, [oid])
        self.remember(t.id, "social", f'{a.name} offered me an exchange: {desc}. Note: "{p.get("note", "")}"', 5, [oid])
        self._ok(a, offer=oid)

    def _fx_respond_offer(self, a: Agent, p: dict[str, Any], elapsed: int, last: bool, _g: Any) -> None:
        st = self.state
        o = st.offers.get(p["offer_id"])
        if o is None or o.status != "open" or o.recipient != a.id:
            self._fail(a, "the offer was no longer open")
            return
        sender = st.agents.get(o.sender)
        status = "rejected"
        if p["response"] == "accept":
            ok = (
                sender is not None
                and sender.alive
                and chebyshev(sender.pos(), a.pos()) <= self.rules.physics.movement.hearing_radius
                and all(sender.inventory.get(i, 0) >= n for i, n in o.give.items())
                and all(a.inventory.get(i, 0) >= n for i, n in o.receive.items())
                and _fits(sender, o.receive, o.give, self.rules)
                and _fits(a, o.give, o.receive, self.rules)
            )
            status = "accepted" if ok else "failed"
        self.emit("offer_resolved", {"offer_id": o.id, "status": status, "by": a.id}, actor=a.id, target=o.sender)
        sname = self.name(o.sender)
        desc = _offer_text(sname, a.name, o.give, o.receive)
        verb = {
            "accepted": "accepted",
            "rejected": "declined",
            "failed": "tried to accept but could not complete",
        }
        self.remember(a.id, "social", f"I {verb[status]} {sname}'s exchange offer ({desc}).", 5, [o.id])
        if sender is not None and sender.alive:
            self.remember(sender.id, "social", f"{a.name} {verb[status]} my exchange offer ({desc}).", 5, [o.id])
        if status == "failed":
            self._fail(a, "one of you no longer had the goods or you were too far apart")
        else:
            self._ok(a, status=status)

    def _fx_form_group(self, a: Agent, p: dict[str, Any], elapsed: int, last: bool, _g: Any) -> None:
        st = self.state
        gid = f"group{st.next_counter('group')}"
        rules = dict(DEFAULT_RULES)
        rules["admission"] = p.get("admission", "open")
        rules["decision_rule"] = p.get("decision_rule", "majority")
        group = {
            "id": gid,
            "name": p["name"],
            "purpose": p.get("purpose", ""),
            "founder": a.id,
            "founded_tick": st.tick,
            "members": [a.id],
            "roles": {},
            "rules": rules,
            "invited": [],
            "dissolved_tick": None,
            "history": [{"tick": st.tick, "event": "founded", "agent": a.id}],
        }
        self.emit("group_formed", {"group": group}, actor=a.id)
        self.remember(
            a.id,
            "social",
            f'I founded a group called "{p["name"]}" ({gid}). Purpose: {p.get("purpose", "")}',
            6,
            [gid],
        )
        for o in self._hearers(a):
            self.emit(
                "notification",
                {
                    "kind": "group_news",
                    "group": gid,
                    "text": f'{a.name} founded a group called "{p["name"]}" ({gid}): {p.get("purpose", "")}',
                },
                actor=o.id,
            )
        self._ok(a, group=gid)

    def _fx_invite(self, a: Agent, p: dict[str, Any], elapsed: int, last: bool, _g: Any) -> None:
        g = self.state.groups.get(p["group"])
        t = self.state.agents.get(p["to"])
        if g is None or t is None or not t.alive or a.id not in g.members or t.id in g.members:
            self._fail(a, "the invitation could not be made")
            return
        self.emit("group_invited", {"group": g.id}, actor=a.id, target=t.id)
        self.remember(t.id, "social", f"{a.name} invited me to join {g.name} ({g.id}).", 5, [g.id])
        self._ok(a)

    def _fx_join_group(self, a: Agent, p: dict[str, Any], elapsed: int, last: bool, _g: Any) -> None:
        st = self.state
        g = st.groups.get(p["group"])
        if g is None or g.dissolved_tick is not None or a.id in g.members:
            self._fail(a, "you could not join")
            return
        admission = g.rules.get("admission", "open")
        if admission == "vote":
            pid = f"proposal{st.next_counter('proposal')}"
            hours = int(g.rules.get("proposal_hours", "48"))
            prop = {
                "id": pid,
                "group": g.id,
                "proposer": a.id,
                "kind": "admit",
                "payload": {"agent": a.id},
                "text": f"Admit {a.name} as a member",
                "created_tick": st.tick,
                "expires_tick": st.tick + hours,
                "votes": {},
                "status": "open",
            }
            self.emit("proposal_created", {"proposal": prop}, actor=a.id)
            self.remember(a.id, "social", f"I asked to join {g.name}; the members will vote ({pid}).", 5, [pid])
            self._ok(a, proposal=pid)
            return
        if admission == "invitation" and a.id not in g.invited:
            self._fail(a, f"{g.name} admits only invited people")
            return
        self.emit("member_joined", {"group": g.id}, actor=a.id)
        self.remember(a.id, "social", f"I joined {g.name} ({g.id}).", 6, [g.id])
        for m in g.members:
            if m != a.id and m in st.agents and st.agents[m].alive:
                self.remember(m, "social", f"{a.name} joined our group {g.name}.", 4, [g.id])
        self._ok(a)

    def _fx_leave_group(self, a: Agent, p: dict[str, Any], elapsed: int, last: bool, _g: Any) -> None:
        g = self.state.groups.get(p["group"])
        if g is None or a.id not in g.members:
            self._fail(a, "you were not a member")
            return
        others = [m for m in g.members if m != a.id]
        self.emit("member_left", {"group": g.id, "reason": "left"}, actor=a.id)
        self.remember(a.id, "social", f"I left {g.name}.", 6, [g.id])
        for m in others:
            if m in self.state.agents and self.state.agents[m].alive:
                self.remember(m, "social", f"{a.name} left our group {g.name}.", 5, [g.id])
        self._ok(a)

    def _fx_propose(self, a: Agent, p: dict[str, Any], elapsed: int, last: bool, _g: Any) -> None:
        st = self.state
        g = st.groups.get(p["group"])
        if g is None or g.dissolved_tick is not None or a.id not in g.members:
            self._fail(a, "you could not make the proposal")
            return
        pid = f"proposal{st.next_counter('proposal')}"
        hours = int(g.rules.get("proposal_hours", "48"))
        text = p.get("text") or f"{p['kind']} {proposal_payload(p)}"
        prop = {
            "id": pid,
            "group": g.id,
            "proposer": a.id,
            "kind": p["kind"],
            "payload": proposal_payload(p),
            "text": text,
            "created_tick": st.tick,
            "expires_tick": st.tick + hours,
            "votes": {a.id: "yes"},
            "status": "open",
        }
        self.emit("proposal_created", {"proposal": prop}, actor=a.id)
        self.remember(a.id, "social", f'I proposed to {g.name}: "{text}" ({pid}).', 5, [pid])
        self._ok(a, proposal=pid)

    def _fx_vote(self, a: Agent, p: dict[str, Any], elapsed: int, last: bool, _g: Any) -> None:
        prop = self.state.proposals.get(p["proposal"])
        if prop is None or prop.status != "open" or a.id in prop.votes:
            self._fail(a, "the vote could not be cast")
            return
        g = self.state.groups[prop.group]
        if a.id not in g.members:
            self._fail(a, "you are not a member")
            return
        self.emit("vote_cast", {"proposal": prop.id, "vote": p["vote"]}, actor=a.id)
        self.remember(a.id, "social", f'I voted {p["vote"]} on "{prop.text}" in {g.name}.', 4, [prop.id])
        self._ok(a)

    def _fx_dedicate_structure(self, a: Agent, p: dict[str, Any], elapsed: int, last: bool, _g: Any) -> None:
        s = self.state.structures.get(p["structure"])
        g = self.state.groups.get(p["group"])
        if s is None or g is None or s.claimant != a.id or s.owner_group is not None or a.id not in g.members:
            self._fail(a, "it could not be dedicated")
            return
        self.emit("structure_dedicated", {"structure": s.id, "group": g.id}, actor=a.id)
        self.remember(a.id, "social", f"I gave the {s.kind} at ({s.x},{s.y}) to {g.name}.", 6, [s.id, g.id])
        self._ok(a)

    def _fx_study(self, a: Agent, p: dict[str, Any], elapsed: int, last: bool, _g: Any) -> None:
        if not last or self.heritage is None:
            return
        recent = {r.split(":", 1)[1] for m in a.memories[-200:] for r in m.refs if r.startswith("passage:")}
        passage = self.heritage.select(p.get("topic", ""), recent)
        if passage is None:
            self._fail(a, "you found nothing new to study")
            return
        self.remember(
            a.id,
            "teaching",
            f'I studied a passage from the old teachings: "{passage["text"]}"',
            6,
            [f"passage:{passage['id']}"],
        )
        self._ok(a, passage=passage["id"])

    # -- post-hour ---------------------------------------------------------
    def _die(self, a: Agent, cause: str) -> None:
        pos = (a.x, a.y)
        witnesses = [
            o
            for o in self.state.living_agents()
            if o.id != a.id and chebyshev(o.pos(), pos) <= self.rules.physics.movement.vision_radius
        ]
        self.emit("agent_died", {"cause": cause, "x": pos[0], "y": pos[1]}, actor=a.id)
        for w in witnesses:
            self.remember(w.id, "observation", f"I saw {a.name} die ({cause}) at ({pos[0]},{pos[1]}).", 8, [a.id])
            self.emit("notification", {"kind": "death", "text": f"{a.name} has died ({cause}) nearby."}, actor=w.id)

    def _post_hour(self) -> None:
        st = self.state
        m = self.rules.physics.metabolism
        for a in st.living_agents():
            if a.health <= 0:
                cause = (
                    "dehydration"
                    if a.thirst >= m.thirst_damage_threshold
                    else "starvation"
                    if a.hunger >= m.hunger_damage_threshold
                    else "exposure"
                )
                self._die(a, cause)
        for a in st.living_agents():
            if not a.collapsed and a.energy <= m.collapse_energy:
                self.emit("agent_collapsed", {"reason": "exhaustion"}, actor=a.id)
                self.remember(a.id, "observation", "I collapsed from exhaustion.", 6)
            elif a.collapsed and a.energy >= m.collapse_wake_energy:
                self.emit("agent_woke", {}, actor=a.id)
                self.emit("notification", {"kind": "need", "text": "You woke up after collapsing."}, actor=a.id)
        for a in st.living_agents():
            before = self._needs_before.get(a.id)
            if before is None:
                continue
            for need, threshold, direction, text in NEED_ALERTS:
                prev, now = before[need], getattr(a, need)
                crossed = (prev < threshold <= now) if direction == "up" else (prev > threshold >= now)
                if crossed:
                    self.emit("notification", {"kind": "need", "need": need, "text": text}, actor=a.id)
        for a in st.living_agents():
            act = a.action
            if act is None:
                continue
            early = self._finish_early.get(a.id)
            if act.remaining <= 0 or early is not None:
                self._complete(a, early)
        for a in st.living_agents():
            if a.action is None and a.plan and not a.collapsed:
                self._start_next(a)
        for a in st.living_agents():
            if a.routine is not None and a.action is None and not a.plan and not a.collapsed:
                self._advance_routine(a)

    def _complete(self, a: Agent, early: str | None) -> None:
        act = a.action
        assert act is not None
        st = self.state
        kind, p = act.kind, act.params
        hours = st.tick - act.started_tick
        outcome = dict(self._outcomes.get(a.id, {"ok": True}))
        if early:
            outcome["ended"] = early
        gain: dict[str, int] = {}
        text, importance = None, 2
        if kind == "gather":
            got = act.progress.get("gathered", 0)
            outcome["gathered"] = got
            gain = _skill_gain(a, SKILL_FOR[p["resource"]], hours)
            text = f"I gathered {got} {p['resource']} at ({p['x']},{p['y']}) over {hours} hour(s)."
            if early == "depleted":
                text += f" The {p['resource']} there ran out."
            elif early == "full":
                text += " I could not carry any more."
        elif kind in ("move_to", "explore"):
            text = (
                f"I walked to ({a.x},{a.y})."
                if kind == "move_to"
                else f"I explored {p['direction']} and reached ({a.x},{a.y})."
            )
            importance = 2 if kind == "move_to" else 3
        elif kind == "cultivate":
            gain = _skill_gain(a, "farming", hours)
            plot = st.plots.get(p["tile"])
            stage = plot.stage if plot else "gone"
            text = f"I worked the soil at ({a.x},{a.y}) for {hours} hour(s); the plot is now {stage}."
            importance = 4 if stage == "growing" else 3
        elif kind == "harvest":
            gain = {"farming": 1} if outcome.get("amount") else {}
            text = (
                f"I harvested {outcome['amount']} food at ({a.x},{a.y})."
                if outcome.get("amount")
                else f"I worked at harvesting at ({a.x},{a.y}) for {hours} hour(s)."
            )
            importance = 4
        elif kind == "build":
            gain = _skill_gain(a, "building", hours)
            site = st.sites.get(act.progress["site"])
            text = (
                f"I worked {hours} hour(s) building a {p['structure']} at ({a.x},{a.y}) "
                f"({site.labor_done}/{site.labor_required} hours done)."
                if site
                else None
            )
            importance = 3
        elif kind == "drink":
            text = "I drank water." if outcome.get("ok") else f"I could not drink: {outcome.get('reason')}."
            importance = 1
        elif kind == "eat":
            text = (
                f"I ate {outcome.get('amount', 0)} food."
                if outcome.get("ok")
                else f"I could not eat: {outcome.get('reason')}."
            )
            importance = 1
        elif kind in ("rest", "sleep", "wait"):
            sheltered = bool(act.progress.get("shelter"))
            text = (
                f"I {'slept' if kind == 'sleep' else 'rested' if kind == 'rest' else 'waited'} for {hours} "
                f"hour(s){' in a shelter' if sheltered else ''}."
            )
            importance = 1
        elif kind == "give":
            text = (
                f"I gave {self.name(p['to'])} {p['amount']} {p['item']}."
                if outcome.get("ok")
                else f"I could not give {self.name(p['to'])} anything: {outcome.get('reason')}."
            )
            importance = 5
        elif kind in ("deposit", "withdraw", "pick_up"):
            verb = {"deposit": "stored", "withdraw": "took", "pick_up": "picked up"}[kind]
            text = (
                f"I {verb} {outcome.get('amount', p['amount'])} {p['item']}."
                if outcome.get("ok")
                else f"I could not do that: {outcome.get('reason')}."
            )
            importance = 3
        elif not outcome.get("ok", True):
            text = f"My attempt to {kind.replace('_', ' ')} failed: {outcome.get('reason')}."
            importance = 3
        self.emit(
            "action_completed",
            {
                "action_id": act.action_id,
                "kind": kind,
                "hours": hours,
                "outcome": outcome,
                "skill_gain": {k: v for k, v in gain.items() if v},
            },
            actor=a.id,
        )
        if text:
            self.remember(a.id, "action", text, importance, [act.action_id])


def _act_ref(a: Agent) -> str:
    """Deterministic reference to the action currently being performed (state-derived, sink-independent)."""
    return f"action:{a.action.action_id}" if a.action is not None else f"agent:{a.id}"


def _skill_gain(agent: Agent, skill: str, hours: int) -> dict[str, int]:
    """Learning by doing with diminishing returns (identical for every society)."""
    level = agent.skills.get(skill, 0)
    per = 4 if level < 50 else 8 if level < 80 else 16
    return {skill: hours // per} if hours >= per else {}


def _fits(agent: Agent, incoming: dict[str, int], outgoing: dict[str, int], rules: Rules) -> bool:
    carried = sum(agent.inventory.get(i, 0) for i in ITEMS)
    return carried + sum(incoming.values()) - sum(outgoing.values()) <= rules.physics.resources.carry_limit


def _offer_text(sender: str, recipient: str, give: dict[str, int], receive: dict[str, int]) -> str:
    g = ", ".join(f"{n} {i}" for i, n in sorted(give.items()) if n) or "nothing"
    r = ", ".join(f"{n} {i}" for i, n in sorted(receive.items()) if n) or "nothing"
    return f"{sender} gives {g}; {recipient} gives {r}"


__all__ = [
    "Decision",
    "DecisionRequest",
    "EngineSettings",
    "Heritage",
    "SocietySimulation",
    "shelter_with_room",
]
