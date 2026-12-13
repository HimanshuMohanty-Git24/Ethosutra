"""Matched comparison against the control-vs-control noise floor (Stage D and later).

Given a validation report (``analytics.validation``) whose run contains at least two control
societies, every numeric metric is compared as

* ``noise``  = |control_a - control_b|  (same curriculum, same world: differences from sampling
  randomness and slot-keyed streams alone);
* ``effect`` = |treatment - mean(controls)| for each treated society.

A metric is flagged ``exceeds_noise`` when effect > noise. With a single matched replicate this is a
screening heuristic, **not** a significance test; it is reported as such. Repetitions (Stage E+) replace
it with distributional comparisons.
"""

from __future__ import annotations

from typing import Any

SECTIONS = ("survival", "cognition", "activity", "social", "memory_beliefs")


def _numeric(rep_soc: dict[str, Any]) -> dict[str, float]:
    out: dict[str, float] = {}
    for sec in SECTIONS:
        for k, v in (rep_soc.get(sec) or {}).items():
            if isinstance(v, bool) or not isinstance(v, int | float):
                continue
            out[f"{sec}.{k}"] = float(v)
    return out


def compare(rep: dict[str, Any]) -> dict[str, Any]:
    socs = rep["societies"]
    controls = sorted(s for s, r in socs.items() if r.get("treatment") == "control")
    treated = sorted(s for s, r in socs.items() if r.get("treatment") != "control")
    if len(controls) < 2:
        raise ValueError("a noise floor needs at least two control societies (control-vs-control)")
    vals = {s: _numeric(r) for s, r in socs.items()}
    metrics = sorted(set.intersection(*(set(v) for v in vals.values())))
    rows = []
    for m in metrics:
        c = [vals[s][m] for s in controls]
        noise = max(c) - min(c)
        base = sum(c) / len(c)
        row: dict[str, Any] = {"metric": m, "controls": c, "noise": round(noise, 4)}
        for t in treated:
            eff = abs(vals[t][m] - base)
            row[t] = {"value": vals[t][m], "effect": round(eff, 4), "exceeds_noise": eff > noise}
        rows.append(row)
    return {
        "schema": "ethosutra.comparison/1",
        "run_id": rep.get("run_id"),
        "controls": controls,
        "treated": {t: socs[t].get("treatment") for t in treated},
        "caveat": "single matched replicate: 'exceeds_noise' is a screening heuristic, not a significance test",
        "metrics": rows,
    }


def render_comparison(cmp: dict[str, Any]) -> str:
    treated = cmp["treated"]
    head = " | ".join(f"{t} ({tr}) value / effect" for t, tr in treated.items())
    lines = [
        f"# Matched comparison — {cmp.get('run_id')}",
        "",
        f"Controls: {', '.join(cmp['controls'])}. Caveat: {cmp['caveat']}.",
        "`*` marks an effect larger than the control-vs-control difference.",
        "",
        f"| Metric | controls | noise | {head} |",
        "| --- | --- | --- | " + " | ".join("---" for _ in treated) + " |",
    ]
    for r in cmp["metrics"]:
        cells = []
        for t in treated:
            d = r[t]
            cells.append(f"{d['value']:.3g} / {d['effect']:.3g}{' *' if d['exceeds_noise'] else ''}")
        ctrl = ", ".join(f"{x:.3g}" for x in r["controls"])
        lines.append(f"| {r['metric']} | {ctrl} | {r['noise']:.3g} | " + " | ".join(cells) + " |")
    return "\n".join(lines) + "\n"
