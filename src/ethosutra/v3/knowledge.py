"""SMRITI and MAYA: what individuals know, believe, remember and can do.

* The **technology graph** constrains physical possibility: a technology is usable only by people who know
  it, requires its prerequisites, materials and research effort, and is discovered only when the engine's
  research process succeeds. A model claiming an invention creates nothing. The graph says what is
  possible, never in what order history must go.
* **Beliefs** are statements with personal holdings (confidence 0..1000, provenance, stance). They spread
  only by simulated transmission (family, teachers, conversation, texts) and are revised by decay,
  reinforcement and deliberation. Adoption never depends on which tradition a statement comes from.
* **Memories** are bounded per person and derived from recorded events.
* **Relationships** record affinity and trust from interactions; kinship comes from genealogy.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from ethosutra.v3.state import Belief, Person, WorldState


@dataclass(frozen=True)
class Tech:
    tid: str
    name: str
    prereqs: tuple[str, ...]
    effort_days: int  # mean worker-days of research
    materials: dict[str, int]  # consumed by the experiments (milli-units)
    skill: str
    basic: bool
    description: str


TECHS: dict[str, Tech] = {
    t.tid: t
    for t in (
        Tech("foraging", "foraging", (), 0, {}, "foraging", True, "Finding edible wild plants."),
        Tech("hunting", "hunting", (), 0, {}, "hunting", True, "Tracking and killing game."),
        Tech("fishing", "fishing", (), 0, {}, "fishing", True, "Catching fish in rivers, lakes and the shore."),
        Tech("fire", "fire", (), 0, {}, "crafting", True, "Making fire for warmth and cooking."),
        Tech("stone_tools", "stone tools", (), 0, {}, "crafting", True, "Shaping stone and wood into tools."),
        Tech("shelter", "shelter building", (), 0, {}, "woodwork", True, "Building wooden dwellings."),
        Tech(
            "cultivation",
            "cultivation",
            ("foraging",),
            140,
            {"food": 20_000},
            "farming",
            False,
            "Sowing and harvesting crops on cleared land.",
        ),
        Tech(
            "domestication",
            "animal domestication",
            ("hunting",),
            160,
            {"food": 30_000},
            "herding",
            False,
            "Capturing and breeding animals; herding.",
        ),
        Tech(
            "pottery",
            "pottery",
            ("fire",),
            90,
            {"clay": 10_000, "wood": 10_000},
            "crafting",
            False,
            "Fired clay vessels: food keeps longer.",
        ),
        Tech(
            "weaving",
            "weaving",
            ("foraging",),
            90,
            {"fiber": 10_000},
            "crafting",
            False,
            "Spinning and weaving fibre into cloth.",
        ),
        Tech(
            "storage",
            "granary building",
            ("pottery",),
            80,
            {"wood": 10_000},
            "woodwork",
            False,
            "Raised, sealed stores where food spoils slowly.",
        ),
        Tech(
            "herbal_medicine",
            "herbal medicine",
            ("foraging",),
            160,
            {"food": 5_000},
            "healing",
            False,
            "Remedies that help the sick and injured.",
        ),
        Tech(
            "masonry",
            "masonry",
            ("stone_tools",),
            110,
            {"stone": 20_000},
            "masonry",
            False,
            "Building with dressed stone: wells, walls.",
        ),
        Tech(
            "irrigation",
            "irrigation",
            ("cultivation", "masonry"),
            220,
            {"stone": 20_000},
            "farming",
            False,
            "Channels that water fields.",
        ),
        Tech(
            "plough",
            "the plough",
            ("cultivation", "domestication"),
            170,
            {"wood": 15_000},
            "woodwork",
            False,
            "Animal-drawn tillage: far more land sown per day.",
        ),
        Tech(
            "boats",
            "boat building",
            ("fishing",),
            130,
            {"wood": 30_000},
            "woodwork",
            False,
            "Boats for fishing and, once the sea allows, travel.",
        ),
        Tech(
            "metallurgy",
            "metallurgy",
            ("pottery", "masonry"),
            260,
            {"ore": 15_000, "wood": 20_000},
            "crafting",
            False,
            "Smelting ore in a kiln; metal tools.",
        ),
        Tech(
            "numeracy",
            "counting and tallies",
            (),
            130,
            {},
            "scholarship",
            False,
            "Counting, tallies and records of debts.",
        ),
        Tech(
            "writing",
            "writing",
            ("numeracy",),
            260,
            {"clay": 5_000},
            "scholarship",
            False,
            "Signs that keep words: texts outlive their authors.",
        ),
        Tech(
            "calendar",
            "the calendar",
            ("numeracy",),
            160,
            {},
            "scholarship",
            False,
            "Reckoning seasons from the sky: better sowing times.",
        ),
        Tech(
            "wheel",
            "the wheel",
            ("domestication", "stone_tools"),
            160,
            {"wood": 15_000},
            "woodwork",
            False,
            "Carts: goods travel farther for the same effort.",
        ),
    )
}
BASIC_TECHS = tuple(sorted(t for t, x in TECHS.items() if x.basic))
# Learning objectives a policy may name: the technologies that can be researched (they steer the research topic
# and which materials are gathered for it). Skills are not listed: they grow by practice and teaching, which no
# objective steers, so naming one would have no effect.
OBJECTIVE_VOCAB: set[str] = {t for t in TECHS if not TECHS[t].basic}


def knows(p: Person, tech: str) -> bool:
    return tech in p.techs


def learn_tech(p: Person, tech: str) -> bool:
    if tech in p.techs:
        return False
    p.techs = sorted({*p.techs, tech})
    return True


def researchable(p: Person) -> list[str]:
    """Technologies whose prerequisites this person knows and that they do not know yet."""
    return [
        t for t, x in sorted(TECHS.items()) if not x.basic and t not in p.techs and all(q in p.techs for q in x.prereqs)
    ]


def household_knows(state: WorldState, hid: str, tech: str) -> bool:
    return any(tech in state.persons[m].techs for m in state.households[hid].members)


# ----------------------------------------------------------------------------------------- beliefs
def new_belief(
    state: WorldState,
    author: Person | None,
    text: str,
    origin: str,
    t: int,
    sources: list[str] | None = None,
    parent: str | None = None,
    region: int = 0,
) -> Belief:
    if author is not None:
        bid = "b-" + author.next_id("b").replace(":", "-")
        region = author.region
    else:
        n = state.counters.get(f"r{region + 1}:b", 0) + 1
        state.counters[f"r{region + 1}:b"] = n
        bid = f"b-r{region + 1}-{n}"
    b = Belief(
        bid, text.strip()[:300], origin, author.pid if author else None, t, sorted(sources or []), parent, region
    )
    state.beliefs[bid] = b
    return b


def hold(p: Person, bid: str, confidence: int, via: str, t: int, stance: str = "accept") -> bool:
    """Add or reinforce a holding; returns True if the belief is new to this person."""
    cur = p.beliefs.get(bid)
    if cur is None:
        p.beliefs[bid] = {"c": max(0, min(1000, confidence)), "t": t, "via": via, "stance": stance, "r": t}
        return True
    cur["c"] = max(0, min(1000, max(int(cur["c"]), confidence)))
    cur["r"] = t
    return False


def strongest_beliefs(p: Person, k: int) -> list[tuple[str, dict[str, Any]]]:
    items = [(b, h) for b, h in p.beliefs.items() if h.get("stance") != "reject"]
    items.sort(key=lambda kv: (-int(kv[1]["c"]), kv[0]))
    return items[:k]


# ---------------------------------------------------------------------------------------- memories
def remember(p: Person, t: int, kind: str, text: str, importance: int, ref: str | None = None, cap: int = 40) -> None:
    p.memories.append({"t": t, "k": kind, "x": text[:240], "i": max(1, min(10, importance)), "ref": ref})
    if len(p.memories) > cap:
        recent = p.memories[-10:]
        older = sorted(p.memories[:-10], key=lambda m: (-int(m["i"]), -int(m["t"])))[: cap - 10]
        older.sort(key=lambda m: int(m["t"]))
        p.memories = older + recent


# ----------------------------------------------------------------------------------- relationships
def bump(p: Person, other: str, d_aff: int, d_trust: int, t: int, cap: int = 40) -> None:
    if other == p.pid:
        return
    r = p.rel.get(other)
    if r is None:
        r = [0, 500, t]
        p.rel[other] = r
    r[0] = max(-1000, min(1000, r[0] + d_aff))
    r[1] = max(0, min(1000, r[1] + d_trust))
    r[2] = t
    if len(p.rel) > cap:
        worst = sorted(p.rel.items(), key=lambda kv: (abs(kv[1][0]), kv[1][2], kv[0]))[0][0]
        if worst != other:
            del p.rel[worst]


def affinity(p: Person, other: str) -> int:
    r = p.rel.get(other)
    return r[0] if r else 0


def trust(p: Person, other: str, default: int = 500) -> int:
    r = p.rel.get(other)
    return r[1] if r else default


def ancestors(state: WorldState, pid: str, depth: int) -> set[str]:
    out: set[str] = set()
    frontier = [pid]
    for _ in range(depth):
        nxt = []
        for x in frontier:
            p = state.persons.get(x)
            if p is None:
                continue
            for q in (p.mother, p.father):
                if q and q not in out:
                    out.add(q)
                    nxt.append(q)
        frontier = nxt
    return out


def close_kin(state: WorldState, a: str, b: str) -> bool:
    """Parents, children, grandparents, siblings, half-siblings, aunts/uncles and first cousins."""
    if a == b:
        return True
    anc_a, anc_b = ancestors(state, a, 2), ancestors(state, b, 2)
    if a in anc_b or b in anc_a:
        return True
    return bool(anc_a & anc_b)


def kin_weight(state: WorldState, a: str, b: str) -> int:
    """0 (unrelated) .. 3 (parent/child/sibling) from genealogy."""
    if a == b:
        return 3
    pa, pb = state.persons[a], state.persons[b]
    if b in (pa.mother, pa.father) or a in (pb.mother, pb.father):
        return 3
    if {pa.mother, pa.father} & {pb.mother, pb.father} - {None}:
        return 3
    anc_a, anc_b = ancestors(state, a, 2), ancestors(state, b, 2)
    if a in anc_b or b in anc_a or (anc_a & anc_b):
        return 2
    if ancestors(state, a, 3) & ancestors(state, b, 3):
        return 1
    return 0
