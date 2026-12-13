"""Run validation report (MasterPrompt §29-§30, Stages B-D acceptance evidence).

Descriptive, per-society statistics computed only from a run's recorded history
(events, inference log, daily stats, manifest). Nothing here scores or ranks
treatments; it answers "did the machinery work and what did agents actually do?":

* cognition — decisions per agent-day, LLM vs fallback, first-attempt validity,
  retries, plan lengths, requested action types, rejected steps and reasons;
* survival — deaths by cause, end-of-run health/hunger/thirst/energy;
* activity — completed actions by kind and their success rate;
* social — messages (talk/teaching), distinct speaker->listener pairs, gifts,
  exchange offers, groups, proposals and votes;
* memory and beliefs — memories by kind, beliefs by origin/status, revisions,
  passages cited;
* inference — calls, validity, tokens and latency by purpose;
* samples — a few raw reasonings, messages and beliefs for qualitative reading.

The treatment mapping is read from the researcher-only manifest and attached to
each society's section for the report reader; it is never fed back to the engine.
"""

from __future__ import annotations

import json
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

from ethosutra.persistence.store import SQLiteEventStore

SAMPLES = 4


def _mean(xs: list[float]) -> float | None:
    return round(sum(xs) / len(xs), 3) if xs else None


def _society_report(store: SQLiteEventStore, sid: str, ticks_per_day: int) -> dict[str, Any]:
    c: Counter[str] = Counter()
    founders: set[str] = set()
    deaths: Counter[str] = Counter()
    policies: Counter[str] = Counter()
    plan_lens: list[int] = []
    requested: Counter[str] = Counter()
    rejected: Counter[str] = Counter()
    completed: Counter[str] = Counter()
    completed_ok: Counter[str] = Counter()
    msgs: Counter[str] = Counter()
    pairs: set[tuple[str, str]] = set()
    memories: Counter[str] = Counter()
    beliefs_origin: Counter[str] = Counter()
    beliefs_status: Counter[str] = Counter()
    revisions: Counter[str] = Counter()
    stances: Counter[str] = Counter()
    syntheses: dict[str, set[str]] = defaultdict(set)
    cited: set[str] = set()
    decisions_by_agent: Counter[str] = Counter()
    ate: Counter[str] = Counter()
    drank: Counter[str] = Counter()
    samples: dict[str, list[Any]] = defaultdict(list)
    last_tick = 0
    for ev in store.iter_events(sid):
        c[ev.type] += 1
        last_tick = max(last_tick, ev.tick)
        p = ev.payload
        if ev.type == "agent_created":
            founders.add(str(ev.actor or p.get("agent", {}).get("id")))
        elif ev.type == "agent_died":
            deaths[str(p.get("cause"))] += 1
        elif ev.type == "consumed":
            ate[str(ev.actor)] += 1
        elif ev.type == "drank":
            drank[str(ev.actor)] += 1
        elif ev.type == "decision_made":
            pol = str(p.get("policy", ""))
            if pol.endswith(":fallback"):
                policies["fallback"] += 1  # model output unusable after retries -> neutral fallback
            elif pol == "budget_exhausted":
                policies["daily_cap_rest"] += 1  # engine rest after the per-day decision cap
            elif pol.startswith("llm"):
                policies["llm"] += 1
            else:
                policies[pol] += 1
            decisions_by_agent[str(ev.actor)] += 1
            plan = p.get("plan") or []
            plan_lens.append(len(plan))
            requested.update(str(s.get("type")) for s in plan)
            if p.get("reasoning") and len(samples["reasoning"]) < SAMPLES and not pol.endswith(":fallback"):
                samples["reasoning"].append({"agent": ev.actor, "tick": ev.tick, "text": p["reasoning"][:400]})
        elif ev.type == "action_rejected":
            rejected[str(p.get("reason", ""))[:70]] += 1
        elif ev.type == "action_completed":
            kind = str(p.get("kind"))
            completed[kind] += 1
            if (p.get("outcome") or {}).get("ok", True):
                completed_ok[kind] += 1
        elif ev.type == "message_sent":
            msgs[str(p.get("kind", "talk"))] += 1
            for r in p.get("recipients", []):
                pairs.add((str(ev.actor), str(r)))
            if len(samples["messages"]) < SAMPLES:
                samples["messages"].append({"agent": ev.actor, "kind": p.get("kind"), "text": str(p.get("text"))[:240]})
        elif ev.type == "memory_recorded":
            memories[str((p.get("memory") or {}).get("kind"))] += 1
        elif ev.type == "belief_formed":
            b = p.get("belief") or {}
            beliefs_origin[str(b.get("origin"))] += 1
            beliefs_status[str(b.get("status"))] += 1
            cited.update(s for s in b.get("sources", []) if isinstance(s, str))
            if b.get("origin") == "education":
                if p.get("stance"):
                    stances[str(p["stance"])] += 1  # passage study (a "reject" stance is held as a counter-belief)
                else:
                    syntheses[str(ev.actor)].add(str(b.get("statement")))  # outlook synthesis
            if len(samples["beliefs"]) < SAMPLES:
                samples["beliefs"].append(
                    {
                        "agent": ev.actor,
                        "origin": b.get("origin"),
                        "status": b.get("status"),
                        "statement": str(b.get("statement"))[:240],
                    }
                )
        elif ev.type == "belief_revised":
            revisions[str(p.get("status"))] += 1
    days = max(1, (last_tick + 1) // ticks_per_day)

    n_dec = sum(policies.values())
    stats = store.daily_stats(sid)
    end = {k: v for k, v in stats[-1].items() if k not in ("society",)} if stats else {}
    sampled = [s for s in stats if s.get("alive")]
    agent_days = sum(int(s["alive"]) for s in sampled)
    damage_days = sum(int(s.get("agents_in_need_damage") or 0) for s in sampled)
    return {
        "founders": len(founders),
        "simulated_days": round((last_tick + 1) / ticks_per_day, 2),
        "events": sum(c.values()),
        "survival": {
            "deaths": sum(deaths.values()),
            "death_causes": dict(deaths),
            # share of daily agent samples with hunger and thirst below the health-damage thresholds
            "need_safe_agent_day_rate": round(1 - damage_days / agent_days, 3) if agent_days else None,
            "max_hunger_sampled": max((s.get("max_hunger") or 0 for s in sampled), default=None),
            "max_thirst_sampled": max((s.get("max_thirst") or 0 for s in sampled), default=None),
            "eat_events_per_founder_day": round(sum(ate.values()) / max(1, len(founders)) / days, 2),
            "drink_events_per_founder_day": round(sum(drank.values()) / max(1, len(founders)) / days, 2),
            "founders_never_ate": len(founders - set(ate)),
            "founders_never_drank": len(founders - set(drank)),
            "end_of_run": {k: end.get(k) for k in sorted(end) if not isinstance(end.get(k), dict | list)},
        },
        "cognition": {
            "decisions": n_dec,
            "decisions_per_agent_day": round(n_dec / max(1, len(founders)) / days, 2),
            "by_policy": dict(policies),
            "fallback_rate": round(policies.get("fallback", 0) / max(1, n_dec), 3),
            "daily_cap_rate": round(policies.get("daily_cap_rest", 0) / max(1, n_dec), 3),
            "mean_plan_steps": _mean([float(x) for x in plan_lens]),
            "requested_action_types": dict(requested.most_common()),
            "rejected_steps": sum(rejected.values()),
            "rejection_reasons": dict(rejected.most_common(8)),
            "interrupted_actions": c.get("action_interrupted", 0),
            "agents_without_decisions": sorted(founders - set(decisions_by_agent)),
        },
        "activity": {
            "completed": dict(completed.most_common()),
            "success_rate": {k: round(completed_ok[k] / v, 3) for k, v in completed.most_common()},
            "structures_completed": c.get("structure_completed", 0),
            "harvests": c.get("plot_harvested", 0),
        },
        "social": {
            "messages": dict(msgs),
            "speaker_listener_pairs": len(pairs),
            "gifts": c.get("transferred", 0),
            "offers_created": c.get("offer_created", 0),
            "offers_resolved": c.get("offer_resolved", 0),
            "groups_formed": c.get("group_formed", 0),
            "proposals": c.get("proposal_created", 0),
            "votes": c.get("vote_cast", 0),
        },
        "memory_beliefs": {
            "memories": dict(memories.most_common()),
            "beliefs_formed_by_origin": dict(beliefs_origin),
            "beliefs_formed_by_status": dict(beliefs_status),
            "belief_revisions": dict(revisions),
            "education_stances": dict(stances),
            "founders_with_synthesis": len(syntheses),
            "distinct_synthesis_statements": len({s for v in syntheses.values() for s in v}),
            "passages_cited": len(cited),
        },
        "samples": dict(samples),
    }


def _inference_report(store: SQLiteEventStore) -> dict[str, Any]:
    by: dict[tuple[str, str], dict[str, Any]] = {}
    for rec in store.iter_inference():
        key = (str(rec["society"]), str(rec["purpose"]))
        d = by.setdefault(key, {"calls": 0, "valid": 0, "retries": 0, "tokens_in": [], "tokens_out": [], "lat": []})
        d["calls"] += 1
        d["valid"] += int(bool(rec["valid"]))
        d["retries"] += int(int(rec["attempt"]) > 0)
        d["tokens_in"].append(float(rec["tokens_in"] or 0))
        d["tokens_out"].append(float(rec["tokens_out"] or 0))
        d["lat"].append(float(rec["latency_ms"] or 0))
    out: dict[str, Any] = {}
    for (sid, purpose), d in sorted(by.items()):
        out.setdefault(sid, {})[purpose] = {
            "calls": d["calls"],
            "valid_rate": round(d["valid"] / d["calls"], 3),
            "retry_calls": d["retries"],
            "mean_tokens_in": _mean(d["tokens_in"]),
            "mean_tokens_out": _mean(d["tokens_out"]),
            "max_tokens_out": max(d["tokens_out"]),
            "mean_latency_ms": _mean(d["lat"]),
        }
    return out


def validation_report(run_dir: Path) -> dict[str, Any]:
    run_dir = Path(run_dir)
    manifest = json.loads((run_dir / "manifest.json").read_text("utf-8"))
    store = SQLiteEventStore(run_dir / "events.sqlite", read_only=True)
    try:
        cfg_tpd = int(manifest.get("ticks_per_day") or 24)
        mapping = {a["society_id"]: a for a in manifest.get("societies", [])}
        societies = {}
        for sid in store.societies():
            rep = _society_report(store, sid, cfg_tpd)
            a = mapping.get(sid, {})
            rep["treatment"] = a.get("treatment")
            rep["label"] = a.get("label")
            societies[sid] = rep
        return {
            "schema": "ethosutra.validation_report/1",
            "run_id": manifest.get("run_id"),
            "status": manifest.get("status"),
            "engineering_test_data": manifest.get("engineering_test_data"),
            "usage_total": manifest.get("usage_total", manifest.get("usage")),
            "societies": societies,
            "inference": _inference_report(store),
        }
    finally:
        store.close()


def _fmt(v: Any) -> str:
    if v is None:
        return "—"
    if isinstance(v, float):
        return f"{v:.3g}"
    return str(v)


ROWS: tuple[tuple[str, str, str], ...] = (
    ("", "founders", "Founders"),
    ("", "simulated_days", "Simulated days"),
    ("survival", "deaths", "Deaths"),
    ("survival", "need_safe_agent_day_rate", "Need-safe agent-days"),
    ("survival", "founders_never_drank", "Founders never drank"),
    ("cognition", "decisions", "Decisions"),
    ("cognition", "decisions_per_agent_day", "Decisions / agent-day"),
    ("cognition", "fallback_rate", "Fallback rate"),
    ("cognition", "daily_cap_rate", "Daily-cap rest rate"),
    ("cognition", "mean_plan_steps", "Mean plan steps"),
    ("cognition", "rejected_steps", "Rejected steps"),
    ("activity", "structures_completed", "Structures completed"),
    ("activity", "harvests", "Harvests"),
    ("social", "speaker_listener_pairs", "Speaker-listener pairs"),
    ("social", "gifts", "Gifts"),
    ("social", "offers_created", "Exchange offers"),
    ("social", "groups_formed", "Groups formed"),
    ("social", "proposals", "Proposals"),
    ("memory_beliefs", "founders_with_synthesis", "Founders with synthesis"),
    ("memory_beliefs", "passages_cited", "Passages cited"),
)


def render_markdown(rep: dict[str, Any]) -> str:
    """Human-readable experiment report: facts only, no interpretation of treatment differences."""
    socs = rep["societies"]
    sids = sorted(socs)
    lines = [
        f"# Experiment report — {rep.get('run_id')}",
        "",
        f"- Status: **{rep.get('status')}**",
        f"- Engineering test data: **{rep.get('engineering_test_data')}**"
        + (" (mock/scripted/random output — not agent behaviour)" if rep.get("engineering_test_data") else ""),
        f"- Inference usage (all sessions): `{json.dumps(rep.get('usage_total') or {}, sort_keys=True)[:400]}`",
        "",
        "Generated from the recorded history by `ethosutra report`; descriptive only. With few founders and a",
        "short horizon, differences between societies are anecdotal unless they exceed the control-vs-control",
        "difference of a matched replicate.",
        "",
        "| Metric | " + " | ".join(f"{s} ({socs[s].get('label') or socs[s].get('treatment')})" for s in sids) + " |",
        "| --- | " + " | ".join("---" for _ in sids) + " |",
    ]
    for sec, key, label in ROWS:
        vals = [socs[s].get(key) if not sec else socs[s].get(sec, {}).get(key) for s in sids]
        lines.append(f"| {label} | " + " | ".join(_fmt(v) for v in vals) + " |")
    lines += ["", "## Education stances", ""]
    for s in sids:
        lines.append(f"- {s}: {socs[s]['memory_beliefs'].get('education_stances') or {}}")
    lines += ["", "## Inference by purpose", ""]
    for s in sids:
        for purpose, d in sorted((rep.get("inference") or {}).get(s, {}).items()):
            lines.append(
                f"- {s} / {purpose}: {d['calls']} calls, valid {_fmt(d['valid_rate'])}, "
                f"mean tokens in/out {_fmt(d['mean_tokens_in'])}/{_fmt(d['mean_tokens_out'])}"
            )
    lines += ["", "## Samples (verbatim, truncated)", ""]
    for s in sids:
        for kind, items in socs[s].get("samples", {}).items():
            for it in items[:2]:
                text = str(it.get("text") or it.get("statement") or "").replace("\n", " ")
                lines.append(f"- {s} · {kind} · {it.get('agent')}: “{text[:220]}”")
    return "\n".join(lines) + "\n"
