"""DRISHTI data: observatory frames and views derived from the V3 archive.

Frames are *derived* snapshots for display (positions, activities, stores, settlements), recorded monthly.
They are never history: the event log is. Between frames the observatory may animate movement; the API marks
what is recorded (events), what is an aggregated routine interval (``interval.month``) and what is
interpolated (any position between two frames).
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

import numpy as np

from ethosutra.v3 import calendar as cal
from ethosutra.v3.knowledge import TECHS

if TYPE_CHECKING:
    from ethosutra.v3.archive import Archive
    from ethosutra.v3.engine import World

ACTIVITY_CODES = (
    "idle",
    "child",
    "rest",
    "forage",
    "hunt",
    "fish",
    "farm",
    "herd",
    "woodcut",
    "quarry",
    "dig_clay",
    "mine",
    "build",
    "craft",
    "research",
    "teach",
    "explore",
    "care",
    "ritual",
    "duty",
)


def _act_code(act: str) -> int:
    base = act.split(":", 1)[0]
    return ACTIVITY_CODES.index(base) if base in ACTIVITY_CODES else 0


def frame(w: World, *, tiles: bool = False) -> dict[str, Any]:
    s, t = w.state, w.state.t
    persons = []
    for p in s.alive():
        hh = s.households.get(p.household or "")
        home = s.settlements[hh.settlement].tile if hh else -1
        where = (
            p.activity_target
            if p.activity_target >= 0
            and p.activity in ("forage", "hunt", "fish", "farm", "woodcut", "quarry", "dig_clay", "mine")
            else home
        )
        persons.append(
            [
                p.pid,
                int(where),
                _act_code(p.activity),
                w.age_days(p) // 360,
                0 if p.sex == "female" else 1,
                p.household or "",
                p.generation,
                s.P.value(p.row, "reserve", t) // 300,
                1 if p.disease.get("s") == "I" else 0,
            ]
        )
    settlements = []
    for sid, st in sorted(s.settlements.items()):
        if st.abandoned_t is not None or not st.households:
            continue
        pop = sum(1 for h in st.households for m in s.households[h].members if s.persons[m].alive)
        settlements.append(
            [
                sid,
                st.tile,
                pop,
                len(st.households),
                sorted(s.structures[x].kind for x in st.structures if s.structures[x].destroyed_t is None),
            ]
        )
    households = []
    for hid, hh in sorted(s.households.items()):
        if hh.dissolved_t is not None:
            continue
        households.append(
            [
                hid,
                hh.settlement,
                w.store(hid, "food") // 1000,
                w.store(hid, "wood") // 1000,
                w.store(hid, "tools") // 1000,
                w.store(hid, "livestock") // 1000,
                1 if hh.food_mode == "rationing" else 0,
            ]
        )
    regions = []
    for r in range(w.n_regions):
        tag = f"r{r + 1}-"
        alive = [p for p in s.alive() if p.household and s.households[p.household].region == r]
        regions.append(
            {
                "population": len(alive),
                "born_here": sum(1 for p in s.alive() if p.pid.startswith(tag)),
                "households": sum(1 for h in s.households.values() if h.dissolved_t is None and h.region == r),
                "food": sum(
                    w.store(h.hid, "food") for h in s.households.values() if h.dissolved_t is None and h.region == r
                )
                // 1000,
                "techs": sorted({x for p in alive for x in p.techs if not TECHS[x].basic}),
                "institutions": sum(1 for i in s.institutions.values() if i.dissolved_t is None and i.region == r),
                "max_generation": max((p.generation for p in alive), default=0),
            }
        )
    out: dict[str, Any] = {
        "t": t,
        "persons": persons,
        "settlements": settlements,
        "households": households,
        "regions": regions,
        "links_open": s.links_open,
        "contacts": dict(s.contacts),
        "shocks": [sh["kind"] for sh in s.shocks],
    }
    if tiles:
        stock = np.zeros(w.atlas.n_tiles, dtype=np.int64)
        cap = np.zeros(w.atlas.n_tiles, dtype=np.int64)
        for res in ("forage", "game", "fish"):
            stock += s.T.values(res, t)
            cap += s.caps[res]
        out["stock_permille"] = (stock * 1000 // np.maximum(1, cap)).astype(int).tolist()
        out["fertility"] = s.fertility.astype(int).tolist()
    return out


def atlas_view(w: World) -> dict[str, Any]:
    a = w.atlas
    return {
        "S": a.S,
        "L": a.L,
        "W": a.W,
        "n_tiles": a.n_tiles,
        "terrain": a.terrain.astype(int).tolist(),
        "river": a.river.astype(int).tolist(),
        "region": a.region.astype(int).tolist(),
        "link": a.link.astype(int).tolist(),
        "lx": a.lx.astype(int).tolist(),
        "ly": a.ly.astype(int).tolist(),
        "elevation": a.elevation.astype(int).tolist(),
    }


def timeline(
    archive: Archive,
    *,
    types: tuple[str, ...] = (
        "settlement.founded",
        "contact.first",
        "contact.opening",
        "discovery",
        "institution.founded",
        "institution.dissolved",
        "conflict.raid",
        "conflict.battle",
        "treaty",
        "epidemic.started",
        "shock.started",
        "construction.completed",
        "migration",
        "household.moved",
    ),
    limit: int = 2000,
) -> list[dict[str, Any]]:
    return archive.events(types=list(types), limit=limit)


def year_label(t: int) -> str:
    return f"Year {cal.year_of(t)}, {cal.season_of(t)}"
