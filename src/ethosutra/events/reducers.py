"""Deterministic event reducers: the only code permitted to mutate SocietyState.

``apply_event(state, event, rules)`` must be a pure function of the prior
state, the event and the (immutable) rules. Reducers never consume random
numbers and never consult wall-clock time. Any randomness is realized by the
engine and recorded in the event payload.

Reducers raise ``ReducerError`` on payloads that are inconsistent with the
current state: this detects corrupted or out-of-order event streams during
replay instead of silently diverging.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

import numpy as np

from ethosutra.events.model import Event
from ethosutra.simulation.observation import observe
from ethosutra.simulation.rules import Rules
from ethosutra.simulation.state import (
    ITEMS,
    ActionInstance,
    Agent,
    Belief,
    ConstructionSite,
    FarmPlot,
    Group,
    Memory,
    Offer,
    Proposal,
    Relationship,
    SocietyState,
    Structure,
    chain_digest,
    empty_inventory,
)


class ReducerError(RuntimeError):
    pass


Reducer = Callable[[SocietyState, Event, Rules], None]
REDUCERS: dict[str, Reducer] = {}


def reducer(name: str) -> Callable[[Reducer], Reducer]:
    def deco(fn: Reducer) -> Reducer:
        REDUCERS[name] = fn
        return fn

    return deco


def apply_event(state: SocietyState, event: Event, rules: Rules) -> None:
    fn = REDUCERS.get(event.type)
    if fn is None:
        raise ReducerError(f"no reducer for event type {event.type!r}")
    if event.type != "world_initialized" and not state.initialized:
        raise ReducerError("event applied before world_initialized")
    fn(state, event, rules)


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------


def _agent(state: SocietyState, agent_id: str | None, *, alive: bool = True) -> Agent:
    if agent_id is None or agent_id not in state.agents:
        raise ReducerError(f"unknown agent {agent_id!r}")
    a = state.agents[agent_id]
    if alive and not a.alive:
        raise ReducerError(f"agent {agent_id} is not alive")
    return a


def _take(inv: dict[str, int], item: str, amount: int, who: str) -> None:
    if item not in ITEMS:
        raise ReducerError(f"unknown item {item!r}")
    if amount < 0 or inv.get(item, 0) < amount:
        raise ReducerError(f"{who} lacks {amount} {item} (has {inv.get(item, 0)})")
    inv[item] = inv.get(item, 0) - amount


def _put(inv: dict[str, int], item: str, amount: int) -> None:
    if item not in ITEMS:
        raise ReducerError(f"unknown item {item!r}")
    if amount < 0:
        raise ReducerError("negative amount")
    inv[item] = inv.get(item, 0) + amount


def _ledger(state: SocietyState, item: str, side: str, kind: str, amount: int) -> None:
    if amount == 0:
        return
    book = state.ledger[item][side]
    book[kind] = book.get(kind, 0) + amount


def _bump(state: SocietyState, counter: str) -> None:
    state.counters[counter] = state.counters.get(counter, 0) + 1


def _rel(agent: Agent, other: str, tick: int) -> Relationship:
    r = agent.relationships.get(other)
    if r is None:
        r = Relationship(other=other, first_met_tick=tick)
        agent.relationships[other] = r
    r.last_interaction_tick = tick
    return r


def _clamp(v: int, lo: int = 0, hi: int = 1000) -> int:
    return lo if v < lo else hi if v > hi else v


def _sheltered(state: SocietyState, agent: Agent) -> bool:
    if agent.action is None:
        return False
    sid = agent.action.progress.get("shelter")
    return bool(sid) and sid in state.structures


def _shock_active(state: SocietyState, kind: str) -> dict[str, Any] | None:
    for s in state.active_shocks:
        if s["kind"] == kind:
            return s
    return None


# ---------------------------------------------------------------------------
# world & environment
# ---------------------------------------------------------------------------


@reducer("world_initialized")
def _world_initialized(state: SocietyState, ev: Event, rules: Rules) -> None:
    if state.initialized:
        raise ReducerError("world already initialized")
    p = ev.payload
    w, h = p["width"], p["height"]
    state.width, state.height = w, h
    state.terrain = np.array(p["terrain"], dtype=np.uint8).reshape((h, w))
    state.food = np.array(p["food"], dtype=np.int64).reshape((h, w))
    state.food_cap = np.array(p["food_cap"], dtype=np.int64).reshape((h, w))
    state.wood = np.array(p["wood"], dtype=np.int64).reshape((h, w))
    state.wood_cap = np.array(p["wood_cap"], dtype=np.int64).reshape((h, w))
    state.stone = np.array(p["stone"], dtype=np.int64).reshape((h, w))
    state.spawn = (p["spawn"][0], p["spawn"][1])
    state.config_hash = p["physics_hash"]
    state.tick = ev.tick
    state.initialized = True
    state.ledger["food"]["initial"] += int(state.food.sum())
    state.ledger["wood"]["initial"] += int(state.wood.sum())
    state.ledger["stone"]["initial"] += int(state.stone.sum())


@reducer("agent_created")
def _agent_created(state: SocietyState, ev: Event, rules: Rules) -> None:
    d = ev.payload["agent"]
    if d["id"] in state.agents:
        raise ReducerError(f"duplicate agent {d['id']}")
    agent = Agent.from_dict(d)
    if not state.in_bounds(agent.x, agent.y):
        raise ReducerError("agent created out of bounds")
    state.agents[agent.id] = agent
    for item, n in agent.inventory.items():
        state.ledger[item]["initial"] += n
    observe(state, agent, rules)


@reducer("day_started")
def _day_started(state: SocietyState, ev: Event, rules: Rules) -> None:
    res = rules.physics.resources
    seasons = rules.physics.seasons
    season = rules.season_index(state.tick)
    mult = seasons.food_regen_multiplier_permille[season]
    drought = _shock_active(state, "drought")
    if drought:
        mult = mult * (1000 - drought["severity"]) // 1000
    stock, cap = state.food, state.food_cap
    has_cap = cap > 0
    safe_cap = np.where(has_cap, cap, 1)
    regen = (res.food_regen_permille * stock * (cap - stock)) // (safe_cap * 1000)
    regen = np.where(has_cap & (stock < cap), np.maximum(regen, res.food_regen_floor), 0)
    regen = regen * mult // 1000
    new = np.minimum(cap, stock + regen)
    new = np.where(has_cap, new, stock)
    added = int((new - stock).sum())
    state.food = new.astype(np.int64)
    _ledger(state, "food", "sources", "regeneration", added)
    wood_new = np.where(
        state.wood < state.wood_cap,
        np.minimum(state.wood_cap, state.wood + res.wood_regen_per_day),
        state.wood,
    )
    _ledger(state, "wood", "sources", "regrowth", int((wood_new - state.wood).sum()))
    state.wood = wood_new.astype(np.int64)
    grows = seasons.crop_growth[season]
    farming = rules.physics.farming
    for _, plot in sorted(state.plots.items()):
        if plot.stage == "growing" and grows:
            plot.growth_days += 1
            if plot.growth_days >= farming.growth_days:
                plot.stage = "mature"
                plot.mature_tick = state.tick
        elif (
            plot.stage == "mature"
            and plot.mature_tick is not None
            and rules.day_of(state.tick) - rules.day_of(plot.mature_tick) > farming.expiry_days_after_mature
        ):
            plot.stage = "failed"  # an unharvested crop rots
    for agent in state.agents.values():
        agent.decisions_today = 0


@reducer("hour_elapsed")
def _hour_elapsed(state: SocietyState, ev: Event, rules: Rules) -> None:
    if ev.payload["tick"] != state.tick:
        raise ReducerError(f"hour_elapsed for tick {ev.payload['tick']} but state is at {state.tick}")
    m = rules.physics.metabolism
    seasons = rules.physics.seasons
    night = rules.is_night(state.tick)
    cold = (seasons.cold_nights[rules.season_index(state.tick)] and night) or (
        _shock_active(state, "harsh_winter") is not None and night
    )
    storm = _shock_active(state, "storm") is not None
    for _, agent in sorted(state.agents.items()):
        if not agent.alive:
            continue
        exertion = "sleep" if agent.collapsed else (agent.action.exertion if agent.action else "rest")
        rates = rules.exertion(exertion)
        sheltered = _sheltered(state, agent)
        exposed_cold = cold and not sheltered
        energy_delta = rates.energy
        if exertion == "sleep" and exposed_cold:
            energy_delta //= m.exposure_sleep_energy_divisor
        agent.energy = _clamp(agent.energy + energy_delta)
        agent.hunger = _clamp(agent.hunger + rates.hunger, 0, m.need_max)
        agent.thirst = _clamp(agent.thirst + rates.thirst, 0, m.need_max)
        damage = 0
        if agent.hunger > m.hunger_damage_threshold:
            damage += max(1, (agent.hunger - m.hunger_damage_threshold) // m.hunger_damage_divisor)
        if agent.thirst > m.thirst_damage_threshold:
            damage += max(1, (agent.thirst - m.thirst_damage_threshold) // m.thirst_damage_divisor)
        if exposed_cold:
            damage += m.cold_damage_per_hour
        if storm and not sheltered:
            damage += m.storm_damage_per_hour
        if damage:
            agent.health = _clamp(agent.health - damage)
        elif agent.hunger <= m.recovery_max_hunger and agent.thirst <= m.recovery_max_thirst:
            rec = m.recovery_sleep_per_hour if exertion == "sleep" else m.recovery_awake_per_hour
            cap = rules.max_health(rules.age_years(agent.birth_tick, state.tick))
            agent.health = min(cap, agent.health + rec) if agent.health < cap else agent.health
        if agent.action is not None and agent.action.remaining > 0:
            agent.action.remaining -= 1
    state.tick += 1


@reducer("shock_started")
def _shock_started(state: SocietyState, ev: Event, rules: Rules) -> None:
    p = ev.payload
    if _shock_active(state, p["kind"]):
        raise ReducerError(f"shock {p['kind']} already active")
    state.active_shocks.append(
        {
            "kind": p["kind"],
            "severity": p["severity"],
            "start_day": p["start_day"],
            "end_day": p["end_day"],
            "id": p["id"],
        }
    )
    state.active_shocks.sort(key=lambda s: (s["kind"], s["id"]))


@reducer("shock_ended")
def _shock_ended(state: SocietyState, ev: Event, rules: Rules) -> None:
    before = len(state.active_shocks)
    state.active_shocks = [s for s in state.active_shocks if s["id"] != ev.payload["id"]]
    if len(state.active_shocks) != before - 1:
        raise ReducerError("ended an inactive shock")


@reducer("items_spoiled")
def _items_spoiled(state: SocietyState, ev: Event, rules: Rules) -> None:
    p = ev.payload
    kind, holder, item, amount = p["holder_kind"], p["holder"], p["item"], p["amount"]
    if kind == "agent":
        _take(_agent(state, holder).inventory, item, amount, holder)
    elif kind == "structure":
        _take(state.structures[holder].store, item, amount, holder)
    elif kind == "ground":
        pile = state.ground[int(holder)]
        _take(pile, item, amount, f"ground {holder}")
        if not any(pile.values()):
            del state.ground[int(holder)]
    else:
        raise ReducerError(f"bad holder kind {kind}")
    _ledger(state, item, "sinks", "spoilage", amount)


@reducer("plot_failed")
def _plot_failed(state: SocietyState, ev: Event, rules: Rules) -> None:
    plot = state.plots[ev.payload["tile"]]
    plot.stage = "failed"


@reducer("structure_damaged")
def _structure_damaged(state: SocietyState, ev: Event, rules: Rules) -> None:
    s = state.structures[ev.payload["structure"]]
    s.condition = max(0, s.condition - ev.payload["damage"])


# ---------------------------------------------------------------------------
# biology
# ---------------------------------------------------------------------------


@reducer("agent_died")
def _agent_died(state: SocietyState, ev: Event, rules: Rules) -> None:
    a = _agent(state, ev.actor)
    a.alive = False
    a.death_tick = state.tick
    a.death_cause = ev.payload["cause"]
    a.action = None
    a.plan = []
    a.inbox = []
    # Belongings remain where the person died (no inheritance rule is imposed).
    if any(a.inventory.values()):
        idx = state.tile_index(a.x, a.y)
        pile = state.ground.setdefault(idx, empty_inventory())
        for item in ITEMS:
            pile[item] = pile.get(item, 0) + a.inventory.get(item, 0)
        a.inventory = empty_inventory()
    for g in state.groups.values():
        if a.id in g.members:
            g.members.remove(a.id)
            g.roles.pop(a.id, None)
    for o in state.offers.values():
        if o.status == "open" and a.id in (o.sender, o.recipient):
            o.status = "failed"


@reducer("agent_collapsed")
def _agent_collapsed(state: SocietyState, ev: Event, rules: Rules) -> None:
    a = _agent(state, ev.actor)
    a.collapsed = True
    a.action = None
    a.plan = []


@reducer("agent_woke")
def _agent_woke(state: SocietyState, ev: Event, rules: Rules) -> None:
    a = _agent(state, ev.actor)
    a.collapsed = False


# ---------------------------------------------------------------------------
# cognition & actions
# ---------------------------------------------------------------------------


@reducer("decision_made")
def _decision_made(state: SocietyState, ev: Event, rules: Rules) -> None:
    a = _agent(state, ev.actor)
    p = ev.payload
    if p.get("replace_plan", True):
        a.plan = [dict(s) for s in p["plan"]]
    if p.get("goal") is not None:
        a.goal = p["goal"]
    consumed = p.get("inbox_consumed", 0)
    a.inbox = a.inbox[consumed:]
    a.decisions_today += 1
    a.last_decision_tick = state.tick
    _bump(state, "decision")


@reducer("action_started")
def _action_started(state: SocietyState, ev: Event, rules: Rules) -> None:
    a = _agent(state, ev.actor)
    if a.action is not None:
        raise ReducerError(f"{a.id} already has an action")
    act = ActionInstance.from_dict(ev.payload["action"])
    a.action = act
    if ev.payload.get("from_plan") and a.plan:
        a.plan.pop(0)
    a.seq += 1


@reducer("action_rejected")
def _action_rejected(state: SocietyState, ev: Event, rules: Rules) -> None:
    a = _agent(state, ev.actor)
    if ev.payload.get("from_plan"):
        a.plan = []
    a.inbox.append(
        {
            "kind": "rejection",
            "tick": state.tick,
            "action": ev.payload["step"].get("type", "?"),
            "reason": ev.payload["reason"],
        }
    )


@reducer("action_completed")
def _action_completed(state: SocietyState, ev: Event, rules: Rules) -> None:
    a = _agent(state, ev.actor)
    if a.action is None or a.action.action_id != ev.payload["action_id"]:
        raise ReducerError(f"{a.id} completing unknown action {ev.payload['action_id']}")
    a.action = None
    for skill, gain in ev.payload.get("skill_gain", {}).items():
        a.skills[skill] = min(100, a.skills.get(skill, 0) + gain)
    observe(state, a, rules)


@reducer("action_interrupted")
def _action_interrupted(state: SocietyState, ev: Event, rules: Rules) -> None:
    a = _agent(state, ev.actor)
    if a.action is None or a.action.action_id != ev.payload["action_id"]:
        raise ReducerError(f"{a.id} interrupting unknown action")
    a.action = None
    if ev.payload.get("clear_plan"):
        a.plan = []
    observe(state, a, rules)


@reducer("notification")
def _notification(state: SocietyState, ev: Event, rules: Rules) -> None:
    a = _agent(state, ev.actor)
    a.inbox.append({**ev.payload, "tick": state.tick})


# ---------------------------------------------------------------------------
# agent-authored routines
# ---------------------------------------------------------------------------


@reducer("routine_adopted")
def _routine_adopted(state: SocietyState, ev: Event, rules: Rules) -> None:
    a = _agent(state, ev.actor)
    r = dict(ev.payload["routine"])
    r["steps"] = [dict(s) for s in r["steps"]]
    r["stop_when"] = [dict(c) for c in r["stop_when"]]
    r["interrupt_when"] = [dict(c) for c in r["interrupt_when"]]
    a.routine = r
    a.seq += 1


@reducer("routine_cycle_started")
def _routine_cycle_started(state: SocietyState, ev: Event, rules: Rules) -> None:
    a = _agent(state, ev.actor)
    if a.routine is None or a.routine["id"] != ev.payload["routine_id"]:
        raise ReducerError(f"{a.id} has no routine {ev.payload['routine_id']}")
    if a.plan:
        raise ReducerError(f"{a.id} starts a routine cycle with a plan pending")
    a.routine["cycles_done"] = int(ev.payload["cycle"])
    a.plan = [dict(s) for s in a.routine["steps"]]


@reducer("routine_ended")
def _routine_ended(state: SocietyState, ev: Event, rules: Rules) -> None:
    a = _agent(state, ev.actor)
    if a.routine is None or a.routine["id"] != ev.payload["routine_id"]:
        raise ReducerError(f"{a.id} ends unknown routine {ev.payload['routine_id']}")
    a.routine = None


# ---------------------------------------------------------------------------
# physical effects
# ---------------------------------------------------------------------------


@reducer("moved")
def _moved(state: SocietyState, ev: Event, rules: Rules) -> None:
    a = _agent(state, ev.actor)
    x, y = ev.payload["to"]
    if not state.in_bounds(x, y) or rules.step_cost(int(state.terrain[y, x])) is None:
        raise ReducerError(f"illegal move to {(x, y)}")
    if max(abs(x - a.x), abs(y - a.y)) != 1:
        raise ReducerError("moves must be single steps")
    a.x, a.y = x, y
    if a.action is not None:
        a.action.progress["steps"] = a.action.progress.get("steps", 0) + 1
    observe(state, a, rules)


@reducer("gathered")
def _gathered(state: SocietyState, ev: Event, rules: Rules) -> None:
    a = _agent(state, ev.actor)
    p = ev.payload
    x, y, res, amount = p["x"], p["y"], p["resource"], p["amount"]
    grid = getattr(state, res)
    if int(grid[y, x]) < amount or amount < 0:
        raise ReducerError(f"tile {(x, y)} lacks {amount} {res}")
    grid[y, x] -= amount
    _put(a.inventory, res, amount)
    if a.action is not None:
        a.action.progress["gathered"] = a.action.progress.get("gathered", 0) + amount


@reducer("consumed")
def _consumed(state: SocietyState, ev: Event, rules: Rules) -> None:
    a = _agent(state, ev.actor)
    item, amount = ev.payload["item"], ev.payload["amount"]
    if item != "food":
        raise ReducerError("only food can be consumed")
    _take(a.inventory, item, amount, a.id)
    a.hunger = _clamp(a.hunger - amount * rules.physics.resources.food_hunger_relief)
    _ledger(state, item, "sinks", "consumption", amount)


@reducer("drank")
def _drank(state: SocietyState, ev: Event, rules: Rules) -> None:
    a = _agent(state, ev.actor)
    a.thirst = _clamp(a.thirst - ev.payload["relief"])


@reducer("transferred")
def _transferred(state: SocietyState, ev: Event, rules: Rules) -> None:
    p = ev.payload
    giver = _agent(state, p["from"])
    receiver = _agent(state, p["to"])
    _take(giver.inventory, p["item"], p["amount"], giver.id)
    _put(receiver.inventory, p["item"], p["amount"])
    if p["kind"] == "gift":
        _rel(giver, receiver.id, state.tick).gifts_given += p["amount"]
        _rel(receiver, giver.id, state.tick).gifts_received += p["amount"]


@reducer("deposited")
def _deposited(state: SocietyState, ev: Event, rules: Rules) -> None:
    a = _agent(state, ev.actor)
    s = state.structures[ev.payload["structure"]]
    _take(a.inventory, ev.payload["item"], ev.payload["amount"], a.id)
    _put(s.store, ev.payload["item"], ev.payload["amount"])


@reducer("withdrew")
def _withdrew(state: SocietyState, ev: Event, rules: Rules) -> None:
    a = _agent(state, ev.actor)
    s = state.structures[ev.payload["structure"]]
    _take(s.store, ev.payload["item"], ev.payload["amount"], s.id)
    _put(a.inventory, ev.payload["item"], ev.payload["amount"])


@reducer("picked_up")
def _picked_up(state: SocietyState, ev: Event, rules: Rules) -> None:
    a = _agent(state, ev.actor)
    tile = ev.payload["tile"]
    pile = state.ground.get(tile)
    if pile is None:
        raise ReducerError("nothing on the ground there")
    _take(pile, ev.payload["item"], ev.payload["amount"], f"ground {tile}")
    _put(a.inventory, ev.payload["item"], ev.payload["amount"])
    if not any(pile.values()):
        del state.ground[tile]


@reducer("site_started")
def _site_started(state: SocietyState, ev: Event, rules: Rules) -> None:
    a = _agent(state, ev.actor)
    site = ConstructionSite.from_dict(ev.payload["site"])
    if site.id in state.sites or site.id in state.structures:
        raise ReducerError("duplicate site id")
    for item, n in site.materials.items():
        _take(a.inventory, item, n, a.id)
    state.sites[site.id] = site
    _bump(state, "site")


@reducer("labor_contributed")
def _labor_contributed(state: SocietyState, ev: Event, rules: Rules) -> None:
    _agent(state, ev.actor)
    site = state.sites[ev.payload["site"]]
    hours = ev.payload["hours"]
    site.labor_done += hours
    site.contributors[ev.actor or ""] = site.contributors.get(ev.actor or "", 0) + hours


@reducer("structure_completed")
def _structure_completed(state: SocietyState, ev: Event, rules: Rules) -> None:
    site = state.sites.pop(ev.payload["site"])
    if site.labor_done < site.labor_required:
        raise ReducerError("structure completed before labor finished")
    sid = ev.payload["structure_id"]
    spec = rules.physics.construction.structures[site.kind]
    state.structures[sid] = Structure(
        id=sid,
        kind=site.kind,
        x=site.x,
        y=site.y,
        built_tick=state.tick,
        builders=sorted(site.contributors),
        claimant=site.initiator,
        owner_group=site.owner_group,
    )
    _ = spec
    for item, n in site.materials.items():
        _ledger(state, item, "sinks", "construction", n)
    _bump(state, "structure")


@reducer("plot_started")
def _plot_started(state: SocietyState, ev: Event, rules: Rules) -> None:
    _agent(state, ev.actor)
    tile = ev.payload["tile"]
    if tile in state.plots:
        raise ReducerError("plot already exists")
    x, y = state.tile_xy(tile)
    state.plots[tile] = FarmPlot(
        tile=tile,
        x=x,
        y=y,
        planter=ev.actor or "",
        stage="tilling",
        labor=0,
        growth_days=0,
        planted_tick=state.tick,
    )


@reducer("plot_labor")
def _plot_labor(state: SocietyState, ev: Event, rules: Rules) -> None:
    _agent(state, ev.actor)
    plot = state.plots[ev.payload["tile"]]
    if ev.payload["phase"] == "planting":
        plot.labor += ev.payload["hours"]
        if plot.stage == "tilling" and plot.labor >= rules.physics.farming.planting_labor_hours:
            plot.stage = "growing"
    else:
        plot.harvest_labor += ev.payload["hours"]


@reducer("plot_harvested")
def _plot_harvested(state: SocietyState, ev: Event, rules: Rules) -> None:
    a = _agent(state, ev.actor)
    plot = state.plots.pop(ev.payload["tile"])
    if plot.stage != "mature":
        raise ReducerError("harvesting an immature plot")
    amount = ev.payload["amount"]
    room = max(0, rules.physics.resources.carry_limit - sum(a.inventory.get(i, 0) for i in ITEMS))
    kept = min(amount, room)
    _put(a.inventory, "food", kept)
    if amount > kept:  # what cannot be carried is left on the ground at the plot
        pile = state.ground.setdefault(plot.tile, empty_inventory())
        pile["food"] = pile.get("food", 0) + (amount - kept)
    _ledger(state, "food", "sources", "harvest", amount)


# ---------------------------------------------------------------------------
# social & economic
# ---------------------------------------------------------------------------


@reducer("message_sent")
def _message_sent(state: SocietyState, ev: Event, rules: Rules) -> None:
    sender = _agent(state, ev.actor)
    p = ev.payload
    for rid in p["recipients"]:
        r = _agent(state, rid)
        r.inbox.append(
            {
                "kind": "message",
                "from": sender.id,
                "from_name": sender.name,
                "text": p["text"],
                "tick": state.tick,
                "audience": len(p["recipients"]),
            }
        )
        _rel(r, sender.id, state.tick).messages_received += 1
        _rel(sender, rid, state.tick).messages_sent += 1


@reducer("offer_created")
def _offer_created(state: SocietyState, ev: Event, rules: Rules) -> None:
    o = Offer.from_dict(ev.payload["offer"])
    if o.id in state.offers:
        raise ReducerError("duplicate offer")
    state.offers[o.id] = o
    _bump(state, "offer")
    sender = _agent(state, o.sender)
    recipient = _agent(state, o.recipient)
    recipient.inbox.append(
        {
            "kind": "offer",
            "offer_id": o.id,
            "from": sender.id,
            "from_name": sender.name,
            "give": dict(o.give),
            "receive": dict(o.receive),
            "note": o.note,
            "tick": state.tick,
        }
    )
    _rel(recipient, sender.id, state.tick)
    _rel(sender, recipient.id, state.tick)


@reducer("offer_resolved")
def _offer_resolved(state: SocietyState, ev: Event, rules: Rules) -> None:
    o = state.offers[ev.payload["offer_id"]]
    if o.status != "open":
        raise ReducerError(f"offer {o.id} already {o.status}")
    status = ev.payload["status"]
    o.status = status
    if status == "accepted":
        sender = _agent(state, o.sender)
        recipient = _agent(state, o.recipient)
        for item, n in o.give.items():
            _take(sender.inventory, item, n, sender.id)
            _put(recipient.inventory, item, n)
        for item, n in o.receive.items():
            _take(recipient.inventory, item, n, recipient.id)
            _put(sender.inventory, item, n)
        _rel(sender, recipient.id, state.tick).exchanges += 1
        _rel(recipient, sender.id, state.tick).exchanges += 1
    elif status == "rejected":
        if o.sender in state.agents and state.agents[o.sender].alive:
            _rel(state.agents[o.sender], o.recipient, state.tick).offers_rejected_by_them += 1
        if o.recipient in state.agents and state.agents[o.recipient].alive:
            _rel(state.agents[o.recipient], o.sender, state.tick).offers_rejected_by_me += 1
    if o.sender in state.agents and state.agents[o.sender].alive and status in ("accepted", "rejected"):
        state.agents[o.sender].inbox.append(
            {
                "kind": "offer_result",
                "offer_id": o.id,
                "status": status,
                "by": o.recipient,
                "tick": state.tick,
            }
        )


# ---------------------------------------------------------------------------
# memory & beliefs
# ---------------------------------------------------------------------------


@reducer("memory_recorded")
def _memory_recorded(state: SocietyState, ev: Event, rules: Rules) -> None:
    a = _agent(state, ev.actor, alive=False)
    mem = Memory.from_dict(ev.payload["memory"])
    a.memories.append(mem)
    a.memory_digest = chain_digest(a.memory_digest, mem.to_dict())
    a.seq += 1


@reducer("belief_formed")
def _belief_formed(state: SocietyState, ev: Event, rules: Rules) -> None:
    a = _agent(state, ev.actor)
    b = Belief.from_dict(ev.payload["belief"])
    if b.id in a.beliefs:
        raise ReducerError("duplicate belief id")
    a.beliefs[b.id] = b
    a.seq += 1


@reducer("belief_revised")
def _belief_revised(state: SocietyState, ev: Event, rules: Rules) -> None:
    a = _agent(state, ev.actor)
    p = ev.payload
    b = a.beliefs[p["belief_id"]]
    b.revisions.append(
        {
            "tick": state.tick,
            "previous_statement": b.statement,
            "previous_status": b.status,
            "reason": p.get("reason", ""),
        }
    )
    b.statement = p.get("statement") or b.statement
    b.status = p.get("status") or b.status
    b.supporting.extend(p.get("supporting", []))
    b.contradicting.extend(p.get("contradicting", []))
    if "conviction" in p:
        b.conviction = p["conviction"]


# ---------------------------------------------------------------------------
# institutions
# ---------------------------------------------------------------------------


@reducer("group_formed")
def _group_formed(state: SocietyState, ev: Event, rules: Rules) -> None:
    g = Group.from_dict(ev.payload["group"])
    if g.id in state.groups:
        raise ReducerError("duplicate group")
    state.groups[g.id] = g
    for m in g.members:
        member = _agent(state, m)
        if g.id not in member.groups:
            member.groups.append(g.id)
    _bump(state, "group")


@reducer("group_invited")
def _group_invited(state: SocietyState, ev: Event, rules: Rules) -> None:
    g = state.groups[ev.payload["group"]]
    target = _agent(state, ev.target)
    if target.id not in g.invited:
        g.invited.append(target.id)
    target.inbox.append(
        {"kind": "invitation", "group": g.id, "group_name": g.name, "from": ev.actor, "tick": state.tick}
    )


@reducer("member_joined")
def _member_joined(state: SocietyState, ev: Event, rules: Rules) -> None:
    g = state.groups[ev.payload["group"]]
    a = _agent(state, ev.actor)
    if a.id in g.members:
        raise ReducerError("already a member")
    g.members.append(a.id)
    g.members.sort()
    if a.id in g.invited:
        g.invited.remove(a.id)
    a.groups.append(g.id)
    g.history.append({"tick": state.tick, "event": "joined", "agent": a.id})


@reducer("member_left")
def _member_left(state: SocietyState, ev: Event, rules: Rules) -> None:
    g = state.groups[ev.payload["group"]]
    a = _agent(state, ev.actor)
    if a.id not in g.members:
        raise ReducerError("not a member")
    g.members.remove(a.id)
    g.roles.pop(a.id, None)
    if g.id in a.groups:
        a.groups.remove(g.id)
    g.history.append({"tick": state.tick, "event": ev.payload.get("reason", "left"), "agent": a.id})
    if not g.members and g.dissolved_tick is None:
        g.dissolved_tick = state.tick


@reducer("proposal_created")
def _proposal_created(state: SocietyState, ev: Event, rules: Rules) -> None:
    p = Proposal.from_dict(ev.payload["proposal"])
    if p.id in state.proposals:
        raise ReducerError("duplicate proposal")
    state.proposals[p.id] = p
    _bump(state, "proposal")
    g = state.groups[p.group]
    for m in g.members:
        if m != p.proposer and m in state.agents and state.agents[m].alive:
            state.agents[m].inbox.append(
                {
                    "kind": "proposal",
                    "proposal_id": p.id,
                    "group": g.id,
                    "group_name": g.name,
                    "from": p.proposer,
                    "text": p.text,
                    "tick": state.tick,
                }
            )


@reducer("vote_cast")
def _vote_cast(state: SocietyState, ev: Event, rules: Rules) -> None:
    p = state.proposals[ev.payload["proposal"]]
    if p.status != "open":
        raise ReducerError("voting on a closed proposal")
    p.votes[ev.actor or ""] = ev.payload["vote"]


@reducer("proposal_resolved")
def _proposal_resolved(state: SocietyState, ev: Event, rules: Rules) -> None:
    p = state.proposals[ev.payload["proposal"]]
    if p.status != "open":
        raise ReducerError("proposal already resolved")
    p.status = ev.payload["status"]
    g = state.groups[p.group]
    g.history.append({"tick": state.tick, "event": f"proposal {p.status}", "proposal": p.id, "kind": p.kind})
    if p.status != "adopted":
        return
    k, pl = p.kind, p.payload
    if k == "set_rule":
        g.rules[pl["rule"]] = pl["value"]
    elif k == "assign_role":
        if pl["agent"] in g.members:
            if pl["role"]:
                g.roles[pl["agent"]] = pl["role"]
            else:
                g.roles.pop(pl["agent"], None)
    elif k == "admit":
        target = state.agents.get(pl["agent"])
        if target is not None and target.alive and pl["agent"] not in g.members:
            g.members.append(pl["agent"])
            g.members.sort()
            target.groups.append(g.id)
            if pl["agent"] in g.invited:
                g.invited.remove(pl["agent"])
    elif k == "expel":
        target = state.agents.get(pl["agent"])
        if target is not None and pl["agent"] in g.members:
            g.members.remove(pl["agent"])
            g.roles.pop(pl["agent"], None)
            if g.id in target.groups:
                target.groups.remove(g.id)
    elif k == "dissolve":
        g.dissolved_tick = state.tick
        for m in list(g.members):
            if m in state.agents and g.id in state.agents[m].groups:
                state.agents[m].groups.remove(g.id)
        g.members = []
        g.roles = {}
    elif k == "allocate":
        s = state.structures[pl["structure"]]
        recipient = _agent(state, pl["agent"])
        _take(s.store, pl["item"], pl["amount"], s.id)
        _put(recipient.inventory, pl["item"], pl["amount"])
    elif k == "custom":
        pass  # recorded text-only resolution; no operational consequence by design
    else:
        raise ReducerError(f"unknown proposal kind {k}")


@reducer("structure_dedicated")
def _structure_dedicated(state: SocietyState, ev: Event, rules: Rules) -> None:
    s = state.structures[ev.payload["structure"]]
    g = state.groups[ev.payload["group"]]
    if s.owner_group is not None:
        raise ReducerError("structure already dedicated")
    s.owner_group = g.id
    g.history.append({"tick": state.tick, "event": "structure dedicated", "structure": s.id, "agent": ev.actor})
