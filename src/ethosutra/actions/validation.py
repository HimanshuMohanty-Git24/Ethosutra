"""Semantic validation and preparation of action steps against authoritative state.

``prepare_step`` is called by the engine at the moment a step is about to
start (never earlier), so stale plans are always re-checked. It returns either
a ``Prepared`` action (duration, exertion, initial progress and any start
events) or a ``Rejection`` with a human-readable reason. It never mutates
state.
"""

from __future__ import annotations

import heapq
from dataclasses import dataclass, field
from typing import Any

from pydantic import ValidationError

from ethosutra.actions.schemas import action_to_dict, parse_action
from ethosutra.institutions.grammar import validate_proposal, validate_rule
from ethosutra.simulation.rules import Rules, chebyshev
from ethosutra.simulation.state import ITEMS, Agent, SocietyState
from ethosutra.world.terrain import Terrain

DIRECTIONS: dict[str, tuple[int, int]] = {
    "north": (0, -1),
    "south": (0, 1),
    "east": (1, 0),
    "west": (-1, 0),
    "northeast": (1, -1),
    "northwest": (-1, -1),
    "southeast": (1, 1),
    "southwest": (-1, 1),
}

SOCIAL_LIGHT = {
    "talk",
    "offer_exchange",
    "respond_offer",
    "form_group",
    "invite",
    "join_group",
    "leave_group",
    "propose",
    "vote",
    "dedicate_structure",
    "teach",
    "give",
    "pick_up",
    "deposit",
    "withdraw",
    "eat",
    "drink",
}

MAX_OPEN_OFFERS_PER_AGENT = 3
MAX_OPEN_PROPOSALS_PER_GROUP = 5
MAX_GROUPS_FOUNDED = 3


@dataclass(frozen=True)
class Prepared:
    kind: str
    params: dict[str, Any]
    duration: int
    exertion: str
    progress: dict[str, Any] = field(default_factory=dict)
    start_events: tuple[tuple[str, dict[str, Any]], ...] = ()


@dataclass(frozen=True)
class Rejection:
    reason: str
    stage: str = "semantic"  # schema | semantic


def find_path(
    state: SocietyState, rules: Rules, start: tuple[int, int], goal: tuple[int, int], max_len: int
) -> list[tuple[int, int]] | None:
    """Deterministic Dijkstra over traversal costs; ties broken by tile index."""
    if start == goal:
        return []
    w = state.width
    sx, sy = start
    gx, gy = goal
    if not state.in_bounds(gx, gy) or rules.step_cost(int(state.terrain[gy, gx])) is None:
        return None
    start_i, goal_i = sy * w + sx, gy * w + gx
    dist = {start_i: 0}
    prev: dict[int, int] = {}
    heap = [(0, start_i)]
    while heap:
        d, i = heapq.heappop(heap)
        if i == goal_i:
            break
        if d > dist.get(i, 1 << 60):
            continue
        x, y = i % w, i // w
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dx == 0 and dy == 0:
                    continue
                nx, ny = x + dx, y + dy
                if not state.in_bounds(nx, ny):
                    continue
                c = rules.step_cost(int(state.terrain[ny, nx]))
                if c is None:
                    continue
                ni = ny * w + nx
                nd = d + c
                if nd < dist.get(ni, 1 << 60) or (nd == dist.get(ni) and i < prev.get(ni, 1 << 60)):
                    dist[ni] = nd
                    prev[ni] = i
                    heapq.heappush(heap, (nd, ni))
    if goal_i not in dist:
        return None
    path = []
    cur = goal_i
    while cur != start_i:
        path.append((cur % w, cur // w))
        cur = prev[cur]
    path.reverse()
    if len(path) > max_len:
        return None
    return path


def path_costs(state: SocietyState, rules: Rules, path: list[tuple[int, int]]) -> list[int]:
    """Cumulative arrival times (ticks) for each step of ``path``."""
    out, t = [], 0
    for x, y in path:
        c = rules.step_cost(int(state.terrain[y, x]))
        assert c is not None
        t += c
        out.append(t)
    return out


def carried(agent: Agent) -> int:
    return sum(agent.inventory.get(i, 0) for i in ITEMS)


def shelter_with_room(state: SocietyState, rules: Rules, x: int, y: int) -> str | None:
    for s in state.structures_at(x, y):
        if s.kind != "shelter":
            continue
        cap = rules.physics.construction.structures["shelter"].capacity
        used = sum(
            1
            for a in state.agents.values()
            if a.alive and a.action is not None and a.action.progress.get("shelter") == s.id
        )
        if used < cap:
            return s.id
    return None


def water_access(state: SocietyState, x: int, y: int) -> bool:
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            nx, ny = x + dx, y + dy
            if state.in_bounds(nx, ny) and int(state.terrain[ny, nx]) == Terrain.WATER:
                return True
    return any(s.kind == "well" for s in state.structures_at(x, y))


def _living_other(state: SocietyState, agent: Agent, other: str) -> Agent | Rejection:
    if other == agent.id:
        return Rejection("you cannot target yourself")
    target = state.agents.get(other)
    if target is None:
        # Accept names as a convenience if unambiguous among known people.
        matches = [a for a in state.agents.values() if a.name.lower() == other.lower()]
        if len(matches) == 1:
            target = matches[0]
    if target is None:
        return Rejection(f"there is no person called {other!r}")
    if not target.alive:
        return Rejection(f"{target.name} has died")
    if target.id == agent.id:
        return Rejection("you cannot target yourself")
    return target


def _group_store_access(state: SocietyState, agent: Agent, structure_id: str) -> str | None:
    s = state.structures[structure_id]
    if s.owner_group is None:
        if s.claimant != agent.id:
            owner = state.agents[s.claimant].name if s.claimant in state.agents else "someone else"
            return f"this storehouse belongs to {owner} and is locked"
        return None
    g = state.groups.get(s.owner_group)
    if g is None or g.dissolved_tick is not None:
        return None if s.claimant == agent.id else "the group that owned this storehouse no longer exists"
    access = g.rules.get("store_access", "any_member")
    if agent.id not in g.members:
        return f"only members of {g.name} may take from this storehouse"
    if access == "any_member":
        return None
    if access == "by_proposal":
        return f"{g.name}'s rule says goods are only released by an adopted allocation proposal"
    if access.startswith("role:"):
        role = access.split(":", 1)[1]
        if g.roles.get(agent.id, "").lower() != role.lower():
            return f"{g.name}'s rule says only the {role} may take goods"
        return None
    return None


def prepare_step(
    state: SocietyState, rules: Rules, agent: Agent, raw: dict[str, Any], *, heritage_available: bool = True
) -> Prepared | Rejection:
    try:
        action = parse_action(raw)
    except ValidationError as exc:
        first = exc.errors()[0]
        loc = ".".join(str(p) for p in first.get("loc", ()))
        return Rejection(f"malformed action ({loc}: {first.get('msg', 'invalid')})", stage="schema")
    p = action_to_dict(action)
    kind = p["type"]
    mv = rules.physics.movement
    res = rules.physics.resources
    pos = agent.pos()

    if agent.collapsed:
        return Rejection("you are unconscious from exhaustion")

    if kind in ("move_to", "explore"):
        if kind == "move_to":
            dest = (p["x"], p["y"])
            if not state.in_bounds(*dest):
                return Rejection("that location is outside the known world")
            if state.tile_index(*dest) not in agent.seen:
                return Rejection("you have never seen that place; explore to discover new places")
        else:
            dx, dy = DIRECTIONS[p["direction"]]
            dest = pos
            for step in range(p["distance"], 0, -1):
                tx = min(max(pos[0] + dx * step, 0), state.width - 1)
                ty = min(max(pos[1] + dy * step, 0), state.height - 1)
                if rules.step_cost(int(state.terrain[ty, tx])) is not None and (tx, ty) != pos:
                    dest = (tx, ty)
                    break
            if dest == pos:
                return Rejection(f"you cannot go further {p['direction']} from here")
            p = {**p, "x": dest[0], "y": dest[1]}
        if dest == pos:
            return Rejection("you are already there")
        if rules.step_cost(int(state.terrain[dest[1], dest[0]])) is None:
            return Rejection("you cannot walk onto water")
        path = find_path(state, rules, pos, dest, mv.max_path_length)
        if path is None:
            return Rejection("there is no walkable route to that place")
        cum = path_costs(state, rules, path)
        return Prepared(kind, p, cum[-1], "moderate", {"path": [list(s) for s in path], "arrive": cum, "steps": 0})

    if kind == "gather":
        tx, ty = (p.get("x", pos[0]), p.get("y", pos[1]))
        if not state.in_bounds(tx, ty) or chebyshev((tx, ty), pos) > mv.interaction_radius:
            return Rejection("you can only gather from where you stand or an adjacent tile")
        stock = int(getattr(state, p["resource"])[ty, tx])
        if stock <= 0:
            return Rejection(f"there is no {p['resource']} to gather there")
        if carried(agent) >= res.carry_limit:
            return Rejection(f"you cannot carry more (limit {res.carry_limit} units)")
        exertion = "moderate" if p["resource"] == "food" else "heavy"
        return Prepared(kind, {**p, "x": tx, "y": ty}, p["hours"], exertion, {"gathered": 0})

    if kind == "drink":
        if not water_access(state, *pos):
            return Rejection("there is no water here; stand next to water or at a well")
        return Prepared(kind, p, 1, "light")

    if kind == "eat":
        if agent.inventory.get("food", 0) < p["amount"]:
            return Rejection(f"you have only {agent.inventory.get('food', 0)} food")
        return Prepared(kind, p, 1, "light")

    if kind in ("rest", "sleep", "wait"):
        shelter = shelter_with_room(state, rules, *pos)
        progress = {"shelter": shelter} if shelter else {}
        exertion = "sleep" if kind == "sleep" else "rest"
        return Prepared(kind, p, p["hours"], exertion, progress)

    if kind == "give":
        target = _living_other(state, agent, p["to"])
        if isinstance(target, Rejection):
            return target
        if chebyshev(target.pos(), pos) > mv.interaction_radius:
            return Rejection(f"{target.name} is too far away to hand things to")
        if agent.inventory.get(p["item"], 0) < p["amount"]:
            return Rejection(f"you have only {agent.inventory.get(p['item'], 0)} {p['item']}")
        if carried(target) + p["amount"] > res.carry_limit:
            return Rejection(f"{target.name} cannot carry that much more")
        return Prepared(kind, {**p, "to": target.id}, 1, "light")

    if kind == "pick_up":
        pile = state.ground.get(state.tile_index(*pos), {})
        if pile.get(p["item"], 0) < p["amount"]:
            return Rejection(f"there are only {pile.get(p['item'], 0)} {p['item']} on the ground here")
        if carried(agent) + p["amount"] > res.carry_limit:
            return Rejection(f"you cannot carry that much (limit {res.carry_limit} units)")
        return Prepared(kind, p, 1, "light")

    if kind == "cultivate":
        code = int(state.terrain[pos[1], pos[0]])
        if rules.terrain_name(code) not in rules.physics.farming.yield_by_terrain:
            return Rejection("this ground cannot be farmed (needs fertile land or grassland)")
        tile = state.tile_index(*pos)
        plot = state.plots.get(tile)
        start_events: tuple[tuple[str, dict[str, Any]], ...] = ()
        if plot is None:
            start_events = (("plot_started", {"tile": tile}),)
        elif plot.stage != "tilling":
            return Rejection(f"the plot here is already {plot.stage}")
        return Prepared(kind, {**p, "tile": tile}, p["hours"], "heavy", {"tile": tile}, start_events)

    if kind == "harvest":
        tile = state.tile_index(*pos)
        plot = state.plots.get(tile)
        if plot is None or plot.stage != "mature":
            return Rejection("there is no ripe crop here")
        hours = min(p["hours"], max(1, rules.physics.farming.harvest_labor_hours - plot.harvest_labor))
        return Prepared(kind, {**p, "tile": tile, "hours": hours}, hours, "moderate", {"tile": tile})

    if kind == "build":
        spec = rules.physics.construction.structures[p["structure"]]
        code = int(state.terrain[pos[1], pos[0]])
        if code == Terrain.WATER:
            return Rejection("you cannot build on water")
        group_id = p.get("for_group")
        if group_id is not None:
            g = state.groups.get(group_id)
            if g is None or g.dissolved_tick is not None or agent.id not in g.members:
                return Rejection("you can only build for a group you belong to")
        existing = [
            s for _, s in sorted(state.sites.items()) if s.x == pos[0] and s.y == pos[1] and s.kind == p["structure"]
        ]
        if existing:
            site = existing[0]
            remaining = site.labor_required - site.labor_done
            hours = max(1, min(p["hours"], remaining))
            return Prepared(kind, {**p, "hours": hours}, hours, "heavy", {"site": site.id})
        if any(s.kind == p["structure"] for s in state.structures_at(*pos)):
            return Rejection(f"there is already a {p['structure']} here")
        if agent.inventory.get("wood", 0) < spec.wood or agent.inventory.get("stone", 0) < spec.stone:
            return Rejection(f"a {p['structure']} needs {spec.wood} wood and {spec.stone} stone in your hands")
        site_id = f"site{state.next_counter('site')}"
        materials = {"food": 0, "wood": spec.wood, "stone": spec.stone}
        site_rec = {
            "id": site_id,
            "kind": p["structure"],
            "x": pos[0],
            "y": pos[1],
            "started_tick": state.tick,
            "initiator": agent.id,
            "labor_required": spec.labor_hours,
            "labor_done": 0,
            "contributors": {},
            "materials": materials,
            "owner_group": group_id,
        }
        hours = min(p["hours"], spec.labor_hours)
        return Prepared(
            kind,
            {**p, "hours": hours},
            hours,
            "heavy",
            {"site": site_id},
            (("site_started", {"site": site_rec}),),
        )

    if kind in ("deposit", "withdraw"):
        stores = [s for s in state.structures_at(*pos) if s.kind == "storehouse"]
        if not stores:
            return Rejection("there is no storehouse here")
        s = stores[0]
        if kind == "deposit":
            if agent.inventory.get(p["item"], 0) < p["amount"]:
                return Rejection(f"you have only {agent.inventory.get(p['item'], 0)} {p['item']}")
            cap = rules.physics.construction.structures["storehouse"].capacity
            if sum(s.store.values()) + p["amount"] > cap:
                return Rejection("the storehouse is full")
        else:
            denied = _group_store_access(state, agent, s.id)
            if denied:
                return Rejection(denied)
            if s.store.get(p["item"], 0) < p["amount"]:
                return Rejection(f"the storehouse holds only {s.store.get(p['item'], 0)} {p['item']}")
            if carried(agent) + p["amount"] > res.carry_limit:
                return Rejection(f"you cannot carry that much (limit {res.carry_limit} units)")
        return Prepared(kind, {**p, "structure": s.id}, 1, "light")

    if kind in ("talk", "teach"):
        if kind == "talk" and p["to"].lower() in ("everyone", "all", "all nearby"):
            listeners = [
                a for a in state.living_agents() if a.id != agent.id and chebyshev(a.pos(), pos) <= mv.hearing_radius
            ]
            if not listeners:
                return Rejection("nobody is close enough to hear you")
            return Prepared(kind, {**p, "to": "everyone"}, 1, "light")
        target = _living_other(state, agent, p["to"])
        if isinstance(target, Rejection):
            return target
        if chebyshev(target.pos(), pos) > mv.hearing_radius:
            return Rejection(f"{target.name} is too far away to hear you")
        if kind == "teach" and p.get("belief_id") and p["belief_id"] not in agent.beliefs:
            return Rejection("you do not hold that belief")
        return Prepared(kind, {**p, "to": target.id}, 1, "light")

    if kind == "offer_exchange":
        target = _living_other(state, agent, p["to"])
        if isinstance(target, Rejection):
            return target
        if chebyshev(target.pos(), pos) > mv.hearing_radius:
            return Rejection(f"{target.name} is too far away to trade with")
        give = {k: v for k, v in p["give"].items() if v > 0}
        receive = {k: v for k, v in p["receive"].items() if v > 0}
        if not give and not receive:
            return Rejection("an exchange must involve some goods")
        for item, n in give.items():
            if agent.inventory.get(item, 0) < n:
                return Rejection(f"you cannot offer {n} {item}; you have {agent.inventory.get(item, 0)}")
        open_offers = sum(1 for o in state.offers.values() if o.sender == agent.id and o.status == "open")
        if open_offers >= MAX_OPEN_OFFERS_PER_AGENT:
            return Rejection("you already have several offers waiting for answers")
        return Prepared(kind, {**p, "to": target.id, "give": give, "receive": receive}, 1, "light")

    if kind == "respond_offer":
        o = state.offers.get(p["offer_id"])
        if o is None or o.recipient != agent.id:
            return Rejection("no such offer was made to you")
        if o.status != "open":
            return Rejection(f"that offer is no longer open ({o.status})")
        return Prepared(kind, p, 1, "light")

    if kind == "form_group":
        founded = sum(1 for g in state.groups.values() if g.founder == agent.id and g.dissolved_tick is None)
        if founded >= MAX_GROUPS_FOUNDED:
            return Rejection("you already lead several groups")
        if any(g.name.lower() == p["name"].lower() and g.dissolved_tick is None for g in state.groups.values()):
            return Rejection("a group with that name already exists")
        return Prepared(kind, p, 1, "light")

    if kind in ("invite", "join_group", "leave_group", "propose", "dedicate_structure"):
        g = state.groups.get(p["group"])
        if g is None:
            matches = [
                x for x in state.groups.values() if x.name.lower() == p["group"].lower() and x.dissolved_tick is None
            ]
            g = matches[0] if len(matches) == 1 else None
        if g is None or g.dissolved_tick is not None:
            return Rejection("there is no such active group")
        p = {**p, "group": g.id}
        if kind == "invite":
            if agent.id not in g.members:
                return Rejection("only members can invite people")
            target = _living_other(state, agent, p["to"])
            if isinstance(target, Rejection):
                return target
            if target.id in g.members:
                return Rejection(f"{target.name} is already a member")
            if chebyshev(target.pos(), pos) > mv.hearing_radius:
                return Rejection(f"{target.name} is too far away to invite")
            return Prepared(kind, {**p, "to": target.id}, 1, "light")
        if kind == "join_group":
            if agent.id in g.members:
                return Rejection("you are already a member")
            near = [
                m
                for m in g.members
                if m in state.agents
                and state.agents[m].alive
                and chebyshev(state.agents[m].pos(), pos) <= mv.hearing_radius
            ]
            if not near:
                return Rejection(f"no member of {g.name} is nearby to accept you")
            admission = g.rules.get("admission", "open")
            if admission == "invitation" and agent.id not in g.invited:
                return Rejection(f"{g.name} admits only invited people")
            return Prepared(kind, p, 1, "light")
        if kind == "leave_group":
            if agent.id not in g.members:
                return Rejection("you are not a member")
            return Prepared(kind, p, 1, "light")
        if kind == "dedicate_structure":
            struct = state.structures.get(p["structure"])
            if struct is None:
                return Rejection("no such structure")
            if struct.claimant != agent.id:
                return Rejection("only the person who built it can dedicate it")
            if struct.owner_group is not None:
                return Rejection("it already belongs to a group")
            if agent.id not in g.members:
                return Rejection("you can only dedicate it to a group you belong to")
            return Prepared(kind, p, 1, "light")
        # propose
        if agent.id not in g.members:
            return Rejection("only members can make proposals")
        open_props = sum(1 for x in state.proposals.values() if x.group == g.id and x.status == "open")
        if open_props >= MAX_OPEN_PROPOSALS_PER_GROUP:
            return Rejection("the group already has many open proposals")
        problem = validate_proposal(state, g, p)
        if problem:
            return Rejection(problem)
        return Prepared(kind, p, 1, "light")

    if kind == "vote":
        prop = state.proposals.get(p["proposal"])
        if prop is None or prop.status != "open":
            return Rejection("there is no such open proposal")
        g = state.groups[prop.group]
        if agent.id not in g.members:
            return Rejection("only members can vote")
        if agent.id in prop.votes:
            return Rejection("you have already voted on this proposal")
        return Prepared(kind, p, 1, "light")

    if kind == "study":
        if not heritage_available:
            return Rejection("there are no texts available to study")
        return Prepared(kind, p, 2, "light")

    return Rejection(f"unknown action {kind!r}", stage="schema")


__all__ = ["DIRECTIONS", "Prepared", "Rejection", "find_path", "prepare_step", "validate_rule"]
