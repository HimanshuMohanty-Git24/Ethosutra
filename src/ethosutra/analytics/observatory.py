"""Comparative observatory: protocol-v2 gates, descriptive comparison, anonymized evidence packs.

Everything here is computed from the recorded history (events, inference records, manifest); nothing is
estimated or interpreted. ``evaluate_run`` writes:

* ``gates.json`` — the gates of research/protocols/v2-cli-cognition.md §4, per society and overall;
* ``comparison.json`` / ``comparison.md`` — key metrics side by side for every society. With one universe
  and no control-vs-control pair there is **no noise floor**: differences are descriptive only;
* ``evidence/<society>.json`` and ``.md`` — anonymized evidence packs for the blinded qualitative review:
  neutral society ids, no treatment mapping, event ids for every quoted item;
* ``report.md`` — gates, comparison and caveats, for researchers (it names the treatments).
"""

from __future__ import annotations

import json
from collections import Counter
from pathlib import Path
from typing import Any

from ethosutra.analytics.validation import validation_report
from ethosutra.experiments.config import ExperimentConfig
from ethosutra.persistence.snapshot import replay_society
from ethosutra.persistence.store import SQLiteEventStore
from ethosutra.simulation.rules import Rules

PACK_DECISIONS = 30
PACK_MESSAGES = 60

KEY_METRICS: tuple[tuple[str, str], ...] = (
    ("survival", "deaths"),
    ("survival", "need_safe_agent_day_rate"),
    ("survival", "eat_events_per_founder_day"),
    ("survival", "drink_events_per_founder_day"),
    ("cognition", "decisions_per_agent_day"),
    ("cognition", "fallback_rate"),
    ("cognition", "mean_plan_steps"),
    ("cognition", "rejected_steps"),
    ("activity", "structures_completed"),
    ("activity", "harvests"),
    ("social", "speaker_listener_pairs"),
    ("social", "gifts"),
    ("social", "offers_created"),
    ("social", "offers_resolved"),
    ("social", "groups_formed"),
    ("social", "proposals"),
    ("social", "votes"),
)


def _gate(value: Any, ok: bool, threshold: str) -> dict[str, Any]:
    return {"value": value, "pass": bool(ok), "threshold": threshold}


def society_gates(rep: dict[str, Any], inference: dict[str, Any]) -> dict[str, Any]:
    cog, surv, soc, mem = rep["cognition"], rep["survival"], rep["social"], rep["memory_beliefs"]
    founders = max(1, int(rep["founders"]))
    dec_inf = inference.get("decision") or {}
    requested = sum((cog.get("requested_action_types") or {}).values())
    reject_share = round(cog["rejected_steps"] / requested, 3) if requested else None
    messages = sum((soc.get("messages") or {}).values())
    return {
        "decision_valid_rate": _gate(dec_inf.get("valid_rate"), (dec_inf.get("valid_rate") or 0) >= 0.85, ">= 0.85"),
        "fallback_rate": _gate(cog["fallback_rate"], cog["fallback_rate"] <= 0.05, "<= 0.05"),
        "everyone_decides": _gate(cog["agents_without_decisions"], not cog["agents_without_decisions"], "none"),
        "rejected_step_share": _gate(reject_share, reject_share is not None and reject_share <= 0.30, "<= 0.30"),
        "mean_plan_steps": _gate(cog["mean_plan_steps"], (cog["mean_plan_steps"] or 0) >= 1.5, ">= 1.5"),
        "need_safe_agent_day_rate": _gate(
            surv["need_safe_agent_day_rate"], (surv["need_safe_agent_day_rate"] or 0) >= 0.9, ">= 0.9"
        ),
        "everyone_drank": _gate(surv["founders_never_drank"], surv["founders_never_drank"] == 0, "0 never drank"),
        "everyone_ate": _gate(surv["founders_never_ate"], surv["founders_never_ate"] == 0, "0 never ate"),
        "messages_per_founder": _gate(round(messages / founders, 2), messages / founders >= 1, ">= 1"),
        "memories_recorded": _gate(sum(mem["memories"].values()), sum(mem["memories"].values()) > 0, "> 0"),
        "synthesis_distinct": _gate(
            [mem["distinct_synthesis_statements"], mem["founders_with_synthesis"]],
            mem["distinct_synthesis_statements"] == mem["founders_with_synthesis"],
            "distinct statements == founders with synthesis",
        ),
        "passages_cited": _gate(mem["passages_cited"], mem["passages_cited"] > 0, "> 0 (education societies)"),
    }


def _routine_stats(store: SQLiteEventStore, sid: str) -> dict[str, Any]:
    adopted = 0
    cycles = 0
    ended: Counter[str] = Counter()
    for ev in store.iter_events(sid):
        if ev.type == "routine_adopted":
            adopted += 1
        elif ev.type == "routine_cycle_started":
            cycles += 1
        elif ev.type == "routine_ended":
            ended[str(ev.payload.get("reason"))] += 1
    return {"adopted": adopted, "cycles_started": cycles, "ended_by_reason": dict(ended)}


def _evidence_pack(store: SQLiteEventStore, sid: str, ticks_per_day: int) -> dict[str, Any]:
    """Anonymized qualitative evidence for one society (neutral ids only, event seq for every item)."""
    decisions: list[dict[str, Any]] = []
    messages: list[dict[str, Any]] = []
    beliefs: list[dict[str, Any]] = []
    revisions: list[dict[str, Any]] = []
    institutions: list[dict[str, Any]] = []
    routines: list[dict[str, Any]] = []
    deaths: list[dict[str, Any]] = []
    gifts: Counter[tuple[str, str]] = Counter()
    names: dict[str, str] = {}
    for ev in store.iter_events(sid):
        p = ev.payload
        when = f"day {ev.tick // ticks_per_day + 1} {ev.tick % ticks_per_day:02d}:00"
        ref = {"event": ev.sseq, "when": when, "agent": ev.actor}
        if ev.type == "agent_created":
            a = p.get("agent") or {}
            names[str(a.get("id"))] = str(a.get("name"))
        elif ev.type == "decision_made" and p.get("reasoning") and not str(p.get("policy", "")).endswith("fallback"):
            decisions.append(
                {
                    **ref,
                    "goal": p.get("goal"),
                    "thought": str(p["reasoning"])[:400],
                    "plan": [s.get("type") for s in p.get("plan") or []],
                }
            )
        elif ev.type == "message_sent":
            messages.append({**ref, "kind": p.get("kind"), "to": p.get("recipients"), "text": str(p.get("text"))[:300]})
        elif ev.type == "belief_formed":
            b = p.get("belief") or {}
            beliefs.append(
                {
                    **ref,
                    "origin": b.get("origin"),
                    "status": b.get("status"),
                    "stance": p.get("stance"),
                    "statement": str(b.get("statement"))[:300],
                }
            )
        elif ev.type == "belief_revised":
            revisions.append(
                {
                    **ref,
                    "status": p.get("status"),
                    "statement": p.get("statement"),
                    "reason": str(p.get("reason") or "")[:300],
                }
            )
        elif ev.type in ("group_formed", "proposal_created", "proposal_resolved", "structure_dedicated"):
            institutions.append({**ref, "type": ev.type, "detail": json.dumps(p, sort_keys=True)[:400]})
        elif ev.type == "routine_adopted":
            r = p.get("routine") or {}
            routines.append({**ref, "name": r.get("name"), "steps": [s.get("type") for s in r.get("steps", [])]})
        elif ev.type == "transferred":
            gifts[(str(ev.actor), str(ev.target))] += 1
        elif ev.type == "agent_died":
            deaths.append({**ref, "cause": p.get("cause")})

    def spread(xs: list[dict[str, Any]], n: int) -> list[dict[str, Any]]:
        if len(xs) <= n:
            return xs
        step = len(xs) / n
        return [xs[int(i * step)] for i in range(n)]

    return {
        "society": sid,
        "individuals": names,
        "decisions_sample": spread(decisions, PACK_DECISIONS),
        "decisions_total": len(decisions),
        "messages": spread(messages, PACK_MESSAGES),
        "messages_total": len(messages),
        "beliefs": beliefs,
        "belief_revisions": revisions,
        "institutions": institutions,
        "routines": routines,
        "transfers": [{"from": a, "to": b, "count": n} for (a, b), n in gifts.most_common(30)],
        "deaths": deaths,
    }


def _pack_markdown(pack: dict[str, Any]) -> str:
    lines = [
        f"# Evidence pack — {pack['society']}",
        "",
        "Neutral society id; the curriculum is withheld. Cite items by event number (`#n`).",
        "",
        "## Individuals",
        "",
    ]
    lines += [f"- {k}: {v}" for k, v in sorted(pack["individuals"].items())]

    def belief(x: dict[str, Any]) -> str:
        stance = f"/{x['stance']}" if x.get("stance") else ""
        return f"[{x['origin']}/{x['status']}{stance}] {x['statement']}"

    def revision(x: dict[str, Any]) -> str:
        return f"[{x['status']}] {x.get('statement') or ''} — because: {x['reason']}"

    def decision(x: dict[str, Any]) -> str:
        return f"goal: {x['goal']}; thought: {x['thought']} → {', '.join(x['plan'])}"

    n_dec, n_msg = len(pack["decisions_sample"]), len(pack["messages"])
    sections: tuple[tuple[str, str, Any], ...] = (
        ("Beliefs formed", "beliefs", belief),
        ("Belief revisions", "belief_revisions", revision),
        (f"Decisions (sample of {n_dec} of {pack['decisions_total']})", "decisions_sample", decision),
        (
            f"Messages ({n_msg} of {pack['messages_total']})",
            "messages",
            lambda x: f"[{x['kind']} → {x['to']}] {x['text']}",
        ),
        ("Routines adopted", "routines", lambda x: f"{x['name']}: {', '.join(x['steps'])}"),
        ("Institutions", "institutions", lambda x: f"{x['type']}: {x['detail']}"),
        ("Deaths", "deaths", lambda x: f"cause: {x['cause']}"),
    )
    for title, key, fmt in sections:
        lines += ["", f"## {title}", ""]
        items = pack[key]
        lines += [f"- #{x['event']} {x['when']} {x.get('agent') or ''}: {fmt(x)}" for x in items] or ["- (none)"]
    lines += ["", "## Transfers (giver → receiver, count)", ""]
    lines += [f"- {t['from']} → {t['to']}: {t['count']}" for t in pack["transfers"]] or ["- (none)"]
    return "\n".join(lines) + "\n"


def evaluate_run(run_dir: Path, out_dir: Path, *, verify: bool = True) -> dict[str, Any]:
    run_dir, out_dir = Path(run_dir), Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "evidence").mkdir(exist_ok=True)
    manifest = json.loads((run_dir / "manifest.json").read_text(encoding="utf-8"))
    rep = validation_report(run_dir)
    tpd = int(manifest.get("ticks_per_day") or 24)
    store = SQLiteEventStore(run_dir / "events.sqlite", read_only=True)
    try:
        verified: dict[str, bool] = {}
        if verify:
            cfg = ExperimentConfig.from_yaml(run_dir / "config.yaml")
            rules = Rules(cfg.world.physics)
            for sid in store.societies():
                try:
                    replay_society(store, sid, rules, verify_hashes=True)
                    verified[sid] = True
                except Exception:
                    verified[sid] = False
        routines = {sid: _routine_stats(store, sid) for sid in store.societies()}
        packs = {sid: _evidence_pack(store, sid, tpd) for sid in store.societies()}
    finally:
        store.close()

    gates: dict[str, Any] = {}
    for sid, srep in rep["societies"].items():
        g = society_gates(srep, rep["inference"].get(sid, {}))
        if verify:
            g["replay_verified"] = _gate(verified.get(sid), bool(verified.get(sid)), "passes")
        gates[sid] = g
    pu = manifest.get("provider_usage_total") or manifest.get("provider_usage") or {}
    iso = int(pu.get("isolation_violations", 0) or 0)
    stances: Counter[str] = Counter()
    for srep in rep["societies"].values():
        stances.update(srep["memory_beliefs"]["education_stances"])
    revising = [s for s, r in rep["societies"].items() if sum(r["memory_beliefs"]["belief_revisions"].values()) > 0]
    overall = {
        "zero_isolation_violations": _gate(iso, iso == 0, "0"),
        "some_teachings_questioned": _gate(
            dict(stances), stances.get("qualify", 0) + stances.get("reject", 0) > 0, "some qualify/reject"
        ),
        "belief_revision_breadth": _gate(
            len(revising), len(revising) >= min(4, len(rep["societies"])), ">= 4 of 6 societies revise a belief"
        ),
        "run_complete": _gate(manifest.get("status"), manifest.get("status") == "completed", "completed"),
    }
    all_pass = all(x["pass"] for g in gates.values() for x in g.values()) and all(x["pass"] for x in overall.values())
    gates_doc = {
        "schema": "ethosutra.gates/2",
        "run_id": manifest.get("run_id"),
        "all_pass": all_pass,
        "overall": overall,
        "societies": gates,
    }
    (out_dir / "gates.json").write_text(json.dumps(gates_doc, indent=1, default=str), encoding="utf-8")

    rows = []
    for sec, key in KEY_METRICS:
        rows.append({"metric": f"{sec}.{key}", **{sid: r[sec].get(key) for sid, r in rep["societies"].items()}})
    for sid, r in routines.items():
        r["adopted_per_founder"] = round(r["adopted"] / max(1, rep["societies"][sid]["founders"]), 2)
    comparison = {
        "schema": "ethosutra.comparison/2",
        "run_id": manifest.get("run_id"),
        "universe": manifest.get("universe"),
        "caveat": "one universe, one seed, no control-vs-control pair: descriptive differences only, no noise floor",
        "metrics": rows,
        "routines": routines,
    }
    (out_dir / "comparison.json").write_text(json.dumps(comparison, indent=1, default=str), encoding="utf-8")
    for sid, pack in packs.items():
        (out_dir / "evidence" / f"{sid}.json").write_text(json.dumps(pack, indent=1, default=str), encoding="utf-8")
        (out_dir / "evidence" / f"{sid}.md").write_text(_pack_markdown(pack), encoding="utf-8")

    mapping = {a["society_id"]: a["treatment"] for a in manifest.get("societies", [])}
    socs = sorted(rep["societies"])
    md = [
        f"# Observatory report — {manifest.get('run_id')} (universe {manifest.get('universe')})",
        "",
        f"Status: **{manifest.get('status')}** — {manifest.get('status_reason') or ''}. "
        f"Simulated days: {round(float(manifest.get('simulated_days') or 0), 2)} of {manifest.get('horizon_days')}. "
        f"Engineering test data: {manifest.get('engineering_test_data')}.",
        "",
        f"Caveat: {comparison['caveat']}.",
        "",
        f"## Gates (research/protocols/v2-cli-cognition.md §4): {'all pass' if all_pass else 'NOT all pass'}",
        "",
        "| Gate | " + " | ".join(f"{s} ({mapping.get(s, '?')})" for s in socs) + " |",
        "| --- | " + " | ".join("---" for _ in socs) + " |",
    ]
    for gname in next(iter(gates.values()), {}):
        cells = []
        for s in socs:
            x = gates[s][gname]
            cells.append(f"{'✔' if x['pass'] else '✘'} {x['value']}")
        md.append(f"| {gname} | " + " | ".join(cells) + " |")
    md += [
        "",
        "Overall: " + "; ".join(f"{k} {'✔' if v['pass'] else '✘'} ({v['value']})" for k, v in overall.items()),
        "",
        "## Key metrics",
        "",
        "| Metric | " + " | ".join(socs) + " |",
        "| --- | " + " | ".join("---" for _ in socs) + " |",
    ]
    md += [f"| {r['metric']} | " + " | ".join(str(r.get(s)) for s in socs) + " |" for r in rows]
    adopted = " | ".join(str(routines[s]["adopted_per_founder"]) for s in socs)
    md += [f"| routines.adopted_per_founder | {adopted} |"]
    (out_dir / "report.md").write_text("\n".join(md) + "\n", encoding="utf-8")
    return {"out": str(out_dir), "all_pass": all_pass, "societies": socs, "evidence_packs": len(packs)}
