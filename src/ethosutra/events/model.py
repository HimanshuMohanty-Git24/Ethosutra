"""Event model and schema registry.

Every authoritative state transition is an ``Event``. Events carry:

* ``type`` and schema version ``v``;
* the simulation ``tick`` at which they occurred;
* ``actor``/``target`` identifiers where applicable;
* a structured, canonical (float-free) ``payload``;
* an optional ``cause`` (sequence number of a causally preceding event).

Sequence numbers are assigned by the event store: ``seq`` is global within a
run and ``sseq`` is monotonically increasing within a society.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from ethosutra.core.canonical import canonical_dumps

# Event type -> current schema version. Bump the version (and add a migration in
# ethosutra.events.migrations) whenever a payload's meaning or shape changes.
EVENT_SCHEMAS: dict[str, int] = {
    # world & environment
    "world_initialized": 1,
    "agent_created": 1,
    "day_started": 1,
    "hour_elapsed": 1,
    "shock_started": 1,
    "shock_ended": 1,
    "items_spoiled": 1,
    "plot_failed": 1,
    "structure_damaged": 1,
    # biology
    "agent_died": 1,
    "agent_collapsed": 1,
    "agent_woke": 1,
    # cognition & actions
    "decision_made": 1,
    "action_started": 1,
    "action_rejected": 1,
    "action_completed": 1,
    "action_interrupted": 1,
    "notification": 1,
    # agent-authored routines (V2 personal routine layer)
    "routine_adopted": 1,
    "routine_cycle_started": 1,
    "routine_ended": 1,
    # physical effects
    "moved": 1,
    "gathered": 1,
    "consumed": 1,
    "drank": 1,
    "transferred": 1,
    "deposited": 1,
    "withdrew": 1,
    "picked_up": 1,
    "site_started": 1,
    "labor_contributed": 1,
    "structure_completed": 1,
    "plot_started": 1,
    "plot_labor": 1,
    "plot_harvested": 1,
    # social & economic
    "message_sent": 1,
    "offer_created": 1,
    "offer_resolved": 1,
    # memory & beliefs
    "memory_recorded": 1,
    "belief_formed": 1,
    "belief_revised": 1,
    # institutions
    "group_formed": 1,
    "group_invited": 1,
    "member_joined": 1,
    "member_left": 1,
    "proposal_created": 1,
    "vote_cast": 1,
    "proposal_resolved": 1,
    "structure_dedicated": 1,
}


class UnknownEventType(KeyError):
    pass


@dataclass(frozen=True)
class Event:
    type: str
    tick: int
    payload: dict[str, Any]
    actor: str | None = None
    target: str | None = None
    cause: int | None = None
    v: int = 1
    society: str = ""
    seq: int | None = field(default=None, compare=False)
    sseq: int | None = field(default=None, compare=False)

    def __post_init__(self) -> None:
        if self.type not in EVENT_SCHEMAS:
            raise UnknownEventType(self.type)

    def payload_json(self) -> str:
        return canonical_dumps(self.payload)

    def to_record(self) -> dict[str, Any]:
        return {
            "seq": self.seq,
            "sseq": self.sseq,
            "society": self.society,
            "tick": self.tick,
            "type": self.type,
            "v": self.v,
            "actor": self.actor,
            "target": self.target,
            "cause": self.cause,
            "payload": self.payload,
        }

    @classmethod
    def from_record(cls, r: dict[str, Any]) -> Event:
        return cls(
            type=r["type"],
            tick=r["tick"],
            payload=r["payload"],
            actor=r.get("actor"),
            target=r.get("target"),
            cause=r.get("cause"),
            v=r.get("v", 1),
            society=r.get("society", ""),
            seq=r.get("seq"),
            sseq=r.get("sseq"),
        )
