"""Estimate the inference load (and, given a benchmark, the GPU wall time) of an experiment config.

The engine is run locally with the mock policy, which yields the real decision-round structure: how
many agents need a decision in each round of each tick across all societies. Education and reflection
call counts follow from the config. With ``--bench job_report.json --model NAME`` a round of k requests
is costed like the provider runs it: k rows are cut into even batches, at least one per replica, and
replicas run concurrently. Batch latency is interpolated from the measured throughput sweep.

This is a planning estimate, not a measurement:
- Mock plans are not LLM plans. Decisions per agent-day depend on plan length; ``--steps-ratio``
  scales the decision count by mock_steps / llm_steps when the benchmark's mean plan steps are known.
- Prompts in the run grow with memories; the sweep used benchmark prompts.

uv run python scripts/estimate_load.py configs/legacy/kaggle/pilot-d-001.yaml \
    --bench artifacts/remote/bench-001/output/job_report.json --model Qwen3-4B-Instruct-2507
"""

from __future__ import annotations

import argparse
import itertools
import json
import math
import sqlite3
import sys
import tempfile
from collections import Counter
from pathlib import Path
from typing import Any

from ethosutra.cognition.policy import MockCognition
from ethosutra.experiments.config import ExperimentConfig
from ethosutra.experiments.factory import build_heritage
from ethosutra.experiments.runner import ExperimentRunner
from ethosutra.simulation.engine import Decision, DecisionRequest, SocietySimulation


class _CountingMock(MockCognition):
    def __init__(self) -> None:
        super().__init__()
        self.rounds: list[int] = []
        self.educated = 0
        self.reflection_rounds: list[int] = []

    def educate(self, sims: dict[str, SocietySimulation], curricula: dict[str, Any]) -> None:
        self.educated = sum(len(sims[sid].state.living_agents()) for sid in sims if curricula.get(sid) is not None)

    def decide(self, sims: dict[str, SocietySimulation], requests: list[DecisionRequest]) -> list[Decision]:
        self.rounds.append(len(requests))
        return super().decide(sims, requests)

    def reflect(self, sims: dict[str, SocietySimulation], targets: list[tuple[str, str]]) -> None:
        self.reflection_rounds.append(len(targets))


def simulate_load(cfg: ExperimentConfig, work: Path) -> dict[str, Any]:
    mock_cfg = cfg.model_copy(
        update={
            "id": f"{cfg.id}-load"[:63],
            "engineering_test_data": True,
            "cognition": cfg.cognition.model_copy(update={"policy": "mock"}),
        }
    )
    policy = _CountingMock()
    runner = ExperimentRunner(mock_cfg, work, policy, heritage=build_heritage(mock_cfg), echo=False)
    runner.create()
    result = runner.run()
    con = sqlite3.connect(work / "events.sqlite")
    rows = con.execute("SELECT payload FROM events WHERE type='decision_made'")
    steps = [len(json.loads(p)["plan"]) for (p,) in rows]
    deaths = con.execute("SELECT COUNT(*) FROM events WHERE type='agent_died'").fetchone()[0]
    con.close()
    founders = cfg.founders_per_society * len(cfg.societies)
    edu = cfg.cognition.education
    return {
        "status": result.status,
        "days": result.days,
        "founders": founders,
        "mock_deaths": deaths,
        "decision_rounds": len(policy.rounds),
        "decisions": sum(policy.rounds),
        "decisions_per_agent_day": round(sum(policy.rounds) / max(1, founders * result.days), 2),
        "mock_mean_plan_steps": round(sum(steps) / max(1, len(steps)), 2),
        "round_size_quantiles": _quantiles(policy.rounds),
        "round_size_histogram": dict(sorted(Counter(policy.rounds).items())),
        "education_calls": policy.educated * edu.passages_per_founder if edu.enabled else 0,
        "synthesis_calls": policy.educated if edu.enabled and edu.synthesis else 0,
        "reflection_rounds": policy.reflection_rounds,
        "_rounds": policy.rounds,
    }


def _quantiles(xs: list[int]) -> dict[str, int]:
    if not xs:
        return {}
    s = sorted(xs)
    return {f"p{q}": s[min(len(s) - 1, int(q / 100 * len(s)))] for q in (10, 50, 90, 99)} | {"max": s[-1]}


def batch_latency(bench_model: dict[str, Any], replicas: int) -> list[tuple[int, float]]:
    """(rows, seconds per batch on one replica) from the throughput sweep."""
    pts = []
    for t in bench_model.get("throughput", []):
        if not t.get("batches"):
            continue
        waves = math.ceil(t["batches"] / replicas)
        pts.append((math.ceil(t["sequences"] / t["batches"]), t["seconds"] / waves))
    return sorted(pts)


def t_of(pts: list[tuple[int, float]], rows: int) -> float:
    if rows <= pts[0][0]:
        return pts[0][1]  # conservative: small batches are costed like the smallest measured one
    for (r0, t0), (r1, t1) in itertools.pairwise(pts):
        if rows <= r1:
            return t0 + (t1 - t0) * (rows - r0) / (r1 - r0)
    r, t = pts[-1]
    return t * rows / r


def round_seconds(k: int, cap: int, replicas: int, pts: list[tuple[int, float]]) -> float:
    if k <= 0:
        return 0.0
    n_batches = max(math.ceil(k / cap), min(k, replicas))
    rows = math.ceil(k / n_batches)
    return math.ceil(n_batches / replicas) * t_of(pts, rows)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("config", type=Path)
    ap.add_argument("--bench", type=Path)
    ap.add_argument("--model")
    ap.add_argument("--batch-size", type=int, help="defaults to the config's model.batch_size")
    ap.add_argument("--llm-steps", type=float, help="LLM mean plan steps (defaults to the benchmark's)")
    a = ap.parse_args()
    cfg = ExperimentConfig.from_yaml(a.config)
    with tempfile.TemporaryDirectory() as td:
        load = simulate_load(cfg, Path(td) / "run")
    rounds = load.pop("_rounds")
    out: dict[str, Any] = {"config": str(a.config), "load": load}
    if a.bench:
        rep = json.loads(a.bench.read_text("utf-8"))
        m = rep["models"][a.model]
        replicas = len(cfg.cognition.model.devices)
        cap = a.batch_size or cfg.cognition.model.batch_size
        pts = batch_latency(m, replicas)
        d = m.get("validity", {}).get("decision", {})
        llm_steps = a.llm_steps or d.get("mean_plan_steps")
        # Shorter LLM plans mean more decisions: scale every round's size by mock/llm plan steps.
        scale = (load["mock_mean_plan_steps"] / llm_steps) if llm_steps else 1.0
        retry = 1.0 + (1.0 - float(d.get("parse_ok_rate", 1.0)))  # one retry per parse failure
        dec_s = sum(round_seconds(math.ceil(k * scale), cap, replicas, pts) for k in rounds) * retry
        edu_s = round_seconds(load["education_calls"], cap, replicas, pts) + round_seconds(
            load["synthesis_calls"], cap, replicas, pts
        )
        refl_s = sum(round_seconds(k, cap, replicas, pts) for k in load["reflection_rounds"])
        load_s = m.get("provider", {}).get("load_seconds") or 0.0
        total = dec_s + edu_s + refl_s + load_s
        out["estimate"] = {
            "model": a.model,
            "replicas": replicas,
            "batch_size": cap,
            "batch_latency_points": pts,
            "plan_step_scale": round(scale, 3),
            "retry_factor": round(retry, 3),
            "decision_seconds": round(dec_s),
            "education_seconds": round(edu_s),
            "reflection_seconds": round(refl_s),
            "model_load_seconds": load_s,
            "total_seconds": round(total),
            "gpu_hours_with_session_overhead": round((total + 300) / 3600, 3),
        }
    json.dump(out, sys.stdout, indent=1)
    print()


if __name__ == "__main__":
    main()
