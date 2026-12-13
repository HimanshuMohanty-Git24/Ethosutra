"""SAMAAJ (society): unions, households, transmission, exploration and contact, institutions, conflict,
migration and trade. All rules are local (Prakriti / local-policy layers) and treatment-neutral: they read
the agents' own policies, beliefs, relationships and genealogy, never a treatment label.

Randomness: one stream per (process, residence region, day), and people are visited in sorted id order, so
before contact one region's history cannot change another region's random numbers.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

import numpy as np

from ethosutra.v3 import calendar as cal
from ethosutra.v3.atlas import UNREACHABLE
from ethosutra.v3.demography import make_name
from ethosutra.v3.economy import (
    BASE_VALUE,
    food_options,
    has_structure,
    household_policy,
    settlement_has,
    surplus_and_wants,
)
from ethosutra.v3.knowledge import TECHS, bump, close_kin, hold, kin_weight, learn_tech, remember
from ethosutra.v3.state import Institution, Person, Settlement, Structure, Text, region_tag

if TYPE_CHECKING:
    from ethosutra.v3.engine import World

ADULT_DAYS = 16 * cal.DAYS_PER_YEAR
BELIEF_CAP = 12
PROVISIONS = ("relief", "projects", "school", "market", "defense", "observance", "dispute")
LEADERSHIP = ("election", "seniority", "merit", "hereditary", "rotation", "council")
SANCTIONS = ("none", "warning", "expel")
INHERITANCE = ("children", "eldest", "community", "none")
COMMUNITY_BUILDINGS = ("meeting_hall", "well", "wall", "school", "library", "granary")
# Laya option sets follow the categories of the pre-registered evaluation suite (laya_eval.py), but the wording of
# the situations and of some options differs from its items: a documented limitation (ADR 0011).
STANCE_OPTIONS = (
    ("accept", "I accept this teaching as true"),
    ("qualify", "I accept part of it, with reservations"),
    ("reject", "I reject this teaching"),
)
CONFLICT_OPTIONS = (
    ("negotiate", "talk it through with them and seek a compromise"),
    ("mediate", "ask a respected third person to settle it"),
    ("avoid", "walk away and let the matter drop"),
    ("assert", "insist firmly on what I want"),
)
CONFLICT_WAYS = {
    "negotiate": "When I am in a dispute, I talk directly with the other person and look for a compromise.",
    "mediate": "When I am in a dispute, I ask a respected elder to judge it.",
    "avoid": "I avoid quarrels: when a dispute starts, I walk away and let the matter drop.",
    "assert": "When I am in a dispute, I stand my ground and insist on what is mine.",
    "retaliate": "When someone wrongs me, I pay them back in kind.",
}
CONTACT_DISTANCE = 300  # tenths of an hour: settlements this close that know each other can trade and marry


# ============================================================================================ helpers
def residence_region(w: World, p: Person) -> int:
    return w.state.households[p.household].region if p.household else p.region


def settlement_of(w: World, p: Person) -> str | None:
    return w.state.households[p.household].settlement if p.household else None


def residents_by_region(w: World) -> dict[int, list[Person]]:
    out: dict[int, list[Person]] = {r: [] for r in range(w.n_regions)}
    for p in w.state.alive():
        if p.household:
            out[residence_region(w, p)].append(p)
    return out


def residents(w: World, sid: str) -> list[Person]:
    s = w.state
    out = [s.persons[m] for h in s.settlements[sid].households for m in s.households[h].members]
    return sorted((p for p in out if p.alive), key=lambda p: p.pid)


def adult(w: World, p: Person) -> bool:
    return w.age_days(p) >= ADULT_DAYS


def live_settlements(w: World, region: int | None = None) -> list[str]:
    s = w.state
    return [
        sid
        for sid, st in sorted(s.settlements.items())
        if st.abandoned_t is None and st.households and (region is None or st.region == region)
    ]


def settlement_distance(w: World, a: str, b: str) -> int:
    s = w.state
    d = int(w.atlas.distance_field(s.settlements[a].tile, s.links_open)[s.settlements[b].tile])
    return d


def _pick_weighted(g: np.random.Generator, items: list[Any], weights: list[int]) -> Any:
    total = sum(max(0, x) for x in weights)
    if total <= 0:
        return items[int(g.integers(0, len(items)))]
    x = int(g.integers(0, total))
    for it, wt in zip(items, weights, strict=True):
        wt = max(0, wt)  # noqa: PLW2901
        if x < wt:
            return it
        x -= wt
    return items[-1]


def move_person(w: World, p: Person, to_hid: str, reason: str) -> None:
    s = w.state
    old = p.household
    if old == to_hid:
        return
    if old:
        s.households[old].members.remove(p.pid)
    s.households[to_hid].members.append(p.pid)
    p.household = to_hid
    w.emit(
        "person.moved",
        [p.pid],
        {"from": old, "to": to_hid, "reason": reason, "settlement": s.households[to_hid].settlement},
    )
    for h in (old, to_hid):
        if h:
            s.households[h].dirty = True
    if old:
        w._household_after_loss(old)
    w.refresh_household(to_hid)
    w._disease_changed(to_hid)


def share_stores(w: World, src: str, dst: str, num: int, den: int, kind: str) -> None:
    """Give ``dst`` the fraction num/den of every good ``src`` holds (household fission, departures)."""
    from ethosutra.v3.config import ITEMS  # noqa: PLC0415

    for item in ITEMS:
        q = w.store(src, item) * num // max(1, den)
        if q > 0:
            w.transfer(src, dst, item, q, kind)


# ============================================================================================ unions
def unions_month(w: World) -> None:
    s, t, d = w.state, w.state.t, w.params.demography
    for r, people in residents_by_region(w).items():
        g = w.g("union", r, t)
        for p in people:  # dissolution (each couple once, from the female partner's side)
            if p.partner and p.sex == "female" and int(g.integers(0, 12_000)) < d.union_dissolution_year_permille:
                q = s.persons[p.partner]
                if q.alive:
                    dissolve_union(w, p, q)
        seekers = [
            p
            for p in people
            if p.partner is None
            and ADULT_DAYS <= w.age_days(p) < d.union_max_age * 360
            and (p.policy.get("seek_partner", True) if p.policy else True)
        ]
        women = [p for p in seekers if p.sex == "female"]
        men = [p for p in seekers if p.sex == "male"]
        for woman in women:
            if int(g.integers(0, 1000)) >= d.union_month_permille or woman.partner:
                continue
            sw = settlement_of(w, woman)
            if sw is None:
                continue
            reach = {sw} | {
                x
                for x in s.settlements[sw].knows
                if settlement_distance(w, sw, x) not in (UNREACHABLE,)
                and settlement_distance(w, sw, x) <= CONTACT_DISTANCE // 2
            }
            pool = [
                m
                for m in men
                if m.partner is None
                and settlement_of(w, m) in reach
                and abs(m.birth_t - woman.birth_t) <= d.union_max_age_gap * 360
                and not close_kin(s, woman.pid, m.pid)
            ]
            # people from other regions are only reachable after contact (``knows`` is empty before)
            if not pool:
                continue
            scored = []
            for m in pool:
                sc = (
                    woman.rel.get(m.pid, [0])[0]
                    + m.rel.get(woman.pid, [0])[0]
                    + (200 if settlement_of(w, m) == sw else 0)
                    + int(g.integers(0, 400))
                )
                scored.append((sc, m.pid))
            scored.sort(key=lambda x: (-x[0], x[1]))
            form_union(w, woman, s.persons[scored[0][1]])


def _sole_adult(w: World, hid: str, p: Person) -> bool:
    s = w.state
    return not any(m != p.pid and s.persons[m].alive and adult(w, s.persons[m]) for m in s.households[hid].members)


def _food_per_member(w: World, hid: str) -> int:
    n = sum(1 for m in w.state.households[hid].members if w.state.persons[m].alive)
    return w.store(hid, "food") // max(1, n)


def form_union(w: World, a: Person, b: Person) -> None:
    s, t = w.state, w.state.t
    a.partner, b.partner = b.pid, a.pid
    ha, hb = a.household or "", b.household or ""
    w.emit(
        "union.formed",
        [a.pid, b.pid],
        {"households": [ha, hb], "settlements": [settlement_of(w, a), settlement_of(w, b)]},
    )
    for x, y in ((a, b), (b, a)):
        bump(x, y.pid, 300, 200, t)
        remember(x, t, "union", f"I made a life with {y.name}.", 8, y.pid)
    if ha == hb:
        w.refresh_household(ha)
        return
    sole_a, sole_b = _sole_adult(w, ha, a), _sole_adult(w, hb, b)
    if sole_a and sole_b:
        # both head their own household: they live where the household is better provisioned
        stay, move = (a, b) if _food_per_member(w, ha) >= _food_per_member(w, hb) else (b, a)
        src = move.household or ""
        dst = stay.household or ""
        kids = [
            s.persons[c]
            for c in move.children
            if s.persons[c].alive and s.persons[c].household == src and not adult(w, s.persons[c])
        ]
        share_stores(w, src, dst, 1, 1, "union")
        for k in kids:
            move_person(w, k, dst, "union")
        move_person(w, move, dst, "union")
    elif sole_a or sole_b:
        stay, move = (a, b) if sole_a else (b, a)
        src = move.household or ""
        dst = stay.household or ""
        n_src = sum(1 for m in s.households[src].members if s.persons[m].alive)
        share_stores(w, src, dst, 1, max(2, n_src), "dowry")
        move_person(w, move, dst, "union")
    else:
        # both live with others: they found a new household where provisions are better
        base = a if _food_per_member(w, ha) >= _food_per_member(w, hb) else b
        sid = settlement_of(w, base) or ""
        hid = w._new_household(s.households[base.household or ""].region, sid, [])
        w.state.households[hid].tile_est = {k: list(v) for k, v in s.households[base.household or ""].tile_est.items()}
        w.emit("household.formed", [hid], {"members": [a.pid, b.pid], "settlement": sid, "reason": "union"})
        for x in (a, b):
            src = x.household or ""
            n_src = sum(1 for m in s.households[src].members if s.persons[m].alive)
            share_stores(w, src, hid, 1, max(3, n_src + 1), "dowry")
        for x in (a, b):
            move_person(w, x, hid, "union")


def dissolve_union(w: World, a: Person, b: Person) -> None:
    s, t = w.state, w.state.t
    a.partner = b.partner = None
    a.partners_past.append(b.pid)
    b.partners_past.append(a.pid)
    w.emit("union.dissolved", [a.pid, b.pid], {})
    for x, y in ((a, b), (b, a)):
        bump(x, y.pid, -300, -100, t)
        remember(x, t, "union", f"{y.name} and I parted.", 7, y.pid)
    leaver = a if (a.birth_t, a.pid) > (b.birth_t, b.pid) else b  # the younger partner leaves; children stay
    if leaver.household and leaver.household == (b if leaver is a else a).household:
        src = leaver.household
        sid = s.households[src].settlement
        hid = w._new_household(s.households[src].region, sid, [])
        s.households[hid].tile_est = {k: list(v) for k, v in s.households[src].tile_est.items()}
        n = sum(1 for m in s.households[src].members if s.persons[m].alive)
        w.emit("household.formed", [hid], {"members": [leaver.pid], "settlement": sid, "reason": "separation"})
        share_stores(w, src, hid, 1, max(2, n), "separation")
        move_person(w, leaver, hid, "separation")


# ======================================================================================== households
def households_month(w: World) -> None:
    """Large households split: the youngest resident couple founds its own household with its children."""
    s = w.state
    for hid, hh in sorted(s.households.items()):
        if hh.dissolved_t is not None:
            continue
        alive = [s.persons[m] for m in hh.members if s.persons[m].alive]
        if len(alive) < 10:
            continue
        couples = sorted(
            {tuple(sorted((p.pid, p.partner))) for p in alive if p.partner and s.persons[p.partner].household == hid},
            key=lambda c: (-max(s.persons[c[0]].birth_t, s.persons[c[1]].birth_t), c),
        )
        if len(couples) < 2:
            continue
        c = couples[0]
        movers = [s.persons[c[0]], s.persons[c[1]]]
        movers += [k for k in alive if k.pid not in c and not adult(w, k) and (k.mother in c or k.father in c)]
        new = w._new_household(hh.region, hh.settlement, [])
        s.households[new].tile_est = {k: list(v) for k, v in hh.tile_est.items()}
        w.emit(
            "household.formed",
            [new],
            {"members": [m.pid for m in movers], "settlement": hh.settlement, "from": hid, "reason": "fission"},
        )
        share_stores(w, hid, new, len(movers), len(alive), "fission")
        for m in movers:
            move_person(w, m, new, "fission")


# ====================================================================================== transmission
def transmission_month(w: World) -> None:
    s, t, kc = w.state, w.state.t, w.params.knowledge
    for sid in live_settlements(w):
        region = s.settlements[sid].region
        g = w.g("transmit", sid, t)
        people = residents(w, sid)
        if not people:
            continue
        # technologies seen in daily use: from household members (often) and neighbours (rarely)
        local_techs = sorted({x for p in people for x in p.techs if not TECHS[x].basic})
        for p in people:
            if w.age_days(p) < 10 * 360:
                continue
            hh_techs = {x for m in s.households[p.household or ""].members for x in s.persons[m].techs}
            for tech in local_techs:
                if tech in p.techs or not all(q in p.techs for q in TECHS[tech].prereqs):
                    continue
                chance = kc.tech_observe_month_permille if tech in hh_techs else kc.tech_observe_month_permille // 6
                if int(g.integers(0, 1000)) < chance:
                    learn_tech(p, tech)
                    w.emit(
                        "tech.learned",
                        [p.pid],
                        {"tech": tech, "via": "household" if tech in hh_techs else "neighbours"},
                    )
        # teaching
        school = any(
            i.dissolved_t is None and i.scope_settlement == sid and "school" in i.rules.get("provisions", [])
            for i in s.institutions.values()
        )
        school_building = settlement_has(w, sid, "school")
        teaching = {
            a["pid"] for h in s.settlements[sid].households for a in s.households[h].plan if a["act"] == "teach"
        }
        ritual = {a["pid"] for h in s.settlements[sid].households for a in s.households[h].plan if a["act"] == "ritual"}
        for teacher in people:
            if teacher.pid not in teaching:
                continue
            learners = [
                q
                for q in people
                if 6 * 360 <= w.age_days(q) < 16 * 360
                and q.pid != teacher.pid
                and (q.household == teacher.household or (school and _member_household(w, q, sid)))
            ][:15]
            top_skill = max(sorted(teacher.skills), key=lambda k: teacher.skills[k])
            gain = kc.teaching_skill_gain_per_month * (2 if school_building else 1)
            for q in learners:
                q.skills[top_skill] = min(teacher.skills[top_skill], q.skills.get(top_skill, 0) + gain)
                teachable = [
                    x for x in teacher.techs if x not in q.techs and all(r in q.techs for r in TECHS[x].prereqs)
                ]
                if teachable and int(g.integers(0, 1000)) < 250:
                    tech = teachable[int(g.integers(0, len(teachable)))]
                    learn_tech(q, tech)
                    w.emit("tech.learned", [q.pid, teacher.pid], {"tech": tech, "via": "teaching"})
                will = (teacher.policy or {}).get("teaching_willingness", 5)
                if int(g.integers(0, 1000)) < kc.teacher_belief_month_permille * will // 5:
                    _pass_belief(w, g, teacher, q, "teaching")
                bump(q, teacher.pid, 30, 30, t)
            teacher.skills["teaching"] = min(100, teacher.skills.get("teaching", 0) + 1)
        # parents to children
        for child in people:
            age = w.age_days(child)
            if not 5 * 360 <= age < 16 * 360:
                continue
            parents = [s.persons[x] for x in (child.mother, child.father) if x and s.persons[x].alive]
            if parents and int(g.integers(0, 1000)) < kc.parent_belief_month_permille:
                _pass_belief(w, g, parents[int(g.integers(0, len(parents)))], child, "family")
        # conversations
        talkers = [p for p in people if w.age_days(p) >= 10 * 360]
        if len(talkers) >= 2:
            pairs = max(1, len(talkers) * kc.conversation_pairs_per_100 // 100)
            for _ in range(pairs):
                a = talkers[int(g.integers(0, len(talkers)))]
                others = [q for q in talkers if q.pid != a.pid]
                weights = [
                    1
                    + 3 * kin_weight(s, a.pid, q.pid)
                    + (3 if q.household == a.household else 0)
                    + max(0, a.rel.get(q.pid, [0])[0]) // 100
                    for q in others
                ]
                b = _pick_weighted(g, others, weights)
                _converse(w, g, a, b)
        # observance: ritual reinforces one's own strongest beliefs and the household's
        for p in people:
            if p.pid in ritual:
                for _bid, h in sorted(p.beliefs.items(), key=lambda kv: (-int(kv[1]["c"]), kv[0]))[:3]:
                    h["c"] = min(1000, int(h["c"]) + kc.belief_reinforce)
                    h["r"] = t
        # writing and reading
        for p in people:
            if "writing" not in p.techs or not adult(w, p) or not p.beliefs:
                continue
            p.literate = True
            hid = p.household or ""
            prio = (p.policy or {}).get("priorities", {}).get("knowledge", 3)
            if prio >= 5 and int(g.integers(0, 1000)) < 30:
                bid, h = sorted(p.beliefs.items(), key=lambda kv: (-int(kv[1]["c"]), kv[0]))[0]
                if int(h["c"]) >= 600 and not any(s.texts[x].ref == bid for x in s.households[hid].texts):
                    xid = f"x-{p.next_id('x').replace(':', '-')}"
                    s.texts[xid] = Text(xid, "written", bid, hid, t)
                    s.households[hid].texts.append(xid)
                    w.emit("text.written", [p.pid], {"text": xid, "belief": bid, "holder": hid})
        for p in people:
            if not p.literate or not p.household:
                continue
            texts = s.households[p.household].texts
            if texts and int(g.integers(0, 1000)) < 60:
                x = s.texts[texts[int(g.integers(0, len(texts)))]]
                if hold(p, x.ref, 600, "text", t):
                    w.emit("belief.adopted", [p.pid], {"belief": x.ref, "via": "text", "text": x.xid})
        del region
    _belief_decay(w)


def _member_household(w: World, q: Person, sid: str) -> bool:
    s = w.state
    hh_members = set(s.households[q.household or ""].members) if q.household else set()
    for inst in s.institutions.values():
        if inst.dissolved_t is None and inst.scope_settlement == sid and hh_members & set(inst.members):
            return True
    return False


def _pass_belief(w: World, g: np.random.Generator, src: Person, dst: Person, via: str) -> None:
    t = w.state.t
    cands = [(b, h) for b, h in sorted(src.beliefs.items()) if h.get("stance") != "reject" and b not in dst.beliefs]
    if not cands:
        return
    b, h = _pick_weighted(g, cands, [int(x[1]["c"]) for x in cands])
    if hold(dst, b, int(h["c"]) * 7 // 10, via, t):
        w.emit("belief.adopted", [dst.pid, src.pid], {"belief": b, "via": via})
        _cap_beliefs(w, dst)


def _converse(w: World, g: np.random.Generator, a: Person, b: Person) -> None:
    s, t, kc = w.state, w.state.t, w.params.knowledge
    bump(a, b.pid, 10, 5, t)
    bump(b, a.pid, 10, 5, t)
    cands = sorted(
        ((bid, h) for bid, h in a.beliefs.items() if h.get("stance") != "reject"),
        key=lambda kv: (-int(kv[1]["c"]), kv[0]),
    )[:3]
    if not cands:
        return
    bid, h = _pick_weighted(g, cands, [int(x[1]["c"]) for x in cands])
    if bid in b.beliefs:
        for x in (a, b):
            x.beliefs[bid]["c"] = min(1000, int(x.beliefs[bid]["c"]) + kc.belief_reinforce)
            x.beliefs[bid]["r"] = t
        return
    default_trust = 300 + 40 * int((b.policy or {}).get("trust_default", 5))
    tr = b.rel.get(a.pid, [0, default_trust])[1]
    chance = 400 * int(h["c"]) // 1000 * tr // 1000 * (500 + 10 * b.traits.get("openness", 50)) // 1000
    h["r"] = t
    adopt = int(g.integers(0, 1000)) < chance
    gate = getattr(w, "laya", None)
    if gate is not None and bid in s.beliefs and b.beliefs:
        own = "; ".join(
            s.beliefs[x].text
            for x, _ in sorted(b.beliefs.items(), key=lambda kv: (-int(kv[1]["c"]), kv[0]))[:2]
            if x in s.beliefs
        )
        taught = s.beliefs[bid].text
        state = f'My beliefs: {own}\nA neighbour taught me this: "{taught}"'
        verdict = gate.decide(
            w,
            residence_region(w, b),
            "belief_stance",
            f"{b.pid}:{bid}:{t}",
            "Given my own beliefs, how do I respond to the teaching my neighbour gave me?",
            STANCE_OPTIONS,
            state,
            0 if adopt else 2,
        )
        if verdict is not None:  # only if belief_stance is enabled to act (it is not, by default)
            adopt = verdict in (0, 1)
    if adopt:
        hold(b, bid, int(h["c"]) * 6 // 10, "conversation", t)
        w.emit("belief.adopted", [b.pid, a.pid], {"belief": bid, "via": "conversation"})
        _cap_beliefs(w, b)
    del s


def _cap_beliefs(w: World, p: Person) -> None:
    while len(p.beliefs) > BELIEF_CAP:
        bid = sorted(p.beliefs.items(), key=lambda kv: (int(kv[1]["c"]), kv[0]))[0][0]
        del p.beliefs[bid]
        w.emit("belief.dropped", [p.pid], {"belief": bid, "reason": "displaced"})


def _belief_decay(w: World) -> None:
    s, t, kc = w.state, w.state.t, w.params.knowledge
    for p in s.alive():
        drop = []
        for bid, h in sorted(p.beliefs.items()):
            if int(h.get("r", h["t"])) < t - cal.DAYS_PER_MONTH:
                h["c"] = int(h["c"]) - kc.belief_decay_month
            if int(h["c"]) < kc.belief_drop_below:
                drop.append(bid)
        for bid in drop:
            del p.beliefs[bid]
            w.emit("belief.dropped", [p.pid], {"belief": bid, "reason": "faded"})


# ======================================================================================= exploration
def exploration_month(w: World) -> None:
    s, t, a = w.state, w.state.t, w.atlas
    for hid, hh in sorted(s.households.items()):
        if hh.dissolved_t is not None:
            continue
        # everyday movement: the stalest estimates within an hour and a half of home are seen again
        home0 = s.settlements[hh.settlement].tile
        dist0 = a.distance_field(home0, s.links_open)
        near = sorted((int(est[0]), int(k)) for k, est in hh.tile_est.items() if 0 <= int(dist0[int(k)]) <= 15)
        for _, tile in near[:8]:
            hh.tile_est[str(tile)] = w._observe(tile)
        slots = [a for a in hh.plan if a["act"] == "explore"]
        if not slots:
            continue
        explorers = [s.persons[x] for x in sorted({a["pid"] for a in slots}) if s.persons[x].alive]
        effort = sum(a["cap"] for a in slots)  # permille worker-days per day
        g = w.g("explore", hid, t)
        home = s.settlements[hh.settlement].tile
        dist = a.distance_field(home, s.links_open)
        reach = np.nonzero((dist >= 0) & (dist <= 400))[0]
        unknown = [int(i) for i in reach if str(int(i)) not in hh.tile_est]
        unknown.sort(key=lambda i: (int(dist[i]), i))
        found = unknown[: max(1, 12 * effort // 1000)]
        stale = sorted((int(est[0]), int(k)) for k, est in hh.tile_est.items() if 0 <= int(dist[int(k)]) <= 400)
        for _, tile in stale[: max(1, 12 * effort // 1000)]:
            hh.tile_est[str(tile)] = w._observe(tile)
        landing = None
        if s.links_open and has_structure(w, hid, "boat") and int(g.integers(0, 1000)) < 250 * effort // 1000:
            landing = _sea_landing(w, g, hh.region, home)
            if landing is not None:
                d2 = a.distance_field(landing, True)
                coast = [int(i) for i in np.nonzero((d2 >= 0) & (d2 <= 60))[0] if str(int(i)) not in hh.tile_est]
                coast.sort(key=lambda i: (int(d2[i]), i))
                found += [i for i in coast[:12] if i not in found]
        if not found:
            continue
        for tile in found:
            hh.tile_est[str(tile)] = w._observe(tile)
        bits = 0
        for tile in found:
            bits |= 1 << tile
        for m in hh.members:
            s.persons[m].known |= bits
        w.emit(
            "exploration",
            [hid] + [p.pid for p in explorers],
            {
                "tiles": len(found),
                "farthest": int(max((int(dist[x]) for x in found if dist[x] >= 0), default=0)),
                "by_sea": landing is not None,
            },
        )
        seen = set(found)
        for tile in found:
            seen.update(n for n, _ in a.neighbors(tile))
        for sid2 in live_settlements(w):
            if sid2 == hh.settlement or sid2 in s.settlements[hh.settlement].knows:
                continue
            if s.settlements[sid2].tile in seen:
                make_contact(w, hid, sid2, "sea voyage" if landing is not None else "exploration")


def _sea_landing(w: World, g: np.random.Generator, region: int, home: int) -> int | None:
    a = w.atlas
    others = [r for r in range(w.n_regions) if r != region]
    target = others[int(g.integers(0, len(others)))]
    coast = [i for i in range(target * a.S * a.S, (target + 1) * a.S * a.S) if a.coast[i] and a.passable(i, True)]
    if not coast:
        return None
    return coast[int(g.integers(0, len(coast)))]


def make_contact(w: World, hid: str, sid2: str, via: str, news: str | None = None) -> None:
    s, t = w.state, w.state.t
    sid = s.households[hid].settlement
    for x, y in ((sid, sid2), (sid2, sid)):
        if y not in s.settlements[x].knows:
            s.settlements[x].knows = sorted([*s.settlements[x].knows, y])
    ra, rb = s.settlements[sid].region, s.settlements[sid2].region
    if ra == rb:
        w.emit("exploration", [hid], {"found_settlement": sid2, "via": via})
        return
    key = "|".join(sorted((region_tag(ra), region_tag(rb))))
    first = key not in s.contacts
    if first:
        s.contacts[key] = t
    w.emit(
        "contact.first" if first else "exploration",
        [hid],
        {
            "settlements": [sid, sid2],
            "regions": [region_tag(ra), region_tag(rb)],
            "via": via,
            "first_between_peoples": first,
        },
    )
    a_people = residents(w, sid)
    b_people = residents(w, sid2)
    for p in a_people:
        remember(p, t, "contact", news or f"Our people found strangers living at a distant place ({via}).", 9)
    for p in b_people:
        remember(p, t, "contact", news or "Strangers from a distant land came among us.", 9)
    for group in (a_people, b_people):
        speaker = _leader_or_elder(w, group)
        if speaker is not None:
            w.raise_situation(
                speaker,
                "contact",
                {"stakes": 75, "novelty": 95},
                {"other_settlement": sid2 if group is a_people else sid, "via": via},
            )


def _leader_or_elder(w: World, group: list[Person]) -> Person | None:
    s = w.state
    adults = [p for p in group if adult(w, p)]
    if not adults:
        return None
    for p in adults:
        for iid, role in sorted(p.roles.items()):
            if role == "leader" and iid in s.institutions and s.institutions[iid].dissolved_t is None:
                return p
    return sorted(adults, key=lambda p: (-p.reputation, p.birth_t, p.pid))[0]


NEWS_OF_STRANGERS = "Word came along the newly opened routes of a people living at a distant place."


def contact_opening(w: World) -> None:
    """The passes and the sea open.

    Pre-registered default (``atlas.contact_introduction == "none"``): nothing else is forced; meetings come only
    from exploration and migration. ``"nearest"`` is the exploratory contact branch (ADR 0013): each living
    settlement, in id order, learns of its nearest foreign settlement by path distance over the open links (ties by
    id), unless it already knows it. Both sides receive the same news, and the rule is identical for every people.
    What follows (trade, raids, deliberation) is left to the ordinary rules."""
    if w.params.atlas.contact_introduction != "nearest":
        return None
    s, a = w.state, w.atlas
    live = live_settlements(w)
    for sid in live:
        here = s.settlements[sid]
        hids = sorted(h for h in here.households if s.households[h].dissolved_t is None)
        dist = a.distance_field(here.tile, True)
        foreign = sorted(
            (int(dist[s.settlements[x].tile]), x)
            for x in live
            if s.settlements[x].region != here.region and int(dist[s.settlements[x].tile]) >= 0
        )
        if not hids or not foreign or foreign[0][1] in here.knows:
            continue
        make_contact(w, hids[0], foreign[0][1], "word along the opened routes", news=NEWS_OF_STRANGERS)


# ======================================================================================= institutions
def validate_institution(data: Any) -> tuple[dict[str, Any] | None, str | None]:
    if not isinstance(data, dict):
        return None, "not an object"
    try:
        name = str(data.get("name", "")).strip()[:60]
        purpose = str(data.get("purpose", "")).strip()[:300]
        prov = [str(x) for x in data.get("provisions", [])]
        bad = [x for x in prov if x not in PROVISIONS]
        if bad or not prov:
            return None, f"provisions must be a non-empty subset of {PROVISIONS}"
        contribution = int(data.get("contribution_permille", 0))
        labor = int(data.get("labor_days_per_month", 0))
        leadership = str(data.get("leadership", "council"))
        sanction = str(data.get("sanction", "none"))
        inheritance = str(data.get("inheritance", "none"))
        build = [str(x) for x in data.get("build", [])][:2]
    except (TypeError, ValueError) as exc:
        return None, str(exc)[:200]
    if not name or not 0 <= contribution <= 300 or not 0 <= labor <= 6:
        return None, "name required; contribution_permille 0..300; labor_days_per_month 0..6"
    if leadership not in LEADERSHIP or sanction not in SANCTIONS or inheritance not in INHERITANCE:
        return None, "invalid leadership, sanction or inheritance"
    if any(b not in COMMUNITY_BUILDINGS for b in build):
        return None, f"build must be a subset of {COMMUNITY_BUILDINGS}"
    return {
        "name": name,
        "purpose": purpose,
        "provisions": sorted(set(prov)),
        "contribution_permille": contribution,
        "labor_days_per_month": labor,
        "leadership": leadership,
        "sanction": sanction,
        "inheritance": inheritance,
        "build": build,
    }, None


AUTHORITY_TO_LEADERSHIP = {
    "egalitarian": "rotation",
    "consensus": "council",
    "merit": "merit",
    "seniority": "seniority",
    "hereditary": "hereditary",
    "strong_leader": "merit",
}
PRIORITY_TO_PROVISION = {
    "community": "relief",
    "security": "relief",
    "knowledge": "school",
    "devotion": "observance",
    "status": "dispute",
    "craft": "market",
    "family": "relief",
    "exploration": "projects",
    "leisure": "observance",
}
PROVISION_BUILDING = {
    "school": "school",
    "defense": "wall",
    "observance": "meeting_hall",
    "dispute": "meeting_hall",
    "relief": "granary",
    "market": "meeting_hall",
    "projects": "well",
}


def template_proposal(w: World, founder: Person) -> dict[str, Any]:
    """Local (non-LLM) institution proposal derived from the founder's own policy (treatment-neutral)."""
    pol = founder.policy
    prio = pol["priorities"]
    ranked = sorted(prio, key=lambda k: (-prio[k], k))
    prov = []
    for k in ranked[:2]:
        x = PRIORITY_TO_PROVISION[k]
        if x not in prov:
            prov.append(x)
    if pol["conflict_style"] in ("mediate", "negotiate") and "dispute" not in prov:
        prov.append("dispute")
    build = [PROVISION_BUILDING[prov[0]]]
    return {
        "name": f"{make_name(w.seed, founder.pid, 'inst', w.state.t)} circle",
        "purpose": "",
        "provisions": sorted(prov),
        "contribution_permille": min(300, 20 * pol["share_neighbors"]),
        "labor_days_per_month": 2 if prio["community"] >= 7 else 1,
        "leadership": AUTHORITY_TO_LEADERSHIP[pol["authority_preference"]],
        "sanction": "expel"
        if pol["reciprocity"] and pol["honesty"] >= 7
        else "warning"
        if pol["reciprocity"]
        else "none",
        "inheritance": "none",
        "build": build,
    }


def institutions_month(w: World) -> None:
    s, t = w.state, w.state.t
    for sid in live_settlements(w):
        people = residents(w, sid)
        g = w.g("institutions", sid, t)
        insts = [
            i
            for i in sorted(s.institutions.values(), key=lambda i: i.iid)
            if i.dissolved_t is None and i.scope_settlement == sid
        ]
        n_households = len(s.settlements[sid].households)
        # founding: someone who values building institutions raises a proposal (resolved by MANAS)
        if n_households >= 3 and len(insts) < 3:
            for p in people:
                if not adult(w, p) or not p.policy or p.institutions:
                    continue
                pol = p.policy
                if pol["institution_building"] >= 6 and int(g.integers(0, 1000)) < 8 * (
                    pol["institution_building"] - 5
                ):
                    w.raise_situation(
                        p,
                        "institution",
                        {"stakes": 60, "novelty": 60},
                        {"settlement": sid, "existing": [i.name for i in insts]},
                        candidates=[template_proposal(w, p)],
                    )
                    break
        for inst in insts:
            _operate(w, g, inst, people)


def found_institution(w: World, founder: Person, proposal: dict[str, Any], source: str) -> str | None:
    """Create an institution if enough household heads of the settlement accept it (local vote rule)."""
    s, t = w.state, w.state.t
    sid = settlement_of(w, founder)
    if sid is None or not founder.alive:
        return None
    people = residents(w, sid)
    heads = []
    for hid in sorted(s.settlements[sid].households):
        adults = sorted(
            (s.persons[m] for m in s.households[hid].members if s.persons[m].alive and adult(w, s.persons[m])),
            key=lambda p: (p.birth_t, p.pid),
        )
        if adults:
            heads.append(adults[0])
    yes = []
    for h in heads:
        if h.pid == founder.pid:
            yes.append(h.pid)
            continue
        pol = h.policy or {}
        score = int(pol.get("institution_building", 5)) + max(0, h.rel.get(founder.pid, [0])[0]) // 200
        score += (
            2 if AUTHORITY_TO_LEADERSHIP.get(pol.get("authority_preference", ""), "") == proposal["leadership"] else 0
        )
        score -= proposal["contribution_permille"] // 100 if not pol.get("reciprocity", True) else 0
        if score >= 5:
            yes.append(h.pid)
    if len(yes) < max(2, (len(heads) + 2) // 3):
        w.emit(
            "institution.rejected",
            [founder.pid],
            {"proposal": proposal, "settlement": sid, "support": len(yes), "heads": len(heads), "source": source},
        )
        remember(founder, t, "institution", f"My proposal '{proposal['name']}' found too little support.", 6)
        return None
    iid = s.new_id(s.settlements[sid].region, "i")
    rules = dict(proposal)
    if "observance" in rules["provisions"]:
        rules["creed"] = [b for b, _ in sorted(founder.beliefs.items(), key=lambda kv: (-int(kv[1]["c"]), kv[0]))[:2]]
    inst = Institution(
        iid,
        s.settlements[sid].region,
        proposal["name"],
        proposal.get("purpose", ""),
        t,
        founder.pid,
        sid,
        members=sorted(yes),
        rules=rules,
    )
    s.institutions[iid] = inst
    for pid in yes:
        q = s.persons[pid]
        q.institutions = sorted({*q.institutions, iid})
    w.emit(
        "institution.founded",
        [founder.pid],
        {"institution": iid, "settlement": sid, "rules": rules, "members": sorted(yes), "source": source},
    )
    _choose_leader(w, inst)
    for p in people:
        remember(p, t, "institution", f"The {proposal['name']} was founded among us.", 6, iid)
        if p.policy and "new_institution" in p.policy.get("reconsider_when", []) and adult(w, p):
            w.raise_situation(p, "new_institution", {"stakes": 40, "novelty": 50}, {"institution": iid})
    return iid


def _choose_leader(w: World, inst: Institution) -> None:
    s, t = w.state, w.state.t
    rule = inst.rules.get("leadership", "council")
    current = next((pid for pid, r in sorted(inst.roles.items()) if r == "leader"), None)
    members = [s.persons[m] for m in inst.members if s.persons[m].alive]
    if not members or rule == "council":
        return
    term = {"election": 5 * 360, "rotation": 360}.get(rule)
    since = int(inst.rules.get("leader_since", -1))
    if current and s.persons[current].alive and current in inst.members and (term is None or t - since < term):
        return
    g = w.g("leader", inst.iid, t)
    if rule == "seniority":
        choice = sorted(members, key=lambda p: (p.birth_t, p.pid))[0]
    elif rule == "merit":
        choice = sorted(members, key=lambda p: (-(p.reputation + p.skills.get("leadership", 0) * 5), p.pid))[0]
    elif rule == "hereditary" and current:
        kids = [s.persons[c] for c in s.persons[current].children if s.persons[c].alive and adult(w, s.persons[c])]
        choice = (
            sorted(kids, key=lambda p: (p.birth_t, p.pid))[0]
            if kids
            else sorted(members, key=lambda p: (-(p.reputation + p.skills.get("leadership", 0) * 5), p.pid))[0]
        )
    elif rule == "rotation":
        order = sorted(members, key=lambda p: p.pid)
        idx = (order.index(s.persons[current]) + 1) % len(order) if current in [p.pid for p in order] else 0
        choice = order[idx]
    else:  # election: support from members' affinity and the candidate's reputation
        votes: dict[str, int] = {}
        for v in members:
            cands = [c for c in members if c.pid != v.pid] or members
            best = max(cands, key=lambda c: (v.rel.get(c.pid, [0])[0] + c.reputation + int(g.integers(0, 100)), c.pid))
            votes[best.pid] = votes.get(best.pid, 0) + 1
        top = max(votes.values())
        choice = s.persons[sorted(k for k, v in votes.items() if v == top)[0]]
    if current and current in inst.roles:
        inst.roles.pop(current, None)
        s.persons[current].roles.pop(inst.iid, None)
    inst.roles[choice.pid] = "leader"
    choice.roles[inst.iid] = "leader"
    choice.reputation += 20
    inst.rules["leader_since"] = t
    w.emit("institution.leader", [choice.pid], {"institution": inst.iid, "rule": rule, "previous": current})
    if choice.policy and "leadership" in choice.policy.get("reconsider_when", []):
        w.raise_situation(choice, "leadership", {"stakes": 60, "novelty": 50}, {"institution": inst.iid})


def _operate(w: World, g: np.random.Generator, inst: Institution, people: list[Person]) -> None:
    s, t = w.state, w.state.t
    sid = inst.scope_settlement or ""
    inst.members = [m for m in inst.members if s.persons[m].alive and settlement_of(w, s.persons[m]) == sid]
    member_set = set(inst.members)
    # joining and leaving
    for p in people:
        if p.pid in member_set or not adult(w, p):
            continue
        pol = p.policy or {}
        kin = max((kin_weight(s, p.pid, m) for m in inst.members), default=0)
        score = (
            int(pol.get("institution_building", 4))
            + kin
            + (2 if p.household and any(m in member_set for m in s.households[p.household].members) else 0)
        )
        if score >= 6 and int(g.integers(0, 1000)) < 150:
            inst.members = sorted([*inst.members, p.pid])
            member_set.add(p.pid)
            p.institutions = sorted({*p.institutions, inst.iid})
            w.emit("institution.joined", [p.pid], {"institution": inst.iid})
    if len(inst.members) < 2:
        inst.dissolved_t = t
        for m in inst.members:
            s.persons[m].institutions = [x for x in s.persons[m].institutions if x != inst.iid]
            s.persons[m].roles.pop(inst.iid, None)
        w.emit(
            "institution.dissolved",
            [inst.founder],
            {"institution": inst.iid, "reason": "too few members"},
            region=inst.region,
        )
        return
    _choose_leader(w, inst)
    prov = inst.rules.get("provisions", [])
    households = sorted({s.persons[m].household or "" for m in inst.members} - {""})
    contributed: dict[str, int] = {}
    relief: dict[str, int] = {}
    if "relief" in prov and inst.rules.get("contribution_permille", 0) > 0:
        for hid in households:
            pol = household_policy(w, hid)
            cons = max(1, s.households[hid].consumption)
            surplus = w.store(hid, "food") - pol["food_reserve_days"] * cons
            if surplus <= 0:
                continue
            if pol["honesty"] <= 3 and int(g.integers(0, 10)) >= pol["honesty"] + 4:
                _sanction(w, inst, hid)  # shirking is noticed by the other members
                continue
            amt = surplus * inst.rules["contribution_permille"] // 1000
            if amt > 0:
                s.H.add(s.households[hid].row, "food", t, -amt)
                inst.treasury_food += amt
                contributed[hid] = amt
                s.households[hid].dirty = True
                w.refresh_household(hid)
        for hid in households:
            cons = max(1, s.households[hid].consumption)
            if s.households[hid].food_mode == "rationing" or w.store(hid, "food") < 5 * cons:
                amt = min(inst.treasury_food, 20 * cons)
                if amt > 0:
                    inst.treasury_food -= amt
                    s.H.add(s.households[hid].row, "food", t, amt)
                    relief[hid] = amt
                    s.households[hid].dirty = True
                    w.refresh_household(hid)
                    for m in s.households[hid].members:
                        bump(s.persons[m], inst.founder, 30, 30, t)
        spoil = (
            inst.treasury_food * w.params.economy.spoilage_granary_permille // 1000
            if settlement_has(w, sid, "granary")
            else inst.treasury_food * w.params.economy.spoilage_month_permille // 1000
        )
        if spoil:
            inst.treasury_food -= spoil
            s.flow("food", "out", spoil)
    if contributed or relief:
        w.emit(
            "institution.obligations",
            [inst.iid],
            {"contributed": contributed, "relief": relief, "treasury_food": inst.treasury_food},
            region=inst.region,
        )
    # community construction: materials levied from members' households with surplus
    if ("projects" in prov or inst.rules.get("build")) and w.community_project(sid) is None:
        for kind in inst.rules.get("build", []) or ["meeting_hall"]:
            spec = w.params.economy.structures[kind]
            knows = {x for m in inst.members for x in s.persons[m].techs}
            if (spec.requires and spec.requires not in knows) or settlement_has(w, sid, kind):
                continue
            mats = {i: getattr(spec, i) for i in ("wood", "stone", "clay", "metal") if getattr(spec, i)}
            avail = {i: sum(max(0, w.store(h, i) - 10_000) for h in households) for i in mats}
            if all(avail[i] >= q for i, q in mats.items()):
                for i, q in mats.items():
                    left = q
                    for h in households:
                        take = min(left, max(0, w.store(h, i) - 10_000))
                        if take > 0:
                            s.H.add(s.households[h].row, i, t, -take)
                            s.flow(i, "out", take)
                            left -= take
                            s.households[h].dirty = True
                            w.refresh_household(h)
                from ethosutra.v3.state import Project  # noqa: PLC0415

                jid = s.new_id(inst.region, "j")
                s.projects[jid] = Project(
                    jid,
                    s.J.add_row(t),
                    "build",
                    kind,
                    inst.iid,
                    None,
                    s.settlements[sid].tile,
                    spec.labor_days * 1000,
                    t,
                    mats,
                )
                w.emit(
                    "construction.started",
                    [inst.iid],
                    {
                        "project": jid,
                        "kind": kind,
                        "owner": inst.iid,
                        "materials": mats,
                        "tile": s.settlements[sid].tile,
                    },
                )
            break
    # shared observance: the creed is reinforced among members and slowly adopted by them
    if "observance" in prov:
        for bid in inst.rules.get("creed", []):
            if bid not in s.beliefs:
                continue
            for m in inst.members:
                q = s.persons[m]
                if bid in q.beliefs:
                    q.beliefs[bid]["c"] = min(1000, int(q.beliefs[bid]["c"]) + 20)
                    q.beliefs[bid]["r"] = t
                elif int(g.integers(0, 1000)) < 50 and hold(q, bid, 500, "institution", t):
                    w.emit("belief.adopted", [q.pid], {"belief": bid, "via": "institution", "institution": inst.iid})
                    _cap_beliefs(w, q)


def _sanction(w: World, inst: Institution, hid: str) -> None:
    s, t = w.state, w.state.t
    rule = inst.rules.get("sanction", "none")
    if rule == "none":
        return
    for m in s.households[hid].members:
        if m not in inst.members:
            continue
        q = s.persons[m]
        q.reputation -= 10
        if rule == "expel":
            inst.members = [x for x in inst.members if x != m]
            q.institutions = [x for x in q.institutions if x != inst.iid]
            q.roles.pop(inst.iid, None)
            inst.roles.pop(m, None)
            w.emit("institution.left", [m], {"institution": inst.iid, "reason": "expelled for not contributing"})
            remember(q, t, "institution", f"I was expelled from the {inst.name}.", 7, inst.iid)


# ========================================================================================== conflict
def _grievance(w: World, a: str, b: str) -> int:
    return int(w.state.stats.setdefault("grievance", {}).get("|".join(sorted((a, b))), 0))


def _add_grievance(w: World, a: str, b: str, amount: int, *, victim: str | None = None, kind: str = "") -> None:
    """Grievance between ``a`` and ``b`` (one symmetric amount per pair). ``victim`` records who was wronged,
    so that the wronged side responds and any restitution flows to it; a mutual grievance (a fight) keeps the
    pair's earlier record."""
    gv = w.state.stats.setdefault("grievance", {})
    meta = w.state.stats.setdefault("grievance_meta", {})
    key = "|".join(sorted((a, b)))
    gv[key] = max(0, int(gv.get(key, 0)) + amount)
    if victim is not None:
        meta[key] = {"victim": victim, "kind": kind}
    if gv[key] == 0:
        del gv[key]
        meta.pop(key, None)


def conflict_month(w: World) -> None:
    s, t, cc = w.state, w.state.t, w.params.conflict
    gv = s.stats.setdefault("grievance", {})
    meta = s.stats.setdefault("grievance_meta", {})
    if cal.month_index(t) == 0:
        for k in sorted(gv):
            gv[k] = int(gv[k]) * (1000 - cc.grievance_decay_year_permille) // 1000
            if gv[k] <= 0:
                del gv[k]
                meta.pop(k, None)
    for sid in live_settlements(w):
        g = w.g("conflict", sid, t)
        hids = [h for h in s.settlements[sid].households if s.households[h].dissolved_t is None]
        for hid in sorted(hids):
            hh = s.households[hid]
            if hh.food_mode != "rationing" and w.store(hid, "food") >= 3 * max(1, hh.consumption):
                continue
            pol = household_policy(w, hid)
            if pol["honesty"] > 3 or pol["risk_tolerance"] < 5 or int(g.integers(0, 1000)) >= 150:
                continue
            victims = [h for h in hids if h != hid and w.store(h, "food") > 40 * max(1, s.households[h].consumption)]
            if not victims:
                continue
            victim = max(victims, key=lambda h: (w.store(h, "food"), h))
            amt = min(w.store(victim, "food") // 10, 15 * max(1, hh.consumption))
            w.transfer(victim, hid, "food", amt, "theft")
            if int(g.integers(0, 1000)) < 500:
                _add_grievance(w, hid, victim, 300, victim=victim, kind="theft")
                w.emit("conflict.dispute", [victim, hid], {"kind": "theft", "amount": amt, "settlement": sid})
                for m in s.households[victim].members:
                    for x in hh.members:
                        bump(s.persons[m], x, -200, -300, t)
        _resolve_disputes(w, g, sid)
        _raids(w, g, sid)


def _resolve_disputes(w: World, g: np.random.Generator, sid: str) -> None:
    s, t = w.state, w.state.t
    gv = s.stats.get("grievance", {})
    meta = s.stats.setdefault("grievance_meta", {})
    council = next(
        (
            i
            for i in sorted(s.institutions.values(), key=lambda i: i.iid)
            if i.dissolved_t is None and i.scope_settlement == sid and "dispute" in i.rules.get("provisions", [])
        ),
        None,
    )
    for key in sorted(gv):
        x, y = key.split("|")
        if not (x in s.households and y in s.households) or int(gv.get(key, 0)) < 300:
            continue
        # ``a`` is the wronged household (it responds and receives restitution), ``b`` the other party
        info = meta.get(key, {})
        a = str(info.get("victim", x))
        b = y if a == x else x
        ha, hb = s.households[a], s.households[b]
        if ha.dissolved_t is not None or hb.dissolved_t is not None or ha.settlement != sid or hb.settlement != sid:
            continue
        style = household_policy(w, a)["conflict_style"]
        gate = getattr(w, "laya", None)
        head = _head(w, a)
        if gate is not None and head is not None:
            local = [o[0] for o in CONFLICT_OPTIONS].index("assert" if style == "retaliate" else style)
            what = (
                "Someone from a neighbouring household took food from my household's store."
                if info.get("kind", "theft") == "theft"
                else "A neighbouring household wronged mine."
            )
            way = CONFLICT_WAYS[style]
            commits = "; ".join((head.policy or {}).get("commitments", [])[:2])
            state = f"{what} My way: {way}" + (f" My commitments: {commits}" if commits else "")
            choice = gate.decide(
                w,
                ha.region,
                "conflict_response",
                f"{a}|{b}|{t}",  # wronged|other|day
                "How do I respond to this dispute?",
                CONFLICT_OPTIONS,
                state,
                local,
            )
            if choice is not None:
                style = CONFLICT_OPTIONS[choice][0] if not (style == "retaliate" and choice == 3) else "retaliate"
        mode = None
        if council is not None:
            mode = "mediated by " + council.name
        elif style in ("negotiate", "mediate") and int(g.integers(0, 1000)) < 500:
            mode = "negotiated" if style == "negotiate" else "mediated by an elder"
        elif style == "avoid":
            ha.rationing_months = max(ha.rationing_months, 6)  # migration_month will consider moving away
            mode = "avoidance"
        elif style in ("assert", "retaliate") and int(g.integers(0, 1000)) < 300:
            fighters_a = [s.persons[m] for m in ha.members if s.persons[m].alive and adult(w, s.persons[m])]
            fighters_b = [s.persons[m] for m in hb.members if s.persons[m].alive and adult(w, s.persons[m])]
            w.emit("conflict.dispute", [a, b], {"kind": "fight", "settlement": sid})
            for side in (fighters_a, fighters_b):
                for p in side:
                    if int(g.integers(0, 1000)) < 15:
                        w.kill(p, "violence", by=b if p in fighters_a else a)
            _add_grievance(w, a, b, 200)
            continue
        if mode:
            if mode != "avoidance":
                amt = min(w.store(b, "food") // 5, int(gv.get(key, 0)) * 30)
                if amt > 0:
                    w.transfer(b, a, "food", amt, "restitution")
            gv.pop(key, None)
            meta.pop(key, None)
            w.emit("conflict.resolved", [a, b], {"mode": mode, "settlement": sid})


def _strength(w: World, people: list[Person], hid_set: set[str]) -> int:
    s = w.state
    total = 0
    for p in people:
        if not adult(w, p) or w.age_days(p) >= 60 * 360 or p.disease.get("s") == "I":
            continue
        st = 1000
        hid = p.household or ""
        if w.store(hid, "metal") >= 1000:
            st = st * w.params.conflict.metal_strength_permille // 1000
        if any(
            "defense" in i.rules.get("provisions", []) and p.pid in i.members
            for i in s.institutions.values()
            if i.dissolved_t is None
        ):
            st = st * 1500 // 1000
        total += st
    del hid_set
    return total


def _raids(w: World, g: np.random.Generator, sid: str) -> None:
    """A hungry settlement whose people favour force may raid a richer known settlement."""
    s, t, cc = w.state, w.state.t, w.params.conflict
    hids = [h for h in s.settlements[sid].households if s.households[h].dissolved_t is None]
    hungry = [h for h in hids if s.households[h].rationing_months >= 2]
    if not hungry or len(hungry) * 2 < len(hids):
        return
    pols = [household_policy(w, h) for h in hids]
    hawks = sum(1 for p in pols if p["conflict_style"] in ("assert", "retaliate") and p["share_strangers"] <= 3)
    if hawks * 2 < len(pols) or int(g.integers(0, 1000)) >= 100:
        return
    targets = []
    for sid2 in s.settlements[sid].knows:
        st2 = s.settlements[sid2]
        if st2.abandoned_t is not None or not st2.households:
            continue
        d = settlement_distance(w, sid, sid2)
        if d == UNREACHABLE or d > CONTACT_DISTANCE:
            continue
        food = sum(w.store(h, "food") for h in st2.households)
        targets.append((food, sid2))
    if not targets:
        return
    food, target = max(targets)
    if food <= 0:
        return
    att_people = [p for p in residents(w, sid)]
    def_people = residents(w, target)
    att = _strength(w, att_people, set(hids))
    dfn = _strength(w, def_people, set(s.settlements[target].households))
    if settlement_has(w, target, "wall"):
        dfn = dfn * cc.defender_wall_multiplier_permille // 1000
    if att <= 0:
        return
    success = int(g.integers(0, att + dfn)) < att
    deaths: list[str] = []
    for side, other, own in ((att_people, dfn, att), (def_people, att, dfn)):
        for p in side:
            if adult(w, p) and int(g.integers(0, 1000)) < min(400, cc.raid_casualty_permille * other // max(1, own)):
                deaths.append(p.pid)
    loot = 0
    if success:
        for i, h in enumerate(sorted(s.settlements[target].households)):
            take = w.store(h, "food") * 3 // 10
            if take > 0:
                dst = hungry[i % len(hungry)] if hungry else hids[0]  # spoils shared in turn among the hungry
                w.transfer(h, dst, "food", take, "raid")
                loot += take
    w.emit(
        "conflict.raid",
        [sid, target],
        {
            "attackers": sid,
            "defenders": target,
            "success": success,
            "loot": loot,
            "deaths": deaths,
            "cross_people": s.settlements[sid].region != s.settlements[target].region,
        },
    )
    for pid in deaths:
        w.kill(s.persons[pid], "violence", by=sid if pid in {p.pid for p in def_people} else target)
    _add_grievance(w, sid, target, 800, victim=target, kind="raid")
    for p in residents(w, target):
        remember(p, t, "conflict", "We were raided.", 9)
        if p.policy and "conflict" in p.policy.get("reconsider_when", []) and adult(w, p):
            w.raise_situation(p, "conflict", {"stakes": 80, "novelty": 60}, {"raiders": sid})
            break


# ========================================================================================= migration
FORAGE_RADIUS = 15  # tenths of an hour: the day range that feeds a settlement
SITE_MIN_DISTANCE = 25  # a new site at least this far from the old one has a largely separate range


def _site_score(w: World, hid: str, tile: int, extra_people: int) -> int:
    """Expected wild food per person within the day range of a site, from this household's own (possibly stale)
    knowledge of the land and the people already living there."""
    s = w.state
    hh = s.households[hid]
    dist = w.atlas.distance_field(tile, s.links_open)
    total = 0
    for key, est in hh.tile_est.items():
        d = int(dist[int(key)])
        if 0 <= d <= FORAGE_RADIUS:
            total += (est[1] + est[2] + est[3]) // 1000
    people = extra_people
    for x in s.settlements.values():
        if x.abandoned_t is None and x.households and 0 <= int(dist[x.tile]) <= FORAGE_RADIUS:
            people += sum(1 for h in x.households for m in s.households[h].members if s.persons[m].alive)
    return total // max(1, people)


def migration_month(w: World) -> None:
    s, t = w.state, w.state.t
    for hid, hh in sorted(s.households.items()):
        if hh.dissolved_t is not None:
            continue
        cons = max(1, hh.consumption)
        if hh.food_mode == "rationing" or w.store(hid, "food") < 5 * cons:
            hh.rationing_months += 1
        else:
            hh.rationing_months = max(0, hh.rationing_months - 1)
    for hid, hh in sorted(s.households.items()):
        if hh.dissolved_t is not None:
            continue
        sett = s.settlements[hh.settlement]
        pop = sum(1 for h in sett.households for m in s.households[h].members if s.persons[m].alive)
        n_own = sum(1 for m in hh.members if s.persons[m].alive)
        pressed = hh.rationing_months >= 2
        crowded = pop >= 35 and len(sett.households) >= 4
        if not (pressed or crowded):
            continue
        pol = household_policy(w, hid)
        g = w.g("migrate", hid, t)
        chance = (
            (150 + 50 * pol["risk_tolerance"])
            if pressed
            else (10 * pol["risk_tolerance"] + 6 * pol["priorities"]["exploration"])
        )
        if int(g.integers(0, 1000)) >= chance:
            continue
        here = sett.tile
        current = _site_score(w, hid, here, 0)
        dist_home = w.atlas.distance_field(here, s.links_open)
        best: tuple[int, int] | None = None
        for key in sorted(hh.tile_est, key=int):
            tile = int(key)
            if not w.atlas.water_access[tile] or not w.atlas.passable(tile, s.links_open):
                continue
            d = int(dist_home[tile])
            if d == UNREACHABLE or d < SITE_MIN_DISTANCE:
                continue
            sc = _site_score(w, hid, tile, n_own)
            if best is None or (sc, -tile) > (best[0], -best[1]):
                best = (sc, tile)
        if best is None or best[0] * 10 <= current * 12:
            continue
        if (
            pressed
            and not crowded
            and _work_return(w, hid, best[1], n_workers(w, hid)) * 10
            <= _work_return(w, hid, here, n_workers(w, hid)) * 11
        ):
            continue  # the land here still rewards work as well: the shortage is of hands, not of land
        move_household(w, hid, best[1], "scarcity" if pressed else "crowding")


def n_workers(w: World, hid: str) -> int:
    s = w.state
    return max(1, sum(1 for m in s.households[hid].members if s.persons[m].alive and w.labor(s.persons[m]) >= 500))


def _work_return(w: World, hid: str, home: int, workers: int) -> int:
    """Mean expected food per worker-day over the household's best ``workers`` food options from ``home``."""
    opts = food_options(w, hid, w.state.t, home=home)[:workers]
    return sum(o[0] for o in opts) // max(1, workers)


def move_household(w: World, hid: str, tile: int, reason: str) -> None:
    s, t = w.state, w.state.t
    hh = s.households[hid]
    old_sid = hh.settlement
    target = None
    for sid, st in sorted(s.settlements.items()):
        if (
            st.abandoned_t is None
            and st.households
            and st.region == int(w.atlas.region[tile])
            and (st.tile == tile or 0 <= int(w.atlas.distance_field(st.tile, s.links_open)[tile]) <= 15)
        ):
            target = sid
            break
    if target is None:
        region = int(w.atlas.region[tile]) if int(w.atlas.region[tile]) >= 0 else hh.region
        target = s.new_id(region, "s")
        s.settlements[target] = Settlement(target, region, tile, f"{make_name(w.seed, target)}", t, [hid])
        s.settlements[target].knows = sorted({old_sid, *s.settlements[old_sid].knows} - {target})
        for x in s.settlements[target].knows:
            if x in s.settlements and target not in s.settlements[x].knows:
                s.settlements[x].knows = sorted([*s.settlements[x].knows, target])
        w.emit(
            "settlement.founded",
            [hid],
            {"settlement": target, "tile": tile, "from": old_sid, "reason": reason},
            region=region,
        )
    old = s.settlements[old_sid]
    if hid in old.households:
        old.households.remove(hid)
    s.settlements[target].households.append(hid)
    hh.settlement = target
    hh.region = s.settlements[target].region
    for _jid, pj in sorted(s.projects.items()):
        if pj.owner == hid and pj.kind == "build" and pj.done_t is None and pj.abandoned_t is None:
            pj.abandoned_t = t
            s.J.set_rate(pj.row, "progress", t, 0)
    for stc in s.structures.values():
        if stc.owner == hid and stc.settlement == old_sid and stc.destroyed_t is None:
            stc.owner = ""  # left behind
    for _key, f in hh.fields.items():
        for rk in ("row_sown", "row_harv"):
            if f.get(rk, -1) >= 0:
                s.J.set_rate(f[rk], "progress", t, 0)
    hh.fields = {}
    hh.plan = []
    w._register_plan(hid, [])
    hh.rationing_months = 0
    hh.dirty = True
    w.emit("household.moved", [hid], {"from": old_sid, "to": target, "tile": tile, "reason": reason})
    for m in hh.members:
        p = s.persons[m]
        if p.alive:
            remember(p, t, "migration", f"Our household moved to a new place ({reason}).", 7)
            if p.policy and "migration" in p.policy.get("reconsider_when", []) and adult(w, p):
                w.raise_situation(p, "migration", {"stakes": 50, "novelty": 50}, {"to": target})
    w.refresh_household(hid)
    w._disease_changed(hid)
    if not old.households and old.abandoned_t is None:
        old.abandoned_t = t
        w.emit("settlement.abandoned", [], {"settlement": old_sid}, region=old.region)


# ============================================================================================ trade
def trade_month(w: World) -> None:
    """Exchange between settlements that know each other (within a people, and between peoples after contact)."""
    s, t = w.state, w.state.t
    done: set[tuple[str, str]] = set()
    for sid in live_settlements(w):
        for sid2 in s.settlements[sid].knows:
            pair = (min(sid, sid2), max(sid, sid2))
            if pair in done or s.settlements[sid2].abandoned_t is not None or not s.settlements[sid2].households:
                continue
            done.add(pair)
            d = settlement_distance(w, pair[0], pair[1])
            if d == UNREACHABLE or d > CONTACT_DISTANCE:
                continue
            g = w.g("trade", pair[0], pair[1], t)
            foreign = s.settlements[pair[0]].region != s.settlements[pair[1]].region
            _trade_pair(w, g, pair[0], pair[1], d, foreign)


def _trade_pair(w: World, g: np.random.Generator, a: str, b: str, dist: int, foreign: bool) -> None:
    s, t = w.state, w.state.t
    ha = [h for h in sorted(s.settlements[a].households) if s.households[h].dissolved_t is None]
    hb = [h for h in sorted(s.settlements[b].households) if s.households[h].dissolved_t is None]
    if not ha or not hb:
        return
    pol = {h: household_policy(w, h) for h in ha + hb}
    offers = {h: surplus_and_wants(w, h, pol[h]) for h in ha + hb}
    trades = 0
    for x, ys in ((ha, hb), (hb, ha)):
        for h in x:
            sur_h, want_h = offers[h]
            for item_w, qty_w in sorted(want_h.items()):
                for d in ys:
                    sur_d, want_d = offers[d]
                    if item_w not in sur_d:
                        continue
                    need_trust = 4 if foreign else 3
                    if min(pol[h]["trust_default"], pol[d]["trust_default"]) < need_trust:
                        continue
                    pay = next((i for i in sorted(sur_h) if i != item_w and (i in want_d or foreign is False)), None)
                    if pay is None:
                        continue
                    qty = min(qty_w, sur_d[item_w])
                    price = qty * BASE_VALUE[item_w] * (1000 + dist) // 1000 // BASE_VALUE[pay]
                    price = min(price, sur_h[pay])
                    qty = price * BASE_VALUE[pay] * 1000 // (1000 + dist) // BASE_VALUE[item_w]
                    if qty <= 0 or price <= 0:
                        continue
                    w.transfer(d, h, item_w, qty, "exchange")
                    w.transfer(h, d, pay, price, "exchange")
                    sur_d[item_w] -= qty
                    sur_h[pay] -= price
                    trades += 1
                    w.emit(
                        "exchange",
                        [h, d],
                        {
                            "got": {item_w: qty},
                            "paid": {pay: price},
                            "venue": "trade",
                            "settlements": [a, b],
                            "between_peoples": foreign,
                        },
                    )
                    pa = _head(w, h)
                    pb = _head(w, d)
                    if pa and pb:
                        bump(pa, pb.pid, 40, 30, t)
                        bump(pb, pa.pid, 40, 30, t)
                        if int(g.integers(0, 1000)) < 300:
                            _converse(w, g, pa, pb)
                        if foreign and int(g.integers(0, 1000)) < 80:
                            for x1, x2 in ((pa, pb), (pb, pa)):
                                cand = [
                                    k
                                    for k in x2.techs
                                    if k not in x1.techs and all(q in x1.techs for q in TECHS[k].prereqs)
                                ]
                                if cand:
                                    tech = cand[int(g.integers(0, len(cand)))]
                                    learn_tech(x1, tech)
                                    w.emit("tech.learned", [x1.pid, x2.pid], {"tech": tech, "via": "trade"})
                    break
                if trades >= 6:
                    return


def _head(w: World, hid: str) -> Person | None:
    s = w.state
    adults = sorted(
        (s.persons[m] for m in s.households[hid].members if s.persons[m].alive and adult(w, s.persons[m])),
        key=lambda p: (p.birth_t, p.pid),
    )
    return adults[0] if adults else None


__all__ = [
    "Structure",
    "conflict_month",
    "contact_opening",
    "exploration_month",
    "found_institution",
    "households_month",
    "institutions_month",
    "make_contact",
    "migration_month",
    "template_proposal",
    "trade_month",
    "transmission_month",
    "unions_month",
    "validate_institution",
]
