"""Local perception: the only window an individual has onto the world.

``perceive`` builds a structured observation from authoritative state using
strictly agent-legitimate information:

* the agent's own body, possessions, skills, plans and inbox;
* tiles currently within vision radius (exact);
* the agent's subjective, possibly stale map (``agent.places`` and ``seen``);
* people currently within vision radius, plus the agent's own interaction
  history with them;
* the groups the agent belongs to.

It never exposes treatment labels, other societies, other agents' internal
states (needs, beliefs, memories), or tiles the agent has not seen.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from ethosutra.actions.validation import water_access
from ethosutra.agents.population import describe_personality
from ethosutra.simulation.observation import abundance_word, visible_tiles
from ethosutra.simulation.rules import Rules, chebyshev
from ethosutra.simulation.state import ITEMS, Agent, SocietyState
from ethosutra.world.terrain import TERRAIN_NAMES, Terrain


def need_word(kind: str, v: int) -> str:
    if kind in ("hunger", "thirst"):
        if v < 250:
            return "fine"
        if v < 450:
            return "mild"
        if v < 650:
            return "strong"
        if v < 850:
            return "severe"
        return "critical"
    if v >= 750:
        return "good"
    if v >= 500:
        return "fair"
    if v >= 250:
        return "low"
    return "very low"


def skill_word(v: int) -> str:
    return "expert" if v >= 75 else "skilled" if v >= 50 else "competent" if v >= 30 else "novice"


@dataclass
class Observation:
    agent_id: str
    data: dict[str, Any] = field(default_factory=dict)


def drinking_spots(state: SocietyState, agent: Agent, limit: int = 3) -> list[tuple[int, int, int]]:
    """Nearest known tiles (from the agent's own map) where one can drink."""
    spots = []
    wells = {(s.x, s.y) for s in state.structures.values() if s.kind == "well"}
    for idx in agent.seen:
        x, y = state.tile_xy(idx)
        if int(state.terrain[y, x]) == Terrain.WATER:
            continue
        near_water = False
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                nx, ny = x + dx, y + dy
                if (
                    state.in_bounds(nx, ny)
                    and state.tile_index(nx, ny) in agent.seen
                    and int(state.terrain[ny, nx]) == Terrain.WATER
                ):
                    near_water = True
        if near_water or ((x, y) in wells and f"structure:{_well_id(state, x, y)}" in agent.places):
            spots.append((chebyshev((x, y), agent.pos()), y * state.width + x, x, y))
    spots.sort()
    return [(d, x, y) for d, _, x, y in spots[:limit]]


def _well_id(state: SocietyState, x: int, y: int) -> str:
    for sid, s in state.structures.items():
        if s.kind == "well" and s.x == x and s.y == y:
            return sid
    return ""


def perceive(
    state: SocietyState, agent: Agent, rules: Rules, *, max_places: int = 12, max_people: int = 12
) -> Observation:
    tick = state.tick
    mv = rules.physics.movement
    pos = agent.pos()
    here_code = int(state.terrain[pos[1], pos[0]])
    age = rules.age_years(agent.birth_tick, tick)
    hour = rules.hour_of(tick)
    obs: dict[str, Any] = {
        "time": {
            "day": rules.day_of(tick) + 1,
            "hour": hour,
            "season": rules.season_name(tick),
            "is_night": rules.is_night(tick),
            "year": rules.year_of(tick) + 1,
            "weather": [s["kind"] for s in state.active_shocks],
        },
        "self": {
            "id": agent.id,
            "name": agent.name,
            "age": age,
            "sex": agent.sex,
            "personality": describe_personality(agent.personality),
            "health": agent.health,
            "hunger": agent.hunger,
            "thirst": agent.thirst,
            "energy": agent.energy,
            "health_word": need_word("health", agent.health),
            "hunger_word": need_word("hunger", agent.hunger),
            "thirst_word": need_word("thirst", agent.thirst),
            "energy_word": need_word("energy", agent.energy),
            "inventory": {i: agent.inventory.get(i, 0) for i in ITEMS},
            "carry_limit": rules.physics.resources.carry_limit,
            "skills": {k: skill_word(v) for k, v in sorted(agent.skills.items())},
            "x": pos[0],
            "y": pos[1],
            "terrain_here": TERRAIN_NAMES[here_code],
            "goal": agent.goal,
            "current_action": None,
            "plan": [dict(s) for s in agent.plan],
            "routine": None,
        },
    }
    if agent.routine is not None:
        r = agent.routine
        obs["self"]["routine"] = {
            "name": r["name"],
            "steps": [dict(s) for s in r["steps"]],
            "cycles_done": r["cycles_done"],
            "repeat": r["repeat"],
            "hours_left": max(0, r["adopted_tick"] + r["max_hours"] - tick),
            "stop_when": [dict(c) for c in r["stop_when"]],
            "interrupt_when": [dict(c) for c in r["interrupt_when"]],
        }
    if agent.action is not None:
        obs["self"]["current_action"] = {
            "kind": agent.action.kind,
            "params": agent.action.params,
            "hours_left": agent.action.remaining,
        }
    # --- what is here and in view -------------------------------------------
    here: dict[str, Any] = {
        "food": abundance_word(int(state.food[pos[1], pos[0]]), int(state.food_cap[pos[1], pos[0]])),
        "food_units": int(state.food[pos[1], pos[0]]),
        "wood_units": int(state.wood[pos[1], pos[0]]),
        "stone_units": int(state.stone[pos[1], pos[0]]),
        "can_drink": False,
        "ground_items": {k: v for k, v in state.ground.get(state.tile_index(*pos), {}).items() if v},
        "structures": [],
        "sites": [],
        "plot": None,
    }
    here["can_drink"] = water_access(state, *pos)
    for s in state.structures_at(*pos):
        entry: dict[str, Any] = {
            "id": s.id,
            "kind": s.kind,
            "claimant": _nm(state, s.claimant),
            "group": s.owner_group,
        }
        if s.kind == "storehouse":
            entry["store"] = {k: v for k, v in s.store.items() if v}
        here["structures"].append(entry)
    for sid, site in sorted(state.sites.items()):
        if (site.x, site.y) == pos:
            here["sites"].append(
                {
                    "id": sid,
                    "kind": site.kind,
                    "labor": f"{site.labor_done}/{site.labor_required}",
                    "initiator": _nm(state, site.initiator),
                }
            )
    plot = state.plots.get(state.tile_index(*pos))
    if plot is not None:
        here["plot"] = {
            "stage": plot.stage,
            "planter": _nm(state, plot.planter),
            "labor": plot.labor,
            "growth_days": plot.growth_days,
        }
    adjacent_food: list[dict[str, Any]] = []
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            nx, ny = pos[0] + dx, pos[1] + dy
            if (dx or dy) and state.in_bounds(nx, ny):
                f = int(state.food[ny, nx])
                if f > 0:
                    adjacent_food.append(
                        {
                            "x": nx,
                            "y": ny,
                            "terrain": TERRAIN_NAMES[int(state.terrain[ny, nx])],
                            "food": abundance_word(f, int(state.food_cap[ny, nx])),
                            "units": f,
                        }
                    )
    here["adjacent_food"] = sorted(adjacent_food, key=lambda e: (-e["units"], e["y"], e["x"]))[:4]
    obs["here"] = here
    view: dict[str, int] = {}
    for tx, ty in visible_tiles(state, pos[0], pos[1], mv.vision_radius):
        name = TERRAIN_NAMES[int(state.terrain[ty, tx])]
        view[name] = view.get(name, 0) + 1
    obs["view_terrain_counts"] = view
    # --- remembered places -----------------------------------------------------
    places = []
    for key, p in agent.places.items():
        d = chebyshev((p["x"], p["y"]), pos)
        days_ago = rules.day_of(tick) - rules.day_of(p.get("last_seen", 0))
        places.append(
            {
                **{k: v for k, v in p.items() if k != "last_seen"},
                "distance": d,
                "seen_days_ago": days_ago,
                "key": key,
            }
        )
    places.sort(key=lambda e: (e["distance"], e["key"]))
    # keep a mix: nearest places of each kind first
    chosen: list[dict[str, Any]] = []
    kinds: dict[str, int] = {}
    for e in places:
        k = e["kind"]
        if kinds.get(k, 0) < 3:
            chosen.append(e)
            kinds[k] = kinds.get(k, 0) + 1
        if len(chosen) >= max_places:
            break
    obs["known_places"] = chosen
    obs["drinking_spots"] = [{"x": x, "y": y, "distance": d} for d, x, y in drinking_spots(state, agent)]
    obs["explored_tiles"] = len(agent.seen)
    obs["world_size"] = [state.width, state.height]
    # --- people ------------------------------------------------------------------
    people = []
    for other in state.living_agents():
        if other.id == agent.id:
            continue
        d = chebyshev(other.pos(), pos)
        if d > mv.vision_radius:
            continue
        rel = agent.relationships.get(other.id)
        appearance = (
            "looks healthy" if other.health >= 700 else "looks unwell" if other.health >= 350 else "looks very weak"
        )
        people.append(
            {
                "id": other.id,
                "name": other.name,
                "distance": d,
                "x": other.x,
                "y": other.y,
                "doing": _doing(other),
                "appearance": appearance,
                "can_hear_you": d <= mv.hearing_radius,
                "within_reach": d <= mv.interaction_radius,
                "history": rel.to_dict() if rel else None,
            }
        )
    people.sort(key=lambda e: (e["distance"], e["id"]))
    obs["people_nearby"] = people[:max_people]
    obs["dead_known"] = sorted({o.name for o in state.agents.values() if not o.alive and o.id in agent.relationships})
    # --- inbox ---------------------------------------------------------------------
    obs["inbox"] = [dict(m) for m in agent.inbox[-12:]]
    # --- groups ----------------------------------------------------------------------
    groups = []
    for gid in agent.groups:
        g = state.groups.get(gid)
        if g is None or g.dissolved_tick is not None:
            continue
        open_props = [
            {
                "id": p.id,
                "kind": p.kind,
                "text": p.text,
                "proposer": _nm(state, p.proposer),
                "votes": {_nm(state, k): v for k, v in sorted(p.votes.items())},
                "you_voted": agent.id in p.votes,
                "closes_in_hours": p.expires_tick - tick,
            }
            for _, p in sorted(state.proposals.items())
            if p.group == gid and p.status == "open"
        ]
        stores = [
            {"id": s.id, "x": s.x, "y": s.y, "store": {k: v for k, v in s.store.items() if v}}
            for _, s in sorted(state.structures.items())
            if s.owner_group == gid
        ]
        groups.append(
            {
                "id": gid,
                "name": g.name,
                "purpose": g.purpose,
                "members": [_nm(state, m) for m in g.members],
                "roles": {_nm(state, k): v for k, v in sorted(g.roles.items())},
                "rules": dict(sorted(g.rules.items())),
                "open_proposals": open_props,
                "storehouses": stores,
                "founder": _nm(state, g.founder),
            }
        )
    obs["groups"] = groups
    known_groups = []
    for gid, g in sorted(state.groups.items()):
        if (
            g.dissolved_tick is None
            and gid not in agent.groups
            and any(gid in str(m.get("group", "")) or gid in str(m.get("text", "")) for m in agent.inbox)
        ):
            known_groups.append({"id": gid, "name": g.name, "admission": g.rules.get("admission")})
    obs["other_groups_heard_of"] = known_groups
    obs["my_open_offers"] = [
        {"id": o.id, "to": _nm(state, o.recipient), "give": o.give, "receive": o.receive}
        for _, o in sorted(state.offers.items())
        if o.sender == agent.id and o.status == "open"
    ]
    obs["offers_to_me"] = [
        {
            "id": o.id,
            "from": _nm(state, o.sender),
            "from_id": o.sender,
            "they_give": o.give,
            "they_want": o.receive,
            "note": o.note,
            "expires_in_hours": o.expires_tick - tick,
        }
        for _, o in sorted(state.offers.items())
        if o.recipient == agent.id and o.status == "open"
    ]
    return Observation(agent_id=agent.id, data=obs)


def _nm(state: SocietyState, agent_id: str | None) -> str:
    if agent_id and agent_id in state.agents:
        a = state.agents[agent_id]
        return f"{a.name} ({a.id})"
    return "unknown"


def _doing(a: Agent) -> str:
    if a.collapsed:
        return "lying collapsed"
    if a.action is None:
        return "standing idle"
    k = a.action.kind
    p = a.action.params
    return {
        "move_to": "walking",
        "explore": "walking",
        "gather": f"gathering {p.get('resource', '')}",
        "drink": "drinking",
        "eat": "eating",
        "rest": "resting",
        "sleep": "sleeping",
        "wait": "waiting",
        "give": "handing something over",
        "talk": "talking",
        "teach": "talking",
        "cultivate": "working the soil",
        "harvest": "harvesting",
        "build": f"building a {p.get('structure', '')}",
        "study": "studying",
    }.get(k, k.replace("_", " "))
