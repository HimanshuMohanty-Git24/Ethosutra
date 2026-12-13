"""Per-society end-of-run summary for a finished universe (researcher only: it reads the treatment mapping).

Reads ``final_state.json`` and ``manifest.json`` of a run, plus the evidence packs written by
``ethosutra experiment evaluate``, and prints one JSON object per society: end stores and their Gini
coefficient across founders, structures, groups, the founders' stance on each studied passage, and
belief revisions. Used for the post-run reports in ``research/reports/``.

    uv run python scripts/end_state_summary.py artifacts/runs/universe-a-001
"""

from __future__ import annotations

import json
import sys
from collections import Counter
from pathlib import Path
from typing import Any


def gini(values: list[int]) -> float:
    xs = sorted(values)
    n, total = len(xs), sum(xs)
    if n == 0 or total == 0:
        return 0.0
    return round(sum((2 * i - n + 1) * x for i, x in enumerate(xs)) / (n * total), 2)


def summarize(run_dir: Path) -> dict[str, dict[str, Any]]:
    final = json.loads((run_dir / "final_state.json").read_text(encoding="utf-8"))
    manifest = json.loads((run_dir / "manifest.json").read_text(encoding="utf-8"))
    labels = {s["society_id"]: s["label"] for s in manifest["societies"]}
    out: dict[str, dict[str, Any]] = {}
    for sid, soc in final.items():
        agents = list(soc["agents"].values())
        stores = {k: [a["inventory"].get(k, 0) for a in agents] for k in ("food", "wood", "stone")}
        pack = json.loads((run_dir / "evaluation" / "evidence" / f"{sid}.json").read_text(encoding="utf-8"))
        stances = Counter(b["stance"] for b in pack["beliefs"] if b.get("origin") == "education" and b.get("stance"))
        out[sid] = {
            "condition": labels[sid],
            "alive": sum(a["alive"] for a in agents),
            "min_health": min(a["health"] for a in agents),
            "stores": {k: sum(v) for k, v in stores.items()},
            "gini": {k: gini(v) for k, v in stores.items()},
            "structures": [
                {"kind": s["kind"], "owner": s.get("owner_group") or s.get("claimant"), "builders": len(s["builders"])}
                for s in soc["structures"].values()
            ],
            "open_sites": len(soc.get("sites") or {}),
            "groups": [{"name": g["name"], "members": len(g["members"])} for g in soc["groups"].values()],
            "passage_stances": dict(stances),
            "belief_revisions": len(pack["belief_revisions"]),
            "messages": pack["messages_total"],
            "decisions": pack["decisions_total"],
        }
    return out


if __name__ == "__main__":
    print(json.dumps(summarize(Path(sys.argv[1])), ensure_ascii=False, indent=2))
