"""Bounded genuine-inference probe of the V3 life-situation path (engineering readiness, not an experiment).

Loads a checkpoint of a local V3 run into a throwaway in-memory world, gives it the cognition settings of an
experiment config, raises one situation per external category on real persons (each in its own region, so the
month slot never blocks), and resolves them with the production router and Codex caller. The production code
then builds the prompts, calls the tier the score selects, and parses, validates and applies each reply. Nothing
is written to any run archive. The report keeps every raw reply.

    uv run python scripts/v3_life_probe.py artifacts/runs/v3/v3-genesis-local --year 10 \
        --config configs/experiments/v3-chronicles.yaml --out research/reports/v3-life-path-probe.json
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path
from typing import Any

from ethosutra.v3.analysis import _world_at
from ethosutra.v3.archive import Archive
from ethosutra.v3.config import ExperimentV3Config, load_config
from ethosutra.v3.manas import Router
from ethosutra.v3.runner import CodexCaller
from ethosutra.v3.society import template_proposal


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("run_dir", type=Path)
    ap.add_argument("--year", type=int, default=10)
    ap.add_argument("--config", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args()

    a = Archive(args.run_dir / "archive.sqlite", readonly=True)
    world_cfg = ExperimentV3Config.model_validate((a.get_meta("manifest") or {})["config"])
    cog = load_config(str(args.config)).cognition.model_copy(update={"laya_enabled": False})
    cfg = world_cfg.model_copy(update={"cognition": cog})
    times = [t for t in a.checkpoint_times() if t <= (args.year - 1) * 360 + 1]
    ck = a.checkpoint(times[-1])
    assert ck is not None
    w = _world_at(cfg, ck[1])
    s = w.state

    def adults(region: int) -> list[Any]:
        return [p for p in s.alive() if p.region == region and w.age_days(p) >= 18 * 360 and p.policy]

    settlements = sorted(s.settlements)
    cases: list[tuple[int, str, dict[str, int], dict[str, Any]]] = [
        (0, "famine", {"stakes": 70, "novelty": 30}, {}),
        (1, "coming_of_age", {"stakes": 45, "novelty": 40}, {"role_model": None}),
        (2, "institution", {"stakes": 60, "novelty": 60}, {}),
        (3, "leadership", {"stakes": 60, "novelty": 50}, {}),
        (4, "conflict", {"stakes": 80, "novelty": 60}, {}),
        (5, "contact", {"stakes": 75, "novelty": 95}, {"via": "pass"}),
    ]
    before: dict[str, Any] = {}
    for region, cat, feats, ctx0 in cases:
        p = adults(region)[0]
        ctx = dict(ctx0)
        if cat == "famine" and p.household:
            ctx = {"household": p.household}
        if cat in ("conflict", "contact"):
            other = [k for k in settlements if s.settlements[k].region != region] or settlements
            ctx = {**ctx, ("raiders" if cat == "conflict" else "other_settlement"): other[0]}
        cands = [template_proposal(w, p)] if cat == "institution" else None
        before[p.pid] = json.loads(json.dumps(p.policy))
        w.raise_situation(p, cat, feats, ctx, candidates=cands)

    records: list[dict[str, Any]] = []
    caller = CodexCaller(cfg, Path.cwd())
    router = Router(cfg, caller=caller, on_decision=records.append)
    t0 = time.time()
    router.resolve(w, list(w.situations))
    rows = []
    for d in records:
        p = s.persons[d["person"]]
        rows.append(
            {
                "category": d["category"],
                "score": d["score"],
                "tier": d["tier"],
                "layer": d.get("layer"),
                "model": d.get("model"),
                "error": d.get("error"),
                "parsed": d.get("data") is not None,
                "applied": d.get("applied"),
                "validation_error": d.get("validation_error"),
                "tokens": d.get("tokens"),
                "latency_ms": d.get("latency_ms"),
                "policy_changed": p.policy != before.get(p.pid),
                "raw_reply": d.get("text"),
            }
        )
    report = {
        "engineering_test_data": True,
        "purpose": "bounded probe of the V3 life-situation path with genuine inference; not an experiment",
        "world": {"run": args.run_dir.name, "checkpoint_t": times[-1], "seed": world_cfg.seed},
        "cognition_config": str(args.config),
        "requests": caller.sent,
        "wall_s": round(time.time() - t0, 1),
        "router_stats": router.stats,
        "situations": rows,
        "scores_expected": {r["category"]: r["score"] for r in rows},
    }
    args.out.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    for r in rows:
        print(
            f"{r['category']:14s} score {r['score']:3d} tier {r['tier']!s:6s} layer {r['layer']!s:9s} "
            f"parsed {r['parsed']!s:5s} applied {r['applied']!s:5s} err {r['error'] or r['validation_error']}"
        )
    print("requests", caller.sent, "router", router.stats)


if __name__ == "__main__":
    main()
