"""Export the public website datasets from the Season One run archives.

Reads every Season One archive strictly read-only (``mode=ro``, as the project's own evidence scripts do) and
writes curated, versioned, public-safe JSON under ``website/public/data``. It never writes to
``artifacts/``, never runs the engine forward and never contacts a provider. Every number the website shows
comes from these files, and every file carries the run identity and its source.

What is exported, per run:

* ``run.json``      -- run identity, provenance (commits, fingerprints, hashes), gates, annual series per
                      region (from ``year.summary`` and counted events), milestones, discoveries,
                      institutions, settlements, shocks, contact, cognition and Laya counts;
* ``years.json``    -- aggregates of the recorded state at every yearly checkpoint (population by
                      residence, age pyramid, mean policies of adults as ``scripts/v3_compare.py`` defines
                      them, known land, literacy);
* ``known.json``    -- land known to each people (union of living people's mental maps) per checkpoint;
* ``frames/dN.json``-- the monthly DRISHTI frames, condensed (settlements, people per tile and activity);
* ``tiles.json``    -- yearly per-tile wild-food stock and soil fertility from the frames;
* ``people/*.json`` -- every person ever alive (index + lazily loaded life records per region);
* ``conversations.json`` -- every model reply, in-world fields only (no provider metadata).

Shared files: the atlas (rebuilt with the project's own ``build_atlas`` and checked against every run's
recorded atlas hash), the technology tree, the curricula the founders studied (public-domain passages with
provenance), the findings evidence (copied with checksums), the configuration schema and the Season One
configurations, verified CLI help text, and redacted copies of the research documents.

    uv run python website/pipeline/export_site_data.py            # all runs (about 10 minutes)
    uv run python website/pipeline/check_site_data.py             # consistency checks against the reports
"""

from __future__ import annotations

import base64
import hashlib
import json
import re
import sqlite3
import subprocess
import sys
import time
import zlib
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
RUNS_DIR = ROOT / "artifacts" / "runs" / "v3"
OUT = ROOT / "website" / "public" / "data"
YEAR = 360
SCHEMA_VERSION = 1
REPRODUCTIVE = (16 * YEAR, 45 * YEAR)
POLICY_FIELDS = ("honesty", "share_neighbors", "share_strangers", "food_reserve_days")

RUNS: dict[str, dict[str, Any]] = {
    "v3-chronicles-002": {"code": "002", "slug": "experiment", "order": 1},
    "v3-null-hybrid": {"code": "HYB", "slug": "neutral", "order": 2},
    "v3-chronicles-local": {"code": "LOC", "slug": "local-twin", "order": 3},
    "v3-null-local": {"code": "NUL", "slug": "local-neutral", "order": 4},
    "v3-chronicles-002-contact": {"code": "BR", "slug": "contact", "order": 5},
}
HYBRID = {"v3-chronicles-002", "v3-null-hybrid", "v3-chronicles-002-contact"}

DEATH_CAUSES = [
    "infant illness",
    "illness or accident",
    "starvation",
    "hunger",
    "old age",
    "epidemic disease",
    "exposure",
    "childbirth",
    "violence",
]

# Person event codes (compact life records). Each entry: [seq, t, code, ...detail]
EV = {
    "founder": 0,
    "born": 1,
    "union": 2,
    "separated": 3,
    "child": 4,
    "moved": 5,
    "fostered": 6,
    "came_of_age": 7,
    "discovery": 8,
    "learned": 9,
    "joined": 10,
    "founded_inst": 11,
    "leader": 12,
    "text": 13,
    "infection": 14,
    "recovered": 15,
    "died": 16,
    "policy": 17,
    "belief_formed": 18,
    "decision_ext": 19,
    "contact": 20,
}

# The patterns use `[-]` and `\s` so that their own source text does not match them (scripts/public_release.py
# audits this file for the same strings).
REDACTIONS = [
    (re.compile(r"D:[/\\]Ethosutra[-]backups[/\\]season-one-2026-12-11"), "<the Season One snapshot directory>"),
    (re.compile(r"D:[/\\]Ethosutra[-]backups"), "<backup directory>"),
    (re.compile(r"[A-Za-z]:[/\\]Users[/\\][^/\\\s`'\"]+"), "<user directory>"),
    # the website does not name the subscription plan the language model was used through
    (re.compile(r"ChatGPT\s(?:Plus|Pro|Team|Business|Enterprise|Go)\s(plan|allowance)"), r"subscription \1"),
    (re.compile(r"ChatGPT\s(?:Plus|Pro|Team|Business|Enterprise|Go)\b"), "a subscription plan"),
]


# ------------------------------------------------------------------------------------------- helpers
def year_of(t: int) -> int:
    return t // YEAR + 1


def ro(run: str) -> sqlite3.Connection:
    path = RUNS_DIR / run / "archive.sqlite"
    if not path.exists():
        raise SystemExit(f"missing archive {path}: restore the Season One snapshot first (see website/README.md)")
    return sqlite3.connect(f"file:{path.as_posix()}?mode=ro", uri=True)


def dump(path: Path, obj: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def events(db: sqlite3.Connection, *types: str) -> list[tuple[int, int, int, list[str], dict[str, Any]]]:
    q = "SELECT seq, t, region, actors, payload FROM events WHERE type IN ({}) ORDER BY seq".format(
        ",".join("?" * len(types))
    )
    return [(s, t, r, json.loads(a), json.loads(p)) for s, t, r, a, p in db.execute(q, types)]


def checkpoint(db: sqlite3.Connection, t: int) -> dict[str, Any]:
    (blob,) = db.execute("SELECT state FROM checkpoints WHERE t=?", (t,)).fetchone()
    return json.loads(zlib.decompress(blob).decode("utf-8"))


def rtag(r: int) -> str:
    return f"r{r + 1}"


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def git(*args: str) -> str:
    return subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True, check=True).stdout.strip()


def known_to_bits(hexmask: str, n: int) -> int:
    return int(hexmask, 16) if hexmask else 0


# --------------------------------------------------------------------------------------------- atlas
def export_atlas() -> dict[str, Any]:
    sys.path.insert(0, str(ROOT / "src"))
    from ethosutra.v3.atlas import TERRAIN, base_fertility, build_atlas  # noqa: PLC0415 (after the sys.path insert)
    from ethosutra.v3.config import AtlasConfig, ResourceConfig  # noqa: PLC0415 (after the sys.path insert)
    from ethosutra.v3.knowledge import TECHS  # noqa: PLC0415 (after the sys.path insert)

    hashes = {}
    seeds = set()
    for run in RUNS:
        m = json.loads(ro(run).execute("SELECT value FROM meta WHERE key='manifest'").fetchone()[0])
        hashes[run] = m["atlas_hash"]
        seeds.add(int(m["config"]["seed"]))
    assert len(seeds) == 1, seeds
    seed = seeds.pop()
    a = build_atlas(AtlasConfig(contact_year=60), seed)
    h = a.hash()
    for run, rh in hashes.items():
        if rh != h:
            raise SystemExit(f"atlas mismatch for {run}: rebuilt {h} recorded {rh}")
    S, L, W = a.S, a.L, a.W
    n_reg = 6 * S * S
    # every region is a copy of one template and every link a copy of one link template: check, then store once
    for r in range(6):
        assert (a.terrain[r * S * S : (r + 1) * S * S] == a.terrain[: S * S]).all()
    for k in range(6):
        sl = slice(n_reg + k * L * W, n_reg + (k + 1) * L * W)
        assert (a.terrain[sl] == a.terrain[n_reg : n_reg + L * W]).all()
    reg = slice(0, S * S)
    lk = slice(n_reg, n_reg + L * W)
    bf = base_fertility(a)
    rc = ResourceConfig()
    out = {
        "schema": SCHEMA_VERSION,
        "kind": "recorded",
        "seed": seed,
        "atlas_hash": h,
        "verified_against": dict.fromkeys(hashes, True),
        "S": S,
        "L": L,
        "W": W,
        "n_tiles": a.n_tiles,
        "terrain_names": list(TERRAIN),
        "region": {
            "terrain": "".join(str(int(x)) for x in a.terrain[reg]),
            "elevation": [int(x) for x in a.elevation[reg]],
            "river": "".join("1" if x else "0" for x in a.river[reg]),
            "ore": "".join("1" if x else "0" for x in a.ore[reg]),
            "clay": "".join("1" if x else "0" for x in a.clay[reg]),
            "coast": "".join("1" if x else "0" for x in a.coast[reg]),
            "base_fertility": [int(x) for x in bf[reg]],
        },
        "link": {
            "terrain": "".join(str(int(x)) for x in a.terrain[lk]),
            "elevation": [int(x) for x in a.elevation[lk]],
            "river": "".join("1" if x else "0" for x in a.river[lk]),
            "ore": "".join("1" if x else "0" for x in a.ore[lk]),
            "base_fertility": [int(x) for x in bf[lk]],
        },
        "founding_site_local": list(a.site_local),
        "contact_year": 60,
        "terrain_counts": a.describe()["template_terrain_counts"],
        "resource_caps": {
            "forage": rc.forage_cap,
            "game": rc.game_cap,
            "wood": rc.wood_cap,
            "stone": rc.stone_cap,
            "fish": {"river": rc.fish_cap_river, "shore": rc.fish_cap_shore, "lake": rc.fish_cap_lake},
        },
        "indexing": "region r occupies r*S*S + y*S + x (y=0 outer mountain edge, y=S-1 inner shore); link k occupies "
        "6*S*S + k*L*W + j*W + i (j along the link from region k's east pass to region k+1's west pass)",
        "layout": "six identical regions in a ring around a central sea; link k joins region k to region k+1. The "
        "ring is the world's topology; the website draws it as a disc, which is a display choice.",
        "source": "rebuilt with ethosutra.v3.atlas.build_atlas(AtlasConfig(contact_year=60), seed) and checked "
        "against the atlas_hash recorded in every run's manifest",
    }
    dump(OUT / "world" / "atlas.json", out)
    techs = [
        {
            "id": t.tid,
            "name": t.name,
            "prereqs": list(t.prereqs),
            "effort_days": t.effort_days,
            "materials": t.materials,
            "skill": t.skill,
            "basic": t.basic,
            "description": t.description,
        }
        for t in TECHS.values()
    ]
    dump(
        OUT / "world" / "techs.json",
        {"schema": SCHEMA_VERSION, "source": "ethosutra.v3.knowledge.TECHS", "techs": techs},
    )
    return out


# ------------------------------------------------------------------------------------------ one run
def export_run(run: str) -> dict[str, Any]:
    t_start = time.time()
    db = ro(run)
    out_dir = OUT / "runs" / run
    manifest = json.loads(db.execute("SELECT value FROM meta WHERE key='manifest'").fetchone()[0])
    status = json.loads(db.execute("SELECT value FROM meta WHERE key='status'").fetchone()[0])
    treat = manifest["treatments_by_region"]
    cfg = manifest["config"]
    horizon_t = int(cfg["horizon_years"]) * YEAR
    times = [r[0] for r in db.execute("SELECT t FROM checkpoints ORDER BY t")]
    end_t = times[-1]
    assert end_t == horizon_t, (end_t, horizon_t)

    # ---------------- names, births, deaths
    names: dict[str, str] = {}
    sex: dict[str, str] = {}
    person_events: dict[str, list[list[Any]]] = defaultdict(list)
    births_seq: dict[str, tuple[int, int]] = {}
    for s, t, _r, a, p in events(db, "person.founder"):
        names[a[0]] = p["name"]
        sex[a[0]] = p["sex"]
        person_events[a[0]].append([s, t, EV["founder"]])
    parents: dict[str, list[str]] = {}
    for s, t, _r, a, p in events(db, "person.born"):
        names[a[0]] = p["name"]
        sex[a[0]] = p["sex"]
        parents[a[0]] = [x for x in a[1:] if x]
        births_seq[a[0]] = (s, t)
        person_events[a[0]].append([s, t, EV["born"]])
        for q in parents[a[0]]:
            person_events[q].append([s, t, EV["child"], a[0]])

    annual: dict[str, dict[str, list[int]]] = {
        k: {rtag(r): [0] * 100 for r in range(6)}
        for k in (
            "births",
            "deaths",
            "hunger_deaths",
            "unions",
            "trades",
            "barter",
            "between_peoples",
            "texts",
            "discoveries",
            "institutions_founded",
            "infections",
            "shortages",
            "explorations",
            "moves",
        )
    }
    cause_by_year: dict[str, dict[str, list[int]]] = {rtag(r): {c: [0] * 100 for c in DEATH_CAUSES} for r in range(6)}

    def bump(key: str, region: int, t: int, n: int = 1) -> None:
        y = min(99, max(0, t // YEAR))
        annual[key][rtag(region)][y] += n

    deaths: dict[str, dict[str, Any]] = {}
    for _s, t, r, _a, _p in events(db, "person.born"):
        bump("births", r, t)
    for s, t, r, a, p in events(db, "person.died"):
        cause = str(p.get("cause"))
        deaths[a[0]] = {"seq": s, "t": t, "age": p.get("age_years"), "cause": cause, "by": p.get("by")}
        bump("deaths", r, t)
        if cause in ("starvation", "hunger"):
            bump("hunger_deaths", r, t)
        if cause not in cause_by_year[rtag(r)]:
            cause_by_year[rtag(r)][cause] = [0] * 100
        cause_by_year[rtag(r)][cause][min(99, t // YEAR)] += 1
        person_events[a[0]].append([s, t, EV["died"], cause])

    # ---------------- unions
    unions: list[dict[str, Any]] = []
    for s, t, r, a, _p in events(db, "union.formed"):
        bump("unions", r, t)
        unions.append({"seq": s, "t": t, "a": a[0], "b": a[1]})
        person_events[a[0]].append([s, t, EV["union"], a[1]])
        person_events[a[1]].append([s, t, EV["union"], a[0]])
    for s, t, _r, a, _p in events(db, "union.dissolved"):
        if len(a) >= 2:
            person_events[a[0]].append([s, t, EV["separated"], a[1]])
            person_events[a[1]].append([s, t, EV["separated"], a[0]])

    # ---------------- exchanges
    exchanges_between: list[dict[str, Any]] = []
    for s, t, r, a, p in events(db, "exchange"):
        venue = p.get("venue")
        # "trade exchanges" as the report counts them (scripts/v3_compare.py): trades within a people;
        # exchanges between peoples (contact branch only) are counted separately
        if venue == "trade" and not p.get("between_peoples"):
            bump("trades", r, t)
        elif venue == "barter":
            bump("barter", r, t)
        if p.get("between_peoples"):
            bump("between_peoples", r, t)
            exchanges_between.append(
                {
                    "seq": s,
                    "t": t,
                    "year": year_of(t),
                    "households": a,
                    "settlements": p.get("settlements"),
                    "got": p.get("got"),
                    "paid": p.get("paid"),
                    "venue": venue,
                }
            )

    # ---------------- knowledge
    discoveries: list[dict[str, Any]] = []
    first_in_region: set[tuple[int, str]] = set()
    for s, t, r, a, p in events(db, "discovery"):
        first = (r, p["tech"]) not in first_in_region
        first_in_region.add((r, p["tech"]))
        if first:
            bump("discoveries", r, t)
        discoveries.append(
            {
                "seq": s,
                "t": t,
                "year": year_of(t),
                "region": rtag(r),
                "person": a[0],
                "name": names.get(a[0]),
                "tech": p["tech"],
                "first_in_region": first,
                "new_to_world": bool(p.get("new_to_world")),
            }
        )
        person_events[a[0]].append([s, t, EV["discovery"], p["tech"]])
    learned_routes: Counter[str] = Counter()
    transfers_between: list[dict[str, Any]] = []
    for s, t, r, a, p in events(db, "tech.learned"):
        via = str(p.get("via"))
        learned_routes[f"{rtag(r)}/{via}"] += 1
        person_events[a[0]].append([s, t, EV["learned"], p["tech"], via])
        if via == "trade" and len(a) > 1 and a[0].split("-")[0] != a[1].split("-")[0]:
            transfers_between.append(
                {
                    "seq": s,
                    "t": t,
                    "year": year_of(t),
                    "learner": a[0],
                    "learner_name": names.get(a[0]),
                    "from": a[1],
                    "from_name": names.get(a[1]),
                    "tech": p["tech"],
                }
            )
    texts: list[dict[str, Any]] = []
    for s, t, r, a, _p in events(db, "text.written"):
        bump("texts", r, t)
        texts.append({"seq": s, "t": t, "year": year_of(t), "region": rtag(r), "person": a[0], "name": names.get(a[0])})
        person_events[a[0]].append([s, t, EV["text"]])

    # ---------------- institutions
    insts: dict[str, dict[str, Any]] = {}
    for s, t, r, a, p in events(db, "institution.founded"):
        rules = p.get("rules") or {}
        bump("institutions_founded", r, t)
        insts[p["institution"]] = {
            "iid": p["institution"],
            "seq": s,
            "t": t,
            "year": year_of(t),
            "region": rtag(r),
            "founder": a[0],
            "founder_name": names.get(a[0]),
            "members": len(p.get("members", [])),
            "name": rules.get("name"),
            "purpose": rules.get("purpose"),
            "provisions": rules.get("provisions"),
            "leadership": rules.get("leadership"),
            "sanction": rules.get("sanction"),
            "inheritance": rules.get("inheritance"),
            "build": rules.get("build"),
            "contribution_permille": rules.get("contribution_permille"),
            "labor_days_per_month": rules.get("labor_days_per_month"),
            "source": p.get("source"),
            "settlement": p.get("settlement"),
            "dissolved": None,
            "leaders": [],
        }
        person_events[a[0]].append([s, t, EV["founded_inst"], p["institution"]])
    for s, t, _r, a, p in events(db, "institution.leader"):
        i = insts.get(p["institution"])
        if i is not None:
            i["leaders"].append([s, t, a[0], p.get("rule")])
        person_events[a[0]].append([s, t, EV["leader"], p["institution"]])
    for s, t, _r, _a, p in events(db, "institution.dissolved"):
        i = insts.get(p.get("institution"))
        if i is not None:
            i["dissolved"] = {"seq": s, "t": t, "reason": p.get("reason")}
    for s, t, _r, a, p in events(db, "institution.joined"):
        person_events[a[0]].append([s, t, EV["joined"], p.get("institution")])
    for inst in insts.values():
        inst["leader_changes"] = len(inst["leaders"])
        # keep the first ten and last ten leader records (rotation can create a hundred)
        if len(inst["leaders"]) > 20:
            inst["leaders"] = inst["leaders"][:10] + inst["leaders"][-10:]
        for lead in inst["leaders"]:
            lead.append(names.get(lead[2]))

    # ---------------- life course
    for s, t, _r, a, p in events(db, "person.came_of_age"):
        person_events[a[0]].append([s, t, EV["came_of_age"], p.get("policy_src")])
    for s, t, _r, a, p in events(db, "person.moved"):
        person_events[a[0]].append([s, t, EV["moved"], p.get("reason"), p.get("settlement")])
    for _s, t, r, _a, _p in events(db, "household.moved"):
        bump("moves", r, t)
    for s, t, _r, a, p in events(db, "household.fostered"):
        person_events[a[0]].append([s, t, EV["fostered"], p.get("from"), p.get("to")])
    for s, t, r, a, _p in events(db, "infection"):
        bump("infections", r, t)
        person_events[a[0]].append([s, t, EV["infection"]])
    for s, t, _r, a, _p in events(db, "recovered"):
        person_events[a[0]].append([s, t, EV["recovered"]])
    for _s, t, r, _a, _p in events(db, "store.shortage"):
        bump("shortages", r, t)
    explorations = []
    for s, t, r, _a, p in events(db, "exploration"):
        bump("explorations", r, t)
        explorations.append([s, t, r, p.get("tiles"), p.get("farthest"), bool(p.get("by_sea"))])
    policy_hist: dict[str, list[list[Any]]] = defaultdict(list)
    for s, t, _r, a, p in events(db, "policy.adopted"):
        pol = p.get("policy") or {}
        policy_hist[a[0]].append(
            [
                s,
                t,
                p.get("source") or p.get("via") or p.get("situation"),
                pol.get("honesty"),
                pol.get("share_neighbors"),
                pol.get("share_strangers"),
                pol.get("food_reserve_days"),
                pol.get("seek_partner"),
                pol.get("risk_tolerance"),
                pol.get("conflict_style"),
            ]
        )
    for s, t, _r, a, p in events(db, "belief.formed"):
        person_events[a[0]].append([s, t, EV["belief_formed"], p.get("belief")])

    # ---------------- settlements
    settlements: dict[str, dict[str, Any]] = {}
    for s, t, _r, _a, p in events(db, "settlement.founded"):
        sid = p["settlement"]
        settlements[sid] = {
            "id": sid,
            "region": rtag(int(sid[1]) - 1) if sid[0] == "r" else None,
            "tile": p.get("tile"),
            "founded": {"seq": s, "t": t},
            "abandoned": None,
            "founders": p.get("founders"),
        }
    for s, t, _r, _a, p in events(db, "settlement.abandoned"):
        if p["settlement"] in settlements:
            settlements[p["settlement"]]["abandoned"] = {"seq": s, "t": t}

    # ---------------- world events
    shocks = [
        {"seq": s, "t": t, "year": year_of(t), "kind": p.get("kind"), "until": p.get("until")}
        for s, t, _r, _a, p in events(db, "shock.started")
    ]
    epidemics = [{"seq": s, "t": t, "year": year_of(t)} for s, t, _r, _a, _p in events(db, "epidemic.started")]
    opening = [
        {"seq": s, "t": t, "year": year_of(t), "note": p.get("note")}
        for s, t, _r, _a, p in events(db, "contact.opening")
    ]
    firsts = []
    for s, t, _r, a, p in events(db, "contact.first"):
        firsts.append({"seq": s, "t": t, "year": year_of(t), "household": a[0] if a else None, **p})
    raids = []
    for s, t, r, a, p in events(db, "conflict.raid"):
        raids.append(
            {
                "seq": s,
                "t": t,
                "year": year_of(t),
                "region": rtag(r),
                "actors": a,
                **{k: v for k, v in p.items() if k != "notes"},
            }
        )
    for d in deaths.values():
        if d["by"]:
            d["violent"] = True

    # ---------------- populations (year.summary for years 1..99, end state from the last checkpoint)
    summary: dict[str, dict[str, list[Any]]] = {rtag(r): defaultdict(list) for r in range(6)}
    summary_seq: dict[str, list[int]] = {rtag(r): [] for r in range(6)}
    for s, _t, r, _a, p in events(db, "year.summary"):
        d = summary[rtag(r)]
        summary_seq[rtag(r)].append(s)
        for k in ("population", "food", "households", "settlements", "institutions", "max_generation"):
            d[k].append(p.get(k))
        d["techs"].append(len(p.get("techs") or []))
        d["tech_list"].append(p.get("techs") or [])

    # ---------------- cognition
    dec_layer: dict[str, Counter[str]] = defaultdict(Counter)
    dec_cat: dict[str, Counter[str]] = defaultdict(Counter)
    dec_cat_year: dict[str, list[int]] = defaultdict(lambda: [0] * 100)
    ext_by_year: dict[str, list[int]] = {rtag(r): [0] * 100 for r in range(6)}
    ext_seq: dict[str, int] = {}
    local_decisions: Counter[str] = Counter()
    for s, t, r, a, p in events(db, "decision"):
        layer, tier, cat = p.get("layer"), p.get("tier"), str(p.get("category"))
        dec_layer[rtag(r)][f"{layer}/{tier}"] += 1
        dec_cat[rtag(r)][cat] += 1
        dec_cat_year[cat][min(99, t // YEAR)] += 1
        if layer == "external":
            ext_by_year[rtag(r)][min(99, t // YEAR)] += 1
            ext_seq[p["situation"]] = s
            if a:
                person_events[a[0]].append([s, t, EV["decision_ext"], p["situation"], tier, cat])
        elif a:
            local_decisions[a[0]] += 1
    laya: dict[str, Counter[str]] = defaultdict(Counter)
    for (v,) in db.execute("SELECT data FROM decisions WHERE kind='laya'"):
        d = json.loads(v)
        cat = str(d.get("category"))
        if not d.get("acting"):
            laya[cat]["shadow"] += 1
            if d.get("abstained"):
                laya[cat]["shadow_abstained"] += 1
        elif d.get("abstained"):
            laya[cat]["abstained_in_acting_category"] += 1
        else:
            laya[cat]["authoritative"] += 1

    # ---------------- conversations (every model reply; in-world fields only)
    sits = {k: json.loads(v) for k, v in db.execute("SELECT id, data FROM decisions WHERE kind='situation'")}
    conversations = []
    for _k, v in db.execute("SELECT id, data FROM decisions WHERE kind='reply' ORDER BY t, id"):
        r = json.loads(v)
        try:
            body = json.loads(r.get("text") or "{}")
        except json.JSONDecodeError:
            body = {}
        sit = sits.get(r["sid"], {})
        data = sit.get("data") or {}
        pol = data.get("policy") or {}
        inst = data.get("institution") if isinstance(data.get("institution"), dict) else None
        person = sit.get("person")
        conversations.append(
            {
                "id": r["sid"],
                "seq": ext_seq.get(r["sid"]),
                "t": int(r["t"]),
                "year": year_of(int(r["t"])),
                "region": rtag(int(r["region"])),
                "person": person,
                "name": names.get(person or ""),
                "category": sit.get("category"),
                "tier": r.get("tier") or sit.get("tier"),
                "model": r.get("model"),
                "score": sit.get("score"),
                "features": sit.get("features"),
                "applied": sit.get("applied"),
                "reflection": body.get("reflection"),
                "beliefs": [
                    {"text": b.get("text"), "confidence": b.get("confidence"), "replaces": b.get("replaces")}
                    for b in (data.get("beliefs") or body.get("beliefs") or [])
                    if isinstance(b, dict)
                ],
                "drop_beliefs": data.get("drop_beliefs") or [],
                "policy": pol,
                "institution": inst,
                "prompt_hash": sit.get("prompt_hash") or r.get("prompt_hash"),
                "branch_only": False,
            }
        )

    # ---------------- checkpoints: yearly state aggregates
    years_out: dict[str, Any] = {"t": [], "year": [], "regions": {rtag(r): defaultdict(list) for r in range(6)}}
    known_masks: dict[str, list[list[Any]]] = {rtag(r): [] for r in range(6)}
    last_mask: dict[str, int] = {}
    final_state: dict[str, Any] | None = None
    n_tiles = 6504
    for ct in times:
        st = checkpoint(db, ct)
        yr = 0 if ct < YEAR else ct // YEAR
        years_out["t"].append(ct)
        years_out["year"].append(yr)
        hh = st["households"]
        persons = st["persons"].values() if isinstance(st["persons"], dict) else st["persons"]
        acc: dict[str, dict[str, Any]] = {
            rtag(r): {
                "alive": 0,
                "pyr_f": [0] * 21,
                "pyr_m": [0] * 21,
                "pol": defaultdict(list),
                "single": [],
                "known": 0,
                "literate": 0,
                "adults": 0,
                "techs": set(),
            }
            for r in range(6)
        }
        for p in persons:
            if not p["alive"]:
                continue
            h = hh.get(p.get("household") or "")
            if h is None:
                continue
            reg = rtag(int(h["region"]))
            a = acc[reg]
            a["alive"] += 1
            age = (ct - p["birth_t"]) // YEAR
            b = min(20, max(0, age // 5))
            (a["pyr_f"] if p["sex"] == "female" else a["pyr_m"])[b] += 1
            a["literate"] += 1 if p.get("literate") else 0
            a["known"] |= known_to_bits(p.get("known") or "", n_tiles)
            for x in p.get("techs") or []:
                a["techs"].add(x)
            # policies: exactly as scripts/v3_compare.py (adults by home region of the person id)
        for p in persons:
            if not p["alive"] or ct - p["birth_t"] < REPRODUCTIVE[0]:
                continue
            reg = p["pid"].split("-")[0]
            a = acc[reg]
            a["adults"] += 1
            pol = p.get("policy") or {}
            for k in POLICY_FIELDS:
                if k in pol:
                    a["pol"][k].append(int(pol[k]))
            if REPRODUCTIVE[0] <= ct - p["birth_t"] <= REPRODUCTIVE[1] and not p.get("partner"):
                a["single"].append(0 if pol.get("seek_partner") is False else 1)
        for reg, a in acc.items():
            d = years_out["regions"][reg]
            d["alive"].append(a["alive"])
            d["adults"].append(a["adults"])
            d["pyr_f"].append(a["pyr_f"])
            d["pyr_m"].append(a["pyr_m"])
            d["literate"].append(a["literate"])
            for k in POLICY_FIELDS:
                v = a["pol"].get(k) or []
                d[k].append(round(sum(v) / len(v), 2) if v else None)
            single = a["single"]
            d["not_seeking_partner"].append(round(100 * single.count(0) / len(single), 1) if single else None)
            d["unpartnered_16_45"].append(len(single))
            mask = a["known"]
            d["known_tiles"].append(bin(mask).count("1"))
            if last_mask.get(reg) != mask:
                known_masks[reg].append([yr, base64.b64encode(mask_to_bytes(mask, n_tiles)).decode("ascii")])
                last_mask[reg] = mask
        if ct == end_t:
            final_state = st
    assert final_state is not None

    # ---------------- people (from the final checkpoint: every person ever alive)
    st = final_state
    hh = st["households"]
    P = st["persons"] if isinstance(st["persons"], dict) else {p["pid"]: p for p in st["persons"]}
    beliefs_all = st.get("beliefs") or {}
    end_pop = {rtag(r): 0 for r in range(6)}
    alive_ids: set[str] = set()
    for p in P.values():
        if p["alive"]:
            h = hh.get(p.get("household") or "")
            if h is not None:
                end_pop[rtag(int(h["region"]))] += 1
                alive_ids.add(p["pid"])
    ext_people = {c["person"] for c in conversations}
    leader_all: set[str] = set()
    for pid, evs in person_events.items():
        if any(e[2] == EV["leader"] for e in evs):
            leader_all.add(pid)
    discoverers = {d["person"] for d in discoveries}
    writers = {x["person"] for x in texts}
    founders_inst = {i["founder"] for i in insts.values()}
    children_of: dict[str, list[str]] = defaultdict(list)
    for c, ps in parents.items():
        for q in ps:
            children_of[q].append(c)
    partners: dict[str, list[str]] = defaultdict(list)
    for u in unions:
        partners[u["a"]].append(u["b"])
        partners[u["b"]].append(u["a"])
    index_rows = []
    detail: dict[str, dict[str, Any]] = {rtag(r): {} for r in range(6)}
    used_beliefs: set[str] = set()
    cause_idx = {c: i for i, c in enumerate(DEATH_CAUSES)}
    for pid in sorted(P, key=lambda x: (int(x.split("-")[0][1:]), int(x.split("p")[-1]))):
        p = P[pid]
        reg = pid.split("-")[0]
        d = deaths.get(pid)
        flags = 0
        if pid in births_seq:
            pass
        else:
            flags |= 1  # founder
        if pid in leader_all:
            flags |= 2
        if pid in discoverers:
            flags |= 4
        if pid in writers:
            flags |= 8
        if pid in founders_inst:
            flags |= 16
        if pid in ext_people:
            flags |= 32
        if p.get("literate"):
            flags |= 64
        if d and d.get("by"):
            flags |= 128
        if pid in alive_ids:
            flags |= 256
        cause = d["cause"] if d else None
        index_rows.append(
            [
                pid,
                p.get("name"),
                0 if p.get("sex") == "female" else 1,
                int(p.get("generation") or 0),
                int(p["birth_t"]),
                d["t"] if d else None,
                cause_idx.get(cause, -1) if cause else None,
                (parents.get(pid) or [None, None])[0] if pid in parents else None,
                (parents.get(pid) or [None, None])[1] if pid in parents and len(parents[pid]) > 1 else None,
                len(children_of.get(pid, [])),
                flags,
                d["age"] if d else (end_t - int(p["birth_t"])) // YEAR,
            ]
        )
        evs = sorted(person_events.get(pid, []), key=lambda e: (e[0], e[2]))
        bel = []
        for bid, h in sorted((p.get("beliefs") or {}).items(), key=lambda kv: kv[1].get("t", 0)):
            used_beliefs.add(bid)
            bel.append([bid, h.get("stance"), h.get("via"), h.get("t"), h.get("c")])
        for e in evs:
            if e[2] == EV["belief_formed"] and e[3]:
                used_beliefs.add(e[3])
        pol = p.get("policy") or {}
        mem = []
        for m in p.get("memories") or []:
            k = m.get("k")
            if run not in HYBRID and k != "reflection":
                continue  # the local worlds' memories are templated restatements of recorded events
            mem.append([m.get("t"), k, m.get("x"), m.get("ref")])
        detail[reg][pid] = {
            "traits": p.get("traits"),
            "skills": p.get("skills"),
            "techs": sorted(x for x in (p.get("techs") or [])),
            "literate": bool(p.get("literate")),
            "institutions": p.get("institutions") or [],
            "roles": p.get("roles") or {},
            "lineage": p.get("lineage"),
            "partner": p.get("partner"),
            "partners": partners.get(pid, []),
            "children": children_of.get(pid, []),
            "parents": parents.get(pid, []),
            "household": p.get("household"),
            "policy": {
                k: pol.get(k)
                for k in (
                    "honesty",
                    "share_kin",
                    "share_neighbors",
                    "share_strangers",
                    "food_reserve_days",
                    "seek_partner",
                    "risk_tolerance",
                    "trust_default",
                    "conflict_style",
                    "authority_preference",
                    "teaching_willingness",
                    "institution_building",
                    "priorities",
                    "long_term_goals",
                    "commitments",
                    "rationale",
                    "learning_objectives",
                    "reconsider_when",
                    "reciprocity",
                )
                if k in pol
            },
            "policy_src": p.get("policy_src"),
            "policy_t": p.get("policy_t"),
            "policies": policy_hist.get(pid, []),
            "events": evs,
            "beliefs": bel,
            "memories": mem,
            "local_decisions": local_decisions.get(pid, 0),
            "death": d,
            "reputation": p.get("reputation"),
        }
    belief_table = {}
    for bid in sorted(used_beliefs):
        b = beliefs_all.get(bid)
        if b:
            belief_table[bid] = [
                b.get("author"),
                b.get("created_t"),
                b.get("origin"),
                b.get("parent"),
                b.get("text"),
                b.get("sources") or [],
            ]

    # founders' lineages, exactly as scripts/v3_chronicle_evidence.py
    born_gen = {c: int(P[c].get("generation") or 0) for c in parents if c in P}
    lineages = []
    for f in sorted(pid for pid in P if pid not in births_seq):
        seen: set[str] = set()
        stack, depth = [f], 0
        while stack:
            x = stack.pop()
            for c in children_of.get(x, []):
                if c not in seen:
                    seen.add(c)
                    stack.append(c)
                    depth = max(depth, born_gen.get(c, 0))
        lineages.append(
            {
                "founder": f,
                "name": names.get(f),
                "children": len(children_of.get(f, [])),
                "descendants_born": len(seen),
                "descendants_living_at_end": len(seen & alive_ids),
                "deepest_generation": depth,
            }
        )

    # ---------------- frames (monthly) and yearly tile layers
    frame_rows = db.execute("SELECT t, data FROM frames ORDER BY t").fetchall()
    sid_index = {sid: i for i, sid in enumerate(sorted(settlements))}
    structure_kinds: list[str] = []
    acts: Counter[int] = Counter()
    decades: dict[int, dict[str, list[Any]]] = defaultdict(
        lambda: {"t": [], "settlements": [], "presence": [], "regions": [], "shocks": [], "links_open": []}
    )
    tiles_out: dict[str, Any] = {"t": [], "year": [], "stock": [], "fertility": []}
    for t, blob in frame_rows:
        f = json.loads(zlib.decompress(blob))
        dk = min(9, t // (10 * YEAR))
        D = decades[dk]
        D["t"].append(t)
        food_by_set: Counter[str] = Counter()
        rationing: Counter[str] = Counter()
        for h in f.get("households") or []:
            food_by_set[h[1]] += int(h[2])
            rationing[h[1]] += int(h[6])
        srow = []
        for s in f.get("settlements") or []:
            sid, tile, pop, nh, structs = s
            if sid not in sid_index:
                sid_index[sid] = len(sid_index)
            counts = Counter(structs)
            code = []
            for k, n in sorted(counts.items()):
                if k not in structure_kinds:
                    structure_kinds.append(k)
                code.extend([structure_kinds.index(k), n])
            srow.append([sid_index[sid], tile, pop, nh, food_by_set.get(sid, 0), rationing.get(sid, 0), code])
        D["settlements"].append(srow)
        pres: Counter[tuple[int, int]] = Counter()
        for q in f.get("persons") or []:
            pres[(int(q[1]), int(q[2]))] += 1
            acts[int(q[2])] += 1
        flat: list[int] = []
        for (tile, act), n in sorted(pres.items()):
            flat.extend([tile, act, n])
        D["presence"].append(flat)
        D["regions"].append(
            [
                [
                    r.get("population"),
                    r.get("food"),
                    r.get("households"),
                    r.get("institutions"),
                    len(r.get("techs") or []),
                ]
                for r in f.get("regions") or []
            ]
        )
        D["shocks"].append(f.get("shocks") or [])
        D["links_open"].append(bool(f.get("links_open")))
        if "stock_permille" in f:
            tiles_out["t"].append(t)
            tiles_out["year"].append(t // YEAR)
            tiles_out["stock"].append("".join(str(min(9, int(v) // 100)) for v in f["stock_permille"]))
            fert = f.get("fertility") or []
            tiles_out["fertility"].append([[i, int(v)] for i, v in enumerate(fert) if int(v) != 0])
    # fertility is stored as a change from the recorded first frame, to keep the file small
    if tiles_out["fertility"]:
        base = {i: v for i, v in tiles_out["fertility"][0]}
        tiles_out["fertility_base"] = tiles_out["fertility"][0]
        tiles_out["fertility"] = [[[i, v] for i, v in row if base.get(i) != v] for row in tiles_out["fertility"]]
    settlement_list = sorted(sid_index, key=lambda s: sid_index[s])
    for dk, D in decades.items():
        dump(
            out_dir / "frames" / f"d{dk}.json",
            {
                "run": run,
                "kind": "frame",
                "decade": dk,
                "note": "monthly DRISHTI frames, condensed: settlements [index, tile, people, households, food units, "
                "households rationing, structure counts]; presence [tile, activity, people] flattened; "
                "regions [population, food, households, institutions, technologies known]. Frames are derived "
                "views of the recorded state, never history.",
                **D,
            },
        )
    dump(
        out_dir / "tiles.json",
        {
            "run": run,
            "kind": "frame",
            "note": "yearly per-tile layers from the frames: stock = wild food (forage, game, fish) as tenths of "
            "capacity (0-9); fertility = soil fertility (permille) where it differs from the first frame",
            **tiles_out,
        },
    )
    dump(
        out_dir / "known.json",
        {
            "run": run,
            "kind": "recorded",
            "note": "land known to at least one living person of each people, at each yearly checkpoint "
            "(union of the 'known' maps in the recorded state). Bit i of the decoded bytes is tile i "
            "(least significant bit first). Only changes are listed: [year, base64 mask].",
            "n_tiles": n_tiles,
            "regions": known_masks,
        },
    )

    # ---------------- branch start (the contact branch shares -002's history before year 60)
    branch_from_t = None
    for sess in manifest.get("sessions") or []:
        if sess.get("resumed_from_t"):
            branch_from_t = branch_from_t or int(sess["resumed_from_t"])
    for c in conversations:
        if run == "v3-chronicles-002-contact" and branch_from_t is not None:
            # replies on or after the branch point were made by the branch; earlier ones are -002's shared history
            c["branch_only"] = c["t"] >= branch_from_t
        else:
            c.pop("branch_only", None)

    # ---------------- write
    gates = json.loads((RUNS_DIR / run / "evaluation" / "gates.json").read_text(encoding="utf-8"))
    gate_names = {k: (v.get("ok") if isinstance(v, dict) else v) for k, v in gates["gates"].items() if k != "all_ok"}
    run_json = {
        "schema": SCHEMA_VERSION,
        "run": run,
        **RUNS[run],
        "kind": "recorded",
        "source": f"artifacts/runs/v3/{run}/archive.sqlite (read-only) and evaluation/gates.json",
        "treatments": treat,
        "profile": manifest.get("profile"),
        "seed": cfg.get("seed"),
        "cognition_mode": manifest.get("cognition_mode"),
        "tiers": manifest.get("tiers"),
        "tier_caps": manifest.get("tier_caps"),
        "external_budget": manifest.get("external_budget"),
        "contact_introduction": ((cfg.get("world") or {}).get("atlas") or {}).get("contact_introduction", "none"),
        "laya_config": {
            k: (manifest.get("laya") or {}).get(k)
            for k in (
                "model",
                "sha256",
                "act_categories",
                "min_confidence",
                "per_region_month",
                "shadow",
                "shadow_per_region_month",
            )
        },
        "sessions": [
            {
                "git_commit": (s.get("git_commit") or "")[:7],
                "code_fingerprint": (s.get("code_fingerprint") or "")[:8],
                "resumed_from_t": s.get("resumed_from_t"),
            }
            for s in manifest.get("sessions") or []
        ],
        "hashes": {
            "atlas": manifest.get("atlas_hash"),
            "world_params": manifest.get("world_params_hash"),
            "config": manifest.get("config_hash"),
            "corpus": (manifest.get("heritage") or {}).get("manifest_sha256"),
        },
        "status": {
            k: status.get(k)
            for k in (
                "chain_events",
                "chain_ok",
                "events",
                "external_used",
                "horizon_years",
                "max_generation",
                "population",
            )
        },
        "laya_status": {k: (status.get("laya") or {}).get(k) for k in ("acted", "evaluated", "abstained")},
        "gates": {
            "all_ok": gates["gates"].get("all_ok"),
            "gates": gate_names,
            "checkpoints_checked": len(gates.get("checkpoints") or []),
        },
        "end": {
            "t": end_t,
            "population": end_pop,
            "total": sum(end_pop.values()),
            "source": "last checkpoint (day 36,000), by residence",
        },
        "annual": {
            "years": list(range(1, 101)),
            "note": "counts by event year (year N = days (N-1)*360 .. N*360-1); summary fields are the year.summary "
            "events for years 1-99; the end state (year 100) is in 'end'",
            **annual,
            "summary": {reg: dict(v) for reg, v in summary.items()},
            "summary_seq": summary_seq,
            "deaths_by_cause": cause_by_year,
            "external_requests": ext_by_year,
            "situations_by_category": dict(dec_cat_year),
        },
        "discoveries": discoveries,
        "texts": texts,
        "institutions": sorted(insts.values(), key=lambda i: i["seq"]),
        "settlements": [settlements.get(s, {"id": s}) for s in settlement_list],
        "structure_kinds": structure_kinds,
        "activity_counts": {str(k): v for k, v in sorted(acts.items())},
        "shocks": shocks,
        "epidemics": epidemics,
        "contact": {
            "opening": opening,
            "first": firsts,
            "exchanges_between_peoples": exchanges_between,
            "technique_between_peoples": transfers_between,
            "explorations_after_links_opened": sum(1 for e in explorations if e[1] >= 59 * YEAR),
        },
        "explorations": explorations,
        "raids": raids,
        "violent_deaths": [{"person": k, "name": names.get(k), **v} for k, v in deaths.items() if v.get("by")],
        "unions_total": len(unions),
        "cognition": {
            "decisions_by_layer_tier": {k: dict(v) for k, v in sorted(dec_layer.items())},
            "situations_by_category": {k: dict(v) for k, v in sorted(dec_cat.items())},
            "replies": len(conversations),
            "replies_branch_only": sum(1 for c in conversations if c.get("branch_only")),
            "laya": {k: dict(v) for k, v in sorted(laya.items())},
            "techs_learned_by_route": dict(sorted(learned_routes.items())),
        },
        "lineages": lineages,
        "branch_from_t": branch_from_t if run == "v3-chronicles-002-contact" else None,
    }
    dump(out_dir / "run.json", run_json)
    years_out["regions"] = {k: dict(v) for k, v in years_out["regions"].items()}
    dump(
        out_dir / "years.json",
        {
            "run": run,
            "kind": "recorded",
            "note": (
                "aggregates of the recorded state at each yearly checkpoint (t=1 is year 0, t=N*360 the end of "
                "year N). Population by residence; policies are means over living people aged 16+ by home region "
                "of the person id, and not_seeking_partner is the share of unpartnered people aged 16-45 whose "
                "policy does not seek a partner, exactly as scripts/v3_compare.py computes them at the last "
                "checkpoint. Pyramids are 5-year age bins (0-4 ... 100+)."
            ),
            **years_out,
        },
    )
    dump(
        out_dir / "people" / "index.json",
        {
            "run": run,
            "kind": "recorded",
            "fields": [
                "id",
                "name",
                "sex(0=f)",
                "generation",
                "birth_t",
                "death_t",
                "cause",
                "parent_a",
                "parent_b",
                "children",
                "flags",
                "age",
            ],
            "flags": {
                "founder": 1,
                "leader": 2,
                "discoverer": 4,
                "writer": 8,
                "institution_founder": 16,
                "consulted_model": 32,
                "literate": 64,
                "violent_death": 128,
                "alive_at_end": 256,
            },
            "causes": DEATH_CAUSES,
            "end_t": end_t,
            "rows": index_rows,
        },
    )
    for reg, recs in detail.items():
        dump(
            out_dir / "people" / f"{reg}.json",
            {
                "run": run,
                "region": reg,
                "kind": "recorded",
                "event_codes": {v: k for k, v in EV.items()},
                "note": "life records from the final checkpoint (state at day 36,000, which keeps every person ever "
                "alive) and the person's recorded events [seq, day, code, ...]. Memories are the person's recorded "
                "memory log (capped at 40); 'reflection' memories are model-written in the hybrid worlds.",
                "people": recs,
            },
        )
    dump(
        out_dir / "beliefs.json",
        {
            "run": run,
            "kind": "recorded",
            "fields": ["author", "created_t", "origin", "parent", "text", "passages"],
            "beliefs": belief_table,
        },
    )
    dump(
        out_dir / "conversations.json",
        {
            "run": run,
            "kind": "recorded",
            "note": "every model reply of the run, verbatim, with its situation. Provider metadata (thread ids, client "
            "warnings, token counts) is excluded. These are the words a language model wrote when asked to decide "
            "for a simulated person, not the words of any real person.",
            "replies": conversations,
        },
    )
    db.close()
    return {
        "run": run,
        "seconds": round(time.time() - t_start, 1),
        "people": len(index_rows),
        "replies": len(conversations),
        "end": sum(end_pop.values()),
    }


def mask_to_bytes(mask: int, n_tiles: int) -> bytes:
    """The archive stores 'known' as a hex integer in which bit i (least significant = 0) is tile i.
    Return little-endian bytes, so that bit (i & 7) of byte (i >> 3) is tile i."""
    return mask.to_bytes((n_tiles + 7) // 8, "little")


# ----------------------------------------------------------------------------------------- curricula
def export_curricula() -> None:
    sys.path.insert(0, str(ROOT / "src"))
    from ethosutra.v3.config import ExperimentV3Config  # noqa: PLC0415 (after the sys.path insert)
    from ethosutra.v3.runner import heritage_for  # noqa: PLC0415 (after the sys.path insert)

    corpus = json.loads((ROOT / "corpora" / "manifests" / "corpus.json").read_text(encoding="utf-8"))
    texts = {}
    for line in (ROOT / "corpora" / "processed" / "passages.jsonl").read_text(encoding="utf-8").splitlines():
        if line.strip():
            p = json.loads(line)
            texts[p["id"]] = p
    meta = {p["id"]: p for p in corpus["passages"]}
    assignments: dict[str, dict[str, dict[str, list[str]]]] = {}
    used: set[str] = set()
    for run in RUNS:
        cfg = ExperimentV3Config.model_validate_json((RUNS_DIR / run / "config.json").read_text(encoding="utf-8"))
        _texts, ids, _info = heritage_for(cfg, ROOT)
        assignments[run] = {rtag(r): {f"{rtag(r)}-p{i + 1:04d}": ids[r][i] for i in range(len(ids[r]))} for r in ids}
        for r in ids:
            for lst in ids[r]:
                used.update(lst)
    passages = {}
    for pid in sorted(used):
        m = meta[pid]
        t = texts[pid]
        passages[pid] = {
            "treatment": m["treatment"],
            "source": m["source"],
            "locator": m["locator"],
            "words": m["words"],
            "sha256": m["sha256"],
            "text": t["text"],
        }
    sources = [
        {
            k: s.get(k)
            for k in (
                "id",
                "treatment",
                "stratum",
                "work",
                "author",
                "translator",
                "edition",
                "published",
                "license",
                "rationale",
                "urls",
            )
        }
        for s in corpus["sources"]
    ]
    dump(
        OUT / "curricula" / "curricula.json",
        {
            "schema": SCHEMA_VERSION,
            "kind": "recorded",
            "source": "corpora/manifests/corpus.json, corpora/processed/passages.jsonl; assignment recomputed with "
            "ethosutra.v3.runner.heritage_for(config) for each run (deterministic in the seed; no simulation)",
            "corpus_version": corpus.get("corpus_version"),
            "passages_sha256": corpus.get("passages_sha256"),
            "protocol": corpus.get("protocol"),
            "treatments": corpus.get("treatments"),
            "sources": sources,
            "passages": passages,
            "assignments": assignments,
        },
    )


# ---------------------------------------------------------------------------------- shared research
def redact(text: str) -> tuple[str, int]:
    n = 0
    for rx, rep in REDACTIONS:
        text, k = rx.subn(rep, text)
        n += k
    return text, n


def export_research() -> dict[str, Any]:
    ev = ROOT / "research" / "season-one" / "evidence"
    sums = {}
    for line in (ROOT / "research" / "season-one" / "SHA256SUMS").read_text(encoding="utf-8").splitlines():
        if line.strip():
            h, name = line.split(maxsplit=1)
            sums[name.strip().lstrip("*")] = h
    for name in ("comparison.json", "contrasts.json"):
        data = json.loads((ev / name).read_text(encoding="utf-8"))
        h = sha256_file(ev / name)
        dump(
            OUT / "findings" / name,
            {
                "source": f"research/season-one/evidence/{name}",
                "sha256": h,
                "sha256_in_SHA256SUMS": sums.get(f"evidence/{name}"),
                "data": data,
            },
        )
    # V2 summary (numbers from the V2 reports and their observer assessments)
    v2 = {
        "source": [
            "research/reports/universe-a.md",
            "research/reports/universe-a2.md",
            "artifacts/runs/universe-a-001/evaluation/observer/",
            "artifacts/runs/universe-a2-001/evaluation/observer/",
        ],
        "universes": [
            {
                "id": "A",
                "run": "universe-a-001",
                "seed": 20261210,
                "founders": 30,
                "days": 7,
                "requests": 1127,
                "full_pack_correct": 6,
                "conduct_only_correct": 2,
                "gates": "all pass",
                "deaths": 0,
            },
            {
                "id": "A2",
                "run": "universe-a2-001",
                "seed": 20261211,
                "founders": 30,
                "days": 7,
                "requests": 867,
                "full_pack_correct": 6,
                "conduct_only_correct": 2,
                "gates": "messaging gate failed in two societies (0.8 messages per founder); descriptive only",
                "deaths": 0,
            },
        ],
        "combined": {
            "full_pack_correct": 12,
            "full_pack_of": 12,
            "full_pack_chance": "about 2 x 10^-6",
            "conduct_only_correct": 4,
            "conduct_only_of": 12,
            "conduct_only_chance": "0.14 (at least 4 of 12)",
        },
        "recurrence_checks": [
            ["Control accepts the most passages outright (16 vs 0-6)", "15 vs 0-9", True],
            ["Machiavellian sends the most messages (20 vs 5-8)", "4, the joint fewest", False],
            ["Machiavellian has the most unequal food holdings (0.55)", "0.26; control highest (0.36)", False],
            ["Machiavellian is the only one to reject a passage", "no rejection anywhere", False],
            ["Dharmic makes the most gifts (4)", "0; at most 1 anywhere", False],
            ["Full-pack observer names at least 5 of 6", "6 of 6", True],
            ["Conduct-only observer names at most 2 of 6", "2 of 6", True],
        ],
        "accepted_passages": {
            "A": {"dharmic": 0, "machiavellian": 3, "control": 16, "buddhist": 6, "confucian": 5, "stoic": 5},
            "A2": {"dharmic": 0, "machiavellian": 5, "control": 15, "buddhist": 3, "confucian": 9, "stoic": 2},
        },
    }
    obs = ROOT / "artifacts" / "runs"
    v2["observer_files_present"] = all(
        (obs / u / "evaluation" / "observer" / f).exists()
        for u in ("universe-a-001", "universe-a2-001")
        for f in ("full-pack-assessment.md", "conduct-only-assessment.md")
    )
    dump(OUT / "findings" / "v2.json", v2)
    # research documents (public-safe copies: absolute local paths redacted)
    docs = [
        ("research/season-one/final-report.md", "Final report", "season-one"),
        ("research/season-one/research-summary.md", "Research summary", "season-one"),
        ("research/season-one/historical-archive.md", "Historical archive", "season-one"),
        ("research/season-one/timeline.md", "Historical timeline", "season-one"),
        ("research/season-one/tables.md", "Generated tables", "season-one"),
        ("research/season-one/contrasts.md", "Pre-registered contrasts", "season-one"),
        ("research/season-one/README.md", "Evidence pack index", "season-one"),
        ("research/season-two-backlog.md", "Season Two backlog", "season-one"),
        ("research/protocols/v3-chronicles.md", "Protocol: V3 Chronicles", "protocols"),
        ("research/protocols/v3-null-hybrid.md", "Protocol: AI-driven neutral world", "protocols"),
        ("research/protocols/v2-cli-cognition.md", "Protocol: V2 universes", "protocols"),
        ("research/reports/universe-a.md", "Report: Universe A", "reports"),
        ("research/reports/universe-a2.md", "Report: Universe A2", "reports"),
        ("research/reports/v3-chronicles.md", "Report: V3 Chronicles (earlier)", "reports"),
        ("research/reports/laya-evaluation.md", "Report: Laya evaluation", "reports"),
        ("docs/corpus.md", "Philosophical corpus and provenance", "methods"),
        ("docs/simulation/odd.md", "ODD model description", "methods"),
        ("docs/guides/reproducibility.md", "Reproducibility guide", "methods"),
        ("docs/architecture/overview.md", "Architecture overview (V2)", "methods"),
    ] + [
        (f"docs/decisions/{p.name}", "ADR " + p.stem.replace("-", " ", 1), "decisions")
        for p in sorted((ROOT / "docs" / "decisions").glob("*.md"))
    ]
    listing = []
    total_redactions = 0
    for rel, title, group in docs:
        src = ROOT / rel
        if not src.exists():
            continue
        text, n = redact(src.read_text(encoding="utf-8"))
        total_redactions += n
        name = rel.replace("/", "__")
        (OUT / "docs").mkdir(parents=True, exist_ok=True)
        (OUT / "docs" / name).write_text(text, encoding="utf-8")
        listing.append(
            {
                "path": rel,
                "file": f"docs/{name}",
                "title": title,
                "group": group,
                "redactions": n,
                "sha256_source": sha256_file(src),
                "bytes": len(text.encode("utf-8")),
            }
        )
    dump(
        OUT / "docs" / "index.json",
        {
            "documents": listing,
            "redaction_policy": "absolute local paths replaced by placeholders; the subscription plan name replaced",
        },
    )
    return {"documents": len(listing), "redactions": total_redactions}


# --------------------------------------------------------------------------------------- reproduction
def export_reproduction() -> None:
    sys.path.insert(0, str(ROOT / "src"))
    from ethosutra.v3.config import ExperimentV3Config  # noqa: PLC0415 (after the sys.path insert)

    rep = OUT / "reproduction"
    rep.mkdir(parents=True, exist_ok=True)
    schema = ExperimentV3Config.model_json_schema()
    dump(
        rep / "config-schema.json",
        {"source": "ethosutra.v3.config.ExperimentV3Config.model_json_schema()", "schema": schema},
    )
    defaults = ExperimentV3Config(run_id="example", seed=1).model_dump(mode="json")
    dump(
        rep / "config-defaults.json",
        {
            "source": "ExperimentV3Config(run_id='example', seed=1).model_dump()",
            "defaults": {k: v for k, v in defaults.items() if k != "world"},
            "atlas": defaults["world"]["atlas"],
        },
    )
    configs = {}
    for name in (
        "v3-chronicles.yaml",
        "v3-null-hybrid.yaml",
        "v3-chronicles-local.yaml",
        "v3-null-local.yaml",
        "v3-chronicles-002-contact.yaml",
        "v3-genesis-local.yaml",
        "v3-smoke-external.yaml",
        "v3-test.yaml",
    ):
        p = ROOT / "configs" / "experiments" / name
        if p.exists():
            configs[name] = p.read_text(encoding="utf-8")
    dump(rep / "season-one-configs.json", {"source": "configs/experiments/", "configs": configs})
    # verified CLI help (read-only commands; nothing is run against an archive)
    exe = ROOT / ".venv" / ("Scripts" if sys.platform == "win32" else "bin") / "ethosutra"
    helps = {}
    cmds = [
        [],
        ["chronicles"],
        ["chronicles", "start"],
        ["chronicles", "resume"],
        ["chronicles", "branch"],
        ["chronicles", "status"],
        ["chronicles", "pause"],
        ["chronicles", "stop"],
        ["chronicles", "verify"],
        ["chronicles", "evaluate"],
        ["chronicles", "probe"],
        ["live"],
        ["replay"],
        ["doctor"],
        ["providers"],
    ]
    for c in cmds:
        try:
            r = subprocess.run(
                [str(exe), *c, "--help"],
                capture_output=True,
                text=True,
                timeout=120,
                cwd=ROOT,
                check=False,
                env={**__import__("os").environ, "COLUMNS": "100", "NO_COLOR": "1", "TERM": "dumb"},
            )
            txt = r.stdout
        except Exception as e:
            txt = f"(not captured: {e})"
        txt, _ = redact(txt)
        helps[" ".join(["ethosutra", *c])] = re.sub(r"\x1b\[[0-9;]*m", "", txt)
    dump(
        rep / "cli-help.json", {"source": "ethosutra <command> --help, captured by the export pipeline", "help": helps}
    )


# -------------------------------------------------------------------------------------------- privacy
PRIVATE = [
    re.compile(r"[A-Za-z]:\\\\Users\\\\|[A-Za-z]:/Users/|/home/[a-z]"),
    # the local account name, read at run time rather than written here (skipped if too short to be distinctive)
    *([re.compile(re.escape(_u), re.I)] if len(_u := __import__("getpass").getuser()) >= 4 else []),
    re.compile(r"thread_id|client_warnings|tokens_cached|auth\.json|api[_-]?key|sk-[A-Za-z0-9]{8}"),
    re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}"),
    re.compile(r"Ethosutra[-]backups"),
    re.compile(r"ChatGPT\s(?:Plus|Pro|Team|Business|Enterprise|Go)\b"),
]


def audit() -> list[str]:
    problems = []
    for p in OUT.rglob("*"):
        if not p.is_file() or p.suffix not in (".json", ".md"):
            continue
        text = p.read_text(encoding="utf-8")
        for rx in PRIVATE:
            for m in rx.finditer(text):
                ctx = text[max(0, m.start() - 40) : m.end() + 40].replace("\n", " ")
                problems.append(f"{p.relative_to(OUT)}: {rx.pattern[:30]} ... {ctx}")
                break
    return problems


# ---------------------------------------------------------------------------------------------- main
def main() -> None:
    only = sys.argv[1:]
    OUT.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    atlas = export_atlas()
    print("atlas", atlas["atlas_hash"][:12], "verified for", len(atlas["verified_against"]), "runs")
    export_curricula()
    print("curricula")
    research = export_research()
    print("research", research)
    export_reproduction()
    print("reproduction")
    runs = [r for r in RUNS if not only or r in only]
    results = []
    with ProcessPoolExecutor(max_workers=min(5, len(runs))) as ex:
        for res in ex.map(export_run, runs):
            print(res)
            results.append(res)
    # manifest with checksums
    files = []
    for p in sorted(OUT.rglob("*")):
        if p.is_file() and p.name != "manifest.json":
            files.append({"path": p.relative_to(OUT).as_posix(), "bytes": p.stat().st_size, "sha256": sha256_file(p)})
    sources = {}
    for run in RUNS:
        d = RUNS_DIR / run
        db = ro(run)
        last = db.execute("SELECT seq, h FROM events ORDER BY seq DESC LIMIT 1").fetchone()
        sources[run] = {
            "archive": f"artifacts/runs/v3/{run}/archive.sqlite",
            "events": last[0],
            "chain_head": last[1],
            "checksums_sha256": sha256_file(d / "checksums.sha256") if (d / "checksums.sha256").exists() else None,
        }
        db.close()
    manifest = {
        "schema_version": SCHEMA_VERSION,
        "dataset": "Ethosutra Season One public website data",
        "generated_at": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "generator": "website/pipeline/export_site_data.py",
        "code_version": {
            "git_head": git("rev-parse", "--short", "HEAD"),
            "season_one_tag": git("rev-parse", "--short", "season-one^{commit}"),
        },
        "runs": {run: {**RUNS[run]} for run in RUNS},
        "sources": sources,
        "redaction_policy": [
            "No provider metadata (thread ids, client warnings, token counts, account or allowance records).",
            "No run-manifest environment or provider-limit records; only commits, fingerprints and hashes.",
            "Absolute local paths in copied documents are replaced by placeholders.",
            "Model replies are in-world text only: reflections, beliefs, policies and institution proposals.",
            "The local worlds' templated memories are omitted (they restate recorded events).",
        ],
        "files": files,
    }
    dump(OUT / "manifest.json", manifest)
    problems = audit()
    print("privacy audit:", "clean" if not problems else f"{len(problems)} findings")
    for p in problems[:40]:
        print("  ", p)
    total = sum(f["bytes"] for f in files)
    print(f"done in {time.time() - t0:.0f}s, {len(files)} files, {total / 1e6:.1f} MB")
    if problems:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
