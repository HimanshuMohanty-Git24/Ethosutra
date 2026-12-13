"""Agent-authored conditional routines (the "personal routine layer", V2 §13).

A routine is proposed by an individual in a decision reply. It is a small declarative object: a cycle of
1-4 ordinary actions that the engine repeats *without a new inference request* until a completion or
interruption condition holds, the cycle has run ``repeat`` times, or ``max_hours`` have passed. It is
never code: steps are the same validated action proposals as a plan, and conditions come from a fixed
vocabulary of integer comparisons on the agent's own state.

Every step is re-validated against authoritative state when it starts (as for any plan). Any rejected
step ends the routine; social input (messages, offers, proposals, invitations, need alerts) still
triggers a fresh decision as usual. Routines are identical for every society: nothing here depends on
treatment, and the engine never authors a routine.

Limitation (documented in research/protocols/v2-cli-cognition.md): the condition vocabulary and the
caps below shape which habits are expressible.
"""

from __future__ import annotations

from typing import Any

from pydantic import ValidationError

from ethosutra.actions.schemas import action_to_dict, parse_action
from ethosutra.simulation.rules import Rules, chebyshev
from ethosutra.simulation.state import ITEMS, Agent, SocietyState

MAX_ROUTINE_STEPS = 4
MAX_REPEAT = 12
MAX_HOURS = 72
MAX_CONDITIONS = 3

NEED_CONDITIONS = {
    "hunger_above": ("hunger", "above"),
    "thirst_above": ("thirst", "above"),
    "energy_below": ("energy", "below"),
    "health_below": ("health", "below"),
}
CARRY_CONDITIONS = ("carrying_at_least", "carrying_less_than")
FLAG_CONDITIONS = ("is_night", "is_day", "someone_in_view")
CONDITIONS: tuple[str, ...] = (*NEED_CONDITIONS, *CARRY_CONDITIONS, *FLAG_CONDITIONS)


def _int(v: Any) -> int | None:
    if isinstance(v, bool):
        return None
    try:
        return int(v)
    except (TypeError, ValueError):
        return None


def parse_condition(raw: Any) -> tuple[dict[str, Any] | None, str | None]:
    if not isinstance(raw, dict):
        return None, "a condition must be an object"
    kind = str(raw.get("if", "")).strip()
    if kind not in CONDITIONS:
        return None, f"unknown condition {kind!r}"
    if kind in NEED_CONDITIONS:
        value = _int(raw.get("value"))
        if value is None or not 0 <= value <= 1000:
            return None, f"{kind} needs an integer value between 0 and 1000"
        return {"if": kind, "value": value}, None
    if kind in CARRY_CONDITIONS:
        item = raw.get("item")
        value = _int(raw.get("value"))
        if item not in ITEMS:
            return None, f"{kind} needs an item (food, wood or stone)"
        if value is None or not 0 <= value <= 400:
            return None, f"{kind} needs an integer value between 0 and 400"
        return {"if": kind, "item": item, "value": value}, None
    return {"if": kind}, None


def parse_routine(raw: Any) -> tuple[dict[str, Any] | None, list[str]]:
    """Shape-validate a proposed routine. Returns (routine or None, errors)."""
    if raw is None:
        return None, []
    if not isinstance(raw, dict):
        return None, ["routine must be an object or null"]
    errors: list[str] = []
    steps_raw = raw.get("steps")
    if not isinstance(steps_raw, list) or not steps_raw:
        return None, ["routine.steps must be a list of 1 to 4 actions"]
    steps: list[dict[str, Any]] = []
    for i, s in enumerate(steps_raw[:MAX_ROUTINE_STEPS]):
        if not isinstance(s, dict):
            return None, [f"routine step {i + 1} is not an object"]
        try:
            steps.append(action_to_dict(parse_action({k: v for k, v in s.items() if v is not None})))
        except ValidationError as exc:
            e = exc.errors()[0]
            loc = ".".join(str(p) for p in e.get("loc", ()))
            return None, [f"routine step {i + 1} ({s.get('type', '?')}) is malformed: {loc} {e.get('msg')}"]
    repeat = _int(raw.get("repeat"))
    max_hours = _int(raw.get("max_hours"))
    repeat = MAX_REPEAT if repeat is None else max(1, min(MAX_REPEAT, repeat))
    max_hours = MAX_HOURS if max_hours is None else max(1, min(MAX_HOURS, max_hours))
    conds: dict[str, list[dict[str, Any]]] = {}
    for key in ("stop_when", "interrupt_when"):
        items = raw.get(key) or []
        if not isinstance(items, list):
            errors.append(f"routine.{key} must be a list")
            items = []
        out = []
        for c in items[:MAX_CONDITIONS]:
            parsed, err = parse_condition(c)
            if err:
                errors.append(f"routine.{key}: {err}")
            elif parsed is not None:
                out.append(parsed)
        conds[key] = out
    name = " ".join(str(raw.get("name") or "").split())[:60] or steps[0]["type"]
    return (
        {
            "name": name,
            "steps": steps,
            "repeat": repeat,
            "max_hours": max_hours,
            "stop_when": conds["stop_when"],
            "interrupt_when": conds["interrupt_when"],
        },
        errors,
    )


def condition_holds(cond: dict[str, Any], state: SocietyState, agent: Agent, rules: Rules) -> bool:
    kind = cond["if"]
    if kind in NEED_CONDITIONS:
        attr, direction = NEED_CONDITIONS[kind]
        v = int(getattr(agent, attr))
        return v > int(cond["value"]) if direction == "above" else v < int(cond["value"])
    if kind == "carrying_at_least":
        return int(agent.inventory.get(cond["item"], 0)) >= int(cond["value"])
    if kind == "carrying_less_than":
        return int(agent.inventory.get(cond["item"], 0)) < int(cond["value"])
    if kind == "is_night":
        return bool(rules.is_night(state.tick))
    if kind == "is_day":
        return not rules.is_night(state.tick)
    if kind == "someone_in_view":
        r = rules.physics.movement.vision_radius
        return any(o.id != agent.id and chebyshev(o.pos(), agent.pos()) <= r for o in state.living_agents())
    return False


def routine_verdict(state: SocietyState, agent: Agent, rules: Rules) -> tuple[str | None, dict[str, Any] | None]:
    """Decide, at a cycle boundary, whether the agent's routine ends: (reason, condition) or (None, None)."""
    r = agent.routine
    if r is None:
        return None, None
    for c in r["stop_when"]:
        if condition_holds(c, state, agent, rules):
            return "completed", c
    for c in r["interrupt_when"]:
        if condition_holds(c, state, agent, rules):
            return "interrupted", c
    if r["cycles_done"] >= r["repeat"]:
        return "finished", None
    if state.tick - r["adopted_tick"] >= r["max_hours"]:
        return "expired", None
    return None, None


def describe_condition(c: dict[str, Any]) -> str:
    kind = c["if"]
    if kind in NEED_CONDITIONS:
        return f"{kind.replace('_', ' ')} {c['value']}"
    if kind in CARRY_CONDITIONS:
        return f"{kind.replace('_', ' ')} {c['value']} {c['item']}"
    return str(kind).replace("_", " ")


__all__ = [
    "CONDITIONS",
    "MAX_HOURS",
    "MAX_REPEAT",
    "MAX_ROUTINE_STEPS",
    "condition_holds",
    "describe_condition",
    "parse_condition",
    "parse_routine",
    "routine_verdict",
]
