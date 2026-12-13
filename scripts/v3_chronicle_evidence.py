"""Evidence for the Season One historical archive: recorded facts only, each with its event sequence number.

For each finished V3 run, reads the archive (read-only) and writes ``<out>/<run>.json`` with:

- populations by year per region (from ``year.summary`` events) and each region's largest fall and recovery;
- founding lineages: descendants born and living at the end, deepest generation;
- notable individuals: the longest lives, the most children, the longest-serving leaders, the writers;
- discoveries, texts, institutions (founding, leaders, dissolution), shocks, epidemics, hunger by year;
- every model reply with its situation, service level, reflection and rationale, verbatim;
- contact, exchanges and technique learned between peoples, conflict, and Laya (authoritative vs shadow).

It writes no narrative. Stories are written from these records in ``research/season-one/historical-archive.md``.

    uv run python scripts/v3_chronicle_evidence.py v3-chronicles-002 v3-null-hybrid --out research/season-one/evidence
"""

from __future__ import annotations

import argparse
import json
import sqlite3
import zlib
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

RUNS = Path("artifacts/runs/v3")
YEAR = 360


def _year(t: int) -> int:
    return t // YEAR + 1


def _events(db: sqlite3.Connection, *types: str) -> list[tuple[int, int, int, list[str], dict[str, Any]]]:
    q = "SELECT seq, t, region, actors, payload FROM events WHERE type IN ({}) ORDER BY seq".format(
        ",".join("?" * len(types))
    )
    return [(s, t, r, json.loads(a), json.loads(p)) for s, t, r, a, p in db.execute(q, types)]


def populations(db: sqlite3.Connection) -> dict[str, Any]:
    by: dict[str, list[dict[str, int]]] = defaultdict(list)
    for seq, _t, r, _a, p in _events(db, "year.summary"):
        by[f"r{r + 1}"].append({"year": int(p["year"]), "population": int(p["population"]), "seq": seq})
    swings = {}
    for rk, rows in by.items():
        best: tuple[int, dict[str, int], dict[str, int]] | None = None
        peak = rows[0]
        for row in rows:
            if row["population"] > peak["population"]:
                peak = row
            drop = peak["population"] - row["population"]
            if best is None or drop > best[0]:
                best = (drop, peak, row)
        assert best is not None
        drop, hi, lo = best
        later = [x for x in rows if x["year"] > lo["year"]]
        rec = max(later, key=lambda x: (x["population"], -x["year"])) if later else None
        swings[rk] = {
            "largest_fall": {"from": hi, "to": lo, "people": drop},
            "recovery_after": rec,
        }
    return {"by_year": dict(by), "swings": swings}


def lineages(db: sqlite3.Connection, alive: set[str]) -> dict[str, Any]:
    founders = {a[0]: (seq, p.get("name")) for seq, _t, _r, a, p in _events(db, "person.founder")}
    parents: dict[str, list[str]] = {}
    born: dict[str, tuple[int, int, int]] = {}
    for seq, t, _r, a, p in _events(db, "person.born"):
        parents[a[0]] = [x for x in a[1:] if x]
        born[a[0]] = (seq, t, int(p.get("generation", 0)))
    children: dict[str, list[str]] = defaultdict(list)
    for c, ps in parents.items():
        for q in ps:
            children[q].append(c)
    out: list[dict[str, Any]] = []
    for f, (fseq, name) in sorted(founders.items()):
        seen, stack, depth = set(), [f], 0
        while stack:
            x = stack.pop()
            for c in children.get(x, []):
                if c not in seen:
                    seen.add(c)
                    stack.append(c)
                    depth = max(depth, born[c][2])
        out.append(
            {
                "founder": f,
                "name": name,
                "founder_seq": fseq,
                "children": len(children.get(f, [])),
                "descendants_born": len(seen),
                "descendants_living_at_end": len(seen & alive),
                "deepest_generation": depth,
            }
        )
    out.sort(key=lambda d: (-d["descendants_living_at_end"], -d["descendants_born"], d["founder"]))
    most_children = sorted(children.items(), key=lambda kv: (-len(kv[1]), kv[0]))[:10]
    return {
        "founders": out,
        "most_children": [{"person": k, "children": len(v)} for k, v in most_children],
    }


def individuals(db: sqlite3.Connection) -> dict[str, Any]:
    names = {a[0]: p.get("name") for _s, _t, _r, a, p in _events(db, "person.founder", "person.born")}
    deaths = [
        {"seq": s, "year": _year(t), "person": a[0], "name": names.get(a[0]), **p}
        for s, t, _r, a, p in _events(db, "person.died")
    ]
    oldest = sorted(deaths, key=lambda d: (-int(d.get("age_years", 0)), d["seq"]))[:12]
    violent = [d for d in deaths if d.get("by")]
    lead = _events(db, "institution.leader")
    tenure: list[dict[str, Any]] = []
    last: dict[str, tuple[int, int, str]] = {}
    for s, t, _r, a, p in lead:
        inst = p["institution"]
        if inst in last:
            s0, t0, who = last[inst]
            tenure.append(
                {"institution": inst, "leader": who, "name": names.get(who), "from_seq": s0, "years": (t - t0) // YEAR}
            )
        last[inst] = (s, t, a[0])
    tenure.sort(key=lambda d: (-d["years"], d["from_seq"]))
    writers = Counter(a[0] for _s, _t, _r, a, _p in _events(db, "text.written"))
    return {
        "oldest_at_death": oldest,
        "violent_deaths": violent,
        "longest_leaderships_ended": tenure[:12],
        "writers": [{"person": k, "name": names.get(k), "texts": v} for k, v in writers.most_common(10)],
        "deaths_by_cause": dict(Counter(str(d.get("cause")) for d in deaths)),
    }


def knowledge(db: sqlite3.Connection) -> dict[str, Any]:
    disc = [
        {
            "seq": s,
            "year": _year(t),
            "region": f"r{r + 1}",
            "person": a[0],
            "tech": p["tech"],
            "new_to_world": p.get("new_to_world"),
        }
        for s, t, r, a, p in _events(db, "discovery")
    ]
    texts = [
        {"seq": s, "year": _year(t), "region": f"r{r + 1}", "person": a[0]}
        for s, t, r, a, _p in _events(db, "text.written")
    ]
    learned = Counter((f"r{r + 1}", p.get("via")) for _s, _t, r, _a, p in _events(db, "tech.learned"))
    return {
        "discoveries": disc,
        "texts_written": texts,
        "techs_learned_by_route": {f"{k[0]}/{k[1]}": v for k, v in sorted(learned.items())},
    }


def institutions(db: sqlite3.Connection) -> dict[str, Any]:
    founded = [
        {
            "seq": s,
            "year": _year(t),
            "region": f"r{r + 1}",
            "founder": a[0],
            "institution": p["institution"],
            "members": len(p.get("members", [])),
            "rules": p.get("rules"),
        }
        for s, t, r, a, p in _events(db, "institution.founded")
    ]
    dissolved = [{"seq": s, "year": _year(t), **p} for s, t, _r, _a, p in _events(db, "institution.dissolved")]
    leaders = Counter(p["institution"] for _s, _t, _r, _a, p in _events(db, "institution.leader"))
    return {"founded": founded, "dissolved": dissolved, "leader_changes": dict(leaders)}


def hardship(db: sqlite3.Connection) -> dict[str, Any]:
    shocks = [{"seq": s, "year": _year(t), **p} for s, t, _r, _a, p in _events(db, "shock.started")]
    epi = [{"seq": s, "year": _year(t), **p} for s, t, _r, _a, p in _events(db, "epidemic.started")]
    hunger: dict[str, Counter[int]] = defaultdict(Counter)
    first_hunger: dict[tuple[str, int], int] = {}
    for s, t, r, _a, p in _events(db, "person.died"):
        if "starv" in str(p.get("cause")) or "hunger" in str(p.get("cause")):
            key = (f"r{r + 1}", _year(t))
            hunger[key[0]][key[1]] += 1
            first_hunger.setdefault(key, s)
    worst = {
        rk: [{"year": y, "deaths": n, "first_seq": first_hunger[(rk, y)]} for y, n in c.most_common(3)]
        for rk, c in sorted(hunger.items())
    }
    abandoned = [{"seq": s, "year": _year(t), **p} for s, t, _r, _a, p in _events(db, "settlement.abandoned")]
    return {"shocks": shocks, "epidemics": epi, "worst_hunger_years": worst, "settlements_abandoned": abandoned}


def conversations(db: sqlite3.Connection) -> list[dict[str, Any]]:
    dec_seq = {
        json.loads(p)["situation"]: s
        for s, p in db.execute("SELECT seq, payload FROM events WHERE type='decision'")
        if '"layer":"external"' in p
    }
    sits = {k: json.loads(v) for k, v in db.execute("SELECT id, data FROM decisions WHERE kind='situation'")}
    out = []
    for _k, v in db.execute("SELECT id, data FROM decisions WHERE kind='reply' ORDER BY t, id"):
        r = json.loads(v)
        try:
            body = json.loads(r.get("text") or "{}")
        except json.JSONDecodeError:
            body = {}
        sit = sits.get(r["sid"], {})
        data = sit.get("data") or {}
        pol = data.get("policy") or {}
        inst = data.get("institution") or {}
        out.append(
            {
                "situation": r["sid"],
                "decision_event_seq": dec_seq.get(r["sid"]),
                "year": _year(int(r["t"])),
                "region": f"r{int(r['region']) + 1}",
                "person": sit.get("person"),
                "category": sit.get("category"),
                "tier": r.get("tier"),
                "applied": sit.get("applied"),
                "reflection": body.get("reflection"),
                "rationale": pol.get("rationale"),
                "new_beliefs": [b.get("text") if isinstance(b, dict) else b for b in (data.get("beliefs") or [])],
                "institution_proposed": inst.get("name") if isinstance(inst, dict) else None,
            }
        )
    return out


def contact(db: sqlite3.Connection) -> dict[str, Any]:
    return {
        "events": [
            {"seq": s, "year": _year(t), **p} for s, t, _r, _a, p in _events(db, "contact.first", "contact.opening")
        ],
        "exchanges_between_peoples": [
            {"seq": s, "year": _year(t), "households": a, **p}
            for s, t, _r, a, p in _events(db, "exchange")
            if p.get("between_peoples")
        ],
        "conflict": [
            {"seq": s, "year": _year(t), "type": "conflict", **p} for s, t, _r, _a, p in _events(db, "conflict.raid")
        ],
        "explorations_after_links_opened": sum(1 for _s, t, *_ in _events(db, "exploration") if t >= 59 * YEAR),
    }


def laya(db: sqlite3.Connection) -> dict[str, Any]:
    c: dict[str, Counter[str]] = defaultdict(Counter)
    for (v,) in db.execute("SELECT data FROM decisions WHERE kind='laya'"):
        d = json.loads(v)
        cat = str(d.get("category"))
        if not d.get("acting"):
            c[cat]["shadow"] += 1
        elif d.get("abstained"):
            c[cat]["abstained_in_acting_category"] += 1
        else:
            c[cat]["authoritative"] += 1
    return {k: dict(v) for k, v in sorted(c.items())}


def build(run: str) -> dict[str, Any]:
    db = sqlite3.connect(f"file:{(RUNS / run / 'archive.sqlite').as_posix()}?mode=ro", uri=True)
    t, blob = db.execute("SELECT t, state FROM checkpoints ORDER BY t DESC LIMIT 1").fetchone()
    state = json.loads(zlib.decompress(blob).decode("utf-8"))
    persons = state["persons"].values() if isinstance(state["persons"], dict) else state["persons"]
    alive = {p["pid"] for p in persons if p["alive"]}
    manifest = json.loads(db.execute("SELECT value FROM meta WHERE key='manifest'").fetchone()[0])
    out = {
        "run": run,
        "treatments_by_region": manifest.get("treatments_by_region"),
        "end_t": t,
        "alive_at_end": len(alive),
        "populations": populations(db),
        "lineages": lineages(db, alive),
        "individuals": individuals(db),
        "knowledge": knowledge(db),
        "institutions": institutions(db),
        "hardship": hardship(db),
        "conversations": conversations(db),
        "contact": contact(db),
        "laya": laya(db),
    }
    db.close()
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("runs", nargs="+")
    ap.add_argument("--out", type=Path, default=Path("research/season-one/evidence"))
    args = ap.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    for run in args.runs:
        data = build(run)
        path = args.out / f"{run}.json"
        path.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
        print(
            f"{run}: {path} ({len(data['conversations'])} replies, {len(data['knowledge']['discoveries'])} discoveries)"
        )


if __name__ == "__main__":
    main()
