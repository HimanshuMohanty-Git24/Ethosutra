"""Authoritative simulation state for one society (one isolated world copy).

State is mutated **only** by event reducers (``ethosutra.events.reducers``).
The engine reads state, decides which events occur, and emits them; replaying
the same events into a fresh state must reproduce an identical state hash.

Conventions
-----------
* Integers only (fixed point where needed); no floats in authoritative state.
* Positions are ``(x, y)``; tile index = ``y * width + x``.
* Needs: ``hunger``/``thirst`` are deficits in 0..1000 (higher is worse);
  ``energy``/``health`` are reserves in 0..1000 (higher is better).
* Cognitive state (memories, beliefs) is part of the agent; memories are
  summarized in the state hash via a rolling digest to bound hashing cost.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import numpy as np

from ethosutra.core.canonical import canonical_hash, sha256_hex

ITEMS: tuple[str, ...] = ("food", "wood", "stone")
SKILLS: tuple[str, ...] = ("foraging", "woodcutting", "stonework", "farming", "building")
PERSONALITY_TRAITS: tuple[str, ...] = (
    "openness",
    "conscientiousness",
    "extraversion",
    "agreeableness",
    "neuroticism",
)
EMPTY_DIGEST = "0" * 64


def empty_inventory() -> dict[str, int]:
    return {item: 0 for item in ITEMS}


# ---------------------------------------------------------------------------
# Cognitive records
# ---------------------------------------------------------------------------


@dataclass
class Memory:
    id: str
    tick: int
    kind: str  # observation | action | social | reflection | teaching | belief | system
    text: str
    importance: int  # 1..10
    refs: list[str] = field(default_factory=list)  # event/memory/passage references

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "tick": self.tick,
            "kind": self.kind,
            "text": self.text,
            "importance": self.importance,
            "refs": list(self.refs),
        }

    @classmethod
    def from_dict(cls, d: dict[str, Any]) -> Memory:
        return cls(
            id=d["id"],
            tick=d["tick"],
            kind=d["kind"],
            text=d["text"],
            importance=d["importance"],
            refs=list(d.get("refs", [])),
        )


@dataclass
class Belief:
    id: str
    statement: str
    status: str  # accepted | qualified | rejected | abandoned
    origin: str  # education | reflection | taught:<agent_id> | conversation
    created_tick: int
    sources: list[str] = field(default_factory=list)  # passage ids
    supporting: list[str] = field(default_factory=list)  # memory ids
    contradicting: list[str] = field(default_factory=list)  # memory ids
    conviction: int | None = None  # optional self-report 1..5; never used by the engine
    revisions: list[dict[str, Any]] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "statement": self.statement,
            "status": self.status,
            "origin": self.origin,
            "created_tick": self.created_tick,
            "sources": list(self.sources),
            "supporting": list(self.supporting),
            "contradicting": list(self.contradicting),
            "conviction": self.conviction,
            "revisions": [dict(r) for r in self.revisions],
        }

    @classmethod
    def from_dict(cls, d: dict[str, Any]) -> Belief:
        return cls(
            id=d["id"],
            statement=d["statement"],
            status=d["status"],
            origin=d["origin"],
            created_tick=d["created_tick"],
            sources=list(d.get("sources", [])),
            supporting=list(d.get("supporting", [])),
            contradicting=list(d.get("contradicting", [])),
            conviction=d.get("conviction"),
            revisions=[dict(r) for r in d.get("revisions", [])],
        )


@dataclass
class Relationship:
    """Factual interaction history with another individual (not a behavioural coefficient)."""

    other: str
    first_met_tick: int
    messages_sent: int = 0
    messages_received: int = 0
    gifts_given: int = 0  # units
    gifts_received: int = 0
    exchanges: int = 0
    offers_rejected_by_me: int = 0
    offers_rejected_by_them: int = 0
    last_interaction_tick: int = 0

    def to_dict(self) -> dict[str, Any]:
        return {
            k: getattr(self, k)
            for k in (
                "other",
                "first_met_tick",
                "messages_sent",
                "messages_received",
                "gifts_given",
                "gifts_received",
                "exchanges",
                "offers_rejected_by_me",
                "offers_rejected_by_them",
                "last_interaction_tick",
            )
        }

    @classmethod
    def from_dict(cls, d: dict[str, Any]) -> Relationship:
        return cls(**d)


# ---------------------------------------------------------------------------
# Agents
# ---------------------------------------------------------------------------


def _copy_routine(r: dict[str, Any]) -> dict[str, Any]:
    out = dict(r)
    out["steps"] = [dict(x) for x in r.get("steps", [])]
    out["stop_when"] = [dict(x) for x in r.get("stop_when", [])]
    out["interrupt_when"] = [dict(x) for x in r.get("interrupt_when", [])]
    return out


@dataclass
class ActionInstance:
    action_id: str
    kind: str
    params: dict[str, Any]
    started_tick: int
    remaining: int
    exertion: str
    progress: dict[str, Any] = field(default_factory=dict)
    decision_id: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "action_id": self.action_id,
            "kind": self.kind,
            "params": self.params,
            "started_tick": self.started_tick,
            "remaining": self.remaining,
            "exertion": self.exertion,
            "progress": self.progress,
            "decision_id": self.decision_id,
        }

    @classmethod
    def from_dict(cls, d: dict[str, Any]) -> ActionInstance:
        return cls(
            action_id=d["action_id"],
            kind=d["kind"],
            params=dict(d["params"]),
            started_tick=d["started_tick"],
            remaining=d["remaining"],
            exertion=d["exertion"],
            progress=dict(d.get("progress", {})),
            decision_id=d.get("decision_id"),
        )


@dataclass
class Agent:
    id: str
    name: str
    sex: str  # "female" | "male"
    birth_tick: int
    generation: int
    x: int
    y: int
    personality: dict[str, int]
    skills: dict[str, int]
    health: int = 1000
    hunger: int = 200
    thirst: int = 200
    energy: int = 800
    alive: bool = True
    death_tick: int | None = None
    death_cause: str | None = None
    parents: list[str] = field(default_factory=list)
    inventory: dict[str, int] = field(default_factory=empty_inventory)
    action: ActionInstance | None = None
    plan: list[dict[str, Any]] = field(default_factory=list)
    goal: str = ""
    collapsed: bool = False
    seen: set[int] = field(default_factory=set)
    places: dict[str, dict[str, Any]] = field(default_factory=dict)
    inbox: list[dict[str, Any]] = field(default_factory=list)
    memories: list[Memory] = field(default_factory=list)
    memory_digest: str = EMPTY_DIGEST
    beliefs: dict[str, Belief] = field(default_factory=dict)
    relationships: dict[str, Relationship] = field(default_factory=dict)
    groups: list[str] = field(default_factory=list)
    decisions_today: int = 0
    last_decision_tick: int = -1
    seq: int = 0  # per-agent id counter (actions, memories, beliefs)
    routine: dict[str, Any] | None = None  # agent-authored routine (simulation.routines); None when absent

    def pos(self) -> tuple[int, int]:
        return (self.x, self.y)

    def to_dict(self, *, include_memories: bool = True) -> dict[str, Any]:
        d: dict[str, Any] = {
            "id": self.id,
            "name": self.name,
            "sex": self.sex,
            "birth_tick": self.birth_tick,
            "generation": self.generation,
            "x": self.x,
            "y": self.y,
            "personality": dict(self.personality),
            "skills": dict(self.skills),
            "health": self.health,
            "hunger": self.hunger,
            "thirst": self.thirst,
            "energy": self.energy,
            "alive": self.alive,
            "death_tick": self.death_tick,
            "death_cause": self.death_cause,
            "parents": list(self.parents),
            "inventory": dict(self.inventory),
            "action": self.action.to_dict() if self.action else None,
            "plan": [dict(p) for p in self.plan],
            "goal": self.goal,
            "collapsed": self.collapsed,
            "seen": sorted(self.seen),
            "places": {k: dict(v) for k, v in self.places.items()},
            "inbox": [dict(m) for m in self.inbox],
            "memory_digest": self.memory_digest,
            "memory_count": len(self.memories),
            "beliefs": {k: b.to_dict() for k, b in self.beliefs.items()},
            "relationships": {k: r.to_dict() for k, r in self.relationships.items()},
            "groups": list(self.groups),
            "decisions_today": self.decisions_today,
            "last_decision_tick": self.last_decision_tick,
            "seq": self.seq,
        }
        if self.routine is not None:  # omitted when absent so pre-routine state hashes are unchanged
            d["routine"] = _copy_routine(self.routine)
        if include_memories:
            d["memories"] = [m.to_dict() for m in self.memories]
        return d

    @classmethod
    def from_dict(cls, d: dict[str, Any]) -> Agent:
        a = cls(
            id=d["id"],
            name=d["name"],
            sex=d["sex"],
            birth_tick=d["birth_tick"],
            generation=d["generation"],
            x=d["x"],
            y=d["y"],
            personality=dict(d["personality"]),
            skills=dict(d["skills"]),
            health=d["health"],
            hunger=d["hunger"],
            thirst=d["thirst"],
            energy=d["energy"],
            alive=d["alive"],
            death_tick=d.get("death_tick"),
            death_cause=d.get("death_cause"),
            parents=list(d.get("parents", [])),
            inventory=dict(d["inventory"]),
            action=ActionInstance.from_dict(d["action"]) if d.get("action") else None,
            plan=[dict(p) for p in d.get("plan", [])],
            goal=d.get("goal", ""),
            collapsed=d.get("collapsed", False),
            seen=set(d.get("seen", [])),
            places={k: dict(v) for k, v in d.get("places", {}).items()},
            inbox=[dict(m) for m in d.get("inbox", [])],
            memories=[Memory.from_dict(m) for m in d.get("memories", [])],
            memory_digest=d.get("memory_digest", EMPTY_DIGEST),
            beliefs={k: Belief.from_dict(b) for k, b in d.get("beliefs", {}).items()},
            relationships={k: Relationship.from_dict(r) for k, r in d.get("relationships", {}).items()},
            groups=list(d.get("groups", [])),
            decisions_today=d.get("decisions_today", 0),
            last_decision_tick=d.get("last_decision_tick", -1),
            seq=d.get("seq", 0),
            routine=_copy_routine(d["routine"]) if d.get("routine") else None,
        )
        return a

    def next_id(self, prefix: str) -> str:
        """Deterministic id derived from the per-agent counter (counter advanced by reducers)."""
        return f"{self.id}:{prefix}{self.seq + 1}"


# ---------------------------------------------------------------------------
# World features
# ---------------------------------------------------------------------------


@dataclass
class Structure:
    id: str
    kind: str
    x: int
    y: int
    built_tick: int
    builders: list[str]
    claimant: str | None  # agent who initiated construction (a recorded social fact, not enforced)
    owner_group: str | None = None
    store: dict[str, int] = field(default_factory=empty_inventory)
    condition: int = 1000

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "kind": self.kind,
            "x": self.x,
            "y": self.y,
            "built_tick": self.built_tick,
            "builders": list(self.builders),
            "claimant": self.claimant,
            "owner_group": self.owner_group,
            "store": dict(self.store),
            "condition": self.condition,
        }

    @classmethod
    def from_dict(cls, d: dict[str, Any]) -> Structure:
        return cls(
            id=d["id"],
            kind=d["kind"],
            x=d["x"],
            y=d["y"],
            built_tick=d["built_tick"],
            builders=list(d["builders"]),
            claimant=d.get("claimant"),
            owner_group=d.get("owner_group"),
            store=dict(d["store"]),
            condition=d.get("condition", 1000),
        )


@dataclass
class ConstructionSite:
    id: str
    kind: str
    x: int
    y: int
    started_tick: int
    initiator: str
    labor_required: int
    labor_done: int = 0
    contributors: dict[str, int] = field(default_factory=dict)  # agent -> labor hours
    materials: dict[str, int] = field(default_factory=empty_inventory)  # embedded materials
    owner_group: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "kind": self.kind,
            "x": self.x,
            "y": self.y,
            "started_tick": self.started_tick,
            "initiator": self.initiator,
            "labor_required": self.labor_required,
            "labor_done": self.labor_done,
            "contributors": dict(self.contributors),
            "materials": dict(self.materials),
            "owner_group": self.owner_group,
        }

    @classmethod
    def from_dict(cls, d: dict[str, Any]) -> ConstructionSite:
        return cls(
            id=d["id"],
            kind=d["kind"],
            x=d["x"],
            y=d["y"],
            started_tick=d["started_tick"],
            initiator=d["initiator"],
            labor_required=d["labor_required"],
            labor_done=d["labor_done"],
            contributors=dict(d["contributors"]),
            materials=dict(d["materials"]),
            owner_group=d.get("owner_group"),
        )


@dataclass
class FarmPlot:
    tile: int
    x: int
    y: int
    planter: str  # recorded claimant; harvesting by others is physically possible and recorded
    stage: str  # tilling | growing | mature | failed
    labor: int
    growth_days: int
    planted_tick: int
    mature_tick: int | None = None
    harvest_labor: int = 0

    def to_dict(self) -> dict[str, Any]:
        return {
            "tile": self.tile,
            "x": self.x,
            "y": self.y,
            "planter": self.planter,
            "stage": self.stage,
            "labor": self.labor,
            "growth_days": self.growth_days,
            "planted_tick": self.planted_tick,
            "mature_tick": self.mature_tick,
            "harvest_labor": self.harvest_labor,
        }

    @classmethod
    def from_dict(cls, d: dict[str, Any]) -> FarmPlot:
        return cls(**d)


# ---------------------------------------------------------------------------
# Social / institutional records
# ---------------------------------------------------------------------------


@dataclass
class Offer:
    id: str
    sender: str
    recipient: str
    give: dict[str, int]
    receive: dict[str, int]
    created_tick: int
    expires_tick: int
    status: str = "open"  # open | accepted | rejected | expired | failed
    note: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "sender": self.sender,
            "recipient": self.recipient,
            "give": dict(self.give),
            "receive": dict(self.receive),
            "created_tick": self.created_tick,
            "expires_tick": self.expires_tick,
            "status": self.status,
            "note": self.note,
        }

    @classmethod
    def from_dict(cls, d: dict[str, Any]) -> Offer:
        return cls(
            id=d["id"],
            sender=d["sender"],
            recipient=d["recipient"],
            give=dict(d["give"]),
            receive=dict(d["receive"]),
            created_tick=d["created_tick"],
            expires_tick=d["expires_tick"],
            status=d["status"],
            note=d.get("note", ""),
        )


@dataclass
class Group:
    id: str
    name: str
    purpose: str
    founder: str
    founded_tick: int
    members: list[str]
    roles: dict[str, str]  # agent -> role title
    rules: dict[str, str]  # bounded institutional grammar (see institutions.grammar)
    invited: list[str] = field(default_factory=list)
    dissolved_tick: int | None = None
    history: list[dict[str, Any]] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "name": self.name,
            "purpose": self.purpose,
            "founder": self.founder,
            "founded_tick": self.founded_tick,
            "members": list(self.members),
            "roles": dict(self.roles),
            "rules": dict(self.rules),
            "invited": list(self.invited),
            "dissolved_tick": self.dissolved_tick,
            "history": [dict(h) for h in self.history],
        }

    @classmethod
    def from_dict(cls, d: dict[str, Any]) -> Group:
        return cls(
            id=d["id"],
            name=d["name"],
            purpose=d["purpose"],
            founder=d["founder"],
            founded_tick=d["founded_tick"],
            members=list(d["members"]),
            roles=dict(d["roles"]),
            rules=dict(d["rules"]),
            invited=list(d.get("invited", [])),
            dissolved_tick=d.get("dissolved_tick"),
            history=[dict(h) for h in d.get("history", [])],
        )


@dataclass
class Proposal:
    id: str
    group: str
    proposer: str
    kind: str
    payload: dict[str, Any]
    text: str
    created_tick: int
    expires_tick: int
    votes: dict[str, str] = field(default_factory=dict)  # agent -> yes|no
    status: str = "open"  # open | adopted | rejected | expired | invalid

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "group": self.group,
            "proposer": self.proposer,
            "kind": self.kind,
            "payload": dict(self.payload),
            "text": self.text,
            "created_tick": self.created_tick,
            "expires_tick": self.expires_tick,
            "votes": dict(self.votes),
            "status": self.status,
        }

    @classmethod
    def from_dict(cls, d: dict[str, Any]) -> Proposal:
        return cls(
            id=d["id"],
            group=d["group"],
            proposer=d["proposer"],
            kind=d["kind"],
            payload=dict(d["payload"]),
            text=d["text"],
            created_tick=d["created_tick"],
            expires_tick=d["expires_tick"],
            votes=dict(d["votes"]),
            status=d["status"],
        )


# ---------------------------------------------------------------------------
# Society state
# ---------------------------------------------------------------------------


def _empty_ledger() -> dict[str, dict[str, Any]]:
    return {item: {"initial": 0, "sources": {}, "sinks": {}} for item in ITEMS}


@dataclass
class SocietyState:
    society_id: str
    tick: int = 0
    initialized: bool = False
    width: int = 0
    height: int = 0
    spawn: tuple[int, int] = (0, 0)
    terrain: np.ndarray = field(default_factory=lambda: np.zeros((0, 0), dtype=np.uint8))
    food: np.ndarray = field(default_factory=lambda: np.zeros((0, 0), dtype=np.int64))
    food_cap: np.ndarray = field(default_factory=lambda: np.zeros((0, 0), dtype=np.int64))
    wood: np.ndarray = field(default_factory=lambda: np.zeros((0, 0), dtype=np.int64))
    wood_cap: np.ndarray = field(default_factory=lambda: np.zeros((0, 0), dtype=np.int64))
    stone: np.ndarray = field(default_factory=lambda: np.zeros((0, 0), dtype=np.int64))
    ground: dict[int, dict[str, int]] = field(default_factory=dict)
    agents: dict[str, Agent] = field(default_factory=dict)
    structures: dict[str, Structure] = field(default_factory=dict)
    sites: dict[str, ConstructionSite] = field(default_factory=dict)
    plots: dict[int, FarmPlot] = field(default_factory=dict)
    offers: dict[str, Offer] = field(default_factory=dict)
    groups: dict[str, Group] = field(default_factory=dict)
    proposals: dict[str, Proposal] = field(default_factory=dict)
    active_shocks: list[dict[str, Any]] = field(default_factory=list)
    ledger: dict[str, dict[str, Any]] = field(default_factory=_empty_ledger)
    counters: dict[str, int] = field(default_factory=dict)
    config_hash: str = ""

    # -- geometry helpers -------------------------------------------------
    def in_bounds(self, x: int, y: int) -> bool:
        return 0 <= x < self.width and 0 <= y < self.height

    def tile_index(self, x: int, y: int) -> int:
        return y * self.width + x

    def tile_xy(self, index: int) -> tuple[int, int]:
        return (index % self.width, index // self.width)

    def living_agents(self) -> list[Agent]:
        return [a for k, a in sorted(self.agents.items()) if a.alive]

    def structures_at(self, x: int, y: int) -> list[Structure]:
        return [s for _, s in sorted(self.structures.items()) if s.x == x and s.y == y]

    def next_counter(self, name: str) -> int:
        """Peek the next value of a global counter (reducers advance it)."""
        return self.counters.get(name, 0) + 1

    # -- serialization ----------------------------------------------------
    def to_dict(self, *, include_memories: bool = True) -> dict[str, Any]:
        return {
            "society_id": self.society_id,
            "tick": self.tick,
            "initialized": self.initialized,
            "width": self.width,
            "height": self.height,
            "spawn": list(self.spawn),
            "terrain": self.terrain,
            "food": self.food,
            "food_cap": self.food_cap,
            "wood": self.wood,
            "wood_cap": self.wood_cap,
            "stone": self.stone,
            "ground": {str(k): dict(v) for k, v in sorted(self.ground.items())},
            "agents": {k: a.to_dict(include_memories=include_memories) for k, a in self.agents.items()},
            "structures": {k: s.to_dict() for k, s in self.structures.items()},
            "sites": {k: s.to_dict() for k, s in self.sites.items()},
            "plots": {str(k): p.to_dict() for k, p in sorted(self.plots.items())},
            "offers": {k: o.to_dict() for k, o in self.offers.items()},
            "groups": {k: g.to_dict() for k, g in self.groups.items()},
            "proposals": {k: p.to_dict() for k, p in self.proposals.items()},
            "active_shocks": [dict(s) for s in self.active_shocks],
            "ledger": self.ledger,
            "counters": dict(self.counters),
            "config_hash": self.config_hash,
        }

    @classmethod
    def from_dict(cls, d: dict[str, Any]) -> SocietyState:
        h, w = d["height"], d["width"]

        def arr(name: str, dtype: Any) -> np.ndarray:
            return np.array(d[name], dtype=dtype).reshape((h, w)) if h and w else np.zeros((0, 0), dtype=dtype)

        return cls(
            society_id=d["society_id"],
            tick=d["tick"],
            initialized=d["initialized"],
            width=w,
            height=h,
            spawn=(d["spawn"][0], d["spawn"][1]),
            terrain=arr("terrain", np.uint8),
            food=arr("food", np.int64),
            food_cap=arr("food_cap", np.int64),
            wood=arr("wood", np.int64),
            wood_cap=arr("wood_cap", np.int64),
            stone=arr("stone", np.int64),
            ground={int(k): dict(v) for k, v in d.get("ground", {}).items()},
            agents={k: Agent.from_dict(a) for k, a in d["agents"].items()},
            structures={k: Structure.from_dict(s) for k, s in d.get("structures", {}).items()},
            sites={k: ConstructionSite.from_dict(s) for k, s in d.get("sites", {}).items()},
            plots={int(k): FarmPlot.from_dict(p) for k, p in d.get("plots", {}).items()},
            offers={k: Offer.from_dict(o) for k, o in d.get("offers", {}).items()},
            groups={k: Group.from_dict(g) for k, g in d.get("groups", {}).items()},
            proposals={k: Proposal.from_dict(p) for k, p in d.get("proposals", {}).items()},
            active_shocks=[dict(s) for s in d.get("active_shocks", [])],
            ledger=d["ledger"],
            counters=dict(d.get("counters", {})),
            config_hash=d.get("config_hash", ""),
        )

    def state_hash(self) -> str:
        """Hash of the full authoritative state (memories via rolling digest)."""
        return canonical_hash(self.to_dict(include_memories=False))

    # -- accounting -------------------------------------------------------
    def resource_totals(self) -> dict[str, int]:
        """Total quantity of each item currently existing anywhere in the world."""
        totals = {item: 0 for item in ITEMS}
        totals["food"] += int(self.food.sum())
        totals["wood"] += int(self.wood.sum())
        totals["stone"] += int(self.stone.sum())
        for a in self.agents.values():
            for item in ITEMS:
                totals[item] += a.inventory.get(item, 0)
        for pile in self.ground.values():
            for item, n in pile.items():
                totals[item] += n
        for s in self.structures.values():
            for item, n in s.store.items():
                totals[item] += n
        for site in self.sites.values():
            for item, n in site.materials.items():
                totals[item] += n
        return totals

    def ledger_expected_totals(self) -> dict[str, int]:
        out = {}
        for item, rec in self.ledger.items():
            out[item] = rec["initial"] + sum(rec["sources"].values()) - sum(rec["sinks"].values())
        return out


def chain_digest(previous: str, record: dict[str, Any]) -> str:
    """Rolling digest used for append-only cognitive records."""
    return sha256_hex(previous + canonical_hash(record))
