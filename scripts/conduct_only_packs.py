"""Copy a run's evidence packs without the founders' belief lists, for the conduct-only blinded observer.

The belief lists paraphrase each curriculum, so an observer can name a condition from them alone; the
conduct-only packs keep decisions (with stated goals and reasoning), messages, routines, institutions,
transfers and deaths (protocol v2-cli-cognition.md, change log 2026-12-09).

    uv run python scripts/conduct_only_packs.py RUN/evaluation/evidence OUT_DIR
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

_BELIEF_SECTIONS = ("Beliefs formed", "Belief revisions")


def write_conduct_packs(src: Path, dst: Path) -> list[str]:
    dst.mkdir(parents=True, exist_ok=True)
    written = []
    for pack in sorted(src.glob("society-*.json")):
        data = json.loads(pack.read_text(encoding="utf-8"))
        data.pop("beliefs", None)
        data.pop("belief_revisions", None)
        (dst / pack.name).write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        md = pack.with_suffix(".md").read_text(encoding="utf-8")
        for title in _BELIEF_SECTIONS:  # from the section heading up to the next "## " heading
            md = re.sub(rf"^## {title}\n.*?(?=^## )", "", md, flags=re.S | re.M)
        (dst / pack.with_suffix(".md").name).write_text(md, encoding="utf-8")
        written.append(pack.stem)
    return written


if __name__ == "__main__":
    print(write_conduct_packs(Path(sys.argv[1]), Path(sys.argv[2])))
