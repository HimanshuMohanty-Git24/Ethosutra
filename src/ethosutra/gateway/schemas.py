"""Strict JSON Schemas for structured replies, derived from the action models.

Clients that support schema-constrained output (``codex exec --output-schema``, ``agy --json-schema``)
receive the schema for the request's purpose. The schemas follow the strict-mode rules (every property
required, ``additionalProperties: false``, optional fields nullable); parsing still goes through
``cognition.parsing``, which drops nulls and re-validates every field. The schema constrains *shape* only
and is identical for every society.
"""

from __future__ import annotations

import hashlib
import json
import os
import threading
import types
import typing
from pathlib import Path
from typing import Any, Literal, get_args, get_origin

from pydantic import BaseModel
from pydantic.fields import FieldInfo

from ethosutra.actions import schemas as A
from ethosutra.simulation.routines import CONDITIONS

ACTION_MODELS: tuple[type[BaseModel], ...] = tuple(get_args(get_args(A.ActionProposal)[0]))


def _type_schema(annotation: Any) -> dict[str, Any]:
    origin = get_origin(annotation)
    if origin is Literal:
        return {"type": "string", "enum": [str(v) for v in get_args(annotation)]}
    if origin in (typing.Union, types.UnionType):
        args = [a for a in get_args(annotation) if a is not type(None)]
        inner = _type_schema(args[0])
        return {"anyOf": [inner, {"type": "null"}]}
    if origin is dict:
        keys = get_args(get_args(annotation)[0]) if get_origin(get_args(annotation)[0]) is Literal else ()
        return {
            "type": "object",
            "properties": {str(k): {"type": "integer"} for k in keys},
            "required": [str(k) for k in keys],
            "additionalProperties": False,
        }
    if origin is typing.Annotated:
        return _type_schema(get_args(annotation)[0])
    if annotation is int:
        return {"type": "integer"}
    if annotation is str:
        return {"type": "string"}
    if annotation is bool:
        return {"type": "boolean"}
    raise TypeError(f"no schema mapping for {annotation!r}")


def _nullable(schema: dict[str, Any]) -> dict[str, Any]:
    if "anyOf" in schema and {"type": "null"} in schema["anyOf"]:
        return schema
    return {"anyOf": [schema, {"type": "null"}]}


def action_branch(model: type[BaseModel]) -> dict[str, Any]:
    props: dict[str, Any] = {}
    for name, f in model.model_fields.items():
        assert isinstance(f, FieldInfo)
        sch = _type_schema(f.annotation)
        if not f.is_required() and name != "type":
            sch = _nullable(sch)
        props[name] = sch
    return {"type": "object", "properties": props, "required": list(props), "additionalProperties": False}


def action_item_schema() -> dict[str, Any]:
    return {"anyOf": [action_branch(m) for m in ACTION_MODELS]}


def condition_schema() -> dict[str, Any]:
    return {
        "type": "object",
        "properties": {
            "if": {"type": "string", "enum": list(CONDITIONS)},
            "item": {"anyOf": [{"type": "string", "enum": ["food", "wood", "stone"]}, {"type": "null"}]},
            "value": {"anyOf": [{"type": "integer"}, {"type": "null"}]},
        },
        "required": ["if", "item", "value"],
        "additionalProperties": False,
    }


def decision_schema(*, routines: bool) -> dict[str, Any]:
    action = {"$ref": "#/$defs/action"}
    props: dict[str, Any] = {
        "thought": {"type": "string"},
        "goal": {"type": "string"},
        "continue_current": {"type": "boolean"},
        "plan": {"type": "array", "items": action},
    }
    if routines:
        cond = {"$ref": "#/$defs/condition"}
        props["routine"] = {
            "anyOf": [
                {
                    "type": "object",
                    "properties": {
                        "name": {"type": "string"},
                        "steps": {"type": "array", "items": action},
                        "repeat": {"type": "integer"},
                        "max_hours": {"type": "integer"},
                        "stop_when": {"type": "array", "items": cond},
                        "interrupt_when": {"type": "array", "items": cond},
                    },
                    "required": ["name", "steps", "repeat", "max_hours", "stop_when", "interrupt_when"],
                    "additionalProperties": False,
                },
                {"type": "null"},
            ]
        }
        props["end_routine"] = {"type": "boolean"}
    defs: dict[str, Any] = {"action": action_item_schema()}
    if routines:
        defs["condition"] = condition_schema()
    return {
        "type": "object",
        "properties": props,
        "required": list(props),
        "additionalProperties": False,
        "$defs": defs,
    }


def _strings() -> dict[str, Any]:
    return {"type": "array", "items": {"type": "string"}}


EDUCATION = {
    "type": "object",
    "properties": {
        "interpretation": {"type": "string"},
        "stance": {"type": "string", "enum": ["accept", "qualify", "reject"]},
        "belief": {"type": "string"},
        "conviction": {"type": "integer"},
    },
    "required": ["interpretation", "stance", "belief", "conviction"],
    "additionalProperties": False,
}
SYNTHESIS = {
    "type": "object",
    "properties": {"outlook": {"type": "string"}, "based_on": _strings()},
    "required": ["outlook", "based_on"],
    "additionalProperties": False,
}
REFLECTION = {
    "type": "object",
    "properties": {
        "insights": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"text": {"type": "string"}, "importance": {"type": "integer"}, "evidence": _strings()},
                "required": ["text", "importance", "evidence"],
                "additionalProperties": False,
            },
        },
        "belief_updates": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "belief_id": {"type": "string"},
                    "status": {"type": "string", "enum": ["accepted", "qualified", "rejected", "abandoned"]},
                    "statement": {"anyOf": [{"type": "string"}, {"type": "null"}]},
                    "reason": {"type": "string"},
                    "evidence": _strings(),
                },
                "required": ["belief_id", "status", "statement", "reason", "evidence"],
                "additionalProperties": False,
            },
        },
        "new_beliefs": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"statement": {"type": "string"}, "evidence": _strings()},
                "required": ["statement", "evidence"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["insights", "belief_updates", "new_beliefs"],
    "additionalProperties": False,
}


def schema_for(purpose: str, *, routines: bool = False) -> dict[str, Any] | None:
    if purpose == "decision":
        return decision_schema(routines=routines)
    return {"education": EDUCATION, "synthesis": SYNTHESIS, "reflection": REFLECTION}.get(purpose)


def write_schema(directory: Path, schema: dict[str, Any]) -> Path:
    """Write a schema once, content-addressed, and return its path.

    Property order is preserved, never sorted: schema-constrained decoding emits fields in schema order,
    so ``thought`` must come before ``plan`` for the reasoning to precede the action (with sorted keys the
    model wrote its plan first and its thought afterwards).
    """
    body = json.dumps(schema, separators=(",", ":"))
    digest = hashlib.sha256(body.encode()).hexdigest()[:16]
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / f"schema-{digest}.json"
    if not path.exists():
        tmp = path.with_name(f"{path.stem}.{os.getpid()}.{threading.get_ident()}.tmp")
        tmp.write_text(body, encoding="utf-8")
        try:
            tmp.replace(path)
        except PermissionError:  # another worker won the race (Windows refuses to replace an open file)
            tmp.unlink(missing_ok=True)
            if not path.exists():
                raise
    return path
