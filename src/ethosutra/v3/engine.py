"""The V3 world engine: an event-driven, multirate scheduler over exact piecewise-linear state (CHRONOS).

Processes and their cadence (docs/simulation/v3-world.md):

* discrete events on the exact day they happen: deaths, conceptions, births, miscarriages, infections and
  recoveries, food or input running out, tile stocks exhausted, projects completed (closed-form threshold
  crossings of ``LazyTable`` cells, or scheduled dates);
* weekly: household planning for households whose situation changed, then sharing and exchange;
* monthly: ageing and biology refresh, regrowth, spoilage, wear, skills, unions, transmission of knowledge
  and beliefs, exploration, institutions, migration, conflict checks, frames;
* seasonal: sowing and harvest windows, environmental shocks, exposure;
* annual: epidemics, summaries, state hashes, the contact opening.

Two schedulers share every process: ``adaptive`` jumps from one discontinuity to the next (the threshold
crossings are scheduled analytically), ``reference`` integrates every cell day by day and scans thresholds
daily. They must produce identical histories (tests/v3/test_v3_world.py).

All randomness is ``core.rng.stream(seed, namespace..., t)`` keyed by stable ids, so one region's history
never perturbs another's random numbers. Before the contact year the regions cannot exchange anything.
"""

from __future__ import annotations

import heapq
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

import numpy as np

from ethosutra.core.rng import stream
from ethosutra.v3 import calendar as cal
from ethosutra.v3.atlas import (
    T_FERTILE,
    T_HIGHLAND,
    T_PLAINS,
    UNREACHABLE,
    Atlas,
    base_fertility,
    build_atlas,
    resource_caps,
)
from ethosutra.v3.config import ITEMS, SKILLS, TRAITS, ExperimentV3Config, WorldParams
from ethosutra.v3.demography import (
    background_mortality,
    band_levels,
    exp_threshold,
    fecundability,
    labor_capacity,
    make_name,
    need,
    reserve_band,
)
from ethosutra.v3.economy import (
    BASE_VALUE,
    FLOW_RESOURCE,
    flow_yield,
    has_structure,
    household_policy,
    plan_household,
    settlement_has,
    skill_factor,
    surplus_and_wants,
)
from ethosutra.v3.knowledge import (
    BASIC_TECHS,
    TECHS,
    bump,
    kin_weight,
    learn_tech,
    remember,
)
from ethosutra.v3.lazy import first_day_at_least, first_day_below
from ethosutra.v3.policy import imitate, trait_default_policy
from ethosutra.v3.state import Household, Person, Project, Settlement, Structure, WorldState, region_tag

EVENT_VERSIONS: dict[str, int] = {
    k: 1
    for k in (
        "world.created",
        "person.founder",
        "person.born",
        "person.died",
        "person.came_of_age",
        "union.formed",
        "union.dissolved",
        "pregnancy.conceived",
        "pregnancy.miscarried",
        "household.formed",
        "household.dissolved",
        "household.moved",
        "household.fostered",
        "settlement.founded",
        "settlement.abandoned",
        "store.shortage",
        "interval.month",
        "transfer",
        "exchange",
        "construction.started",
        "construction.completed",
        "structure.decayed",
        "research.started",
        "discovery",
        "tech.learned",
        "belief.formed",
        "belief.adopted",
        "belief.revised",
        "belief.dropped",
        "policy.adopted",
        "decision",
        "institution.founded",
        "institution.joined",
        "institution.left",
        "institution.leader",
        "institution.dissolved",
        "institution.relief",
        "institution.obligations",
        "institution.rejected",
        "conflict.dispute",
        "conflict.raid",
        "conflict.battle",
        "conflict.resolved",
        "treaty",
        "migration",
        "exploration",
        "contact.opening",
        "contact.first",
        "shock.started",
        "shock.ended",
        "epidemic.started",
        "infection",
        "recovered",
        "season.started",
        "year.summary",
        "tile.exhausted",
        "field.harvested",
        "education",
        "text.written",
        "literacy",
        "person.moved",
    )
}
SCHEMA_VERSION = 1

PRIO = {
    "death": 0,
    "birth": 1,
    "miscarry": 1,
    "recover": 2,
    "concept": 3,
    "infect": 4,
    "band": 5,
    "fecund": 6,
    "nursing": 6,
    "store": 7,
    "tile": 8,
    "project": 9,
    "field": 9,
}


@dataclass
class Situation:
    """A decision point raised by the engine for the cognitive router (MANAS)."""

    sid: str  # stable id, e.g. "r2-p0007:coming_of_age:1440"
    t: int
    region: int
    person: str
    category: str
    features: dict[str, int]
    candidates: list[dict[str, Any]] = field(default_factory=list)
    context: dict[str, Any] = field(default_factory=dict)


class World:
    def __init__(self, cfg: ExperimentV3Config, *, time_mode: str | None = None) -> None:
        self.cfg = cfg
        self.params: WorldParams = cfg.world
        self.seed = cfg.seed
        self.time_mode = time_mode or cfg.time_mode
        self.atlas: Atlas = build_atlas(self.params.atlas, cfg.seed)
        self.n_regions = len(cfg.treatments)
        self.n_region_tiles = self.atlas.S * self.atlas.S
        self.state = WorldState(seed=cfg.seed, n_regions=self.n_regions)
        self.heap: list[tuple[Any, ...]] = []
        self._seq = 0
        self.events: list[dict[str, Any]] = []  # buffered for the archive
        self.event_count = 0
        self.situations: list[Situation] = []
        self.cognition: Any = None  # set by the runner (manas.Router)
        self.laya: Any = None  # set by the runner (manas.LayaGate)
        self.extraction: dict[tuple[int, str], dict[str, int]] = {}  # (tile, res) -> household -> milli/day
        self.project_labor: dict[str, dict[str, int]] = {}
        self.on_frame: Callable[[World], None] | None = None
        self.on_year: Callable[[World], None] | None = None
        self._cog_pending = False
        self.stop_requested = False
        self._sched_ver: dict[tuple[str, str], Any] = {}
        self._rebuilding = False
        self._sid_day: int = -1  # situation ids issued today, so that each one is unique
        self._sid_used: set[str] = set()
        self._memo: dict[Any, Any] = {}
        self._memo_stamp: Any = None

    @property
    def interval(self) -> dict[str, dict[str, int]]:
        """Household -> totals since the last monthly interval record (persisted with the state)."""
        d: dict[str, dict[str, int]] = self.state.stats.setdefault("interval", {})
        return d

    def _cached(self, key: Any, fn: Callable[[], Any]) -> Any:
        stamp = (self.state.t, self.event_count)
        if self._memo_stamp != stamp:
            self._memo = {}
            self._memo_stamp = stamp
        if key not in self._memo:
            self._memo[key] = fn()
        return self._memo[key]

    # ======================================================================================== basics
    @property
    def t(self) -> int:
        return self.state.t

    def age_days(self, p: Person) -> int:
        return self.state.t - p.birth_t

    def store(self, hid: str, item: str) -> int:
        return self.state.H.value(self.state.households[hid].row, item, self.state.t)

    def emit(
        self,
        etype: str,
        actors: list[str],
        payload: dict[str, Any],
        *,
        cause: str | None = None,
        region: int | None = None,
    ) -> None:
        self.event_count += 1
        self.events.append(
            {
                "t": self.state.t,
                "type": etype,
                "v": EVENT_VERSIONS[etype],
                "actors": actors,
                "region": region if region is not None else (_region_of(actors[0]) if actors else -1),
                "cause": cause,
                "payload": payload,
            }
        )

    def push(self, t: int, phase: int, kind: str, key: str, payload: Any = None, version: Any = None) -> None:
        self._seq += 1
        heapq.heappush(self.heap, (t, phase, PRIO.get(kind, 20), key, self._seq, kind, payload, version))

    def g(self, *ns: int | str) -> np.random.Generator:
        return stream(self.seed, *ns)

    # =================================================================================== creation
    def create(self, founders: list[dict[str, Any]] | None = None) -> None:
        s, a, prm = self.state, self.atlas, self.params
        caps = resource_caps(a, prm.resources)
        s.caps = caps
        for i in range(a.n_tiles):
            s.T.add_row(0, {c: int(caps[c][i]) for c in s.T.columns})
        s.fertility = base_fertility(a)
        roster = founders or generate_founders(self.seed, self.cfg.founders_per_society)
        for r in range(self.n_regions):
            site = a.founding_site(r)
            sid = s.new_id(r, "s")
            s.settlements[sid] = Settlement(sid, r, site, f"{region_tag(r)} founding camp", 0, [])
            dist = a.distance_field(site, False)
            known_tiles = [i for i in range(a.n_tiles) if 0 <= dist[i] <= 60]  # scouted on arrival (6 hours)
            bits = 0
            for i in known_tiles:
                bits |= 1 << i
            self.emit("settlement.founded", [], {"settlement": sid, "tile": site, "founders": "all"}, region=r)
            for f in roster:
                pid = s.new_id(r, "p")
                p = Person(
                    pid=pid,
                    row=s.P.add_row(0, {"reserve": prm.nutrition.reserve_start}),
                    name=f["name"],
                    sex=f["sex"],
                    birth_t=f["birth_t"],
                    region0=r,
                    generation=0,
                    mother=None,
                    father=None,
                    lineage={region_tag(r): 1000},
                    traits=dict(f["traits"]),
                    skills=dict(f["skills"]),
                    techs=list(BASIC_TECHS),
                )
                p.known = bits
                p.mort_E = exp_threshold(self.seed, "mort", pid)
                p.conc_E = exp_threshold(self.seed, "conc", pid, 0)
                p.inf_E = exp_threshold(self.seed, "inf", pid, 0)
                s.persons[pid] = p
                hid = self._new_household(r, sid, [pid])
                hh = s.households[hid]
                for item, qty in (("food", 30_000), ("wood", 8_000), ("tools", 2_000)):
                    s.H.add(hh.row, item, 0, qty)
                    s.flow(item, "in", qty)
                for i in known_tiles:
                    hh.tile_est[str(i)] = self._observe(i)
                s.settlements[sid].founders.append(hid)
                self.emit(
                    "person.founder",
                    [pid],
                    {
                        "name": p.name,
                        "sex": p.sex,
                        "birth_t": p.birth_t,
                        "traits": p.traits,
                        "skills": p.skills,
                        "household": hid,
                    },
                )
        s.stats["tile_initial"] = {c: int(s.T.values(c, 0).sum()) for c in s.T.columns}
        self.emit(
            "world.created",
            [],
            {
                "atlas": a.describe(),
                "regions": self.n_regions,
                "founders_per_region": len(roster),
                "params_hash": prm.hash(),
            },
            region=-1,
        )
        self.schedule_periodic(0)

    def _new_household(self, region: int, sid: str, members: list[str]) -> str:
        s = self.state
        hid = s.new_id(region, "h")
        s.households[hid] = Household(hid, s.H.add_row(s.t), region, sid, s.t, list(members))
        s.settlements[sid].households.append(hid)
        for m in members:
            s.persons[m].household = hid
        return hid

    def _observe(self, tile: int) -> list[int]:
        s = self.state
        return [
            s.t,
            s.T.value(tile, "forage", s.t),
            s.T.value(tile, "game", s.t),
            s.T.value(tile, "fish", s.t),
            s.T.value(tile, "wood", s.t),
        ]

    # ================================================================================== scheduling
    def schedule_periodic(self, t: int) -> None:
        self.push(t, cal.PHASE_MONTH, "month", "~")
        self.push(t, cal.PHASE_SEASON, "season", "~")
        self.push(t, cal.PHASE_YEAR, "year", "~")
        self.push(t, cal.PHASE_WEEK, "week", "~")
        if self.time_mode == "reference":
            self.push(t, -1, "day", "~")

    def rebuild_schedule(self) -> None:
        """Recreate every scheduled event from the state (after loading a checkpoint)."""
        s, t = self.state, self.state.t
        s.caps = resource_caps(self.atlas, self.params.resources)  # derived from the atlas, not stored
        self.heap = []
        self._sched_ver = {}
        self.push(cal.next_multiple(t - 1, cal.DAYS_PER_MONTH), cal.PHASE_MONTH, "month", "~")
        self.push(cal.next_multiple(t - 1, cal.DAYS_PER_SEASON), cal.PHASE_SEASON, "season", "~")
        self.push(cal.next_multiple(t - 1, cal.DAYS_PER_YEAR), cal.PHASE_YEAR, "year", "~")
        self.push(cal.next_multiple(t - 1, cal.DAYS_PER_WEEK), cal.PHASE_WEEK, "week", "~")
        if self.time_mode == "reference":
            self.push(t, -1, "day", "~")
        for p in s.alive():
            if p.pregnancy:
                if p.pregnancy.get("miscarry") is not None and p.pregnancy["miscarry"] >= t:
                    self.push(p.pregnancy["miscarry"], cal.PHASE_DISCRETE, "miscarry", p.pid)
                else:
                    self.push(p.pregnancy["due"], cal.PHASE_DISCRETE, "birth", p.pid)
            if p.infecund_until >= t:
                self.push(p.infecund_until, cal.PHASE_DISCRETE, "fecund", p.pid)
            if p.nursing_until >= t:
                self.push(p.nursing_until, cal.PHASE_DISCRETE, "nursing", p.pid)
            if p.disease.get("s") == "I":
                self.push(int(p.disease["until"]), cal.PHASE_DISCRETE, "recover", p.pid)
        self.extraction = {}
        self.project_labor = {}
        for hid, hh in sorted(s.households.items()):
            if hh.dissolved_t is None:
                self._register_plan(hid, hh.plan, reschedule=False)
        self._rebuilding = True
        try:
            self._reschedule_all()
        finally:
            self._rebuilding = False

    def _reschedule_all(self) -> None:
        s = self.state
        for p in s.alive():
            self._schedule_person(p)
        for hid, hh in sorted(s.households.items()):
            if hh.dissolved_t is None:
                self._schedule_household(hid)
        for (tile, res), _ in sorted(self.extraction.items()):
            self._schedule_tile(tile, res)
        for jid, j in sorted(s.projects.items()):
            if j.done_t is None and j.abandoned_t is None:
                self._schedule_project(jid)
        for hid, hh in sorted(s.households.items()):
            for fkey in sorted(hh.fields):
                self._schedule_field(hid, fkey)

    # --- crossing schedulers (adaptive mode only; reference mode scans daily) -------------------
    def _after(self) -> int:
        """Crossings are scheduled for days after this one. While a checkpoint is being restored (taken at the
        start of day t, before that day's events), a crossing due on day t itself must stay on day t."""
        return self.state.t - 1 if self._rebuilding else self.state.t

    def _sched(self, tau: int | None, kind: str, key: str, version: Any) -> None:
        if tau is None or self.time_mode == "reference":
            return
        if self._sched_ver.get((kind, key)) == version:
            return  # this crossing is already scheduled (one heap entry per cell version)
        self._sched_ver[(kind, key)] = version
        self.push(tau, cal.PHASE_DISCRETE, kind, key, None, version)

    def _schedule_person(self, p: Person) -> None:
        P, after = self.state.P, self._after()
        r = p.row
        for col, kind, thr in (("mort", "death", p.mort_E), ("conc", "concept", p.conc_E), ("inf", "infect", p.inf_E)):
            j = P.col[col]
            tau = first_day_at_least(int(P.v0[r, j]), int(P.rate[r, j]), int(P.t0[r, j]), thr, after)
            self._sched(tau, kind, p.pid, (col, int(P.version[r, j])))
        j = P.col["reserve"]
        v0, rate, t0 = int(P.v0[r, j]), int(P.rate[r, j]), int(P.t0[r, j])
        level = self._band_target(P.value(r, j, after), rate)  # exact backwards too: no rate changed on t
        if level is not None:
            tau = (
                first_day_below(v0, rate, t0, level, after)
                if rate < 0
                else first_day_at_least(v0, rate, t0, level, after)
            )
            self._sched(tau, "band", p.pid, ("reserve", int(P.version[r, j])))

    def _band_target(self, value: int, rate: int) -> int | None:
        n = self.params.nutrition
        levels = band_levels(n)
        if rate < 0:
            below = [lv for lv in levels if lv <= value]
            return max(below) if below else None
        if rate > 0:
            above = [lv for lv in (*levels, n.reserve_max) if lv > value]
            return min(above) if above else None
        return None

    def _schedule_household(self, hid: str) -> None:
        s, H, after = self.state, self.state.H, self._after()
        r = s.households[hid].row
        for item in ITEMS:
            j = H.col[item]
            if H.rate[r, j] < 0:
                tau = first_day_below(int(H.v0[r, j]), int(H.rate[r, j]), int(H.t0[r, j]), 0, after)
                self._sched(tau, "store", f"{hid}|{item}", (item, int(H.version[r, j])))

    def _schedule_tile(self, tile: int, res: str) -> None:
        T, after = self.state.T, self._after()
        j = T.col[res]
        if T.rate[tile, j] < 0:
            tau = first_day_below(
                int(T.v0[tile, j]), int(T.rate[tile, j]), int(T.t0[tile, j]), self.tile_floor(tile, res), after
            )
            self._sched(tau, "tile", f"{tile:06d}|{res}", (res, int(T.version[tile, j])))

    def tile_floor(self, tile: int, res: str) -> int:
        """Stock level below which a tile counts as depleted (work there stops until it regrows)."""
        return max(1, int(self.state.caps[res][tile]) * self.params.resources.depleted_permille // 1000)

    def _schedule_project(self, jid: str) -> None:
        s, J, after = self.state, self.state.J, self._after()
        pj = s.projects[jid]
        tau = first_day_at_least(int(J.v0[pj.row, 0]), int(J.rate[pj.row, 0]), int(J.t0[pj.row, 0]), pj.required, after)
        self._sched(tau, "project", jid, ("progress", int(J.version[pj.row, 0])))

    def _schedule_field(self, hid: str, tile: str) -> None:
        s, t, J, after = self.state, self.state.t, self.state.J, self._after()
        f = s.households[hid].fields[tile]
        for row_key, limit_key in (("row_sown", "cap"), ("row_harv", "sown_total")):
            row = f.get(row_key, -1)
            if row < 0:
                continue
            limit = f["cap"] if limit_key == "cap" else J.value(f["row_sown"], 0, t)
            tau = first_day_at_least(int(J.v0[row, 0]), int(J.rate[row, 0]), int(J.t0[row, 0]), limit, after)
            self._sched(tau, "field", f"{hid}|{tile}|{row_key}", ("progress", int(J.version[row, 0])))

    # ======================================================================================= run
    def run_until(self, t_end: int) -> None:
        """Advance the world to day ``t_end`` (exclusive of events on ``t_end`` itself)."""
        while self.heap and not self.stop_requested:
            item = self.heap[0]
            if item[0] >= t_end:
                break
            heapq.heappop(self.heap)
            t, _phase, _prio, key, _seq, kind, payload, version = item
            self.state.t = t
            if version is not None:
                if self._sched_ver.get((kind, key)) == version:
                    del self._sched_ver[(kind, key)]
                if not self._valid(kind, key, version):
                    continue
            self._memo_stamp = None
            self._dispatch(kind, key, payload)
        if not self.stop_requested:
            self.state.t = max(self.state.t, t_end)

    def _valid(self, kind: str, key: str, version: Any) -> bool:
        s = self.state
        col, ver = version
        if kind in ("death", "concept", "infect", "band"):
            p = s.persons.get(key)
            return bool(p and p.alive and s.P.cell_version(p.row, col) == ver)
        if kind == "store":
            hid, item = key.split("|")
            hh = s.households.get(hid)
            return bool(hh and hh.dissolved_t is None and s.H.cell_version(hh.row, item) == ver)
        if kind == "tile":
            tile, res = key.split("|")
            return bool(s.T.cell_version(int(tile), res) == ver)
        if kind == "project":
            pj = s.projects.get(key)
            return bool(
                pj and pj.done_t is None and pj.abandoned_t is None and s.J.cell_version(pj.row, "progress") == ver
            )
        if kind == "field":
            hid, tile, row_key = key.split("|")
            hh = s.households.get(hid)
            if not hh or hh.dissolved_t is not None or tile not in hh.fields:
                return False
            row = hh.fields[tile].get(row_key, -1)
            return row >= 0 and s.J.cell_version(row, "progress") == ver
        return True

    def _dispatch(self, kind: str, key: str, payload: Any) -> None:
        handler = getattr(self, f"_on_{kind}")
        handler(key, payload)

    # ===================================================================== reference-mode daily scan
    def _on_day(self, key: str, payload: Any) -> None:
        s, t = self.state, self.state.t
        for tab in (s.P, s.H, s.T, s.J):
            tab.rebase_all(t)
        found: list[tuple[int, str, str, Any]] = []
        P = s.P
        for p in s.alive():
            r = p.row
            for col, kind, thr in (
                ("mort", "death", p.mort_E),
                ("conc", "concept", p.conc_E),
                ("inf", "infect", p.inf_E),
            ):
                j = P.col[col]
                if P.rate[r, j] > 0 and P.v0[r, j] >= thr:
                    found.append((PRIO[kind], kind, p.pid, (col, int(P.version[r, j]))))
            j = P.col["reserve"]
            rate = int(P.rate[r, j])
            if rate != 0:
                prev = int(P.v0[r, j]) - rate  # value one day earlier (cells were re-based yesterday)
                level = self._band_target(prev, rate)
                v = int(P.v0[r, j])
                if level is not None and ((rate < 0 and v < level) or (rate > 0 and v >= level)):
                    found.append((PRIO["band"], "band", p.pid, ("reserve", int(P.version[r, j]))))
        H = s.H
        for hid, hh in sorted(s.households.items()):
            if hh.dissolved_t is not None:
                continue
            for item in ITEMS:
                j = H.col[item]
                if H.rate[hh.row, j] < 0 and H.v0[hh.row, j] < 0:
                    found.append((PRIO["store"], "store", f"{hid}|{item}", (item, int(H.version[hh.row, j]))))
        T = s.T
        for tile, res in sorted(self.extraction):
            j = T.col[res]
            if T.rate[tile, j] < 0 and T.v0[tile, j] < self.tile_floor(tile, res):
                found.append((PRIO["tile"], "tile", f"{tile:06d}|{res}", (res, int(T.version[tile, j]))))
        J = s.J
        for jid, pj in sorted(s.projects.items()):
            if (
                pj.done_t is None
                and pj.abandoned_t is None
                and J.rate[pj.row, 0] > 0
                and J.v0[pj.row, 0] >= pj.required
            ):
                found.append((PRIO["project"], "project", jid, ("progress", int(J.version[pj.row, 0]))))
        for hid, hh in sorted(s.households.items()):
            if hh.dissolved_t is not None:
                continue
            for fkey, f in sorted(hh.fields.items()):
                for row_key in ("row_sown", "row_harv"):
                    row = f.get(row_key, -1)
                    if row < 0 or J.rate[row, 0] <= 0:
                        continue
                    limit = f["cap"] if row_key == "row_sown" else int(J.v0[f["row_sown"], 0])
                    if J.v0[row, 0] >= limit:
                        found.append(
                            (PRIO["field"], "field", f"{hid}|{fkey}|{row_key}", ("progress", int(J.version[row, 0])))
                        )
        for prio, kind, k, ver in found:
            self._seq += 1
            heapq.heappush(self.heap, (t, cal.PHASE_DISCRETE, prio, k, self._seq, kind, None, ver))
        self.push(t + 1, -1, "day", "~")

    # ============================================================================ person dynamics
    def need_of(self, p: Person) -> int:
        n = self.params.nutrition
        return need(n, self.age_days(p), p.pregnancy is not None, p.nursing_until > self.state.t)

    def labor(self, p: Person) -> int:
        s = self.state
        band = reserve_band(self.params.nutrition, s.P.value(p.row, "reserve", s.t))
        late = p.pregnancy is not None and s.t >= p.pregnancy["due"] - 60
        infant = any(s.persons[c].alive and s.t - s.persons[c].birth_t < 720 for c in p.children) and p.sex == "female"
        return labor_capacity(
            self.age_days(p),
            sick=p.disease.get("s") == "I",
            starving=band <= 1,
            pregnant_late=late,
            infant_care=infant,
            h=self.params.health,
        )

    def mortality_rate(self, p: Person) -> tuple[int, dict[str, int]]:
        s, prm = self.state, self.params
        base = background_mortality(prm.demography, self.age_days(p))
        band = reserve_band(prm.nutrition, s.P.value(p.row, "reserve", s.t))
        parts = {"background": base}
        if band == 2:
            parts["hunger"] = base * (prm.health.hungry_mortality_permille - 1000) // 1000
        elif band == 1:
            parts["hunger"] = base * (prm.health.starving_mortality_permille - 1000) // 1000
        elif band == 0:
            parts["starvation"] = prm.health.empty_reserve_death_micro_per_day
        if cal.season_index(s.t) == 3 and self.exposed(p):
            parts["exposure"] = base * (prm.health.exposure_mortality_permille - 1000) // 1000
            if self._harsh_winter(p):
                parts["exposure"] *= 2
        total = sum(parts.values())
        if p.household and self._healer(s.households[p.household].settlement):
            total = total * prm.health.healer_mortality_permille // 1000
        return max(1, total), parts

    def exposed(self, p: Person) -> bool:
        """Winter exposure: without a place in a completed dwelling (or enough cloth), or without fuel."""
        s = self.state
        if not p.household:
            return True
        hid = p.household
        cap = self._cached(("dwell", hid), lambda: self._dwelling_capacity(hid, built_only=True))
        members = sorted(
            (m for m in s.households[hid].members if s.persons[m].alive), key=lambda m: (s.persons[m].birth_t, m)
        )
        housed = (p.pid in members and members.index(p.pid) < cap) or self.store(hid, "cloth") >= 1000 * len(members)
        return not housed or self.store(hid, "wood") <= 0

    def _harsh_winter(self, p: Person) -> bool:
        return any(sh["kind"] == "harsh_winter" and sh.get("region") in (None, p.region) for sh in self.state.shocks)

    def _healer(self, sid: str) -> bool:
        def compute() -> bool:
            s = self.state
            for hid in s.settlements[sid].households:
                for m in s.households[hid].members:
                    q = s.persons[m]
                    if q.alive and "herbal_medicine" in q.techs and q.skills.get("healing", 0) >= 40:
                        return True
            return False

        return bool(self._cached(("healer", sid), compute))

    def conception_rate(self, p: Person) -> int:
        s, prm = self.state, self.params
        if p.sex != "female" or p.pregnancy is not None or s.t < p.infecund_until or not p.partner:
            return 0
        q = s.persons[p.partner]
        if not q.alive or q.household != p.household:
            return 0
        rate = fecundability(prm.demography, self.age_days(p))
        band = reserve_band(prm.nutrition, s.P.value(p.row, "reserve", s.t))
        if band == 2:
            rate = rate * prm.health.hungry_fecundity_permille // 1000
        elif band <= 1:
            rate = rate * prm.health.starving_fecundity_permille // 1000 if band == 1 else 0
        return rate

    def infection_rate(self, p: Person) -> int:
        s = self.state
        if p.disease.get("s") != "S" or not p.household:
            return 0
        sid = s.households[p.household].settlement
        inf, n = self._settlement_disease(sid)
        if inf <= 0 or n <= 0:
            return 0
        return self.params.disease.transmission_micro_per_day * inf // n

    def _settlement_disease(self, sid: str) -> tuple[int, int]:
        def compute() -> tuple[int, int]:
            s = self.state
            inf = n = 0
            for hid in s.settlements[sid].households:
                for m in s.households[hid].members:
                    q = s.persons[m]
                    if q.alive:
                        n += 1
                        if q.disease.get("s") == "I":
                            inf += 1
            return inf, n

        out: tuple[int, int] = self._cached(("disease", sid), compute)
        return out

    def intake_of(self, p: Person) -> int:
        """Daily food eaten (milli) given the household's food mode."""
        s = self.state
        nd = self.need_of(p)
        if not p.household:
            return 0
        hh = s.households[p.household]
        refill = 300 if s.P.value(p.row, "reserve", s.t) < self.params.nutrition.reserve_max else 0
        if hh.food_mode == "stocked":
            return nd + refill
        cons = max(1, hh.consumption)
        prod = max(0, hh.flows.get("food", 0))
        return (nd + refill) * prod // cons

    def refresh_person(self, p: Person, *, reserve: bool = True, schedule: bool = True) -> None:
        s, t = self.state, self.state.t
        if not p.alive:
            return
        mort, _ = self.mortality_rate(p)
        s.P.set_rate(p.row, "mort", t, mort)
        s.P.set_rate(p.row, "conc", t, self.conception_rate(p))
        s.P.set_rate(p.row, "inf", t, self.infection_rate(p))
        if reserve:
            self._set_reserve_rate(p)
        if schedule:
            self._schedule_person(p)

    def _set_reserve_rate(self, p: Person) -> None:
        s, t = self.state, self.state.t
        val = s.P.value(p.row, "reserve", t)
        mx = self.params.nutrition.reserve_max
        if val < 0:
            s.P.set_value(p.row, "reserve", t, 0)
            val = 0
        elif val > mx:
            s.P.set_value(p.row, "reserve", t, mx)
            val = mx
        rate = self.intake_of(p) - self.need_of(p)
        if val >= mx and rate > 0:
            rate = 0
        if val <= 0 and rate < 0:
            rate = 0
        s.P.set_rate(p.row, "reserve", t, rate)

    # ========================================================================= household dynamics
    def household_consumption(self, hid: str) -> int:
        s = self.state
        total = 0
        for m in s.households[hid].members:
            p = s.persons[m]
            if p.alive:
                total += self.need_of(p) + (
                    300 if s.P.value(p.row, "reserve", s.t) < self.params.nutrition.reserve_max else 0
                )
        return total

    def refresh_household(self, hid: str) -> None:
        """Recompute store rates, food mode and the members' rates from the current plan.

        Store rates are split into named inflows and outflows (``Household.io``) whose integrals are kept in
        ``WorldState.G``; with the discrete ledger they make conservation checkable (tests/v3)."""
        s, t, prm = self.state, self.state.t, self.params
        hh = s.households[hid]
        if hh.dissolved_t is not None:
            return
        for item in ITEMS:  # a store overdrawn before this refresh is settled first (never left negative)
            if self.store(hid, item) < 0:
                self._settle_store(hid, item)
        for _ in range(4):  # an exhausted input stops the activities that need it
            stop = [
                item
                for item in ITEMS
                if item != "food" and self.store(hid, item) <= 0 and any(item in a.get("inputs", {}) for a in hh.plan)
            ]
            if not stop:
                break
            hh.plan = [a for a in hh.plan if not any(item in a.get("inputs", {}) for item in stop)]
            self._register_plan(hid, hh.plan)
        members = [s.persons[m] for m in hh.members if s.persons[m].alive]
        for p in members:
            self.refresh_person(p, reserve=False, schedule=False)
        hh.consumption = self.household_consumption(hid)
        prod = hh.flows.get("food", 0)
        hh.food_mode = "stocked" if (self.store(hid, "food") > 0 or prod >= hh.consumption) else "rationing"
        flows_in: dict[str, dict[str, int]] = {}
        flows_out: dict[str, dict[str, int]] = {}
        for a in hh.plan:
            for item, q in a.get("flows", {}).items():
                d = flows_in.setdefault(item, {})
                d[a["act"]] = d.get(a["act"], 0) + q
            for item, q in a.get("inputs", {}).items():
                d = flows_out.setdefault(item, {})
                d[a["act"]] = d.get(a["act"], 0) + q
        fuel = prm.economy.fuel_wood_per_day + (prm.economy.fuel_wood_winter_extra if cal.season_index(t) == 3 else 0)
        flows_out.setdefault("wood", {})["fuel"] = fuel
        for p in members:
            self._set_reserve_rate(p)
        eaten = hh.consumption if hh.food_mode == "stocked" else sum(self.intake_of(p) for p in members)
        flows_out.setdefault("food", {})["eat"] = eaten
        io: dict[str, int] = {}
        for item in ITEMS:
            fin = flows_in.get(item, {})
            fout = flows_out.get(item, {})
            tin, tout = sum(fin.values()), sum(fout.values())
            if item != "food" and tout > tin and self.store(hid, item) <= 0:
                remaining = tin  # nothing left in store: draws are limited to what comes in
                for reason in sorted(fout):
                    q = min(fout[reason], remaining)
                    fout[reason] = q
                    remaining -= q
                tout = tin
            s.H.set_rate(hh.row, item, t, tin - tout)
            for reason, q in fin.items():
                if q:
                    io[f"{item}+{reason}"] = q
            for reason, q in fout.items():
                if q:
                    io[f"{item}-{reason}"] = q
        self._set_io(hh, io)
        for p in members:
            self._schedule_person(p)
        self._schedule_household(hid)

    # --- conservation integrals -------------------------------------------------------------------
    def _g_adjust(self, key: str, delta_rate: int) -> None:
        if not delta_rate:
            return
        s = self.state
        r = s.g_rows.get(key)
        if r is None:
            r = s.G.add_row(s.t)
            s.g_rows[key] = r
        s.G.set_rate(r, "v", s.t, s.G.get_rate(r, "v") + delta_rate)

    def _set_io(self, hh: Household, io: dict[str, int]) -> None:
        old = hh.io
        for k in sorted(set(old) | set(io)):
            self._g_adjust(k, io.get(k, 0) - old.get(k, 0))
        hh.io = dict(sorted((k, v) for k, v in io.items() if v))

    def g_value(self, key: str) -> int:
        s = self.state
        r = s.g_rows.get(key)
        return 0 if r is None else s.G.value(r, "v", s.t)

    def _craft_inputs(self, hid: str) -> dict[str, int]:
        hh = self.state.households[hid]
        out: dict[str, int] = {}
        for a in hh.plan:
            for item, qty in a.get("inputs", {}).items():
                out[item] = out.get(item, 0) + qty
        return out

    def replan(self, hid: str) -> None:
        s, t = self.state, self.state.t
        hh = s.households[hid]
        if hh.dissolved_t is not None:
            return
        plan = plan_household(self, hid, t)
        plan = self._realise_plan(hid, plan)
        self._register_plan(hid, plan)
        hh.plan = plan
        hh.plan_t = t
        hh.dirty = False
        self.refresh_household(hid)

    def _realise_plan(self, hid: str, plan: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """Turn assignments into exact flows (objective yields) and start/attach projects."""
        s, t, prm = self.state, self.state.t, self.params
        hh = s.households[hid]
        out = []
        for a in plan:
            a = dict(a)  # noqa: PLW2901 - a working copy
            p = s.persons[a["pid"]]
            act, cap = a["act"], a["cap"]
            a["flows"], a["extract"], a["inputs"], a["labor"] = {}, {}, {}, 0
            if act in FLOW_RESOURCE:
                tile = int(a["target"])
                y = flow_yield(self, hid, p.pid, cap, act, tile, t)
                a["flows"] = y
                res = FLOW_RESOURCE[act]
                main = {
                    "forage": "food",
                    "hunt": "food",
                    "fish": "food",
                    "woodcut": "wood",
                    "quarry": "stone",
                    "dig_clay": "clay",
                    "mine": "ore",
                }[act]
                if y.get(main, 0) > 0:
                    a["extract"] = {res: y[main]}
                hh.tile_est[str(tile)] = self._observe(tile)
                p.practice[_skill(act)] = p.practice.get(_skill(act), 0) + 6
            elif act == "herd":
                # a full worker-day tends ``herd_heads_per_worker`` animals; a slot of capacity ``cap`` tends that
                # share of them, and each tended animal yields its daily offtake (as the planner expects)
                n_herd = max(1, sum(1 for b in plan if b["act"] == "herd"))
                tended = min(
                    self.store(hid, "livestock") // n_herd, prm.production.herd_heads_per_worker * cap
                )  # milli
                food = tended * prm.production.herd_food_per_head // 1000
                a["flows"] = {"food": food * skill_factor(self, p.skills.get("herding", 30)) // 1000}
                p.practice["herding"] = p.practice.get("herding", 0) + 6
            elif act == "farm":
                ftile = int(a["target"])
                f = self._ensure_field(hid, ftile)
                sk = (
                    skill_factor(self, p.skills.get("farming", 30))
                    * cap
                    // 1000
                    * prm.production.work_days_per_week
                    // 6
                )
                season = cal.season_index(t)
                if season == 0 and f.get("row_sown", -1) >= 0:
                    plough = (
                        prm.farming.plough_sow_bonus_permille
                        if self._hh_knows(hid, "plough") and self.store(hid, "livestock") >= 2000
                        else 0
                    )
                    rate = prm.farming.sow_mha_per_worker_day * sk // 1000 * (1000 + plough) // 1000
                    a["labor_row"] = f["row_sown"]
                    a["labor"] = rate
                    a["inputs"] = {"food": prm.farming.seed_food_per_ha * rate // 1000}
                elif season == 2 and f.get("row_harv", -1) >= 0:
                    rate = 1_000_000 // prm.farming.harvest_worker_days_per_ha * sk // 1000 // 1000
                    a["labor_row"] = f["row_harv"]
                    a["labor"] = rate
                    a["flows"] = {"food": rate * self._field_yield(hid, ftile) // 1000}  # mha/day x food/ha
                p.practice["farming"] = p.practice.get("farming", 0) + 6
            elif act == "build":
                jid = self.household_project(hid)
                if jid is not None:
                    pj = s.projects[jid]
                    sk_name = (
                        "masonry"
                        if prm.economy.structures[pj.target].stone > prm.economy.structures[pj.target].wood
                        else "woodwork"
                    )
                    a["target"] = jid
                    a["labor_project"] = jid
                    a["labor"] = 1000 * cap // 1000 * skill_factor(self, p.skills.get(sk_name, 30)) // 1000 * 5 // 6
                    p.practice[sk_name] = p.practice.get(sk_name, 0) + 6
            elif act == "duty":
                jid = self.community_project(hh.settlement)
                if jid is not None:
                    a["target"] = jid
                    a["labor_project"] = jid
                    a["labor"] = 1000 * cap // 1000 * 5 // 6
            elif act.startswith("craft"):
                item = act.split(":", 1)[1] if ":" in act else "tools"
                rec = prm.economy.recipes[item]
                bonus = 1300 if self._has_workshop(hid) else 1000
                units = (
                    1_000_000
                    // rec["labor_milli"]
                    * cap
                    // 1000
                    * skill_factor(self, p.skills.get("crafting", 30))
                    // 1000
                    * bonus
                    // 1000
                    * 5
                    // 6
                )
                a["flows"] = {item: units}
                a["inputs"] = {k: v * units // 1000 for k, v in rec.items() if k != "labor_milli"}
                p.practice["crafting"] = p.practice.get("crafting", 0) + 6
            elif act == "research":
                tech = str(a["target"])
                jid = self._ensure_research(hid, p, tech)
                if jid is None:
                    a["act"], a["target"] = "rest", -1
                else:
                    a["target"] = jid
                    a["labor_project"] = jid
                    a["labor"] = (
                        1000
                        * cap
                        // 1000
                        * (500 + 10 * p.traits.get("aptitude", 50))
                        // 1000
                        * skill_factor(self, p.skills.get("scholarship", 30))
                        // 1000
                        * 5
                        // 6
                    )
                    p.practice["scholarship"] = p.practice.get("scholarship", 0) + 6
            elif act in ("teach", "care", "ritual", "explore"):
                p.practice[_skill(act)] = p.practice.get(_skill(act), 0) + 6
            out.append(a)
        counts: dict[str, dict[str, int]] = {}
        for a in out:
            c = counts.setdefault(a["pid"], {})
            c[a["act"]] = c.get(a["act"], 0) + a["cap"]
        for a in out:
            p = s.persons[a["pid"]]
            main = max(sorted(counts[p.pid]), key=lambda k: counts[p.pid][k])
            if a["act"] == main:
                p.activity, p.activity_target = main, int(a["target"]) if isinstance(a["target"], int) else -1
        # flows are scaled down where several workers draw on one resource beyond what tools allow
        for p in s.household_members(hid):
            if p.alive and not any(a["pid"] == p.pid for a in out):
                p.activity, p.activity_target = ("child" if self.age_days(p) < 6 * 360 else "idle"), -1
        return out

    def _register_plan(self, hid: str, plan: list[dict[str, Any]], *, reschedule: bool = True) -> None:
        """Replace a household's contributions to tile extraction and project labor; set flows."""
        s, t = self.state, self.state.t
        hh = s.households[hid]
        touched_tiles: set[tuple[int, str]] = set()
        touched_proj: set[str] = set()
        touched_rows: set[int] = set()
        for key, contrib in list(self.extraction.items()):
            if hid in contrib:
                del contrib[hid]
                touched_tiles.add(key)
        for jid, contrib in list(self.project_labor.items()):
            if hid in contrib:
                del contrib[hid]
                touched_proj.add(jid)
        flows: dict[str, int] = {}
        row_labor: dict[int, int] = {}
        for a in plan:
            for item, q in a.get("flows", {}).items():
                flows[item] = flows.get(item, 0) + q
            for res, q in a.get("extract", {}).items():
                key = (int(a["target"]), res)
                c = self.extraction.setdefault(key, {})
                c[hid] = c.get(hid, 0) + q
                touched_tiles.add(key)
            if a.get("labor_project"):
                jid = a["labor_project"]
                c = self.project_labor.setdefault(jid, {})
                c[hid] = c.get(hid, 0) + a["labor"]
                touched_proj.add(jid)
            if a.get("labor_row") is not None and a.get("labor"):
                row_labor[a["labor_row"]] = row_labor.get(a["labor_row"], 0) + a["labor"]
        hh.flows = flows
        for key in sorted(touched_tiles):
            tile, res = key
            total = sum(self.extraction.get(key, {}).values())
            old = s.T.get_rate(tile, res)
            s.T.set_rate(tile, res, t, -total)
            self._g_adjust(f"tile:{res}-extract", old + total)
            if not self.extraction.get(key):
                self.extraction.pop(key, None)
            if reschedule:
                self._schedule_tile(tile, res)
        for jid in sorted(touched_proj):
            pj = s.projects[jid]
            s.J.set_rate(pj.row, "progress", t, sum(self.project_labor.get(jid, {}).values()))
            if reschedule:
                self._schedule_project(jid)
        for fkey, f in sorted(hh.fields.items()):
            for row_key in ("row_sown", "row_harv"):
                row = f.get(row_key, -1)
                if row >= 0:
                    s.J.set_rate(row, "progress", t, row_labor.get(row, 0))
                    touched_rows.add(row)
            if reschedule:
                self._schedule_field(hid, fkey)

    # --- farming --------------------------------------------------------------------------------
    def field_tile(self, hid: str) -> int | None:
        s = self.state
        hh = s.households[hid]
        if hh.fields:
            return int(sorted(hh.fields)[0])
        home = s.settlements[hh.settlement].tile
        dist = self.atlas.distance_field(home, s.links_open)
        best: tuple[int, int] | None = None
        for key in sorted(hh.tile_est, key=int):
            tile = int(key)
            d = int(dist[tile])
            if d == UNREACHABLE or d > 20 or int(self.atlas.terrain[tile]) not in (T_FERTILE, T_PLAINS, T_HIGHLAND):
                continue
            free = self.params.farming.max_field_ha_per_tile * 1000 - self._claimed(tile)
            if free < 1000:
                continue
            score = int(s.fertility[tile]) * 10 - d * 20
            if best is None or (score, -tile) > (best[0], -best[1]):
                best = (score, tile)
        return best[1] if best else None

    def _claimed(self, tile: int) -> int:
        return sum(
            hh.fields[str(tile)]["cap"]
            for hh in self.state.households.values()
            if hh.dissolved_t is None and str(tile) in hh.fields
        )

    def _ensure_field(self, hid: str, tile: int) -> dict[str, int]:
        s, t, prm = self.state, self.state.t, self.params
        hh = s.households[hid]
        key = str(tile)
        if key not in hh.fields:
            free = prm.farming.max_field_ha_per_tile * 1000 - self._claimed(tile)
            want = max(1000, min(free, 1000 * max(1, len(hh.members))))
            hh.fields[key] = {"cap": want, "row_sown": -1, "row_harv": -1, "sown_total": 0, "harvested": 0, "sown": 0}
        f = hh.fields[key]
        season = cal.season_index(t)
        if season == 0 and f["row_sown"] < 0 and f.get("year", -1) != cal.year_of(t):
            f["row_sown"] = s.J.add_row(t)
            f["year"] = cal.year_of(t)
            f["sown"] = 0
            f["harvested"] = 0
        if season == 2 and f["row_harv"] < 0 and f["row_sown"] >= 0:
            f["row_harv"] = s.J.add_row(t)
        return f

    def farm_need(self, hid: str) -> tuple[str, int] | None:
        """("sow", tile) in spring while the field is not fully sown; ("harvest", tile) in autumn while sown
        land is still standing; otherwise None."""
        s, t = self.state, self.state.t
        season = cal.season_index(t)
        hh = s.households[hid]
        if season == 0:
            tile = self.field_tile(hid)
            if tile is None:
                return None
            f = hh.fields.get(str(tile))
            if f is None or f.get("year", -1) != cal.year_of(t) or f.get("row_sown", -1) < 0:
                return ("sow", tile)
            return ("sow", tile) if s.J.value(f["row_sown"], 0, t) < f["cap"] else None
        if season == 2:
            for key, f in sorted(hh.fields.items(), key=lambda kv: int(kv[0])):
                if f.get("row_sown", -1) < 0:
                    continue
                sown = s.J.value(f["row_sown"], 0, t)
                harv = s.J.value(f["row_harv"], 0, t) if f.get("row_harv", -1) >= 0 else 0
                if sown > harv:
                    return ("harvest", int(key))
        return None

    def _field_yield(self, hid: str, tile: int) -> int:
        """Milli-food per hectare harvested on this tile now."""
        s, prm = self.state, self.params
        terr = int(self.atlas.terrain[tile])
        name = {T_FERTILE: "fertile", T_PLAINS: "plains", T_HIGHLAND: "highland"}.get(terr, "plains")
        y = prm.farming.yield_per_ha.get(name, 0) * int(s.fertility[tile]) // 1000
        if any(st.kind == "irrigation" and st.tile == tile and st.destroyed_t is None for st in s.structures.values()):
            y = y * (1000 + prm.farming.irrigation_yield_permille) // 1000
        elif any(sh["kind"] == "drought" and sh.get("region") in (None, _tile_region(self, tile)) for sh in s.shocks):
            y = y * prm.farming.drought_yield_permille // 1000
        if self._hh_knows(hid, "calendar"):
            y = y * 1100 // 1000
        return int(y)

    def _hh_knows(self, hid: str, tech: str) -> bool:
        s = self.state
        return any(tech in s.persons[m].techs for m in s.households[hid].members if s.persons[m].alive)

    def _has_workshop(self, hid: str) -> bool:
        return has_structure(self, hid, "workshop")

    def _on_field(self, key: str, payload: Any) -> None:
        hid, tile, row_key = key.split("|")
        s, t = self.state, self.state.t
        hh = s.households[hid]
        f = hh.fields[tile]
        if row_key == "row_sown":
            s.J.set_value(f["row_sown"], "progress", t, f["cap"])
        else:
            s.J.set_value(f["row_harv"], "progress", t, s.J.value(f["row_sown"], 0, t))
        hh.dirty = True
        self._register_plan(hid, [a for a in hh.plan if a.get("labor_row") != f[row_key]])
        hh.plan = [a for a in hh.plan if a.get("labor_row") != f[row_key]]
        self.refresh_household(hid)

    # --- projects -------------------------------------------------------------------------------
    def household_project(self, hid: str) -> str | None:
        for jid, pj in sorted(self.state.projects.items()):
            if pj.owner == hid and pj.kind == "build" and pj.done_t is None and pj.abandoned_t is None:
                return jid
        return None

    def community_project(self, sid: str) -> str | None:
        s = self.state
        for jid, pj in sorted(s.projects.items()):
            inst = s.institutions.get(pj.owner)
            if (
                inst
                and inst.scope_settlement == sid
                and pj.kind == "build"
                and pj.done_t is None
                and pj.abandoned_t is None
            ):
                return jid
        return None

    def labor_owed(self, hid: str) -> int:
        s = self.state
        owed = 0
        for inst in s.institutions.values():
            if inst.dissolved_t is None and any(m in inst.members for m in s.households[hid].members):
                owed += int(inst.rules.get("labor_days_per_month", 0))
        return owed if self.community_project(s.households[hid].settlement) else 0

    def next_structure_goal(self, hid: str, knows: set[str], pol: dict[str, Any]) -> tuple[str, dict[str, int]] | None:
        """The structure this household most needs (GOAP-style: returns missing materials as sub-goals)."""
        s, prm = self.state, self.params
        hh = s.households[hid]
        members = [m for m in hh.members if s.persons[m].alive]
        wanted: list[str] = []
        if len(members) > self._dwelling_capacity(hid):
            wanted.append("dwelling")
        if "storage" in knows and not has_structure(self, hid, "granary") and len(members) >= 3:
            wanted.append("granary")
        if "pottery" in knows and not settlement_has(self, hh.settlement, "kiln"):
            wanted.append("kiln")
        if pol["priorities"]["craft"] >= 6 and not has_structure(self, hid, "workshop") and len(members) >= 3:
            wanted.append("workshop")
        if (
            "boats" in knows
            and self.atlas.coast[s.settlements[hh.settlement].tile]
            and not has_structure(self, hid, "boat")
        ):
            wanted.append("boat")
        if "irrigation" in knows and hh.fields:
            ft = int(sorted(hh.fields)[0])
            if not any(
                st.kind == "irrigation" and st.tile == ft and st.destroyed_t is None for st in s.structures.values()
            ):
                wanted.append("irrigation")
        for kind in wanted:
            spec = prm.economy.structures[kind]
            if spec.requires and spec.requires not in knows:
                continue
            missing = {}
            for item in ("wood", "stone", "clay", "metal"):
                need_q = getattr(spec, item)
                if need_q and self.store(hid, item) < need_q:
                    missing[item] = need_q - self.store(hid, item)
            if not missing:
                if self.start_project(hid, kind, s.settlements[hh.settlement].tile, hid) is None:
                    continue
                return kind, {}
            return kind, missing
        return None

    def _dwelling_capacity(self, hid: str, *, built_only: bool = False) -> int:
        s = self.state
        cap = self.params.economy.structures["dwelling"].capacity
        n = sum(
            1 for st in s.structures.values() if st.kind == "dwelling" and st.owner == hid and st.destroyed_t is None
        )
        if not built_only:
            n += sum(
                1
                for pj in s.projects.values()
                if pj.owner == hid and pj.target == "dwelling" and pj.done_t is None and pj.abandoned_t is None
            )
        return n * cap

    def start_project(self, owner_hid: str, kind: str, tile: int, owner: str) -> str | None:
        s, t, prm = self.state, self.state.t, self.params
        spec = prm.economy.structures[kind]
        mats = {i: getattr(spec, i) for i in ("wood", "stone", "clay", "metal") if getattr(spec, i)}
        if any(self.store(owner_hid, i) < q for i, q in mats.items()):
            return None
        hh = s.households[owner_hid]
        for i, q in mats.items():
            s.H.add(hh.row, i, t, -q)
            s.flow(i, "out", q)  # embodied in the project (and later the structure)
        jid = s.new_id(hh.region, "j")
        s.projects[jid] = Project(
            jid, s.J.add_row(t), "build", kind, owner, None, tile, spec.labor_days * 1000, t, mats
        )
        self.emit(
            "construction.started",
            [owner_hid],
            {"project": jid, "kind": kind, "tile": tile, "materials": mats, "owner": owner},
        )
        hh.dirty = True
        self.refresh_household(owner_hid)
        return jid

    def _ensure_research(self, hid: str, p: Person, tech: str) -> str | None:
        s, t = self.state, self.state.t
        for jid, pj in sorted(s.projects.items()):
            if pj.kind == "research" and pj.person == p.pid and pj.done_t is None and pj.abandoned_t is None:
                if pj.target == tech:
                    return jid
                pj.abandoned_t = t
        tx = TECHS[tech]
        if any(self.store(hid, k) < v for k, v in tx.materials.items()):
            return None
        hh = s.households[hid]
        for k, v in tx.materials.items():
            s.H.add(hh.row, k, t, -v)
            s.flow(k, "out", v)
        g = self.g("research", p.pid, tech, t)
        required = tx.effort_days * int(g.integers(600, 1601)) * self.params.knowledge.research_effort_scale // 1000
        jid = s.new_id(hh.region, "j")
        s.projects[jid] = Project(
            jid,
            s.J.add_row(t),
            "research",
            tech,
            hid,
            p.pid,
            s.settlements[hh.settlement].tile,
            required,
            t,
            dict(tx.materials),
        )
        self.emit(
            "research.started",
            [p.pid],
            {"project": jid, "tech": tech, "materials": dict(tx.materials), "effort_required": required},
        )
        return jid

    def _on_project(self, jid: str, payload: Any) -> None:
        s, t, prm = self.state, self.state.t, self.params
        pj = s.projects[jid]
        pj.done_t = t
        s.J.set_rate(pj.row, "progress", t, 0)
        contributors = sorted(self.project_labor.pop(jid, {}).keys())
        if pj.kind == "research":
            p = s.persons.get(pj.person or "")
            if p and p.alive:
                learn_tech(p, pj.target)
                p.reputation += 50
                self.emit(
                    "discovery",
                    [p.pid],
                    {
                        "tech": pj.target,
                        "project": jid,
                        "new_to_world": self._first_in_region(pj.target, p.region),
                        "effort": pj.required,
                    },
                )
                remember(p, t, "discovery", f"I worked out {TECHS[pj.target].name}.", 9, jid)
        else:
            spec = prm.economy.structures[pj.target]
            sid = self._settlement_at(pj.tile, pj.owner)
            stid = s.new_id(_region_of(pj.owner), "x")
            s.structures[stid] = Structure(
                stid, pj.target, pj.tile, sid, pj.owner, t, contributors, t + spec.lifetime_years * cal.DAYS_PER_YEAR
            )
            if sid:
                s.settlements[sid].structures.append(stid)
            self.emit(
                "construction.completed",
                [pj.owner],
                {
                    "structure": stid,
                    "kind": pj.target,
                    "tile": pj.tile,
                    "settlement": sid,
                    "builders": contributors,
                    "project": jid,
                },
            )
        for hid in contributors:
            if hid in s.households:
                s.households[hid].dirty = True
                hh = s.households[hid]
                hh.plan = [a for a in hh.plan if a.get("labor_project") != jid]
                self._register_plan(hid, hh.plan)
                self.refresh_household(hid)
                for p2 in s.household_members(hid):
                    if p2.alive and pj.kind == "build":
                        p2.reputation += 2
        if pj.kind == "research":
            hid = pj.owner
            if hid in s.households:
                s.households[hid].dirty = True

    def _first_in_region(self, tech: str, region: int) -> bool:
        tag = region_tag(region) + "-"
        return sum(1 for p in self.state.persons.values() if p.pid.startswith(tag) and tech in p.techs) <= 1

    def _settlement_at(self, tile: int, owner: str) -> str:
        s = self.state
        if owner in s.households:
            return s.households[owner].settlement
        inst = s.institutions.get(owner)
        if inst and inst.scope_settlement:
            return inst.scope_settlement
        for sid, st in sorted(s.settlements.items()):
            if st.tile == tile:
                return sid
        return ""

    def best_tile(self, hid: str, res: str) -> int | None:
        s = self.state
        hh = s.households[hid]
        home = s.settlements[hh.settlement].tile
        dist = self.atlas.distance_field(home, s.links_open)
        best: tuple[int, int] | None = None
        for key in sorted(hh.tile_est, key=int):
            tile = int(key)
            d = int(dist[tile])
            if (
                d == UNREACHABLE
                or d > 30
                or s.caps[res][tile] <= 0
                or s.T.value(tile, res, s.t) < self.tile_floor(tile, res)
            ):
                continue
            score = -d
            if best is None or (score, -tile) > (best[0], -best[1]):
                best = (score, tile)
        return best[1] if best else None

    # ======================================================================== discrete handlers
    def _on_store(self, key: str, payload: Any) -> None:
        hid, item = key.split("|")
        if self._settle_store(hid, item):
            self.state.households[hid].dirty = True
            self.refresh_household(hid)

    def _settle_store(self, hid: str, item: str) -> bool:
        """A store that ran below zero is set to zero; the overdraw was never consumed (food: the members
        draw on their bodily reserves instead). Returns whether anything was settled."""
        s, t = self.state, self.state.t
        hh = s.households[hid]
        deficit = -self.store(hid, item)
        if deficit <= 0:
            return False
        s.H.set_value(hh.row, item, t, 0)
        if item == "food":
            cons = max(1, hh.consumption)
            alive = [s.persons[m] for m in hh.members if s.persons[m].alive]
            for p in alive:
                share = deficit * (self.need_of(p)) // cons
                s.P.add(p.row, "reserve", t, -share)
            s.flow("food", "in", deficit)  # the food not eaten was never consumed: undo the overdraw
            self.emit(
                "store.shortage",
                [hid],
                {"item": "food", "members": [p.pid for p in alive], "settlement": hh.settlement},
            )
            for p in alive:
                if p.policy and "famine" in p.policy.get("reconsider_when", []) and self.age_days(p) >= 16 * 360:
                    self.raise_situation(p, "famine", {"stakes": 70, "novelty": 30}, {"household": hid})
        else:
            s.flow(item, "in", deficit)
            # inputs ran out: stop the activities that draw on them
            hh.plan = [a for a in hh.plan if item not in a.get("inputs", {})]
            self._register_plan(hid, hh.plan)
        return True

    def _on_tile(self, key: str, payload: Any) -> None:
        tile_s, res = key.split("|")
        tile = int(tile_s)
        s, t = self.state, self.state.t
        deficit = max(0, -s.T.value(tile, res, t))
        contrib = self.extraction.pop((tile, res), {})
        old = s.T.get_rate(tile, res)
        if deficit:
            s.T.set_value(tile, res, t, 0)
        s.T.set_rate(tile, res, t, 0)
        self._g_adjust(f"tile:{res}-extract", old)
        if deficit:
            s.flow(f"tile:{res}", "in", deficit)  # the overdraw is taken back from the households below
        total = max(1, sum(contrib.values()))
        main = {
            "forage": "food",
            "game": "food",
            "fish": "food",
            "wood": "wood",
            "stone": "stone",
            "clay": "clay",
            "ore": "ore",
        }[res]
        for hid in sorted(contrib):
            hh = s.households.get(hid)
            if hh is None or hh.dissolved_t is not None:
                continue
            take_back = deficit * contrib[hid] // total
            if take_back:
                s.H.add(hh.row, main, t, -take_back)
                s.flow(main, "out", take_back)
            hh.plan = [
                a
                for a in hh.plan
                if not (isinstance(a.get("target"), int) and a["target"] == tile and res in a.get("extract", {}))
            ]
            self._register_plan(hid, hh.plan)
            hh.dirty = True
            hh.tile_est[str(tile)] = self._observe(tile)
            self.refresh_household(hid)
        self.emit(
            "tile.exhausted",
            sorted(contrib),
            {"tile": tile, "resource": res, "stock": s.T.value(tile, res, t)},
            region=_tile_region(self, tile),
        )

    # --- biology --------------------------------------------------------------------------------
    def _on_band(self, pid: str, payload: Any) -> None:
        p = self.state.persons[pid]
        self.refresh_person(p)
        if p.household:
            hh = self.state.households[p.household]
            hh.dirty = True
            self.refresh_household(p.household)

    def _on_death(self, pid: str, payload: Any) -> None:
        p = self.state.persons[pid]
        _mort, parts = self.mortality_rate(p)
        g = self.g("cause", pid)
        x = int(g.integers(0, max(1, sum(parts.values()))))
        cause = "background"
        for k, v in sorted(parts.items()):
            if x < v:
                cause = k
                break
            x -= v
        if cause == "background":
            cause = (
                "old age"
                if self.age_days(p) >= 60 * 360
                else ("infant illness" if self.age_days(p) < 5 * 360 else "illness or accident")
            )
        self.kill(p, cause)

    def kill(self, p: Person, cause: str, *, by: str | None = None) -> None:
        s, t = self.state, self.state.t
        if not p.alive:
            return
        p.alive = False
        p.death_t = t
        p.death_cause = cause
        for c in P_ZERO:
            s.P.set_rate(p.row, c, t, 0)
        hid = p.household
        self.emit(
            "person.died",
            [p.pid],
            {
                "cause": cause,
                "age_years": self.age_days(p) // 360,
                "household": hid,
                "by": by,
                "generation": p.generation,
            },
        )
        if p.partner:
            q = s.persons[p.partner]
            q.partner = None
            q.partners_past.append(p.pid)
            remember(q, t, "bereavement", f"My partner {p.name} died ({cause}).", 9)
            self.refresh_person(q)
        for kid in (s.persons[c] for c in p.children):
            if kid.alive:
                remember(
                    kid,
                    t,
                    "bereavement",
                    f"My {'mother' if p.sex == 'female' else 'father'} {p.name} died ({cause}).",
                    8,
                )
        for par in (p.mother, p.father):
            if par and s.persons[par].alive:
                q = s.persons[par]
                remember(q, t, "bereavement", f"My child {p.name} died ({cause}).", 8)
                if self.age_days(p) < 720 and q.sex == "female":
                    q.nursing_until = min(q.nursing_until, t)
                    q.infecund_until = min(q.infecund_until, t + self.params.demography.infant_death_infecund_days)
                    self.push(q.infecund_until, cal.PHASE_DISCRETE, "fecund", q.pid)
                    self.refresh_person(q)
        if p.pregnancy:
            p.pregnancy = None
        for iid in list(p.institutions):
            inst = s.institutions.get(iid)
            if inst:
                if p.pid in inst.members:
                    inst.members.remove(p.pid)
                if inst.roles.get(p.pid):
                    inst.history.append({"t": t, "event": "role_vacated", "role": inst.roles.pop(p.pid), "pid": p.pid})
        if hid:
            hh = s.households[hid]
            hh.members.remove(p.pid)
            p.household = None
            self._household_after_loss(hid)
        self._disease_changed(hid)

    def _household_after_loss(self, hid: str) -> None:
        s = self.state
        hh = s.households[hid]
        alive = [s.persons[m] for m in hh.members if s.persons[m].alive]
        adults = [m for m in alive if self.age_days(m) >= 14 * 360]
        if not alive:
            self.dissolve_household(hid, heirs=None)
            return
        if not adults:
            # each orphan is taken in by a kin household where possible, else a neighbour household; the
            # load each household already carries counts, so orphans are spread rather than piled on one
            placed: dict[str, int] = {}
            targets: list[str] = []
            for kid in sorted(alive, key=lambda q: q.pid):
                target = self._foster_household(hid, kid, placed)
                if target is None:
                    continue
                placed[target] = placed.get(target, 0) + 1
                if target not in targets:
                    targets.append(target)
                hh.members.remove(kid.pid)
                s.households[target].members.append(kid.pid)
                kid.household = target
                self.emit("household.fostered", [kid.pid], {"from": hid, "to": target})
            if targets and not any(s.persons[m].alive for m in hh.members):
                self.dissolve_household(hid, heirs=sorted(targets))
                for target in sorted(targets):
                    s.households[target].dirty = True
                    self.refresh_household(target)
                return
        hh.dirty = True
        self.refresh_household(hid)

    def _foster_household(self, hid: str, kid: Person, placed: dict[str, int]) -> str | None:
        """Kinship first, then the same settlement, then the household with fewest dependants per adult."""
        s = self.state
        sid = s.households[hid].settlement
        best: tuple[int, str] | None = None
        for other, hh in sorted(s.households.items()):
            if other == hid or hh.dissolved_t is not None or hh.region != s.households[hid].region:
                continue
            alive = [s.persons[m] for m in hh.members if s.persons[m].alive]
            adults = [p for p in alive if self.age_days(p) >= 16 * 360]
            if not adults:
                continue
            kin = max(kin_weight(s, a.pid, kid.pid) for a in adults)
            near = 1 if hh.settlement == sid else 0
            load = (len(alive) + placed.get(other, 0)) * 10 // len(adults)  # members per adult, in tenths
            score = kin * 100 + near * 50 - load * 3
            if best is None or score > best[0]:
                best = (score, other)
        return best[1] if best else None

    def dissolve_household(self, hid: str, heirs: list[str] | None) -> None:
        s, t = self.state, self.state.t
        hh = s.households[hid]
        if hh.dissolved_t is not None:
            return
        for item in ITEMS:
            if self.store(hid, item) < 0:
                self._settle_store(hid, item)
        estate = {item: self.store(hid, item) for item in ITEMS}
        heirs = heirs or self._heirs(hid)
        moved: dict[str, dict[str, int]] = {}
        for item, q in estate.items():
            if q <= 0:
                continue
            s.H.set_rate(hh.row, item, t, 0)
            s.H.set_value(hh.row, item, t, 0)
            if heirs:
                each = q // len(heirs)
                rem = q - each * len(heirs)
                for i, h in enumerate(heirs):
                    amt = each + (rem if i == 0 else 0)
                    s.H.add(s.households[h].row, item, t, amt)
                    moved.setdefault(h, {})[item] = amt
            else:
                s.flow(item, "out", q)  # lost: nobody left to keep it
        for x in list(hh.texts):
            if heirs:
                s.texts[x].holder = heirs[0]
                s.households[heirs[0]].texts.append(x)
        hh.texts = []
        self._register_plan(hid, [])
        hh.plan = []
        self._set_io(hh, {})
        for item in ITEMS:
            s.H.set_rate(hh.row, item, t, 0)
        for _key, f in hh.fields.items():
            for rk in ("row_sown", "row_harv"):
                if f.get(rk, -1) >= 0:
                    s.J.set_rate(f[rk], "progress", t, 0)
        hh.fields = {}
        for _jid, pj in sorted(s.projects.items()):
            if pj.owner == hid and pj.done_t is None and pj.abandoned_t is None:
                if heirs:
                    pj.owner = heirs[0]
                else:
                    pj.abandoned_t = t
        for st in s.structures.values():
            if st.owner == hid and st.destroyed_t is None and heirs:
                st.owner = heirs[0]
        hh.dissolved_t = t
        sett = s.settlements[hh.settlement]
        if hid in sett.households:
            sett.households.remove(hid)
        for m in hh.members:
            if s.persons[m].household == hid:
                s.persons[m].household = None
        self.emit("household.dissolved", [hid], {"heirs": heirs, "estate": moved, "settlement": hh.settlement})
        for h in heirs or []:
            s.households[h].dirty = True
            self.refresh_household(h)
        if not sett.households and sett.abandoned_t is None:
            sett.abandoned_t = t
            self.emit("settlement.abandoned", [], {"settlement": sett.sid}, region=sett.region)

    def _heirs(self, hid: str) -> list[str]:
        """Default inheritance: households of the deceased members' children, else partner kin, else neighbours."""
        s = self.state
        hh = s.households[hid]
        law = self._inheritance_law(hh.settlement)
        cands: list[str] = []
        for m in hh.members + [p.pid for p in s.persons.values() if p.household is None and p.death_t == s.t]:
            p = s.persons.get(m)
            if not p:
                continue
            kids = [s.persons[c] for c in p.children if s.persons[c].alive and s.persons[c].household]
            if law == "eldest" and kids:
                kids = sorted(kids, key=lambda k: (k.birth_t, k.pid))[:1]
            for k in kids:
                if k.household and k.household != hid and k.household not in cands:
                    cands.append(k.household)
        if law == "community" or not cands:
            for other in s.settlements[hh.settlement].households:
                if other != hid and s.households[other].dissolved_t is None and other not in cands:
                    cands.append(other)
                if len(cands) >= 3:
                    break
        return sorted(cands)

    def _inheritance_law(self, sid: str) -> str:
        """The law of the oldest living institution of the settlement that sets one; "none" sets no law (custom)."""
        for inst in sorted(self.state.institutions.values(), key=lambda i: i.iid):
            law = inst.rules.get("inheritance")
            if inst.dissolved_t is None and inst.scope_settlement == sid and law and law != "none":
                return str(law)
        return "children"

    def _on_concept(self, pid: str, payload: Any) -> None:
        s, t, d = self.state, self.state.t, self.params.demography
        p = s.persons[pid]
        if self.conception_rate(p) <= 0:
            self.refresh_person(p)
            return
        p.conceptions += 1
        g = self.g("pregnancy", pid, p.conceptions)
        miscarry = int(g.integers(0, 1000)) < d.miscarriage_permille
        p.pregnancy = {
            "father": p.partner,
            "conceived": t,
            "due": t + d.pregnancy_days,
            "miscarry": t + d.miscarriage_day if miscarry else None,
        }
        s.P.set_value(p.row, "conc", t, 0)
        p.conc_E = exp_threshold(self.seed, "conc", pid, p.conceptions)
        self.emit("pregnancy.conceived", [pid] + ([p.partner] if p.partner else []), {"due": p.pregnancy["due"]})
        if miscarry:
            self.push(p.pregnancy["miscarry"], cal.PHASE_DISCRETE, "miscarry", pid)
        else:
            self.push(p.pregnancy["due"], cal.PHASE_DISCRETE, "birth", pid)
        self.refresh_person(p)
        if p.household:
            self.refresh_household(p.household)

    def _on_miscarry(self, pid: str, payload: Any) -> None:
        s, t = self.state, self.state.t
        p = s.persons[pid]
        if not p.alive or not p.pregnancy or p.pregnancy.get("miscarry") != t:
            return
        p.pregnancy = None
        p.infecund_until = t + 30
        self.push(p.infecund_until, cal.PHASE_DISCRETE, "fecund", pid)
        self.emit("pregnancy.miscarried", [pid], {})
        remember(p, t, "loss", "I lost a pregnancy.", 6)
        self.refresh_person(p)
        if p.household:
            self.refresh_household(p.household)

    def _on_birth(self, pid: str, payload: Any) -> None:
        s, t, prm = self.state, self.state.t, self.params
        mother = s.persons[pid]
        if not mother.alive or not mother.pregnancy or mother.pregnancy.get("due") != t:
            return
        father = s.persons.get(mother.pregnancy.get("father") or "")
        mother.pregnancy = None
        g = self.g("birth", pid, t)
        sex = "male" if int(g.integers(0, 1000)) < prm.demography.male_births_per_1000 else "female"
        region = s.households[mother.household].region if mother.household else mother.region
        cid = s.new_id(region, "p")
        traits = {}
        for k in TRAITS:
            base = (mother.traits[k] + (father.traits[k] if father else mother.traits[k])) // 2
            traits[k] = max(0, min(100, base + round(g.normal(0, prm.demography.trait_mutation_sd))))
        lineage: dict[str, int] = {}
        for par in (mother, father or mother):
            for k, v in par.lineage.items():
                lineage[k] = lineage.get(k, 0) + v // 2
        tot = sum(lineage.values())
        if tot != 1000:
            first = sorted(lineage)[0]
            lineage[first] += 1000 - tot
        child = Person(
            pid=cid,
            row=s.P.add_row(t, {"reserve": prm.nutrition.reserve_start}),
            name=make_name(self.seed, cid),
            sex=sex,
            birth_t=t,
            region0=region,
            generation=max(mother.generation, father.generation if father else 0) + 1,
            mother=mother.pid,
            father=father.pid if father else None,
            lineage=lineage,
            traits=traits,
            skills={k: 0 for k in SKILLS},
            techs=list(BASIC_TECHS),
        )
        child.mort_E = exp_threshold(self.seed, "mort", cid)
        child.conc_E = exp_threshold(self.seed, "conc", cid, 0)
        child.inf_E = exp_threshold(self.seed, "inf", cid, 0)
        if mother.household:
            child.known = mother.known
        s.persons[cid] = child
        mother.children.append(cid)
        if father:
            father.children.append(cid)
        if mother.household:
            s.households[mother.household].members.append(cid)
            child.household = mother.household
        mother.infecund_until = t + prm.demography.postpartum_infecund_days
        mother.nursing_until = t + 720
        self.push(mother.infecund_until, cal.PHASE_DISCRETE, "fecund", pid)
        self.push(mother.nursing_until, cal.PHASE_DISCRETE, "nursing", pid)
        self.emit(
            "person.born",
            [cid, mother.pid] + ([father.pid] if father else []),
            {
                "name": child.name,
                "sex": sex,
                "household": child.household,
                "generation": child.generation,
                "lineage": lineage,
                "traits": traits,
            },
        )
        for kin in (mother, father):
            if kin and kin.alive:
                remember(kin, t, "birth", f"My {'daughter' if sex == 'female' else 'son'} {child.name} was born.", 8)
                bump(kin, cid, 400, 300, t)
                bump(child, kin.pid, 400, 300, t)
        if int(g.integers(0, 1000)) < self._maternal_risk(mother):
            self.kill(mother, "childbirth")
        else:
            self.refresh_person(mother)
        self.refresh_person(child)
        if child.household:
            s.households[child.household].dirty = True
            self.refresh_household(child.household)

    def _maternal_risk(self, mother: Person) -> int:
        r = self.params.demography.maternal_death_permille
        if mother.household and self._healer(self.state.households[mother.household].settlement):
            r = r * 600 // 1000
        return r

    # A timer event acts only if it is still the person's current timer: a death or a later pregnancy leaves
    # earlier entries in the heap, which a schedule rebuilt from a checkpoint would not contain.
    def _on_fecund(self, pid: str, payload: Any) -> None:
        p = self.state.persons[pid]
        if p.alive and p.infecund_until == self.state.t:
            self.refresh_person(p, reserve=False)

    def _on_nursing(self, pid: str, payload: Any) -> None:
        p = self.state.persons[pid]
        if p.alive and p.nursing_until == self.state.t:
            self.refresh_person(p)
            if p.household:
                self.refresh_household(p.household)

    # --- disease --------------------------------------------------------------------------------
    def _on_infect(self, pid: str, payload: Any) -> None:
        s = self.state
        p = s.persons[pid]
        if p.disease.get("s") != "S":
            return
        self.infect(p, "transmission")

    def infect(self, p: Person, source: str) -> None:
        s, t, dz = self.state, self.state.t, self.params.disease
        p.disease["n"] = int(p.disease.get("n", 0)) + 1
        g = self.g("disease", p.pid, p.disease["n"])
        years = self.age_days(p) // 360
        cfr = (
            dz.fatality_permille_child
            if years < 10
            else dz.fatality_permille_elder
            if years >= 60
            else dz.fatality_permille_adult
        )
        if reserve_band(self.params.nutrition, s.P.value(p.row, "reserve", t)) <= 1:
            cfr *= 2
        if p.household and self._healer(s.households[p.household].settlement):
            cfr = cfr * dz.medicine_fatality_permille // 1000
        fatal = int(g.integers(0, 1000)) < cfr
        p.disease = {"s": "I", "until": t + dz.infectious_days, "n": p.disease["n"], "fatal": fatal}
        s.P.set_value(p.row, "inf", t, 0)
        p.inf_E = exp_threshold(self.seed, "inf", p.pid, p.disease["n"])
        self.push(t + dz.infectious_days, cal.PHASE_DISCRETE, "recover", p.pid)
        self.emit(
            "infection",
            [p.pid],
            {"source": source, "settlement": s.households[p.household].settlement if p.household else None},
        )
        self._disease_changed(p.household)
        if p.household:
            s.households[p.household].dirty = True

    def _on_recover(self, pid: str, payload: Any) -> None:
        s, t = self.state, self.state.t
        p = s.persons[pid]
        if not p.alive or p.disease.get("s") != "I" or int(p.disease.get("until", -1)) != t:
            return
        if p.disease.get("fatal"):
            self.kill(p, "epidemic disease")
            return
        p.disease = {"s": "R", "until": t + self.params.disease.immunity_years * 360, "n": p.disease["n"]}
        self.emit("recovered", [pid], {})
        self._disease_changed(p.household)
        if p.household:
            s.households[p.household].dirty = True

    def _disease_changed(self, hid: str | None) -> None:
        s = self.state
        if not hid or hid not in s.households:
            return
        sid = s.households[hid].settlement
        for h in s.settlements[sid].households:
            for m in s.households[h].members:
                q = s.persons[m]
                if q.alive:
                    s.P.set_rate(q.row, "inf", s.t, self.infection_rate(q))
                    self._schedule_person(q)

    # ======================================================================== periodic processes
    def _on_week(self, key: str, payload: Any) -> None:
        s, t = self.state, self.state.t
        self.push(t + cal.DAYS_PER_WEEK, cal.PHASE_WEEK, "week", "~")
        for hid, hh in sorted(s.households.items()):
            if hh.dissolved_t is None and (hh.dirty or hh.plan_t < 0):
                self.replan(hid)
        for sid in sorted(s.settlements):
            self._share_and_exchange(sid)

    def _share_and_exchange(self, sid: str) -> None:
        s, t = self.state, self.state.t
        sett = s.settlements[sid]
        hids = [h for h in sett.households if s.households[h].dissolved_t is None]
        if len(hids) < 2:
            return
        pols = {h: household_policy(self, h) for h in hids}
        needy = []
        for h in hids:
            cons = max(1, s.households[h].consumption)
            days = self.store(h, "food") // cons
            if s.households[h].food_mode == "rationing" or days < 5:
                needy.append((days, h))
        needy.sort()
        for _, h in needy:
            cons = max(1, s.households[h].consumption)
            shortfall = 20 * cons - self.store(h, "food")
            if shortfall <= 0:
                continue
            members_h = s.households[h].members
            donors = []
            for d in hids:
                if d == h:
                    continue
                dcons = max(1, s.households[d].consumption)
                surplus = self.store(d, "food") - (pols[d]["food_reserve_days"] + 10) * dcons
                if surplus <= 0:
                    continue
                kin = max((kin_weight(s, a, b) for a in s.households[d].members for b in members_h), default=0)
                level = pols[d]["share_kin"] if kin >= 2 else pols[d]["share_neighbors"]
                if level <= 0:
                    continue
                aff = max(
                    (s.persons[a].rel.get(b, [0])[0] for a in s.households[d].members for b in members_h), default=0
                )
                donors.append((-kin, -aff, d, surplus * level // 10))
            donors.sort()
            for _, _, d, give in donors:
                amt = min(give, shortfall)
                if amt <= 0:
                    continue
                self.transfer(d, h, "food", amt, "gift" if not pols[d]["reciprocity"] else "loan")
                if pols[d]["reciprocity"]:
                    s.households[d].credit[h] = s.households[d].credit.get(h, 0) + amt
                shortfall -= amt
                if shortfall <= 0:
                    break
        # repayment of earlier loans by households now in surplus
        for d in hids:
            for h, owed in sorted(s.households[d].credit.items()):
                if owed <= 0 or h not in s.households or s.households[h].dissolved_t is not None:
                    continue
                hcons = max(1, s.households[h].consumption)
                spare = self.store(h, "food") - (pols.get(h, pols[d])["food_reserve_days"] + 15) * hcons
                if spare > 0 and pols.get(h, {"honesty": 5})["honesty"] >= 3:
                    amt = min(spare, owed)
                    self.transfer(h, d, "food", amt, "repayment")
                    s.households[d].credit[h] = owed - amt
            s.households[d].credit = {k: v for k, v in s.households[d].credit.items() if v > 0}
        # barter of surpluses for wants (base values), between households that trust each other
        offers = {h: surplus_and_wants(self, h, pols[h]) for h in hids}
        market = self._market(sid)
        for h in hids:
            sur_h, want_h = offers[h]
            for item_w, qty_w in sorted(want_h.items()):
                for d in hids:
                    if d == h:
                        continue
                    sur_d, want_d = offers[d]
                    if item_w not in sur_d:
                        continue
                    pay_item = next((i for i in sorted(sur_h) if i in want_d or market), None)
                    if pay_item is None or pay_item == item_w:
                        continue
                    tr = min(pols[h]["trust_default"], pols[d]["trust_default"])
                    if tr < 3 and not market:
                        continue
                    qty = min(qty_w, sur_d[item_w])
                    price = qty * BASE_VALUE[item_w] // BASE_VALUE[pay_item]
                    price = min(price, sur_h[pay_item])
                    qty = price * BASE_VALUE[pay_item] // BASE_VALUE[item_w]
                    if qty <= 0 or price <= 0:
                        continue
                    self.transfer(d, h, item_w, qty, "exchange")
                    self.transfer(h, d, pay_item, price, "exchange")
                    sur_d[item_w] -= qty
                    sur_h[pay_item] -= price
                    self.emit(
                        "exchange",
                        [h, d],
                        {
                            "got": {item_w: qty},
                            "paid": {pay_item: price},
                            "venue": market or "barter",
                            "settlement": sid,
                        },
                    )
                    for a in s.households[h].members:
                        for b in s.households[d].members:
                            bump(s.persons[a], b, 20, 15, t)
                            bump(s.persons[b], a, 20, 15, t)
                    break

    def _market(self, sid: str) -> str | None:
        for inst in sorted(self.state.institutions.values(), key=lambda i: i.iid):
            if (
                inst.dissolved_t is None
                and inst.scope_settlement == sid
                and "market" in inst.rules.get("provisions", [])
            ):
                return inst.iid
        return None

    def transfer(self, src: str, dst: str, item: str, amount: int, kind: str) -> None:
        s, t = self.state, self.state.t
        amount = min(amount, self.store(src, item))
        if amount <= 0:
            return
        s.H.add(s.households[src].row, item, t, -amount)
        s.H.add(s.households[dst].row, item, t, amount)
        if kind not in ("gift", "loan", "repayment", "exchange"):
            self.emit("transfer", [src, dst], {"item": item, "amount": amount, "kind": kind})
        for a in s.households[src].members:
            for b in s.households[dst].members:
                if kind == "gift":
                    bump(s.persons[b], a, 60, 40, t)
                    bump(s.persons[a], b, 20, 0, t)
        for h in (src, dst):
            s.households[h].dirty = True
            self.refresh_household(h)
            rec = self.interval.setdefault(h, {})
            key = f"{kind}{'>' if h == src else '<'}{dst if h == src else src}:{item}"
            rec[key] = rec.get(key, 0) + amount

    # --- month ----------------------------------------------------------------------------------
    def _on_month(self, key: str, payload: Any) -> None:
        s, t = self.state, self.state.t
        self.push(t + cal.DAYS_PER_MONTH, cal.PHASE_MONTH, "month", "~")
        self._monthly_interval_events()
        self._regrowth()
        self._spoilage_and_wear()
        self._structures_decay()
        from ethosutra.v3 import society  # noqa: PLC0415

        self._biology_month()
        self._skills_month()
        society.unions_month(self)
        society.households_month(self)
        society.transmission_month(self)
        society.exploration_month(self)
        society.institutions_month(self)
        society.conflict_month(self)
        society.migration_month(self)
        society.trade_month(self)
        for _hid, hh in sorted(s.households.items()):
            if hh.dissolved_t is None:
                hh.dirty = True
        if self.on_frame:
            self.on_frame(self)

    def _monthly_interval_events(self) -> None:
        """Compact interval records: what each household produced and drew during the past month."""
        s, t = self.state, self.state.t
        if t == 0:
            return
        for hid, hh in sorted(s.households.items()):
            if hh.dissolved_t is not None:
                continue
            stores = {i: self.store(hid, i) for i in ITEMS if self.store(hid, i)}
            rates = {i: s.H.get_rate(hh.row, i) for i in ITEMS if s.H.get_rate(hh.row, i)}
            self.emit(
                "interval.month",
                [hid],
                {
                    "stores": stores,
                    "rates_per_day": rates,
                    "plan": [{"pid": a["pid"], "act": a["act"]} for a in hh.plan],
                    "transfers": self.interval.get(hid, {}),
                    "food_mode": hh.food_mode,
                },
            )
        self.state.stats["interval"] = {}

    def _regrowth(self) -> None:
        """Monthly regrowth of wild stocks towards their capacity (a share of the gap), vectorised."""
        s, t, rc = self.state, self.state.t, self.params.resources
        mult = rc.season_regen_permille[cal.season_index(t)]
        T, n = s.T, s.T.n
        for res, rate in (
            ("forage", rc.forage_regen_permille),
            ("game", rc.game_regen_permille),
            ("fish", rc.fish_regen_permille),
            ("wood", rc.wood_regen_permille),
        ):
            j = T.col[res]
            vals = T.v0[:n, j] + T.rate[:n, j] * (t - T.t0[:n, j])
            grow = np.maximum(0, s.caps[res] - vals) * rate // 1000 * mult // 1000
            T.v0[:n, j] = vals + grow
            T.t0[:n, j] = t
            rows = np.flatnonzero(grow > 0)
            if rows.size:  # fresh versions from the table clock (resume rule c), in row order
                T.version[rows, j] = T.clock + 1 + np.arange(rows.size, dtype=np.int64)
                T.clock += int(rows.size)
            s.flow(f"tile:{res}", "in", int(grow.sum()))
        for tile, res in sorted(self.extraction):
            self._schedule_tile(tile, res)

    def _spoilage_and_wear(self) -> None:
        s, t, ec = self.state, self.state.t, self.params.economy
        winter = cal.season_index(t) == 3
        for hid, hh in sorted(s.households.items()):
            if hh.dissolved_t is not None:
                continue
            food = self.store(hid, "food")
            if food > 0:
                rate = ec.spoilage_month_permille
                if has_structure(self, hid, "granary"):
                    rate = ec.spoilage_granary_permille
                elif self.store(hid, "pottery") >= 1000:
                    rate = ec.spoilage_pottery_permille
                if winter:
                    rate = rate * ec.spoilage_cold_permille // 1000
                lost = food * rate // 1000
                if lost:
                    s.H.add(hh.row, "food", t, -lost)
                    s.flow("food", "out", lost)
            tools = self.store(hid, "tools")
            if tools > 0:
                worn = tools * cal.DAYS_PER_MONTH // ec.tool_lifetime_days
                s.H.add(hh.row, "tools", t, -worn)
                s.flow("tools", "out", worn)
            heads = self.store(hid, "livestock")
            if heads >= 2000:
                # herds grow only up to what the household's workers can tend
                hands = sum(1 for m in hh.members if s.persons[m].alive and self.labor(s.persons[m]) >= 500)
                room = max(0, self.params.production.herd_heads_per_worker * 1000 * hands - heads)
                born = min(room, heads * ec.livestock_growth_month_permille // 1000)
                if born:
                    s.H.add(hh.row, "livestock", t, born)
                    s.flow("livestock", "in", born)
            self._schedule_household(hid)

    def _structures_decay(self) -> None:
        s, t = self.state, self.state.t
        for stid, st in sorted(s.structures.items()):
            if st.destroyed_t is None and t >= st.decays_t:
                st.destroyed_t = t
                self.emit(
                    "structure.decayed", [st.owner], {"structure": stid, "kind": st.kind}, region=_region_of(stid)
                )

    def _biology_month(self) -> None:
        s, t = self.state, self.state.t
        for p in s.alive():
            if p.disease.get("s") == "R" and t >= int(p.disease.get("until", 0)):
                p.disease = {"s": "S", "until": 0, "n": p.disease.get("n", 0)}
            self.refresh_person(p, reserve=False)
            if (
                self.age_days(p) // 360 == self.params.demography.adult_age
                and (self.age_days(p) % 360) < cal.DAYS_PER_MONTH
            ):
                self._came_of_age(p)
        for hid, hh in sorted(s.households.items()):
            if hh.dissolved_t is None:
                self.refresh_household(hid)

    def _came_of_age(self, p: Person) -> None:
        t = self.state.t
        model = self._role_model(p)
        if model is not None and model.policy:
            p.policy = imitate(model.policy, self.seed, p.pid, t)
            p.policy_src = f"imitation:{model.pid}"
        else:
            p.policy = trait_default_policy(p.traits, self.seed, p.pid)
            p.policy_src = "default"
        p.policy_t = t
        self.emit("person.came_of_age", [p.pid], {"policy_src": p.policy_src, "beliefs": len(p.beliefs)})
        self.emit("policy.adopted", [p.pid], {"source": p.policy_src, "policy": p.policy})
        self.raise_situation(
            p, "coming_of_age", {"stakes": 45, "novelty": 40}, {"role_model": model.pid if model else None}
        )

    def _role_model(self, p: Person) -> Person | None:
        s = self.state
        cands = []
        for q in s.alive():
            if q.pid == p.pid or not q.policy or self.age_days(q) < 20 * 360 or q.region != p.region:
                continue
            kin = kin_weight(s, p.pid, q.pid)
            aff = p.rel.get(q.pid, [0])[0]
            score = kin * 300 + aff + min(300, q.reputation)
            if kin == 0 and aff <= 0 and q.reputation < 50:
                continue
            cands.append((score, q.pid))
        if not cands:
            return None
        g = self.g("role-model", p.pid)
        cands.sort(reverse=True)
        top = cands[:3]
        weights = [max(1, c[0]) for c in top]
        x = int(g.integers(0, sum(weights)))
        for wgt, (_, qid) in zip(weights, top, strict=True):
            if x < wgt:
                return s.persons[qid]
            x -= wgt
        return s.persons[top[0][1]]

    def _skills_month(self) -> None:
        s, kc = self.state, self.params.knowledge
        for p in s.alive():
            for sk, days in sorted(p.practice.items()):
                gain = days * kc.skill_gain_per_100_practice_days // 100
                if gain:
                    p.skills[sk] = min(100, p.skills.get(sk, 0) + gain)
            p.practice = {}

    # --- season ---------------------------------------------------------------------------------
    def _on_season(self, key: str, payload: Any) -> None:
        s, t = self.state, self.state.t
        self.push(t + cal.DAYS_PER_SEASON, cal.PHASE_SEASON, "season", "~")
        season = cal.season_index(t)
        ended = [sh for sh in s.shocks if sh["until"] <= t]
        for sh in ended:
            self.emit("shock.ended", [], {"kind": sh["kind"]}, region=-1)
        s.shocks = [sh for sh in s.shocks if sh["until"] > t]
        g = self.g("shock", cal.year_of(t), season)  # external stream: identical in every region
        if season in (0, 1, 2) and int(g.integers(0, 1000)) < 120:
            s.shocks.append({"kind": "drought", "region": None, "until": t + cal.DAYS_PER_SEASON})
            self.emit("shock.started", [], {"kind": "drought", "until": t + cal.DAYS_PER_SEASON}, region=-1)
        if season == 3 and int(g.integers(0, 1000)) < 200:
            s.shocks.append({"kind": "harsh_winter", "region": None, "until": t + cal.DAYS_PER_SEASON})
            self.emit("shock.started", [], {"kind": "harsh_winter", "until": t + cal.DAYS_PER_SEASON}, region=-1)
        if season == 3:
            self._end_of_harvest()
        self.emit("season.started", [], {"season": cal.SEASONS[season], "year": cal.year_of(t)}, region=-1)
        for _hid, hh in sorted(s.households.items()):
            if hh.dissolved_t is None:
                hh.dirty = True
        for p in s.alive():
            self.refresh_person(p, reserve=False)

    def _end_of_harvest(self) -> None:
        s, t, fc = self.state, self.state.t, self.params.farming
        cropped: set[int] = set()
        for hid, hh in sorted(s.households.items()):
            if hh.dissolved_t is not None:
                continue
            for tile, f in sorted(hh.fields.items()):
                sown = s.J.value(f["row_sown"], 0, t) if f.get("row_sown", -1) >= 0 else 0
                harv = s.J.value(f["row_harv"], 0, t) if f.get("row_harv", -1) >= 0 else 0
                if sown > 0:
                    lost = max(0, sown - harv)
                    ti = int(tile)
                    cropped.add(ti)
                    self.emit(
                        "field.harvested",
                        [hid],
                        {"tile": ti, "sown_mha": sown, "harvested_mha": min(sown, harv), "lost_mha": lost},
                    )
                for rk in ("row_sown", "row_harv"):
                    if f.get(rk, -1) >= 0:
                        s.J.set_rate(f[rk], "progress", t, 0)
                        f[rk] = -1
            hh.plan = [a for a in hh.plan if a.get("act") != "farm"]
            self._register_plan(hid, hh.plan)
        base = base_fertility(self.atlas)
        mask = np.zeros(self.atlas.n_tiles, dtype=bool)
        for ti in sorted(cropped):
            mask[ti] = True
        lowered = np.maximum(np.minimum(base, fc.fertility_floor), s.fertility - fc.fertility_loss_per_crop_permille)
        recovered = np.minimum(base, s.fertility + fc.fertility_recovery_per_fallow_year_permille)
        s.fertility = np.where(mask, lowered, recovered).astype(np.int64)

    # --- year -----------------------------------------------------------------------------------
    def _on_year(self, key: str, payload: Any) -> None:
        s, t = self.state, self.state.t
        self.push(t + cal.DAYS_PER_YEAR, cal.PHASE_YEAR, "year", "~")
        year = cal.year_of(t)
        if year == self.params.atlas.contact_year and not s.links_open:
            s.links_open = True
            self.atlas._dist_cache.clear()
            self.emit(
                "contact.opening", [], {"year": year, "note": "the passes and the sea become passable"}, region=-1
            )
            for p in s.alive():
                remember(p, t, "world", "The snows have left the high passes; the sea has calmed.", 7)
            from ethosutra.v3 import society  # noqa: PLC0415

            society.contact_opening(self)
        g = self.g("epidemic", year)  # external: the same years in every region
        if int(g.integers(0, 1000)) < self.params.disease.epidemic_year_permille and t > 0:
            self.emit("epidemic.started", [], {"year": year}, region=-1)
            for r in range(self.n_regions):
                self._seed_epidemic(r)
        if t > 0:
            self._year_summary(year - 1)
        if year > 1 and (year - 1) % 10 == 0:
            for p in s.alive():
                if p.policy and "decade" in p.policy.get("reconsider_when", []) and self.age_days(p) >= 16 * 360:
                    self.raise_situation(p, "decade", {"stakes": 50, "novelty": 40})
        if self.on_year:
            self.on_year(self)

    def _seed_epidemic(self, region: int) -> None:
        s = self.state
        tag = region_tag(region) + "-"
        cands = [p for p in s.alive() if p.pid.startswith(tag) and p.disease.get("s") == "S"]
        if not cands:
            return
        g = self.g("epidemic-seed", region, s.t)
        idx = g.choice(len(cands), size=min(len(cands), self.params.disease.epidemic_seed_cases), replace=False)
        for i in sorted(int(x) for x in idx):
            self.infect(cands[i], "outside")

    def _year_summary(self, year: int) -> None:
        s = self.state
        for r in range(self.n_regions):
            tag = region_tag(r) + "-"
            alive = [p for p in s.alive() if p.pid.startswith(tag)]
            hhs = [h for h in s.households.values() if h.dissolved_t is None and h.region == r]
            setts = [x for x in s.settlements.values() if x.region == r and x.abandoned_t is None and x.households]
            self.emit(
                "year.summary",
                [],
                {
                    "year": year,
                    "population": len(alive),
                    "households": len(hhs),
                    "settlements": len(setts),
                    "max_generation": max((p.generation for p in alive), default=0),
                    "techs": sorted({x for p in alive for x in p.techs if not TECHS[x].basic}),
                    "institutions": sum(1 for i in s.institutions.values() if i.dissolved_t is None and i.region == r),
                    "food": sum(self.store(h.hid, "food") for h in hhs),
                },
                region=r,
            )

    # ===================================================================================== cognition
    def raise_situation(
        self,
        p: Person,
        category: str,
        features: dict[str, int],
        context: dict[str, Any] | None = None,
        candidates: list[dict[str, Any]] | None = None,
    ) -> None:
        s = self.state
        if not p.alive:
            return
        if self._sid_day != s.t:
            self._sid_day, self._sid_used = s.t, set()
        sid = f"{p.pid}:{category}:{s.t}"
        k = 2
        while sid in self._sid_used:
            sid, k = f"{p.pid}:{category}:{s.t}:{k}", k + 1
        self._sid_used.add(sid)
        sit = Situation(
            sid,
            s.t,
            p.region,
            p.pid,
            category,
            dict(features),
            list(candidates or []),
            dict(context or {}),
        )
        self.situations.append(sit)
        if not self._cog_pending:
            self._cog_pending = True
            self.push(s.t, cal.PHASE_COGNITION, "cognition", "~")

    def _on_cognition(self, key: str, payload: Any) -> None:
        self._cog_pending = False
        sits = sorted(self.situations, key=lambda x: x.sid)
        self.situations = []
        if not sits:
            return
        if self.cognition is not None:
            self.cognition.resolve(self, sits)
            return
        from ethosutra.v3.manas import local_resolve  # noqa: PLC0415

        for sit in sits:
            p = self.state.persons[sit.person]
            if p.alive:
                local_resolve(self, p, sit, {})

    # ===================================================================================== checks
    def resource_totals(self) -> dict[str, int]:
        s = self.state
        out = {item: 0 for item in ITEMS}
        for hid, _hh in s.households.items():
            for item in ITEMS:
                out[item] += self.store(hid, item)
        return out


P_ZERO = ("mort", "conc", "inf", "reserve")


def _skill(act: str) -> str:
    from ethosutra.v3.economy import ACTIVITY_SKILL  # noqa: PLC0415

    return ACTIVITY_SKILL.get(act, "foraging")


def _region_of(eid: str) -> int:
    try:
        return int(eid[1 : eid.index("-")]) - 1 if eid.startswith("r") else -1
    except ValueError:
        return -1


def _tile_region(w: World, tile: int) -> int | None:
    r = int(w.atlas.region[tile])
    return r if r >= 0 else None


def generate_founders(seed: int, count: int) -> list[dict[str, Any]]:
    """The matched founding roster, cloned into every region (depends only on seed and size)."""
    g = stream(seed, "founders", count)
    sexes = ["female" if i % 2 == 0 else "male" for i in range(count)]
    perm = g.permutation(count)
    sexes = [sexes[int(i)] for i in perm]
    out = []
    taken: set[str] = set()
    for i in range(count):
        age = int(g.integers(16, 36))
        birth_t = -(age * cal.DAYS_PER_YEAR + int(g.integers(0, cal.DAYS_PER_YEAR)))
        traits = {k: int(sum(int(g.integers(0, 26)) for _ in range(4))) for k in TRAITS}
        skills = {k: int(g.integers(15, 56)) for k in SKILLS}
        name = make_name(seed, "founder", i)
        while name in taken:
            name = make_name(seed, "founder", i, len(taken))
        taken.add(name)
        out.append({"name": name, "sex": sexes[i], "birth_t": birth_t, "traits": traits, "skills": skills})
    return out
