"""Evaluation of a V3 run: technical integrity gates, kept apart from descriptive outcome measures.

Gates say whether the run is a valid record (hash chain, reproducible checkpoints, conservation, no
impossible state, isolation before contact, equal cognitive envelopes, Laya confined to validated
categories). Outcome measures describe what the societies did; they are reported per region with the
treatment label attached only here, for the researcher. Nothing in this module feeds back into a run.
"""

from __future__ import annotations

import json
import shutil
import sqlite3
import tempfile
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

from ethosutra.core.canonical import loose_dumps
from ethosutra.v3 import calendar as cal
from ethosutra.v3.archive import Archive
from ethosutra.v3.config import ITEMS, ExperimentV3Config
from ethosutra.v3.knowledge import TECHS
from ethosutra.v3.state import load_world_state

TILE_RESOURCES = ("forage", "game", "fish", "wood", "stone", "clay", "ore")
EXTRACTION_PAIRS = {
    "forage": "food+forage",
    "game": "food+hunt",
    "fish": "food+fish",
    "wood": "wood+woodcut",
    "stone": "stone+quarry",
    "clay": "clay+dig_clay",
    "ore": "ore+mine",
}


def _world_at(cfg: ExperimentV3Config, state: dict[str, Any]) -> Any:
    from ethosutra.v3.engine import World  # noqa: PLC0415

    w = World(cfg)
    w.state = load_world_state(state)
    return w


def region_of_pid(pid: str) -> int:
    return int(pid[1 : pid.index("-")]) - 1


# ============================================================================================ gates
def state_checks(w: Any, contact_year: int) -> dict[str, list[str]]:
    """Violations found in one world state (empty lists when it is sound)."""
    s, t = w.state, w.state.t
    out: dict[str, list[str]] = {
        "conservation": [],
        "negative_state": [],
        "isolation": [],
        "lineage": [],
        "technology": [],
    }
    for item in ITEMS:
        stores = sum(w.store(h, item) for h in s.households) + (
            sum(i.treasury_food for i in s.institutions.values()) if item == "food" else 0
        )
        led = s.ledger.get(item, {"in": 0, "out": 0})
        fin = sum(w.g_value(k) for k in s.g_rows if k.startswith(f"{item}+"))
        fout = sum(w.g_value(k) for k in s.g_rows if k.startswith(f"{item}-"))
        if stores != led["in"] - led["out"] + fin - fout:
            out["conservation"].append(f"{item}: stores {stores} != accounted {led['in'] - led['out'] + fin - fout}")
    for res in TILE_RESOURCES:
        stock = int(s.T.values(res, t).sum())
        led = s.ledger.get(f"tile:{res}", {"in": 0, "out": 0})
        expect = s.stats["tile_initial"][res] + led["in"] - led["out"] - w.g_value(f"tile:{res}-extract")
        if stock != expect:
            out["conservation"].append(f"tile {res}: {stock} != {expect}")
        if w.g_value(f"tile:{res}-extract") != w.g_value(EXTRACTION_PAIRS[res]):
            out["conservation"].append(f"extraction of {res} != production")
        if int(s.T.values(res, t).min()) < 0:
            out["negative_state"].append(f"tile {res} below zero")
    # A checkpoint is taken at the start of day t, before that day's events. A cell that leaves its bounds on
    # this very day (it was inside them on day t-1) is settled by its own scheduled event on day t (a store is
    # settled, a reserve clamped), so it is not a violation. The value on day t-1 is exact even though a
    # loaded checkpoint re-bases every cell to t: no rate can change between t-1 and the checkpoint.
    for h, hh in s.households.items():
        for item in ITEMS:
            if w.store(h, item) < 0 and s.H.value(hh.row, item, t - 1) < 0:
                out["negative_state"].append(f"{h} {item} {w.store(h, item)}")
    mx = w.params.nutrition.reserve_max
    for p in s.alive():
        r = s.P.value(p.row, "reserve", t)
        if not 0 <= r <= mx and not 0 <= s.P.value(p.row, "reserve", t - 1) <= mx:
            out["negative_state"].append(f"{p.pid} reserve {r}")
    if cal.year_of(t) < contact_year and not s.links_open:
        for p in s.alive():
            home = s.households[p.household].region if p.household else region_of_pid(p.pid)
            if home != region_of_pid(p.pid):
                out["isolation"].append(f"{p.pid} lives in region {home}")
            for b in p.beliefs:
                if s.beliefs[b].region0 != region_of_pid(p.pid):
                    out["isolation"].append(f"{p.pid} holds foreign belief {b}")
        for sid, st in s.settlements.items():
            for x in st.knows:
                if s.settlements[x].region != st.region:
                    out["isolation"].append(f"{sid} knows {x}")
    for p in s.persons.values():
        if p.generation > 0:
            m, f = s.persons.get(p.mother or ""), s.persons.get(p.father or "")
            if m is None or f is None or m.birth_t >= p.birth_t or f.birth_t >= p.birth_t or m.sex != "female":
                out["lineage"].append(p.pid)
        for x in p.techs:
            if any(q not in p.techs for q in TECHS[x].prereqs):
                out["technology"].append(f"{p.pid} knows {x} without its prerequisites")
    return {k: v[:20] for k, v in out.items()}


def budget_checks(cfg: ExperimentV3Config, decisions: list[dict[str, Any]]) -> dict[str, Any]:
    c = cfg.cognition
    n = len(cfg.treatments)
    ext = [d for d in decisions if d.get("kind") == "situation" and d.get("layer") in ("external", "mock")]
    by: dict[str, Counter[str]] = defaultdict(Counter)
    tiers: dict[str, Counter[str]] = defaultdict(Counter)
    for d in ext:
        by[str(d["region"])][str(d.get("pool"))] += 1
        tiers[str(d["region"])][str(d.get("tier"))] += 1
    life_cap = c.external_budget // n - cfg.founders_per_society - c.contact_reserve_per_society
    from ethosutra.v3.manas import DEFAULT_TIER_CAPS  # noqa: PLC0415

    problems = []
    if len(ext) > c.external_budget:
        problems.append(f"{len(ext)} external decisions > budget {c.external_budget}")
    for r, cnt in sorted(by.items()):
        if cnt["education"] > cfg.founders_per_society:
            problems.append(f"region {r}: education {cnt['education']}")
        if cnt["contact"] > c.contact_reserve_per_society:
            problems.append(f"region {r}: contact {cnt['contact']}")
        if cnt["life"] > life_cap:
            problems.append(f"region {r}: life {cnt['life']} > {life_cap}")
        for tier, k in tiers[r].items():
            cap = DEFAULT_TIER_CAPS.get(tier, 0) // n
            if tier != "luna" and k > cap:
                problems.append(f"region {r}: {k} {tier} > {cap}")
    return {
        "ok": not problems,
        "problems": problems,
        "external_total": len(ext),
        "by_region_pool": {r: dict(v) for r, v in sorted(by.items())},
        "by_region_tier": {r: dict(v) for r, v in sorted(tiers.items())},
        "errors": sum(1 for d in ext if d.get("error")),
        "invalid": sum(1 for d in ext if d.get("validation_error")),
    }


def laya_checks(manifest: dict[str, Any], decisions: list[dict[str, Any]]) -> dict[str, Any]:
    laya = [d for d in decisions if d.get("kind") == "laya"]
    allowed = set((manifest.get("laya") or {}).get("act_categories") or [])
    info = manifest.get("laya") or {}
    caps = {True: int(info.get("per_region_month") or 0), False: int(info.get("shadow_per_region_month") or 1)}
    per: Counter[tuple[int, int, bool]] = Counter(
        (int(d["region"]), int(d["t"]) // cal.DAYS_PER_MONTH, bool(d.get("acting"))) for d in laya
    )
    bad = [d["id"] for d in laya if d.get("acting") and d.get("category") not in allowed]
    over = [k for k, v in per.items() if v > caps[k[2]]]
    by_cat: dict[str, Counter[str]] = defaultdict(Counter)
    for d in laya:
        c = by_cat[str(d.get("category"))]
        c["n"] += 1
        c["abstained"] += int(bool(d.get("abstained")))
        c["acting"] += int(bool(d.get("acting")))
        if d.get("local_choice") is not None and not d.get("abstained"):
            c["compared"] += 1
            c["agree_with_local"] += int(d.get("choice") == d.get("local_choice"))
    return {
        "ok": not bad and not over,
        "acting_outside_validated": bad[:20],
        "months_over_cap": len(over),
        "by_category": {k: dict(v) for k, v in sorted(by_cat.items())},
    }


# ========================================================================================= outcomes
def outcomes(db: sqlite3.Connection, treatments: dict[str, str], horizon_t: int) -> dict[str, Any]:
    def q(sql: str, *args: Any) -> list[Any]:
        return db.execute(sql, args).fetchall()

    regions: dict[str, dict[str, Any]] = {f"r{i + 1}": {"treatment": t} for i, t in enumerate(treatments.values())}
    for r, _y, payload in q("SELECT region, t / 360, payload FROM events WHERE type='year.summary' ORDER BY t"):
        d = regions[f"r{r + 1}"]
        p = json.loads(payload)
        d.setdefault("population_by_year", []).append(p.get("population"))
        d.setdefault("households_by_year", []).append(p.get("households"))
        d.setdefault("settlements_by_year", []).append(p.get("settlements"))
        d["max_generation"] = p.get("max_generation")
    for r, n in q("SELECT region, COUNT(*) FROM events WHERE type='person.born' GROUP BY 1"):
        regions[f"r{r + 1}"]["births"] = n
    for r, cause, n in q(
        "SELECT region, json_extract(payload,'$.cause'), COUNT(*) FROM events WHERE type='person.died' GROUP BY 1, 2"
    ):
        regions[f"r{r + 1}"].setdefault("deaths_by_cause", {})[cause] = n
    for r, ages, _n in q(
        "SELECT region, AVG(json_extract(payload,'$.age_years')), COUNT(*) FROM events "
        "WHERE type='person.died' AND json_extract(payload,'$.age_years') >= 15 GROUP BY 1"
    ):
        regions[f"r{r + 1}"]["mean_adult_age_at_death"] = round(ages, 1) if ages is not None else None
    for r, tech, t in q(
        "SELECT region, json_extract(payload,'$.tech'), MIN(t) FROM events WHERE type='discovery' "
        "GROUP BY 1, 2 ORDER BY 3"
    ):
        regions[f"r{r + 1}"].setdefault("discoveries", []).append([tech, cal.year_of(t)])
    for r, payload in q("SELECT region, payload FROM events WHERE type='institution.founded'"):
        p = json.loads(payload)
        rules = p.get("rules") or {}
        regions[f"r{r + 1}"].setdefault("institutions", []).append(
            {
                "purpose": p.get("purpose"),
                "provisions": rules.get("provisions"),
                "leadership": rules.get("leadership"),
                "sanction": rules.get("sanction"),
                "inheritance": rules.get("inheritance"),
            }
        )
    for r, n in q("SELECT region, COUNT(*) FROM events WHERE type='institution.rejected' GROUP BY 1"):
        regions[f"r{r + 1}"]["institutions_rejected"] = n
    for r, typ, n in q("SELECT region, type, COUNT(*) FROM events WHERE type LIKE 'conflict.%' GROUP BY 1, 2"):
        regions[f"r{r + 1}"].setdefault("conflict", {})[typ.split(".", 1)[1]] = n
    for r, origin, n in q(
        "SELECT region, json_extract(payload,'$.source'), COUNT(*) FROM events WHERE type='belief.formed' GROUP BY 1, 2"
    ):
        regions[f"r{r + 1}"].setdefault("beliefs_formed_by_source", {})[str(origin)] = n
    for r, via, n in q(
        "SELECT region, json_extract(payload,'$.via'), COUNT(*) FROM events WHERE type='belief.adopted' GROUP BY 1, 2"
    ):
        regions[f"r{r + 1}"].setdefault("beliefs_adopted_via", {})[str(via)] = n
    # sharing: routine transfers are aggregated monthly per household (interval.month); food only, milli-units
    share: dict[str, Counter[str]] = defaultdict(Counter)
    for r, payload in q("SELECT region, payload FROM events WHERE type='interval.month'"):
        for k, v in (json.loads(payload).get("transfers") or {}).items():
            kind, rest = k.split(">", 1) if ">" in k else (k, "")
            if rest.endswith(":food"):
                share[f"r{r + 1}"][kind] += int(v)
    for r, kind, amt in q(
        "SELECT region, json_extract(payload,'$.kind'), SUM(json_extract(payload,'$.amount')) FROM events "
        "WHERE type='transfer' AND json_extract(payload,'$.item')='food' GROUP BY 1, 2"
    ):
        share[f"r{r + 1}"][str(kind)] += int(amt or 0)
    for r, c in share.items():
        regions[r]["food_transfers_rations"] = {k: v // 1000 for k, v in sorted(c.items())}
    for r, venue, between, n in q(
        "SELECT region, json_extract(payload,'$.venue'), json_extract(payload,'$.between_peoples'), "
        "COUNT(*) FROM events WHERE type='exchange' GROUP BY 1, 2, 3"
    ):
        key = f"{venue}{'/between_peoples' if between else ''}"
        regions[f"r{r + 1}"].setdefault("exchanges", {})[key] = n
    for r, n in q("SELECT region, COUNT(*) FROM events WHERE type='contact.first' GROUP BY 1"):
        regions[f"r{r + 1}"]["first_contacts"] = n
    for r, layer, tier, n in q(
        "SELECT region, json_extract(payload,'$.layer'), json_extract(payload,'$.tier'), COUNT(*) "
        "FROM events WHERE type='decision' GROUP BY 1, 2, 3"
    ):
        regions[f"r{r + 1}"].setdefault("decisions", {})[f"{layer}/{tier}"] = n
    for r, cat, n in q(
        "SELECT region, json_extract(payload,'$.category'), COUNT(*) FROM events WHERE type='decision' GROUP BY 1, 2"
    ):
        regions[f"r{r + 1}"].setdefault("situations_by_category", {})[str(cat)] = n
    return {"horizon_years": horizon_t // cal.DAYS_PER_YEAR, "regions": regions}


def end_state(w: Any) -> dict[str, Any]:
    s = w.state
    out: dict[str, Any] = {}
    for r in range(w.n_regions):
        alive = [p for p in s.alive() if p.household and s.households[p.household].region == r]
        foreign = [p for p in alive if region_of_pid(p.pid) != r]
        mixed = [p for p in alive if len(p.lineage) > 1]
        held = Counter(b for p in alive for b in p.beliefs)
        depth = []
        for b in held:
            d, cur = 0, s.beliefs[b]
            while cur.parent and cur.parent in s.beliefs and d < 50:
                d += 1
                cur = s.beliefs[cur.parent]
            depth.append(d)
        origins = Counter(s.beliefs[b].origin for b in held)
        insts = [i for i in s.institutions.values() if i.region == r and i.dissolved_t is None]
        out[f"r{r + 1}"] = {
            "population": len(alive),
            "born_elsewhere": len(foreign),
            "mixed_lineage": len(mixed),
            "generations": sorted(Counter(p.generation for p in alive).items()),
            "techs": sorted({x for p in alive for x in p.techs if not TECHS[x].basic}),
            "literate": sum(1 for p in alive if p.literate),
            "distinct_beliefs_held": len(held),
            "belief_origins_held": dict(origins),
            "mean_belief_lineage_depth": round(sum(depth) / len(depth), 2) if depth else 0,
            "foreign_beliefs_held": sum(1 for b in held if s.beliefs[b].region0 != r),
            "institutions_active": len(insts),
            "settlements": sum(
                1 for x in s.settlements.values() if x.region == r and x.abandoned_t is None and x.households
            ),
            "structures": dict(
                Counter(
                    st.kind
                    for st in s.structures.values()
                    if st.destroyed_t is None and s.settlements[st.settlement].region == r
                )
            ),
        }
    return out


# ======================================================================================== evaluate
def evaluate_run(run_dir: Path, out_dir: Path) -> dict[str, Any]:
    a = Archive(run_dir / "archive.sqlite", readonly=True)
    manifest: dict[str, Any] = a.get_meta("manifest") or {}
    cfg = ExperimentV3Config.model_validate(manifest["config"])
    contact_year = cfg.world.atlas.contact_year
    chain_ok, n_events = a.verify_chain()
    ck_rows = a.db.execute("SELECT t, state_hash FROM checkpoints ORDER BY t").fetchall()
    ck_results: list[dict[str, Any]] = []
    last_w = None
    for t, h in ck_rows:
        ck = a.checkpoint(int(t))
        assert ck is not None
        w = _world_at(cfg, ck[1])
        ck_results.append(
            {
                "t": int(t),
                "year": cal.year_of(int(t)),
                "hash_ok": w.state.state_hash() == h,
                "violations": state_checks(w, contact_year),
            }
        )
        last_w = w
    decisions = list(a.decisions().values())
    budget = budget_checks(cfg, decisions)
    laya = laya_checks(manifest, decisions)
    hashes = a.hashes()
    contact_t = (contact_year - 1) * cal.DAYS_PER_YEAR
    gates = {
        "event_chain": {"ok": chain_ok, "events": n_events},
        "checkpoints_reproduce_hash": {"ok": all(c["hash_ok"] for c in ck_results), "n": len(ck_results)},
        "conservation": {"ok": all(not c["violations"]["conservation"] for c in ck_results)},
        "no_impossible_state": {"ok": all(not c["violations"]["negative_state"] for c in ck_results)},
        "isolation_before_contact": {
            "ok": all(not c["violations"]["isolation"] for c in ck_results),
            "checked_checkpoints": sum(1 for c in ck_results if c["t"] < contact_t),
        },
        "lineage_and_technology": {
            "ok": all(not c["violations"]["lineage"] and not c["violations"]["technology"] for c in ck_results)
        },
        "cognitive_envelopes": budget,
        "laya_confined": laya,
        "yearly_hashes": {"n": len(hashes)},
    }
    gates["all_ok"] = all(v.get("ok", True) for v in gates.values() if isinstance(v, dict))
    status = (
        json.loads((run_dir / "status.json").read_text(encoding="utf-8")) if (run_dir / "status.json").exists() else {}
    )
    res = {
        "run_id": manifest.get("run_id"),
        "profile": manifest.get("profile"),
        "engineering_test_data": manifest.get("engineering_test_data"),
        "status": status,
        "gates": gates,
        "checkpoints": ck_results,
        "outcomes": outcomes(a.db, manifest.get("treatments_by_region") or {}, status.get("t", 0)),
        "end_state": end_state(last_w) if last_w is not None else {},
    }
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "gates.json").write_text(loose_dumps({"gates": gates, "checkpoints": ck_results}), encoding="utf-8")
    (out_dir / "outcomes.json").write_text(
        loose_dumps({"outcomes": res["outcomes"], "end_state": res["end_state"]}), encoding="utf-8"
    )
    (out_dir / "summary.md").write_text(_summary_md(res), encoding="utf-8")
    res["written"] = [str(out_dir / x) for x in ("gates.json", "outcomes.json", "summary.md")]
    return res


def _laya_line(category: str, v: dict[str, Any]) -> str:
    n, acting, abstained = int(v.get("n", 0)), int(v.get("acting", 0)), int(v.get("abstained", 0))
    applied = max(0, acting - abstained) if acting else 0
    return f"{category} {applied} authoritative, {acting - applied} abstained, {n - acting} shadow"


def _summary_md(res: dict[str, Any]) -> str:
    g = res["gates"]
    lines = [
        f"# V3 run {res['run_id']} — evaluation",
        "",
        f"Profile `{res['profile']}`; engineering test data: {res['engineering_test_data']}; state "
        f"`{res['status'].get('state')}` at year {res['status'].get('year')}.",
        "",
        "## Integrity gates (technical)",
        "",
    ]
    for k, v in g.items():
        if isinstance(v, dict):
            lines.append(f"- {k}: {'PASS' if v.get('ok', True) else 'FAIL'}")
    lines += [
        "",
        "## Outcomes (descriptive, per region)",
        "",
        "| region | treatment | pop. end | births | deaths | max gen. | discoveries | institutions | conflict |",
        "|---|---|---|---|---|---|---|---|---|",
    ]
    ends = res.get("end_state") or {}
    for r, d in res["outcomes"]["regions"].items():
        # the population at the last checkpoint (the end of the horizon for a completed run), never the last
        # year-end summary, which is a year earlier
        pop = (ends.get(r) or {}).get("population")
        if pop is None:
            pop = f"{(d.get('population_by_year') or [None])[-1]} (last year-end)"
        lines.append(
            f"| {r} | {d['treatment']} | {pop} | {d.get('births', 0)} "
            f"| {sum((d.get('deaths_by_cause') or {}).values())} "
            f"| {d.get('max_generation')} | {len(d.get('discoveries') or [])} | {len(d.get('institutions') or [])} "
            f"| {sum((d.get('conflict') or {}).values())} |"
        )
    laya = (g.get("laya_confined") or {}).get("by_category") or {}
    lines += [
        "",
        "`pop. end`: population at the last checkpoint (`outcomes.json` `end_state`), the end of the horizon for a",
        "completed run.",
        "",
        "Laya by category: authoritative decisions (an acting category, not abstained: applied to the world),",
        "abstentions in an acting category (the local rule decided), and shadow evaluations (recorded, never",
        "applied): " + ("; ".join(_laya_line(c, v) for c, v in sorted(laya.items())) or "none") + ".",
        "",
        "Region differences are single observations of one world each, not estimates of treatment effects.",
        "",
    ]
    return "\n".join(lines)


# ========================================================================================== replay
class _NoCalls:
    """A caller for replays: every external decision must come from the record."""

    def __call__(self, tier: str, items: list[dict[str, Any]]) -> list[dict[str, Any]]:
        raise RuntimeError(f"replay needed an unrecorded external decision ({items[0]['sid']})")


def replay_check(run_dir: Path, years: int) -> dict[str, Any]:
    """Re-run the first ``years`` years from genesis with the recorded decisions; compare yearly hashes."""
    from ethosutra.v3.runner import ChroniclesRunner  # noqa: PLC0415

    a = Archive(run_dir / "archive.sqlite", readonly=True)
    manifest: dict[str, Any] = a.get_meta("manifest") or {}
    cfg = ExperimentV3Config.model_validate(manifest["config"])
    tmp = Path(tempfile.mkdtemp(prefix="v3-replay-"))
    try:
        b = Archive(tmp / "archive.sqlite")
        for d in a.decisions().values():
            b.put_decision(d)
        b.close()

        def no_laya() -> Any:
            raise RuntimeError("replay needed an unrecorded Laya decision")

        r = ChroniclesRunner(
            cfg,
            tmp,
            caller=_NoCalls(),
            laya_factory=no_laya,
            use_laya=manifest.get("laya") is not None,
            replay_failures=True,
        )
        r.run(until_year=years)
        mine = {h["t"]: h["state_hash"] for h in Archive(tmp / "archive.sqlite", readonly=True).hashes()}
        theirs = {h["t"]: h["state_hash"] for h in a.hashes() if h["t"] <= years * cal.DAYS_PER_YEAR}
        diffs = sorted(t for t in theirs if mine.get(t) != theirs[t])
        return {
            "years": years,
            "compared": len(theirs),
            "identical": not diffs and bool(theirs),
            "first_difference_t": diffs[0] if diffs else None,
        }
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
