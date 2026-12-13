"""Derived daily statistics (non-authoritative; recomputable from events)."""

from __future__ import annotations

from typing import Any

from ethosutra.simulation.rules import Rules
from ethosutra.simulation.state import ITEMS, SocietyState


def gini(values: list[int]) -> float | None:
    """Gini coefficient of non-negative holdings; None when undefined (no holdings)."""
    xs = sorted(v for v in values if v >= 0)
    n = len(xs)
    total = sum(xs)
    if n == 0 or total == 0:
        return None
    cum = 0
    for i, x in enumerate(xs, start=1):
        cum += i * x
    return (2 * cum) / (n * total) - (n + 1) / n


def daily_stats(state: SocietyState, rules: Rules) -> dict[str, Any]:
    living = state.living_agents()
    n = len(living)

    def mean(attr: str) -> float | None:
        return round(sum(getattr(a, attr) for a in living) / n, 1) if n else None

    wealth = [sum(a.inventory.get(i, 0) for i in ITEMS) for a in living]
    food_held = [a.inventory.get("food", 0) for a in living]
    active_groups = [g for g in state.groups.values() if g.dissolved_tick is None and g.members]
    met = rules.physics.metabolism
    return {
        "tick": state.tick,
        "alive": n,
        "dead": sum(1 for a in state.agents.values() if not a.alive),
        "mean_health": mean("health"),
        "mean_hunger": mean("hunger"),
        "mean_thirst": mean("thirst"),
        "mean_energy": mean("energy"),
        "max_hunger": max((a.hunger for a in living), default=None),
        "max_thirst": max((a.thirst for a in living), default=None),
        # living agents whose hunger or thirst is at a level that damages health (daily sample)
        "agents_in_need_damage": sum(
            1 for a in living if a.hunger >= met.hunger_damage_threshold or a.thirst >= met.thirst_damage_threshold
        ),
        "food_held": sum(food_held),
        "wood_held": sum(a.inventory.get("wood", 0) for a in living),
        "stone_held": sum(a.inventory.get("stone", 0) for a in living),
        "stored_food": sum(s.store.get("food", 0) for s in state.structures.values()),
        "wealth_gini": None if (g := gini(wealth)) is None else round(g, 4),
        "food_gini": None if (g2 := gini(food_held)) is None else round(g2, 4),
        "structures": {
            k: sum(1 for s in state.structures.values() if s.kind == k)
            for k in sorted({s.kind for s in state.structures.values()})
        },
        "plots": {
            k: sum(1 for p in state.plots.values() if p.stage == k)
            for k in sorted({p.stage for p in state.plots.values()})
        },
        "active_groups": len(active_groups),
        "group_members": sum(len(g.members) for g in active_groups),
        "open_proposals": sum(1 for p in state.proposals.values() if p.status == "open"),
        "beliefs_held": sum(len(a.beliefs) for a in living),
        "explored_tiles_mean": round(sum(len(a.seen) for a in living) / n, 1) if n else None,
        "world_food": int(state.food.sum()),
        "world_wood": int(state.wood.sum()),
        "season": rules.season_name(state.tick),
        "shocks": [s["kind"] for s in state.active_shocks],
    }
