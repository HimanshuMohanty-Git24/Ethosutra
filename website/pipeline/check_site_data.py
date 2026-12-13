"""Consistency checks: the website datasets against the Season One evidence and report numbers.

Every assertion here compares an exported number with an independent source:

* ``research/season-one/evidence/comparison.json`` (per-region measures, from ``scripts/v3_compare.py``);
* the generated ``research/season-one/tables.md`` totals;
* the evidence lineages (``research/season-one/evidence/<run>.json``);
* figures stated in the final report and the historical archive (Bovi, writing, contact, requests, Laya).

It also checks that annual series add up to their totals, that every year-summary population matches the
recorded state at the same checkpoint, and that every file listed in the manifest has its recorded checksum.

    uv run python website/pipeline/check_site_data.py
"""

from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "website" / "public" / "data"
EVID = ROOT / "research" / "season-one" / "evidence"
RUNS = ["v3-chronicles-002", "v3-null-hybrid", "v3-chronicles-local", "v3-null-local", "v3-chronicles-002-contact"]

failures: list[str] = []
notes: list[str] = []
passes = 0


def load(rel: str) -> Any:
    return json.loads((DATA / rel).read_text(encoding="utf-8"))


def check(cond: bool, what: str) -> None:
    global passes  # noqa: PLW0603 (a script-level tally)
    if cond:
        passes += 1
    else:
        failures.append(what)


def main() -> None:
    comparison = json.loads((EVID / "comparison.json").read_text(encoding="utf-8"))
    comp = {r["run"]: r["regions"] for r in comparison["runs"]}
    expected_totals = {  # tables.md, "Totals over the six regions"
        "v3-chronicles-002": dict(
            births=901, deaths=717, hunger=131, unions=197, techs=12, institutions=36, trades=1153, texts=57, end=304
        ),
        "v3-null-hybrid": dict(
            births=864, deaths=706, hunger=103, unions=191, techs=14, institutions=41, trades=1570, texts=262, end=278
        ),
        "v3-chronicles-local": dict(
            births=4681,
            deaths=2525,
            hunger=301,
            unions=1036,
            techs=13,
            institutions=48,
            trades=2373,
            texts=47,
            end=2276,
        ),
        "v3-null-local": dict(
            births=4681,
            deaths=2525,
            hunger=301,
            unions=1036,
            techs=13,
            institutions=48,
            trades=2375,
            texts=47,
            end=2276,
        ),
        "v3-chronicles-002-contact": dict(
            births=905, deaths=716, hunger=127, unions=200, techs=12, institutions=39, trades=1181, texts=52, end=309
        ),
    }
    expected_events = {
        "v3-chronicles-002": 204822,
        "v3-null-hybrid": 221581,
        "v3-chronicles-local": 463475,
        "v3-null-local": 463479,
        "v3-chronicles-002-contact": 204688,
    }
    expected_shadow = {
        "v3-chronicles-002": 6472,
        "v3-null-hybrid": 6701,
        "v3-chronicles-local": 5921,
        "v3-null-local": 5921,
        "v3-chronicles-002-contact": 6527,
    }
    expected_replies = {
        "v3-chronicles-002": 539,
        "v3-null-hybrid": 540,
        "v3-chronicles-local": 0,
        "v3-null-local": 0,
        "v3-chronicles-002-contact": 552,
    }
    unique_requests = 0
    for run in RUNS:
        rj = load(f"runs/{run}/run.json")
        yj = load(f"runs/{run}/years.json")
        ij = load(f"runs/{run}/people/index.json")
        cj = load(f"runs/{run}/conversations.json")
        ex = expected_totals[run]
        a = rj["annual"]
        tot = lambda k, a=a: sum(sum(v) for v in a[k].values())  # noqa: E731
        check(rj["end"]["total"] == ex["end"], f"{run}: end population {rj['end']['total']} != {ex['end']}")
        check(rj["end"]["t"] == 36000, f"{run}: end state not at day 36,000")
        check(tot("births") == ex["births"], f"{run}: births {tot('births')} != {ex['births']}")
        check(tot("deaths") == ex["deaths"], f"{run}: deaths {tot('deaths')} != {ex['deaths']}")
        check(tot("hunger_deaths") == ex["hunger"], f"{run}: hunger deaths {tot('hunger_deaths')} != {ex['hunger']}")
        check(tot("unions") == ex["unions"], f"{run}: unions {tot('unions')} != {ex['unions']}")
        check(tot("trades") == ex["trades"], f"{run}: trades {tot('trades')} != {ex['trades']}")
        check(tot("texts") == ex["texts"], f"{run}: texts {tot('texts')} != {ex['texts']}")
        check(tot("institutions_founded") == ex["institutions"], f"{run}: institutions {tot('institutions_founded')}")
        distinct = len({d["tech"] for d in rj["discoveries"]})
        check(distinct == ex["techs"], f"{run}: distinct technologies {distinct} != {ex['techs']}")
        check(rj["status"]["events"] == expected_events[run], f"{run}: events {rj['status']['events']}")
        check(rj["gates"]["all_ok"] is True, f"{run}: gates not all ok")
        check(len(ij["rows"]) == 120 + ex["births"], f"{run}: index rows {len(ij['rows'])} != 120 + births")
        check(len(cj["replies"]) == expected_replies[run], f"{run}: replies {len(cj['replies'])}")
        laya = rj["cognition"]["laya"]
        shadow = sum(v.get("shadow", 0) for v in laya.values())
        auth = sum(v.get("authoritative", 0) for v in laya.values())
        check(shadow == expected_shadow[run], f"{run}: Laya shadow {shadow} != {expected_shadow[run]}")
        check(auth == 0, f"{run}: Laya authoritative {auth} != 0")
        alive_flag = sum(1 for r in ij["rows"] if r[10] & 256)
        check(alive_flag == ex["end"], f"{run}: alive-at-end flags {alive_flag} != {ex['end']}")
        # per region against comparison.json
        cr = comp.get(run)
        if cr:
            for reg, m in cr.items():
                check(
                    rj["end"]["population"][reg] == m["population"],
                    f"{run} {reg}: population {rj['end']['population'][reg]} != {m['population']}",
                )
                for key, src in (
                    ("births", "births"),
                    ("deaths", "deaths"),
                    ("hunger_deaths", "hunger_deaths"),
                    ("unions", "unions"),
                    ("trades", "trades"),
                ):
                    v = sum(a[key][reg])
                    check(v == m[src], f"{run} {reg}: {key} {v} != {m[src]}")
                firsts = sum(1 for d in rj["discoveries"] if d["region"] == reg and d["first_in_region"])
                check(firsts == m["discoveries"], f"{run} {reg}: discoveries {firsts} != {m['discoveries']}")
                inst = sum(1 for i in rj["institutions"] if i["region"] == reg)
                check(inst == m["institutions"], f"{run} {reg}: institutions {inst} != {m['institutions']}")
                for k in ("honesty", "share_neighbors", "share_strangers", "food_reserve_days", "not_seeking_partner"):
                    v = yj["regions"][reg][k][-1]
                    check(v == m[k], f"{run} {reg}: final {k} {v} != {m[k]}")
                check(
                    yj["regions"][reg]["alive"][-1] == m["population"], f"{run} {reg}: checkpoint alive != population"
                )
        # year.summary populations against the recorded state at the same checkpoint (end of year N = t N*360).
        # The summary and the checkpoint are taken at slightly different moments of the same day (ADR 0012), so
        # a difference of a person or two is expected; anything larger would be an export error.
        mism, worst = 0, 0
        for reg in rj["annual"]["summary"]:
            pops = rj["annual"]["summary"][reg]["population"]
            for i, pop in enumerate(pops):
                k = yj["year"].index(i + 1)
                d = abs(yj["regions"][reg]["alive"][k] - pop)
                mism += d > 0
                worst = max(worst, d)
        check(worst <= 2, f"{run}: a year-summary population differs from the checkpoint by {worst}")
        notes.append(f"{run}: {mism} of 594 year summaries differ from the same-day checkpoint (at most {worst})")
        # lineages against the evidence pack
        ev = json.loads((EVID / f"{run}.json").read_text(encoding="utf-8"))
        mine = {x["founder"]: x for x in rj["lineages"]}
        for x in ev["lineages"]["founders"]:
            m = mine.get(x["founder"])
            ok = m is not None and all(
                m[k] == x[k]
                for k in ("children", "descendants_born", "descendants_living_at_end", "deepest_generation")
            )
            check(ok, f"{run}: lineage of {x['founder']} differs from the evidence pack")
        unique_requests += sum(1 for c in cj["replies"] if run != "v3-chronicles-002-contact" or c.get("branch_only"))
    # unique external requests across V3 Season One: -002, the neutral world, and only the branch's own replies
    check(unique_requests == 539 + 540 + 181, f"unique V3 requests {unique_requests} != 1,260")

    # Bovi (historical archive §1 and §10.1)
    e = {x["founder"]: x for x in load("runs/v3-chronicles-002/run.json")["lineages"]}["r3-p0011"]
    check(
        e["name"] == "Bovi"
        and e["children"] == 12
        and e["descendants_born"] == 237
        and e["descendants_living_at_end"] == 123,
        f"Bovi in -002: {e}",
    )
    h = {x["founder"]: x for x in load("runs/v3-null-hybrid/run.json")["lineages"]}["r3-p0011"]
    check(h["children"] == 0, f"Bovi in the neutral world: {h}")
    r3 = load("runs/v3-chronicles-002/people/r3.json")["people"]["r3-p0011"]
    check(len(r3["partners"]) == 2, f"Bovi's partners in -002: {r3['partners']}")
    hy = load("runs/v3-null-hybrid/people/r3.json")["people"]["r3-p0011"]
    check(
        hy["partners"] == [] and hy["death"]["age"] == 92, f"Bovi in the neutral world: {hy['partners']} {hy['death']}"
    )
    # the day-120 replies: seek_partner differs
    c002 = {c["id"]: c for c in load("runs/v3-chronicles-002/conversations.json")["replies"]}
    chyb = {c["id"]: c for c in load("runs/v3-null-hybrid/conversations.json")["replies"]}
    k = "r3-p0011:institution:120"
    check(
        c002[k]["policy"].get("seek_partner") is True and chyb[k]["policy"].get("seek_partner") is False,
        "Bovi's day-120 replies: seek_partner should be true in -002 and false in the neutral world",
    )
    # writing
    w002 = [
        (d["region"], d["year"])
        for d in load("runs/v3-chronicles-002/run.json")["discoveries"]
        if d["tech"] == "writing" and d["first_in_region"]
    ]
    check(w002 == [("r6", 45)], f"writing in -002: {w002}")
    whyb = sorted(
        (d["year"], d["region"])
        for d in load("runs/v3-null-hybrid/run.json")["discoveries"]
        if d["tech"] == "writing" and d["first_in_region"]
    )
    check(whyb == [(27, "r1"), (36, "r5"), (46, "r4"), (53, "r6")], f"writing in the neutral world: {whyb}")
    # contact branch
    br = load("runs/v3-chronicles-002-contact/run.json")
    check(len(br["contact"]["exchanges_between_peoples"]) == 19, "branch: 19 exchanges between peoples")
    check(len(br["contact"]["first"]) == 6, "branch: six pairs introduced")
    tb = br["contact"]["technique_between_peoples"]
    check(
        sorted(x["tech"] for x in tb) == ["pottery", "weaving"] and all(x["year"] == 81 for x in tb),
        f"branch transfers {tb}",
    )
    check(
        br["cognition"]["replies_branch_only"] == 181, f"branch-only replies {br['cognition']['replies_branch_only']}"
    )
    for run in ("v3-chronicles-002", "v3-null-hybrid", "v3-chronicles-local", "v3-null-local"):
        rj = load(f"runs/{run}/run.json")
        check(not rj["contact"]["first"], f"{run}: no contact in a pre-registered run")
        check(
            rj["contact"]["explorations_after_links_opened"] == 0 or run.endswith("local"),
            f"{run}: explorations after year 60",
        )
    raids = load("runs/v3-chronicles-local/run.json")["raids"]
    check([x["year"] for x in raids] == [29, 39, 90], f"local raids {[x['year'] for x in raids]}")
    # manifest checksums
    man = load("manifest.json")
    bad = 0
    for f in man["files"]:
        p = DATA / f["path"]
        if not p.exists() or hashlib.sha256(p.read_bytes()).hexdigest() != f["sha256"]:
            bad += 1
    check(bad == 0, f"{bad} files differ from the manifest checksums")

    for n in notes:
        print("  note", n)
    print(f"{passes} checks passed, {len(failures)} failed")
    for f in failures:
        print("  FAIL", f)
    if failures:
        sys.exit(1)


if __name__ == "__main__":
    main()
