"""Apply the pre-registered comparisons of protocol ``v3-null-hybrid`` §5–6 (C1–C5) to the Season One runs.

Reads the per-region profiles written by ``scripts/v3_compare.py`` (which must include ``v3-chronicles-002``,
``v3-null-hybrid``, ``v3-chronicles-local`` and ``v3-null-local``) and, for every measure, computes:

- C1: the levels and spread of ``v3-null-hybrid`` against ``v3-null-local`` (architecture, one curriculum);
- C2: the spread across ``v3-null-hybrid``'s six regions (min, max, coefficient of variation);
- C3: ``-002``'s spread against C2: its CV beside the null's, and how many of its regions fall outside the
  null's range (benchmark 2/7 × 6 ≈ 1.7 by chance if regions were exchangeable), and the protocol's label,
  "compatible with chance" or "not reproduced by the neutral world";
- C4: the paired differences ``-002``[k] − ``v3-null-hybrid``[k], with r3 (same curriculum, founders and draws:
  the model's sampling alone) as the reference, and the candidates for a philosophical difference: regions that
  are outside the null's range, on a measure where ``-002``'s CV is larger, with a paired difference larger in
  absolute value than r3's;
- C5: ``-002`` against ``v3-chronicles-local`` (architecture, six curricula), restated beside C1.

The rules are applied exactly as written; nothing is tested for significance. For the protocol's "model
sampling" rule, which fixes no threshold, r3's paired difference is reported beside the mean absolute difference
between two of ``v3-null-hybrid``'s regions, and the reader judges.

    uv run python scripts/v3_compare.py v3-chronicles-002 v3-null-hybrid v3-chronicles-local v3-null-local \
        v3-chronicles-002-contact --out research/season-one/evidence/comparison.json
    uv run python scripts/v3_null_hybrid_compare.py research/season-one/evidence/comparison.json \
        --out research/season-one/evidence/contrasts.json --md research/season-one/contrasts.md
"""

from __future__ import annotations

import argparse
import itertools
import json
from pathlib import Path
from typing import Any

EXP, NULL_H, LOCAL, NULL_L = "v3-chronicles-002", "v3-null-hybrid", "v3-chronicles-local", "v3-null-local"
REGIONS = [f"r{k}" for k in range(1, 7)]
BENCHMARK = round(6 * 2 / 7, 1)


def _cv(spread: dict[str, Any]) -> float:
    # every measure is non-negative, so a mean of 0 means all six values are 0: no spread at all
    return float(spread["cv"]) if spread.get("cv") is not None else 0.0


def contrasts(comparison: dict[str, Any]) -> dict[str, Any]:
    runs = {r["run"]: r for r in comparison["runs"]}
    for need in (EXP, NULL_H, LOCAL, NULL_L):
        if need not in runs:
            raise SystemExit(f"{need} is missing from the comparison file")
    exp, nh, loc, nl = runs[EXP], runs[NULL_H], runs[LOCAL], runs[NULL_L]
    out: dict[str, Any] = {"benchmark_outside_by_chance": BENCHMARK, "measures": {}}
    for key, label in comparison["measures"].items():
        ev = {r: exp["regions"][r].get(key) for r in REGIONS}
        nv = {r: nh["regions"][r].get(key) for r in REGIONS}
        # a region without a value (e.g. no unpartnered adults of that age) is left out of that measure only
        have_n = [nv[r] for r in REGIONS if nv[r] is not None]
        if not have_n or all(v is None for v in ev.values()):
            out["measures"][key] = {"label": label, "missing": True}
            continue
        lo, hi = min(have_n), max(have_n)
        outside = [r for r in REGIONS if ev[r] is not None and (ev[r] < lo or ev[r] > hi)]
        cv_e, cv_n = _cv(exp["spread"][key]), _cv(nh["spread"][key])
        compatible = cv_e <= cv_n or len(outside) <= 2
        diff: dict[str, float | None] = {
            r: round(ev[r] - nv[r], 2) if ev[r] is not None and nv[r] is not None else None for r in REGIONS
        }
        ref = abs(diff["r3"]) if diff["r3"] is not None else None
        candidates = [
            r for r in outside if cv_e > cv_n and ref is not None and diff[r] is not None and abs(diff[r] or 0) > ref
        ]
        pairs = [(a, b) for a, b in itertools.combinations(REGIONS, 2) if nv[a] is not None and nv[b] is not None]
        mapd = round(sum(abs(nv[a] - nv[b]) for a, b in pairs) / len(pairs), 2) if pairs else None
        no_value = {
            "v3-chronicles-002": [r for r in REGIONS if ev[r] is None],
            "v3-null-hybrid": [r for r in REGIONS if nv[r] is None],
        }
        out["measures"][key] = {
            "label": label,
            "C1_null_hybrid": nh["spread"][key],
            "C1_null_local": nl["spread"][key],
            "C2_range": [lo, hi],
            "C2_cv": cv_n,
            "C3_exp_cv": cv_e,
            "C3_outside": outside,
            "C3_label": "compatible with chance" if compatible else "not reproduced by the neutral world",
            "C4_diff": diff,
            "C4_r3_abs": ref,
            "C4_candidates": candidates,
            "sampling_r3_abs_vs_null_mean_abs_pair_diff": [ref, mapd],
            "regions_without_value": no_value,
            "C5_exp": exp["spread"][key],
            "C5_local": loc["spread"][key],
        }
    return out


def _f(x: Any) -> str:
    if x is None:
        return "—"
    if isinstance(x, float):
        return f"{x:g}"
    return str(x)


def markdown(c: dict[str, Any]) -> str:
    m = c["measures"]
    lines = [
        "<!-- generated by scripts/v3_null_hybrid_compare.py; do not edit by hand -->",
        "",
        "### C2 and C3: spread under hybrid cognition, one curriculum against six",
        "",
        f"Benchmark: about {c['benchmark_outside_by_chance']} of six regions would fall outside the null's range",
        "by chance if regions were exchangeable (protocol §6).",
        "",
        "| Measure | `v3-null-hybrid` range (CV) | `-002` range (CV) | `-002` regions outside | Protocol label |",
        "|---|---|---|---|---|",
    ]
    for v in m.values():
        if v.get("missing"):
            lines.append(f"| {v['label']} | — | — | — | not computable (missing values) |")
            continue
        e = v["C5_exp"]
        outside = ", ".join(v["C3_outside"]) or "none"
        gaps = [f"{run} {', '.join(rs)}" for run, rs in v["regions_without_value"].items() if rs]
        if gaps:
            outside += f" (no value: {'; '.join(gaps)})"
        lines.append(
            f"| {v['label']} | {_f(v['C2_range'][0])}–{_f(v['C2_range'][1])} ({_f(v['C2_cv'])}) "
            f"| {_f(e['min'])}–{_f(e['max'])} ({_f(v['C3_exp_cv'])}) | {len(v['C3_outside'])}: {outside} "
            f"| {v['C3_label']} |"
        )
    lines += [
        "",
        "### C4: paired regions, `-002`[k] − `v3-null-hybrid`[k]",
        "",
        "r3 studied the control curriculum in both runs, with the same founders, passages and random draws: its",
        "difference is the model's sampling alone. A candidate (bold) lies outside the null's range, on a measure",
        "whose CV is larger in `-002`, with a paired difference larger in absolute value than r3's.",
        "",
        "| Measure | r1 | r2 | r3 (reference) | r4 | r5 | r6 | mean abs. difference of two null regions |",
        "|---|---|---|---|---|---|---|---|",
    ]
    for v in m.values():
        if v.get("missing"):
            continue
        cells = []
        for r in REGIONS:
            s = _f(v["C4_diff"][r]) if v["C4_diff"][r] is not None else "—"
            cells.append(f"**{s}**" if r in v["C4_candidates"] else s)
        mapd = _f(v["sampling_r3_abs_vs_null_mean_abs_pair_diff"][1])
        lines.append(f"| {v['label']} | " + " | ".join(cells) + f" | {mapd} |")
    lines += [
        "",
        "### C1 and C5: the two architectures (mean across regions, with CV)",
        "",
        "| Measure | `v3-null-local` | `v3-null-hybrid` | `v3-chronicles-local` | `-002` |",
        "|---|---|---|---|---|",
    ]
    for v in m.values():
        if v.get("missing"):
            continue
        a, b, cc, d = v["C1_null_local"], v["C1_null_hybrid"], v["C5_local"], v["C5_exp"]
        lines.append(
            f"| {v['label']} | {_f(a['mean'])} ({_f(a['cv'])}) | {_f(b['mean'])} ({_f(b['cv'])}) "
            f"| {_f(cc['mean'])} ({_f(cc['cv'])}) | {_f(d['mean'])} ({_f(d['cv'])}) |"
        )
    cands = {k: v["C4_candidates"] for k, v in m.items() if not v.get("missing") and v["C4_candidates"]}
    lines += ["", "Candidates for a philosophical difference (hypotheses for replication, not findings):"]
    if cands:
        lines += [f"- {m[k]['label']}: {', '.join(rs)}" for k, rs in cands.items()]
    else:
        lines += ["- none"]
    return "\n".join(lines) + "\n"


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("comparison", type=Path)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--md", type=Path, required=True)
    a = ap.parse_args()
    c = contrasts(json.loads(a.comparison.read_text(encoding="utf-8")))
    a.out.write_text(json.dumps(c, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    a.md.write_text(markdown(c), encoding="utf-8", newline="\n")
    print(f"wrote {a.out} and {a.md}")


if __name__ == "__main__":
    main()
