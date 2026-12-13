"""Typed action proposals.

Cognition (an LLM or a mock policy) proposes actions using these schemas. A
proposal is only a *request*: the deterministic engine re-validates every step
against authoritative state when the step is about to start
(``ethosutra.actions.validation``). Schema validation here only checks shape
and bounds; it never consults world state.

Free-text fields are length-bounded and treated as untrusted data.
"""

from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, field_validator

Item = Literal["food", "wood", "stone"]
Direction = Literal["north", "south", "east", "west", "northeast", "northwest", "southeast", "southwest"]
StructureKind = Literal["shelter", "storehouse", "well"]
MAX_TEXT = 400


class _Action(BaseModel):
    model_config = ConfigDict(extra="ignore", frozen=True, str_strip_whitespace=True)


def _bounded_text(v: str, limit: int = MAX_TEXT) -> str:
    v = v.replace("\x00", "")
    return v[:limit]


class MoveTo(_Action):
    type: Literal["move_to"]
    x: int = Field(ge=0, le=1023)
    y: int = Field(ge=0, le=1023)


class Explore(_Action):
    type: Literal["explore"]
    direction: Direction
    distance: int = Field(5, ge=1, le=12)


class Gather(_Action):
    type: Literal["gather"]
    resource: Item
    hours: int = Field(2, ge=1, le=8)
    x: int | None = Field(None, ge=0, le=1023)
    y: int | None = Field(None, ge=0, le=1023)


class Drink(_Action):
    type: Literal["drink"]


class Eat(_Action):
    type: Literal["eat"]
    amount: int = Field(1, ge=1, le=10)


class Rest(_Action):
    type: Literal["rest"]
    hours: int = Field(1, ge=1, le=6)


class Sleep(_Action):
    type: Literal["sleep"]
    hours: int = Field(8, ge=1, le=12)


class Wait(_Action):
    type: Literal["wait"]
    hours: int = Field(1, ge=1, le=6)


class Give(_Action):
    type: Literal["give"]
    to: str = Field(max_length=40)
    item: Item
    amount: int = Field(ge=1, le=200)


class PickUp(_Action):
    type: Literal["pick_up"]
    item: Item
    amount: int = Field(ge=1, le=200)


class Cultivate(_Action):
    type: Literal["cultivate"]
    hours: int = Field(4, ge=1, le=8)


class Harvest(_Action):
    type: Literal["harvest"]
    hours: int = Field(4, ge=1, le=8)


class Build(_Action):
    type: Literal["build"]
    structure: StructureKind
    hours: int = Field(4, ge=1, le=8)
    for_group: str | None = Field(None, max_length=40)


class Deposit(_Action):
    type: Literal["deposit"]
    item: Item
    amount: int = Field(ge=1, le=400)


class Withdraw(_Action):
    type: Literal["withdraw"]
    item: Item
    amount: int = Field(ge=1, le=400)


class Talk(_Action):
    type: Literal["talk"]
    to: str = Field(max_length=40, description="An agent id, or 'everyone' for all within earshot.")
    message: str = Field(min_length=1, max_length=2000)

    @field_validator("message")
    @classmethod
    def _limit(cls, v: str) -> str:
        return _bounded_text(v)


class OfferExchange(_Action):
    type: Literal["offer_exchange"]
    to: str = Field(max_length=40)
    give: dict[Item, Annotated[int, Field(ge=0, le=200)]]
    receive: dict[Item, Annotated[int, Field(ge=0, le=200)]]
    note: str = Field("", max_length=2000)

    @field_validator("note")
    @classmethod
    def _limit(cls, v: str) -> str:
        return _bounded_text(v, 200)


class RespondOffer(_Action):
    type: Literal["respond_offer"]
    offer_id: str = Field(max_length=40)
    response: Literal["accept", "reject"]


class FormGroup(_Action):
    type: Literal["form_group"]
    name: str = Field(min_length=1, max_length=200)
    purpose: str = Field("", max_length=2000)
    admission: Literal["open", "invitation", "vote"] = "open"
    decision_rule: Literal["majority", "supermajority", "unanimity", "leader"] = "majority"

    @field_validator("name")
    @classmethod
    def _limit_name(cls, v: str) -> str:
        return _bounded_text(v, 60)

    @field_validator("purpose")
    @classmethod
    def _limit_purpose(cls, v: str) -> str:
        return _bounded_text(v, 240)


class Invite(_Action):
    type: Literal["invite"]
    group: str = Field(max_length=40)
    to: str = Field(max_length=40)


class JoinGroup(_Action):
    type: Literal["join_group"]
    group: str = Field(max_length=40)


class LeaveGroup(_Action):
    type: Literal["leave_group"]
    group: str = Field(max_length=40)


ProposalKind = Literal["set_rule", "assign_role", "admit", "expel", "allocate", "dissolve", "custom"]


class Propose(_Action):
    type: Literal["propose"]
    group: str = Field(max_length=40)
    kind: ProposalKind
    text: str = Field("", max_length=2000)
    rule: str | None = Field(None, max_length=60)
    value: str | None = Field(None, max_length=400)
    agent: str | None = Field(None, max_length=40)
    role: str | None = Field(None, max_length=60)
    item: Item | None = None
    amount: int | None = Field(None, ge=1, le=400)
    structure: str | None = Field(None, max_length=40)

    @field_validator("text")
    @classmethod
    def _limit(cls, v: str) -> str:
        return _bounded_text(v, 300)

    @field_validator("value")
    @classmethod
    def _limit_value(cls, v: str | None) -> str | None:
        return None if v is None else _bounded_text(v, 200)


class Vote(_Action):
    type: Literal["vote"]
    proposal: str = Field(max_length=40)
    vote: Literal["yes", "no"]


class DedicateStructure(_Action):
    type: Literal["dedicate_structure"]
    structure: str = Field(max_length=40)
    group: str = Field(max_length=40)


class Study(_Action):
    type: Literal["study"]
    topic: str = Field("", max_length=400)

    @field_validator("topic")
    @classmethod
    def _limit(cls, v: str) -> str:
        return _bounded_text(v, 120)


class Teach(_Action):
    type: Literal["teach"]
    to: str = Field(max_length=40)
    message: str = Field(min_length=1, max_length=2000)
    belief_id: str | None = Field(None, max_length=60)

    @field_validator("message")
    @classmethod
    def _limit(cls, v: str) -> str:
        return _bounded_text(v)


ActionProposal = Annotated[
    MoveTo
    | Explore
    | Gather
    | Drink
    | Eat
    | Rest
    | Sleep
    | Wait
    | Give
    | PickUp
    | Cultivate
    | Harvest
    | Build
    | Deposit
    | Withdraw
    | Talk
    | OfferExchange
    | RespondOffer
    | FormGroup
    | Invite
    | JoinGroup
    | LeaveGroup
    | Propose
    | Vote
    | DedicateStructure
    | Study
    | Teach,
    Field(discriminator="type"),
]

ACTION_ADAPTER: TypeAdapter[Any] = TypeAdapter(ActionProposal)

ACTION_TYPES: tuple[str, ...] = (
    "move_to",
    "explore",
    "gather",
    "drink",
    "eat",
    "rest",
    "sleep",
    "wait",
    "give",
    "pick_up",
    "cultivate",
    "harvest",
    "build",
    "deposit",
    "withdraw",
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
    "study",
    "teach",
)


def parse_action(raw: dict[str, Any]) -> _Action:
    """Validate the *shape* of one proposed action (raises pydantic.ValidationError)."""
    result: _Action = ACTION_ADAPTER.validate_python(raw)
    return result


def action_to_dict(action: _Action) -> dict[str, Any]:
    """Canonical dict form (drops ``None`` optional fields)."""
    return {k: v for k, v in action.model_dump(mode="json").items() if v is not None}
