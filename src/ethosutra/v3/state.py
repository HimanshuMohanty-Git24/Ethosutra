"""Authoritative V3 world state.

Frequently changing numbers live in three ``LazyTable``s (exact piecewise-linear cells): ``P`` for people
(body reserve and hazard accumulators), ``H`` for household stores, ``T`` for tile stocks, and ``J`` for
project progress. Identity, genealogy, beliefs, memories, policies and relationships live in plain
records keyed by stable, region-local ids (``r3-p0042``), so that numbering in one region never depends
on events in another. Dead people are kept: genealogy and history are never discarded.

Objective state (this module) and what individuals know (``knowledge`` records inside each person and
household) are kept strictly apart: perception and prompts read only the latter.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import numpy as np

from ethosutra.core.canonical import canonical_hash
from ethosutra.v3.config import ITEMS
from ethosutra.v3.lazy import LazyTable

P_COLS = ("reserve", "mort", "conc", "inf")
T_COLS = ("forage", "game", "fish", "wood", "stone", "clay", "ore")
J_COLS = ("progress",)
G_COLS = ("v",)


def region_tag(slot: int) -> str:
    return f"r{slot + 1}"


@dataclass
class Person:
    pid: str
    row: int
    name: str
    sex: str  # "female" | "male"
    birth_t: int
    region0: int  # region slot of birth
    generation: int
    mother: str | None
    father: str | None
    lineage: dict[str, int]  # founding-region share in permille, e.g. {"r1": 500, "r4": 500}
    traits: dict[str, int]
    skills: dict[str, int]
    alive: bool = True
    death_t: int | None = None
    death_cause: str | None = None
    household: str | None = None
    partner: str | None = None
    partners_past: list[str] = field(default_factory=list)
    children: list[str] = field(default_factory=list)
    techs: list[str] = field(default_factory=list)  # sorted technology ids this person knows
    beliefs: dict[str, dict[str, Any]] = field(default_factory=dict)  # belief id -> holding
    memories: list[dict[str, Any]] = field(default_factory=list)
    rel: dict[str, list[int]] = field(default_factory=dict)  # other pid -> [affinity, trust, last_t]
    policy: dict[str, Any] = field(default_factory=dict)
    policy_src: str = "none"
    policy_t: int = 0
    practice: dict[str, int] = field(default_factory=dict)  # practice days since the monthly update
    known: int = 0  # bitset of tiles this person has seen or been told about
    institutions: list[str] = field(default_factory=list)
    roles: dict[str, str] = field(default_factory=dict)  # institution id -> role
    pregnancy: dict[str, Any] | None = None  # {"father", "conceived", "due", "miscarry"}
    infecund_until: int = 0
    nursing_until: int = 0
    disease: dict[str, Any] = field(default_factory=lambda: {"s": "S", "until": 0, "n": 0})
    conceptions: int = 0
    mort_E: int = 0
    conc_E: int = 0
    inf_E: int = 0
    activity: str = "none"
    activity_target: int = -1
    literate: bool = False
    seq: int = 0
    reputation: int = 0
    grievances: dict[str, int] = field(default_factory=dict)

    @property
    def region(self) -> int:
        return int(self.pid[1 : self.pid.index("-")]) - 1

    def next_id(self, prefix: str) -> str:
        self.seq += 1
        return f"{self.pid}:{prefix}{self.seq}"

    def to_dict(self) -> dict[str, Any]:
        d = {k: getattr(self, k) for k in self.__dataclass_fields__ if k != "known"}
        d["known"] = format(self.known, "x")
        return d


@dataclass
class Household:
    hid: str
    row: int
    region: int
    settlement: str
    founded_t: int
    members: list[str] = field(default_factory=list)
    plan: list[dict[str, Any]] = field(default_factory=list)  # [{pid, activity, target, rate}]
    food_mode: str = "stocked"  # stocked | rationing
    dirty: bool = True
    tile_est: dict[str, list[int]] = field(default_factory=dict)  # tile -> [observed_t, forage, game, fish, wood]
    fields: dict[str, dict[str, int]] = field(default_factory=dict)  # tile -> {"ha": milli-ha, "sown", "harvested"}
    texts: list[str] = field(default_factory=list)
    credit: dict[str, int] = field(default_factory=dict)  # other household -> balance owed to us (milli-food)
    dissolved_t: int | None = None
    flows: dict[str, int] = field(default_factory=dict)  # current per-day production by item (plan)
    consumption: int = 0  # current per-day food consumption (sum of needs)
    plan_t: int = -1
    io: dict[str, int] = field(default_factory=dict)  # "item+reason"/"item-reason" -> current rate (conservation)
    rationing_months: int = 0

    def to_dict(self) -> dict[str, Any]:
        return {k: getattr(self, k) for k in self.__dataclass_fields__}


@dataclass
class Settlement:
    sid: str
    region: int
    tile: int
    name: str
    founded_t: int
    founders: list[str]
    households: list[str] = field(default_factory=list)
    structures: list[str] = field(default_factory=list)
    abandoned_t: int | None = None
    knows: list[str] = field(default_factory=list)  # other settlements its people know of (contact)

    def to_dict(self) -> dict[str, Any]:
        return {k: getattr(self, k) for k in self.__dataclass_fields__}


@dataclass
class Structure:
    stid: str
    kind: str
    tile: int
    settlement: str
    owner: str  # household or institution id
    built_t: int
    builders: list[str]
    decays_t: int
    destroyed_t: int | None = None

    def to_dict(self) -> dict[str, Any]:
        return {k: getattr(self, k) for k in self.__dataclass_fields__}


@dataclass
class Project:
    jid: str
    row: int
    kind: str  # build | research
    target: str  # structure kind or technology id
    owner: str  # household or institution id
    person: str | None  # researcher (research projects)
    tile: int
    required: int  # milli worker-days
    started_t: int
    materials: dict[str, int] = field(default_factory=dict)
    contributors: dict[str, int] = field(default_factory=dict)
    done_t: int | None = None
    abandoned_t: int | None = None

    def to_dict(self) -> dict[str, Any]:
        return {k: getattr(self, k) for k in self.__dataclass_fields__}


@dataclass
class Belief:
    bid: str
    text: str
    origin: str  # education | reflection | policy | written | derived
    author: str | None
    created_t: int
    sources: list[str] = field(default_factory=list)  # passage ids
    parent: str | None = None
    region0: int = 0

    def to_dict(self) -> dict[str, Any]:
        return {k: getattr(self, k) for k in self.__dataclass_fields__}


@dataclass
class Text:
    xid: str
    kind: str  # heritage (a studied passage) | written (a belief written down)
    ref: str  # passage id or belief id
    holder: str  # household or institution id
    created_t: int
    copies: int = 1

    def to_dict(self) -> dict[str, Any]:
        return {k: getattr(self, k) for k in self.__dataclass_fields__}


@dataclass
class Institution:
    iid: str
    region: int
    name: str
    purpose: str
    founded_t: int
    founder: str
    scope_settlement: str | None
    members: list[str] = field(default_factory=list)
    roles: dict[str, str] = field(default_factory=dict)  # pid -> role
    rules: dict[str, Any] = field(default_factory=dict)
    treasury_food: int = 0
    credits: dict[str, int] = field(default_factory=dict)  # market credit ledger: household -> balance
    history: list[dict[str, Any]] = field(default_factory=list)
    dissolved_t: int | None = None
    proposal_decision: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {k: getattr(self, k) for k in self.__dataclass_fields__}


@dataclass
class WorldState:
    t: int = 0
    seed: int = 0
    n_regions: int = 6
    P: LazyTable = field(default_factory=lambda: LazyTable(P_COLS))
    H: LazyTable = field(default_factory=lambda: LazyTable(ITEMS))
    T: LazyTable = field(default_factory=lambda: LazyTable(T_COLS, capacity=8))
    J: LazyTable = field(default_factory=lambda: LazyTable(J_COLS))
    G: LazyTable = field(default_factory=lambda: LazyTable(G_COLS))  # cumulative flow integrals (conservation)
    g_rows: dict[str, int] = field(default_factory=dict)
    caps: dict[str, np.ndarray] = field(default_factory=dict)
    fertility: np.ndarray = field(default_factory=lambda: np.zeros(0, dtype=np.int64))
    persons: dict[str, Person] = field(default_factory=dict)
    households: dict[str, Household] = field(default_factory=dict)
    settlements: dict[str, Settlement] = field(default_factory=dict)
    structures: dict[str, Structure] = field(default_factory=dict)
    projects: dict[str, Project] = field(default_factory=dict)
    beliefs: dict[str, Belief] = field(default_factory=dict)
    texts: dict[str, Text] = field(default_factory=dict)
    institutions: dict[str, Institution] = field(default_factory=dict)
    counters: dict[str, int] = field(default_factory=dict)
    links_open: bool = False
    shocks: list[dict[str, Any]] = field(default_factory=list)  # active shocks {kind, region|None, until}
    contacts: dict[str, int] = field(default_factory=dict)  # "r1|r2" -> first contact day
    ledger: dict[str, dict[str, int]] = field(default_factory=dict)  # item -> {"in": n, "out": n}
    stats: dict[str, Any] = field(default_factory=dict)

    # -- ids ----------------------------------------------------------------------------------------
    def new_id(self, region: int, kind: str) -> str:
        key = f"{region_tag(region)}:{kind}"
        n = self.counters.get(key, 0) + 1
        self.counters[key] = n
        width = 4 if kind == "p" else 3
        return f"{region_tag(region)}-{kind}{n:0{width}d}"

    def alive(self) -> list[Person]:
        return [p for _, p in sorted(self.persons.items()) if p.alive]

    def household_members(self, hid: str) -> list[Person]:
        return [self.persons[m] for m in self.households[hid].members]

    def flow(self, item: str, direction: str, amount: int) -> None:
        """Conservation ledger: goods entering ("in": grown, harvested, crafted) or leaving ("out")."""
        rec = self.ledger.setdefault(item, {"in": 0, "out": 0})
        rec[direction] += int(amount)

    # -- serialisation ------------------------------------------------------------------------------
    def to_dict(self) -> dict[str, Any]:
        t = self.t
        return {
            "t": t,
            "seed": self.seed,
            "n_regions": self.n_regions,
            "P": self.P.to_state(t),
            "H": self.H.to_state(t),
            "T": self.T.to_state(t),
            "J": self.J.to_state(t),
            "G": self.G.to_state(t),
            "g_rows": dict(sorted(self.g_rows.items())),
            "fertility": self.fertility,
            "persons": {k: v.to_dict() for k, v in sorted(self.persons.items())},
            "households": {k: v.to_dict() for k, v in sorted(self.households.items())},
            "settlements": {k: v.to_dict() for k, v in sorted(self.settlements.items())},
            "structures": {k: v.to_dict() for k, v in sorted(self.structures.items())},
            "projects": {k: v.to_dict() for k, v in sorted(self.projects.items())},
            "beliefs": {k: v.to_dict() for k, v in sorted(self.beliefs.items())},
            "texts": {k: v.to_dict() for k, v in sorted(self.texts.items())},
            "institutions": {k: v.to_dict() for k, v in sorted(self.institutions.items())},
            "counters": dict(sorted(self.counters.items())),
            "links_open": self.links_open,
            "shocks": self.shocks,
            "contacts": dict(sorted(self.contacts.items())),
            "ledger": self.ledger,
            "stats": self.stats,
        }

    def state_hash(self) -> str:
        return canonical_hash(self.to_dict())

    def region_hash(self, region: int, n_tiles_region: int) -> str:
        """Hash of everything that belongs to one region (isolation checks before contact)."""
        tag = region_tag(region) + "-"
        t = self.t
        lo, hi = region * n_tiles_region, (region + 1) * n_tiles_region
        tiles = {c: self.T.values(c, t)[lo:hi] for c in self.T.columns}
        persons = {}
        for k, p in sorted(self.persons.items()):
            if k.startswith(tag):
                d = p.to_dict()
                d.pop("row")
                d["_num"] = [self.P.value(p.row, c, t) for c in self.P.columns]
                d["_rates"] = [self.P.get_rate(p.row, c) for c in self.P.columns]
                persons[k] = d
        households = {}
        for k, h in sorted(self.households.items()):
            if k.startswith(tag):
                d = h.to_dict()
                d.pop("row")
                d["_store"] = [self.H.value(h.row, c, t) for c in self.H.columns]
                households[k] = d

        def pick(m: dict[str, Any]) -> dict[str, Any]:
            out = {}
            for k, v in sorted(m.items()):
                if k.startswith(tag) or k[2:].startswith(tag):  # beliefs "b-r1-...", texts "x-r1-..."
                    d = v.to_dict()
                    d.pop("row", None)
                    out[k] = d
            return out

        return canonical_hash(
            {
                "tiles": tiles,
                "fertility": self.fertility[lo:hi],
                "persons": persons,
                "households": households,
                "settlements": pick(self.settlements),
                "structures": pick(self.structures),
                "projects": pick(self.projects),
                "beliefs": pick(self.beliefs),
                "institutions": pick(self.institutions),
                "texts": pick(self.texts),
            }
        )


def store(state: WorldState, hid: str, item: str) -> int:
    return state.H.value(state.households[hid].row, item, state.t)


def load_world_state(d: dict[str, Any]) -> WorldState:
    t = int(d["t"])
    s = WorldState(t=t, seed=int(d["seed"]), n_regions=int(d["n_regions"]))
    s.P.load_state(d["P"], t)
    s.H.load_state(d["H"], t)
    s.T = LazyTable(T_COLS, capacity=8)
    s.T.load_state(d["T"], t)
    s.J.load_state(d["J"], t)
    s.G.load_state(d["G"], t)
    s.g_rows = dict(d["g_rows"])
    s.fertility = np.array(d["fertility"], dtype=np.int64)
    for k, v in d["persons"].items():
        v = dict(v)  # noqa: PLW2901
        known = int(v.pop("known"), 16)
        p = Person(**v)
        p.known = known
        s.persons[k] = p
    for k, v in d["households"].items():
        s.households[k] = Household(**v)
    for k, v in d["settlements"].items():
        s.settlements[k] = Settlement(**v)
    for k, v in d["structures"].items():
        s.structures[k] = Structure(**v)
    for k, v in d["projects"].items():
        s.projects[k] = Project(**v)
    for k, v in d["beliefs"].items():
        s.beliefs[k] = Belief(**v)
    for k, v in d["texts"].items():
        s.texts[k] = Text(**v)
    for k, v in d["institutions"].items():
        s.institutions[k] = Institution(**v)
    s.counters = dict(d["counters"])
    s.links_open = bool(d["links_open"])
    s.shocks = list(d["shocks"])
    s.contacts = dict(d["contacts"])
    s.ledger = d["ledger"]
    s.stats = d["stats"]
    return s
