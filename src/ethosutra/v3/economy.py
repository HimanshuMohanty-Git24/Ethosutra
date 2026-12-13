"""SAMAAJ (economy): production, the household planner, storage, sharing and exchange.

The household planner is the *local policy* layer of MANAS: a bounded, deterministic utility planner that
executes the members' personal policies. It decides who works at what for the coming weeks; the engine then
turns the plan into exact daily rates (household stores, tile stocks, project progress). Choices use what
the household *believes* about tiles (MAYA); the yields that follow come from the objective world, and
working a tile updates the belief.

Nothing here depends on a treatment. Every coefficient is in ``WorldParams`` and every behavioural weight
comes from the members' own policies.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from ethosutra.core.rng import stream
from ethosutra.v3.atlas import TERRAIN, UNREACHABLE
from ethosutra.v3.calendar import DAYS_PER_SEASON, season_index
from ethosutra.v3.knowledge import TECHS, researchable
from ethosutra.v3.policy import blend, trait_default_policy

if TYPE_CHECKING:
    from ethosutra.v3.engine import World

FOOD_ACTIVITIES = ("forage", "hunt", "fish", "farm", "herd")
FLOW_RESOURCE = {
    "forage": "forage",
    "hunt": "game",
    "fish": "fish",
    "woodcut": "wood",
    "quarry": "stone",
    "dig_clay": "clay",
    "mine": "ore",
}
ACTIVITY_SKILL = {
    "forage": "foraging",
    "hunt": "hunting",
    "fish": "fishing",
    "farm": "farming",
    "herd": "herding",
    "woodcut": "woodwork",
    "quarry": "masonry",
    "dig_clay": "crafting",
    "mine": "masonry",
    "craft": "crafting",
    "build": "woodwork",
    "research": "scholarship",
    "teach": "teaching",
    "care": "healing",
    "explore": "foraging",
    "ritual": "leadership",
    "duty": "leadership",
}
SLOTS = {"forage": 4, "hunt": 2, "fish": 3, "woodcut": 4, "quarry": 3, "dig_clay": 2, "mine": 2}
BASE_VALUE = {
    "food": 1,
    "wood": 1,
    "stone": 1,
    "clay": 1,
    "ore": 3,
    "fiber": 1,
    "hides": 2,
    "tools": 8,
    "pottery": 4,
    "cloth": 6,
    "metal": 15,
    "livestock": 20,
}
MAX_RADIUS = 40  # tenths of an hour: farthest work tile considered (4 h each way is not a working day)


def skill_factor(w: World, skill: int) -> int:
    return max(400, min(1600, 1000 + w.params.production.skill_slope_permille * (skill - 50)))


def travel_factor(w: World, cost: int) -> int:
    hours10 = w.params.production.travel_hours_per_day * 10
    return max(0, (hours10 - 2 * cost) * 1000 // hours10)


def household_policy(w: World, hid: str) -> dict[str, Any]:
    adults = [
        p for p in w.state.household_members(hid) if p.alive and w.age_days(p) >= w.params.demography.adult_age * 360
    ]
    pols = [p.policy for p in sorted(adults, key=lambda p: (p.birth_t, p.pid)) if p.policy]
    if not pols:
        members = [p for p in w.state.household_members(hid) if p.alive]
        if not members:
            return trait_default_policy(
                {k: 50 for k in ("openness", "conscientiousness", "extraversion", "agreeableness", "neuroticism")},
                w.seed,
                hid,
            )
        oldest = sorted(members, key=lambda p: (p.birth_t, p.pid))[0]
        return oldest.policy or trait_default_policy(oldest.traits, w.seed, oldest.pid)
    return blend(pols)


def has_structure(w: World, hid: str, kind: str) -> bool:
    s = w.state
    return any(st.kind == kind and st.owner == hid and st.destroyed_t is None for st in s.structures.values())


def settlement_has(w: World, sid: str, kind: str) -> bool:
    s = w.state
    return any(
        s.structures[x].kind == kind and s.structures[x].destroyed_t is None for x in s.settlements[sid].structures
    )


def dwelling_capacity(w: World, hid: str) -> int:
    s = w.state
    cap = w.params.economy.structures["dwelling"].capacity
    return sum(
        cap for st in s.structures.values() if st.kind == "dwelling" and st.owner == hid and st.destroyed_t is None
    )


def workers(w: World, hid: str) -> list[tuple[str, int]]:
    out = []
    for p in w.state.household_members(hid):
        if p.alive:
            c = w.labor(p)
            if c > 0:
                out.append((p.pid, c))
    return out


def food_options(w: World, hid: str, t: int, home: int | None = None) -> list[tuple[int, str, int]]:
    """(expected milli-food per full worker-day, activity, tile) candidates, best first, from beliefs; from the
    household's settlement, or from ``home`` when weighing a move."""
    s, a = w.state, w.atlas
    hh = s.households[hid]
    if home is None:
        home = s.settlements[hh.settlement].tile
    dist = a.distance_field(home, s.links_open)
    season = season_index(t)
    rc, pc = w.params.resources, w.params.production
    opts: list[tuple[int, str, int]] = []
    for key, est in hh.tile_est.items():
        tile = int(key)
        d = int(dist[tile])
        if d == UNREACHABLE or d > MAX_RADIUS:
            continue
        tf = travel_factor(w, d)
        if tf <= 0:
            continue
        for act, idx, base, smul in (
            ("forage", 1, pc.forage_food, rc.season_forage_permille[season]),
            ("hunt", 2, pc.hunt_food, rc.season_game_permille[season]),
            ("fish", 3, pc.fish_food, rc.season_fish_permille[season]),
        ):
            cap = int(s.caps[FLOW_RESOURCE[act]][tile])
            if cap <= 0 or est[idx] < cap * rc.depleted_permille // 1000:
                continue
            dens = rc.density_floor_permille + (1000 - rc.density_floor_permille) * min(est[idx], cap) // cap
            crowd = sum(1 for h in w.extraction.get((tile, FLOW_RESOURCE[act]), {}) if h != hid)
            opts.append((base * dens // 1000 * smul // 1000 * tf // 1000 * 1000 // (1000 + 250 * crowd), act, tile))
    opts.sort(key=lambda o: (-o[0], o[1], o[2]))
    return opts


def flow_yield(w: World, hid: str, pid: str, cap_permille: int, act: str, tile: int, t: int) -> dict[str, int]:
    """Objective milli-units per day (averaged over the 6-day week) for one worker."""
    s, pc, rc = w.state, w.params.production, w.params.resources
    p = s.persons[pid]
    hh = s.households[hid]
    home = s.settlements[hh.settlement].tile
    d = int(w.atlas.distance_field(home, s.links_open)[tile])
    if d == UNREACHABLE:
        return {}
    tf = travel_factor(w, d)
    season = season_index(t)
    sk = skill_factor(w, p.skills.get(ACTIVITY_SKILL[act], 30))
    tools = w.store(hid, "tools") >= 1000
    tool = (
        1000
        + (pc.tools_bonus_permille if tools else 0)
        + (pc.metal_tools_bonus_permille if tools and w.store(hid, "metal") >= 1000 else 0)
    )
    res = FLOW_RESOURCE[act]
    cap = int(s.caps[res][tile])
    stock = s.T.value(tile, res, t)
    if cap <= 0 or stock < w.tile_floor(tile, res):
        return {}
    dens = rc.density_floor_permille + (1000 - rc.density_floor_permille) * min(stock, cap) // cap
    smul = {"forage": rc.season_forage_permille, "hunt": rc.season_game_permille, "fish": rc.season_fish_permille}.get(
        act, (1000, 1000, 1000, 1000)
    )[season]
    base = {
        "forage": pc.forage_food,
        "hunt": pc.hunt_food,
        "fish": pc.fish_food,
        "woodcut": pc.woodcut_wood,
        "quarry": pc.quarry_stone,
        "dig_clay": pc.dig_clay,
        "mine": pc.mine_ore,
    }[act]
    if act == "fish" and has_structure(w, hid, "boat"):
        base = base * 1200 // 1000
    mult = sk * tool // 1000 * dens // 1000 * smul // 1000 * tf // 1000 * cap_permille // 1000
    mult = mult * pc.work_days_per_week // 6
    item = {
        "forage": "food",
        "hunt": "food",
        "fish": "food",
        "woodcut": "wood",
        "quarry": "stone",
        "dig_clay": "clay",
        "mine": "ore",
    }[act]
    out = {item: base * mult // 1000}
    if act == "forage":
        out["fiber"] = pc.forage_fiber * mult // 1000
    if act == "hunt":
        out["hides"] = pc.hunt_hides * mult // 1000
        if any("domestication" in s.persons[m].techs for m in hh.members):
            out["livestock"] = w.params.economy.livestock_capture_per_hunt_day_milli * mult // 1000
    return {k: v for k, v in out.items() if v > 0}


# ------------------------------------------------------------------------------------------- planner
def labor_slots(ws: list[tuple[str, int]]) -> list[tuple[str, int]]:
    """Split each worker's capacity into quarter-day slots, so one person can divide their time."""
    out: list[tuple[str, int]] = []
    for pid, cap in ws:
        n = max(1, cap // 250)
        for _ in range(n):
            out.append((pid, cap // n))
    return out


def plan_household(w: World, hid: str, t: int) -> list[dict[str, Any]]:
    """Assign the household's labour (in quarter-day slots) until the next re-plan (local policy layer).

    Order: the farming window, herding, food until current consumption is covered (a hard need), then every
    remaining slot goes to the most valuable use under the household's priorities: adding to the food reserve,
    wood, building, crafts, research, teaching, exploration, care, ritual or shared duties."""
    s, prm = w.state, w.params
    hh = s.households[hid]
    pol = household_policy(w, hid)
    prio = pol["priorities"]
    ws = workers(w, hid)
    if not ws:
        return []
    season = season_index(t)
    g = stream(w.seed, "plan", hid, t)
    consumption = w.household_consumption(hid)
    food = w.store(hid, "food")
    target = pol["food_reserve_days"] * consumption
    if season == 1:
        target += DAYS_PER_SEASON // 3 * consumption
    elif season == 2:
        target += DAYS_PER_SEASON * 2 // 3 * consumption
    members = [s.persons[m] for m in hh.members]
    knows = {tech for m in members for tech in m.techs}
    plan: list[dict[str, Any]] = []
    free = labor_slots(ws)
    produced = 0
    wd = prm.production.work_days_per_week
    # 1. farming windows (sowing in spring needs cultivation; anyone can reap a standing crop in autumn)
    fn = w.farm_need(hid)
    if fn is not None and (fn[0] == "harvest" or "cultivation" in knows):
        kind, tile = fn
        share = max(1, len(free) * (3 + prio["security"] // 3) // 10) if kind == "sow" else len(free) * 3 // 4 + 1
        for pid, cap in free[:share]:
            plan.append({"pid": pid, "act": "farm", "target": tile, "cap": cap})
        free = free[share:]
        if kind == "harvest":
            produced += consumption  # the harvest covers needs while it lasts
    # 2. herding: the household's animals need herders
    heads = w.store(hid, "livestock") // 1000
    if heads > 0 and "domestication" in knows and free:
        n_slots = min(len(free), max(1, -(-heads * 4 // prm.production.herd_heads_per_worker)))
        for pid, cap in free[:n_slots]:
            plan.append({"pid": pid, "act": "herd", "target": s.settlements[hh.settlement].tile, "cap": cap})
        produced += min(heads, prm.production.herd_heads_per_worker * n_slots // 4) * prm.production.herd_food_per_head
        free = free[n_slots:]
    # 3. food until current consumption is covered
    opts = food_options(w, hid, t)
    used_slots: dict[tuple[str, int], int] = {}

    def best_food() -> tuple[int, str, int] | None:
        for o in opts:
            if used_slots.get((o[1], o[2]), 0) < SLOTS.get(o[1], 2) * 4:
                return o
        return None

    while free and produced < consumption:
        o = best_food()
        if o is None:
            break
        pid, cap = free.pop(0)
        used_slots[(o[1], o[2])] = used_slots.get((o[1], o[2]), 0) + 1
        plan.append({"pid": pid, "act": o[1], "target": o[2], "cap": cap})
        produced += o[0] * cap // 1000 * wd // 6
    # 4. every remaining slot to its most valuable use
    wood_target = (prm.economy.fuel_wood_per_day + prm.economy.fuel_wood_winter_extra) * 60 + 20_000
    needs = _needs(w, hid, t, pol, knows, wood_target)
    expected_food = food
    for pid, cap in free:
        gap = max(0, target - expected_food)
        reserve_value = (5 + prio["security"]) * 12 * min(1000, gap * 1000 // max(1, target)) // 1000 if target else 0
        best_target: int | str
        best_act, best_val, best_target = "rest", prio["leisure"] * 6 + int(g.integers(0, 5)), -1
        o = best_food()
        if o is not None and reserve_value + int(g.integers(0, 5)) > best_val:
            best_act, best_val, best_target = o[1], reserve_value, o[2]
        for act, (value, tgt) in sorted(needs.items()):
            v = value + int(g.integers(0, 5))
            if v > best_val:
                best_act, best_val, best_target = act, v, tgt
        if best_act == "research":
            topic = _research_topic(w, pid, pol)
            if topic is None:
                needs.pop("research", None)
                best_act, best_target = "rest", -1
            else:
                best_target = topic
        plan.append({"pid": pid, "act": best_act, "target": best_target, "cap": cap})
        if best_act in needs:
            v, tgt = needs[best_act]
            needs[best_act] = (v * 7 // 10, tgt)
        elif o is not None and best_act == o[1] and best_target == o[2]:
            used_slots[(o[1], o[2])] = used_slots.get((o[1], o[2]), 0) + 1
            expected_food += o[0] * cap // 1000 * wd // 6 * 30
    return plan


def _needs(
    w: World, hid: str, t: int, pol: dict[str, Any], knows: set[str], wood_target: int
) -> dict[str, tuple[int, int]]:
    """Activity -> (value, target) for non-food work; values scale with the household's priorities."""
    s, prm = w.state, w.params
    hh = s.households[hid]
    prio = pol["priorities"]
    home = s.settlements[hh.settlement].tile
    members = [s.persons[m] for m in hh.members if s.persons[m].alive]
    n_workers = len(workers(w, hid))
    out: dict[str, tuple[int, int]] = {}
    wood = w.store(hid, "wood")
    proj = w.household_project(hid)
    if wood < wood_target:
        gap = min(10, (wood_target - wood) * 10 // wood_target + 1)
        tile = w.best_tile(hid, "wood")
        if tile is not None:
            out["woodcut"] = (gap * (5 + prio["security"]), tile)
    if proj is not None:
        out["build"] = (12 * (4 + max(prio["family"], prio["security"], prio["community"])), -1)
    else:
        need = w.next_structure_goal(hid, knows, pol)
        if need is not None:
            _kind, missing = need
            if not missing:  # materials were at hand: construction has just started
                out["build"] = (12 * (4 + max(prio["family"], prio["security"], prio["community"])), -1)
            else:
                item = next(iter(missing))
                act = GATHER_FOR.get(item)
                tile = w.best_tile(hid, FLOW_RESOURCE[act]) if act else None
                if act and tile is not None:
                    out[act] = (
                        max(out.get(act, (0, 0))[0], 9 * (4 + prio["security"] // 2 + prio["craft"] // 2)),
                        tile,
                    )
    tools = w.store(hid, "tools")
    if tools < n_workers * 1000 and w.store(hid, "wood") >= 1500 and w.store(hid, "stone") >= 1000:
        out["craft"] = (8 * (3 + prio["craft"]), 0)
    elif tools < n_workers * 1000 and w.store(hid, "stone") < 1000:
        tile = w.best_tile(hid, "stone")
        if tile is not None:
            out["quarry"] = (max(out.get("quarry", (0, 0))[0], 6 * (2 + prio["craft"])), tile)
    for item, tech in prm.economy.recipe_requires.items():
        if tech in knows and item != "tools":
            rec = prm.economy.recipes[item]
            if all(w.store(hid, k) >= v for k, v in rec.items() if k != "labor_milli"):
                if item in ("pottery", "metal") and not settlement_has_kiln(w, hh.settlement):
                    continue
                if w.store(hid, item) < 4000 * max(1, len(members) // 2):
                    out[f"craft:{item}"] = (5 * (2 + prio["craft"]), 0)
    if any(researchable(m) for m in members):
        out["research"] = (7 * (prio["knowledge"]), 0)
        goal = _research_material_goal(w, hid, members, pol)
        if goal is not None:  # GOAP sub-goal: gather what the next research topic still lacks
            act, tile = goal
            out[act] = (max(out.get(act, (0, 0))[0], 6 * (2 + prio["knowledge"])), tile)
    learners = [m for m in members if 6 * 360 <= w.age_days(m) < 16 * 360]
    if learners and pol["teaching_willingness"] > 0:
        out["teach"] = (6 * (pol["teaching_willingness"] + prio["family"] // 2), 0)
    scarce = hh.rationing_months >= 1 or w.store(hid, "food") < 10 * max(1, w.household_consumption(hid))
    out["explore"] = (4 * prio["exploration"] + (20 if len(hh.tile_est) < 60 else 0) + (35 if scarce else 0), home)
    sick = [m for m in members if m.disease.get("s") == "I"]
    if sick:
        out["care"] = (15 * (3 + prio["family"]), 0)
    out["ritual"] = (5 * prio["devotion"], 0)
    owed = w.labor_owed(hid)
    if owed > 0:
        out["duty"] = (60 + 5 * prio["community"], 0)
    elif prio["community"] >= 6 and w.community_project(hh.settlement) is not None:
        out["duty"] = (6 * prio["community"], 0)
    return out


GATHER_FOR = {"wood": "woodcut", "stone": "quarry", "clay": "dig_clay", "ore": "mine"}


def _research_material_goal(w: World, hid: str, members: list[Any], pol: dict[str, Any]) -> tuple[str, int] | None:
    """(activity, tile) that gathers the first missing material of the household's research target, or None.

    Topics are those the household's workers can research and cannot yet afford, of which everything missing
    can be gathered (wood, stone, clay, ore). The target is the first such topic among the household's
    learning objectives, else the one closest to affordable (least missing in total, then by id). Affordable
    topics do not block this: research on them and gathering for the target are separate work."""
    able = {pid for pid, _ in workers(w, hid)}
    topics = sorted({t for m in members if m.pid in able for t in researchable(m)})
    lacking: dict[str, list[tuple[str, int]]] = {}
    for t in topics:
        missing = [(k, v - w.store(hid, k)) for k, v in sorted(TECHS[t].materials.items()) if w.store(hid, k) < v]
        if missing and all(k in GATHER_FOR for k, _ in missing):
            lacking[t] = missing
    if not lacking:
        return None
    wanted = [str(o) for o in pol.get("learning_objectives", []) if o in lacking]
    target = wanted[0] if wanted else min(lacking, key=lambda t: (sum(n for _, n in lacking[t]), t))
    for item, _ in lacking[target]:
        act = GATHER_FOR[item]
        tile = w.best_tile(hid, FLOW_RESOURCE[act])
        if tile is not None:
            return act, tile
    return None


def settlement_has_kiln(w: World, sid: str) -> bool:
    return settlement_has(w, sid, "kiln")


def _research_topic(w: World, pid: str, pol: dict[str, Any]) -> int | str | None:
    p = w.state.persons[pid]
    for pj in w.state.projects.values():  # carry on with research already under way
        if pj.kind == "research" and pj.person == pid and pj.done_t is None and pj.abandoned_t is None:
            return pj.target
    options = researchable(p)
    if not options:
        return None
    hid = p.household or ""
    affordable = [t for t in options if all(w.store(hid, k) >= v for k, v in TECHS[t].materials.items())]
    if not affordable:
        return None
    for obj in pol.get("learning_objectives", []):
        if obj in affordable:
            return str(obj)
    for obj in p.policy.get("learning_objectives", []) if p.policy else []:
        if obj in affordable:
            return str(obj)
    g = stream(w.seed, "topic", pid, w.state.t)
    return affordable[int(g.integers(0, len(affordable)))]


# ----------------------------------------------------------------------------------------- exchange
def surplus_and_wants(w: World, hid: str, pol: dict[str, Any]) -> tuple[dict[str, int], dict[str, int]]:
    cons = max(1, w.household_consumption(hid))
    food_target = pol["food_reserve_days"] * cons
    targets = {
        "food": food_target,
        "wood": 30_000,
        "stone": 10_000,
        "tools": 1000 * max(1, len(workers(w, hid))),
        "pottery": 2000,
        "cloth": 1000 * len(w.state.households[hid].members),
    }
    surplus, wants = {}, {}
    for item, tgt in targets.items():
        have = w.store(hid, item)
        if have > tgt * 3 // 2 + 5000:
            surplus[item] = have - tgt * 3 // 2
        elif have < tgt:
            wants[item] = tgt - have
    return surplus, wants


def terrain_name(w: World, tile: int) -> str:
    return TERRAIN[int(w.atlas.terrain[tile])]
