"""Parsing and validation of model outputs.

Model text is untrusted. We extract the first balanced JSON object (tolerating
code fences and reasoning tags), validate its shape with Pydantic, and
validate each proposed action's *shape*. World-state validation happens later
in the engine, when each step starts.

If a step is malformed, that step and all later steps are dropped (order
matters); if nothing usable remains, the caller retries with error feedback
(bounded) and finally applies a neutral fallback.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

from ethosutra.actions.schemas import action_to_dict, parse_action
from ethosutra.simulation.routines import parse_routine

_THINK = re.compile(r"<think>.*?</think>", re.DOTALL | re.IGNORECASE)
_FENCE = re.compile(r"```(?:json)?", re.IGNORECASE)


def extract_json_object(text: str) -> dict[str, Any] | None:
    """Return the first balanced top-level JSON object in ``text``, or None."""
    t = _THINK.sub("", text)
    t = _FENCE.sub("", t)
    start = t.find("{")
    while start != -1:
        depth, in_str, esc = 0, False, False
        for i in range(start, len(t)):
            ch = t[i]
            if in_str:
                if esc:
                    esc = False
                elif ch == "\\":
                    esc = True
                elif ch == '"':
                    in_str = False
                continue
            if ch == '"':
                in_str = True
            elif ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0:
                    candidate = t[start : i + 1]
                    for attempt in (candidate, re.sub(r",\s*([}\]])", r"\1", candidate)):
                        try:
                            obj = json.loads(attempt)
                        except json.JSONDecodeError:
                            continue
                        if isinstance(obj, dict):
                            return obj
                    break
        start = t.find("{", start + 1)
    return None


class DecisionOutput(BaseModel):
    model_config = ConfigDict(extra="ignore")
    thought: str = ""
    goal: str = ""
    continue_current: bool = False
    plan: list[Any] = Field(default_factory=list)
    routine: Any = None
    end_routine: bool = False

    @field_validator("thought", "goal", mode="before")
    @classmethod
    def _text(cls, v: Any) -> str:
        return "" if v is None else str(v)[:600]

    @field_validator("continue_current", "end_routine", mode="before")
    @classmethod
    def _bool(cls, v: Any) -> bool:
        if isinstance(v, str):
            return v.strip().lower() in ("true", "yes", "1")
        return bool(v)

    @field_validator("plan", mode="before")
    @classmethod
    def _plan(cls, v: Any) -> list[Any]:
        if v is None:
            return []
        if isinstance(v, dict):
            return [v]
        if not isinstance(v, list):
            raise ValueError("plan must be a list of actions")
        return v


@dataclass
class ParsedDecision:
    ok: bool
    thought: str = ""
    goal: str = ""
    continue_current: bool = False
    plan: list[dict[str, Any]] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)
    dropped_steps: int = 0
    routine: dict[str, Any] | None = None
    end_routine: bool = False


def _drop_nulls(raw: dict[str, Any]) -> dict[str, Any]:
    """Strict structured-output schemas send absent optional fields as null; treat them as absent."""
    return {k: v for k, v in raw.items() if v is not None}


def parse_decision(text: str, *, max_steps: int = 4, busy: bool = False, routines: bool = False) -> ParsedDecision:
    obj = extract_json_object(text)
    if obj is None:
        return ParsedDecision(ok=False, errors=["no JSON object found in the reply"])
    try:
        out = DecisionOutput.model_validate(obj)
    except ValidationError as exc:
        return ParsedDecision(ok=False, errors=[f"invalid reply structure: {exc.errors()[0].get('msg')}"])
    plan: list[dict[str, Any]] = []
    errors: list[str] = []
    dropped = 0
    for i, raw in enumerate(out.plan[:max_steps]):
        if not isinstance(raw, dict):
            errors.append(f"plan step {i + 1} is not a JSON object")
            dropped = len(out.plan[:max_steps]) - i
            break
        try:
            plan.append(action_to_dict(parse_action(_drop_nulls(raw))))
        except ValidationError as exc:
            e = exc.errors()[0]
            loc = ".".join(str(p) for p in e.get("loc", ()))
            errors.append(f"plan step {i + 1} ({raw.get('type', '?')}) is malformed: {loc} {e.get('msg')}")
            dropped = len(out.plan[:max_steps]) - i
            break
    if len(out.plan) > max_steps:
        dropped += len(out.plan) - max_steps
    routine: dict[str, Any] | None = None
    if routines and out.routine is not None:
        routine, r_errors = parse_routine(out.routine)
        if routine is None:
            errors.extend(r_errors)
    usable = bool(plan) or routine is not None or (busy and out.continue_current)
    if not usable and not errors:
        errors.append("the plan is empty")
    return ParsedDecision(
        ok=usable,
        thought=out.thought,
        goal=out.goal,
        continue_current=out.continue_current,
        plan=plan,
        errors=errors,
        dropped_steps=dropped,
        routine=routine,
        end_routine=bool(routines and out.end_routine),
    )


@dataclass
class ParsedJSON:
    ok: bool
    data: dict[str, Any] = field(default_factory=dict)
    error: str | None = None


def parse_object(text: str, required: tuple[str, ...] = ()) -> ParsedJSON:
    obj = extract_json_object(text)
    if obj is None:
        return ParsedJSON(ok=False, error="no JSON object found in the reply")
    missing = [k for k in required if k not in obj]
    if missing:
        return ParsedJSON(ok=False, data=obj, error=f"missing fields: {', '.join(missing)}")
    return ParsedJSON(ok=True, data=obj)
