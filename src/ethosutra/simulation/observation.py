"""Deterministic observation model: what an individual perceives and remembers.

Agents are not omniscient. Each agent maintains:

* ``seen``   – tile indices it has ever observed (terrain is static, so a seen
  tile's terrain is known exactly);
* ``places`` – a subjective map of notable places with the *observed* state at
  the time of observation (food abundance, structures, plots). Observations
  can become stale; the agent is never updated about places it cannot see.

Observation is applied by reducers (on creation and after each movement or
explicit look), so it is part of the event-sourced state and replays exactly.
"""

from __future__ import annotations

from ethosutra.simulation.rules import Rules
from ethosutra.simulation.state import Agent, SocietyState
from ethosutra.world.terrain import TERRAIN_NAMES, Terrain

REGION = 4  # coarse cell size used to cluster notable places

NOTABLE_TERRAIN = {
    Terrain.WATER: "water",
    Terrain.FOREST: "forest",
    Terrain.FERTILE: "fertile land",
    Terrain.MOUNTAIN: "rocky hills",
    Terrain.DEPOSIT: "stone outcrop",
}


def abundance_word(stock: int, cap: int) -> str:
    if cap <= 0 or stock <= 0:
        return "none"
    pm = stock * 1000 // cap
    if pm >= 650:
        return "plenty"
    if pm >= 300:
        return "some"
    return "scarce"


def visible_tiles(state: SocietyState, x: int, y: int, radius: int) -> list[tuple[int, int]]:
    out = []
    for ty in range(max(0, y - radius), min(state.height, y + radius + 1)):
        for tx in range(max(0, x - radius), min(state.width, x + radius + 1)):
            out.append((tx, ty))
    return out


def observe(state: SocietyState, agent: Agent, rules: Rules) -> None:
    """Update ``agent.seen`` and ``agent.places`` from its current position.

    Called only from reducers. Deterministic: iteration order is fixed and the
    representative tile of each place is the nearest qualifying tile (ties
    broken by tile index).
    """
    radius = rules.physics.movement.vision_radius
    ax, ay = agent.x, agent.y
    best: dict[str, tuple[int, int, dict[str, object]]] = {}
    for tx, ty in visible_tiles(state, ax, ay, radius):
        idx = state.tile_index(tx, ty)
        agent.seen.add(idx)
        code = int(state.terrain[ty, tx])
        dist = max(abs(tx - ax), abs(ty - ay))
        cell = f"{tx // REGION},{ty // REGION}"
        if code in NOTABLE_TERRAIN:
            key = f"{NOTABLE_TERRAIN[Terrain(code)]}@{cell}"
            info: dict[str, object] = {
                "kind": NOTABLE_TERRAIN[Terrain(code)],
                "x": tx,
                "y": ty,
                "terrain": TERRAIN_NAMES[code],
            }
            if code == Terrain.FOREST:
                info["wood"] = abundance_word(int(state.wood[ty, tx]), int(state.wood_cap[ty, tx]))
            cand = (dist, idx, info)
            if key not in best or cand[:2] < best[key][:2]:
                best[key] = cand
        cap = int(state.food_cap[ty, tx])
        stock = int(state.food[ty, tx])
        if cap > 0 and stock * 1000 // cap >= 300:
            key = f"food@{cell}"
            info = {
                "kind": "food source",
                "x": tx,
                "y": ty,
                "terrain": TERRAIN_NAMES[code],
                "food": abundance_word(stock, cap),
                "_stock": stock,
            }
            prev = best.get(key)
            # prefer the richest food tile in the cell, then nearest, then index
            if prev is None or (-stock, dist, idx) < (-int(prev[2].get("_stock", 0)), prev[0], prev[1]):  # type: ignore[call-overload]
                best[key] = (dist, idx, info)
    for key in sorted(best):
        _, _, info = best[key]
        info = {k: v for k, v in info.items() if not k.startswith("_")}
        info["last_seen"] = state.tick
        agent.places[key] = info
    # Food places in visible cells that no longer qualify are marked depleted.
    visible_cells = {f"{tx // REGION},{ty // REGION}" for tx, ty in visible_tiles(state, ax, ay, radius)}
    for key in sorted(agent.places):
        if key.startswith("food@") and key not in best and key.split("@", 1)[1] in visible_cells:
            px, py = agent.places[key]["x"], agent.places[key]["y"]
            if max(abs(px - ax), abs(py - ay)) <= radius:
                agent.places[key] = {**agent.places[key], "food": "depleted", "last_seen": state.tick}
    # Structures and plots in view.
    for sid, s in sorted(state.structures.items()):
        if max(abs(s.x - ax), abs(s.y - ay)) <= radius:
            agent.places[f"structure:{sid}"] = {
                "kind": s.kind,
                "x": s.x,
                "y": s.y,
                "id": sid,
                "last_seen": state.tick,
            }
    for sid, site in sorted(state.sites.items()):
        if max(abs(site.x - ax), abs(site.y - ay)) <= radius:
            agent.places[f"site:{sid}"] = {
                "kind": f"unfinished {site.kind}",
                "x": site.x,
                "y": site.y,
                "id": sid,
                "progress": f"{site.labor_done}/{site.labor_required}h",
                "last_seen": state.tick,
            }
        else:
            continue
    for tile, plot in sorted(state.plots.items()):
        if max(abs(plot.x - ax), abs(plot.y - ay)) <= radius:
            agent.places[f"plot@{tile}"] = {
                "kind": "farm plot",
                "x": plot.x,
                "y": plot.y,
                "stage": plot.stage,
                "planter": plot.planter,
                "last_seen": state.tick,
            }
    # Remove knowledge of structures/sites that visibly no longer exist.
    for key in sorted(agent.places):
        if key.startswith(("structure:", "site:")):
            sid = key.split(":", 1)[1]
            exists = sid in state.structures or sid in state.sites
            p = agent.places[key]
            if not exists and max(abs(p["x"] - ax), abs(p["y"] - ay)) <= radius:
                del agent.places[key]
        elif key.startswith("plot@"):
            tile = int(key.split("@", 1)[1])
            p = agent.places[key]
            if tile not in state.plots and max(abs(p["x"] - ax), abs(p["y"] - ay)) <= radius:
                del agent.places[key]
