"""Side-by-side profile of finished V3 runs (researcher only: it reads the treatment of each region).

For each run, reads ``evaluation/outcomes.json`` (written by ``ethosutra chronicles evaluate``), counts
unions and conflict events per region in the archive, and reads the policies held at the final checkpoint.
For each measure it then gives the spread across the six regions (min, max, coefficient of variation),
so that a run's regional differences can be set against the null model's (protocol v3-chronicles §5).
Descriptive only: one history per region, no significance tests.

    uv run python scripts/v3_compare.py v3-chronicles-002 v3-chronicles-local v3-null-local \
        --out research/reports/v3-chronicles-comparison.json
"""

from __future__ import annotations

import argparse
import json
import sqlite3
import statistics
import zlib
from collections import Counter
from pathlib import Path
from typing import Any

RUNS = Path("artifacts/runs/v3")
YEAR = 360
REPRODUCTIVE = (16 * YEAR, 45 * YEAR)
HUNGER_CAUSES = ("starvation", "hunger")
POLICY_FIELDS = ("honesty", "share_neighbors", "share_strangers", "food_reserve_days")

MEASURES = [
    ("population", "population at the end of the horizon"),
    ("births", "births"),
    ("deaths", "deaths"),
    ("hunger_deaths", "deaths from starvation or hunger"),
    ("max_generation", "deepest generation"),
    ("discoveries", "technologies discovered"),
    ("institutions", "institutions founded"),
    ("unions", "unions formed"),
    ("trades", "trade exchanges"),
    ("raids", "raids"),
    ("honesty", "mean honesty (policy, 0-10)"),
    ("share_neighbors", "mean sharing with neighbours (0-10)"),
    ("share_strangers", "mean sharing with strangers (0-10)"),
    ("food_reserve_days", "mean food reserve (days)"),
    ("not_seeking_partner", "unpartnered adults 16-45 not seeking a partner (%)"),
]


def _mean(xs: list[int]) -> float | None:
    return round(sum(xs) / len(xs), 2) if xs else None


def archive_counts(db: sqlite3.Connection) -> dict[int, Counter[str]]:
    """Unions by the region of the first partner; raids by the attackers' region."""
    out: dict[int, Counter[str]] = {}
    for region, typ, n in db.execute(
        "SELECT region, type, COUNT(*) FROM events WHERE type='union.formed' OR type LIKE 'conflict.%' GROUP BY 1, 2"
    ):
        key = "unions" if typ == "union.formed" else ("raids" if typ == "conflict.raid" else typ)
        out.setdefault(int(region), Counter())[key] += int(n)
    return out


def final_policies(db: sqlite3.Connection) -> dict[str, dict[str, float | None]]:
    """Mean policy fields of living adults at the last checkpoint, by home region of the person id."""
    t, blob = db.execute("SELECT t, state FROM checkpoints ORDER BY t DESC LIMIT 1").fetchone()
    state = json.loads(zlib.decompress(blob).decode("utf-8"))
    persons = state["persons"].values() if isinstance(state["persons"], dict) else state["persons"]
    acc: dict[str, dict[str, list[int]]] = {}
    for p in persons:
        if not p["alive"] or t - p["birth_t"] < REPRODUCTIVE[0]:
            continue
        region = p["pid"].split("-")[0]
        a = acc.setdefault(region, {k: [] for k in (*POLICY_FIELDS, "single")})
        pol = p.get("policy") or {}
        for k in POLICY_FIELDS:
            if k in pol:
                a[k].append(int(pol[k]))
        if REPRODUCTIVE[0] <= t - p["birth_t"] <= REPRODUCTIVE[1] and not p.get("partner"):
            a["single"].append(0 if pol.get("seek_partner") is False else 1)
    out: dict[str, dict[str, float | None]] = {}
    for region, a in acc.items():
        single = a.pop("single")
        out[region] = {k: _mean(v) for k, v in a.items()}
        out[region]["not_seeking_partner"] = round(100 * single.count(0) / len(single), 1) if single else None
    return out


def profile(run: str) -> dict[str, Any]:
    d = RUNS / run
    evaluation = json.loads((d / "evaluation" / "outcomes.json").read_text(encoding="utf-8"))
    outcomes, end_state = evaluation["outcomes"]["regions"], evaluation["end_state"]
    db = sqlite3.connect(f"file:{d / 'archive.sqlite'}?mode=ro", uri=True)
    counts = archive_counts(db)
    policies = final_policies(db)
    regions: dict[str, dict[str, Any]] = {}
    for rk in sorted(outcomes):
        o = outcomes[rk]
        c = counts.get(int(rk[1:]) - 1, Counter())
        deaths = o["deaths_by_cause"]
        regions[rk] = {
            "treatment": o["treatment"],
            "population": end_state[rk]["population"],  # at the final checkpoint (end of the horizon)
            "births": o["births"],
            "deaths": sum(deaths.values()),
            "hunger_deaths": sum(deaths.get(k, 0) for k in HUNGER_CAUSES),
            "max_generation": o["max_generation"],
            "discoveries": len(o["discoveries"]),
            "institutions": len(o["institutions"]),
            "unions": c["unions"],
            "trades": o["exchanges"].get("trade", 0),
            "raids": c["raids"],
            **policies.get(rk, {}),
        }
    spread: dict[str, dict[str, float | None]] = {}
    for key, _ in MEASURES:
        xs = [r[key] for r in regions.values() if r.get(key) is not None]
        mean = statistics.fmean(xs) if xs else 0.0
        spread[key] = {
            "min": min(xs) if xs else None,
            "max": max(xs) if xs else None,
            "mean": round(mean, 2),
            "cv": round(statistics.pstdev(xs) / mean, 2) if xs and mean else None,
        }
    return {"run": run, "regions": regions, "spread": spread}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("runs", nargs="+", help="run ids under artifacts/runs/v3")
    ap.add_argument("--out", type=Path, help="write the JSON here as well as printing it")
    args = ap.parse_args()
    result = {"measures": dict(MEASURES), "runs": [profile(r) for r in args.runs]}
    text = json.dumps(result, indent=2, ensure_ascii=False) + "\n"
    if args.out:
        args.out.write_text(text, encoding="utf-8")
    print(text, end="")


if __name__ == "__main__":
    main()
