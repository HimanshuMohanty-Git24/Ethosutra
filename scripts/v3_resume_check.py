"""Resume equality on a finished V3 run: re-execute years from a yearly checkpoint and compare with the archive.

A scratch copy of the run's archive is cut back to the checkpoint at the start of AT_YEAR and resumed for YEARS
years with the current code. Recorded model and Laya decisions are replayed, and no provider is ever called: a
re-execution that needs a decision the archive does not hold stops with an error. The re-executed events and
the end-of-year state hash are then compared with the archive. The run itself is only read.

    uv run python scripts/v3_resume_check.py v3-null-local 100 1
    uv run python scripts/v3_resume_check.py v3-chronicles-002 60 3
"""

from __future__ import annotations

import argparse
import shutil
import sqlite3
import tempfile
import time
from pathlib import Path
from typing import Any

from ethosutra.v3 import calendar as cal
from ethosutra.v3.analysis import _NoCalls
from ethosutra.v3.archive import Archive
from ethosutra.v3.config import ExperimentV3Config
from ethosutra.v3.runner import ChroniclesRunner

RUNS = Path("artifacts/runs/v3")
EVENTS = "SELECT seq, t, type, region, actors, cause, payload FROM events WHERE seq > ? AND seq <= ? ORDER BY seq"


def _no_laya() -> Any:
    raise RuntimeError("the re-execution needed a Laya decision the archive does not hold")


def check(run: str, at_year: int, years: int) -> dict[str, Any]:
    at_t, end_t = (at_year - 1) * cal.DAYS_PER_YEAR, (at_year - 1 + years) * cal.DAYS_PER_YEAR
    src = sqlite3.connect(f"file:{(RUNS / run / 'archive.sqlite').as_posix()}?mode=ro", uri=True)
    tmp = Path(tempfile.mkdtemp(prefix="v3-resume-check-"))
    try:
        dst = sqlite3.connect(str(tmp / "archive.sqlite"))
        src.backup(dst)
        for table in ("frames", "hashes", "checkpoints"):
            dst.execute(f"DELETE FROM {table} WHERE t > ?", (at_t,))
        dst.commit()
        dst.close()
        a = Archive(tmp / "archive.sqlite", readonly=True)
        manifest: dict[str, Any] = a.get_meta("manifest") or {}
        a.close()
        cfg = ExperimentV3Config.model_validate(manifest["config"])
        runner = ChroniclesRunner(
            cfg, tmp, caller=_NoCalls(), laya_factory=_no_laya, use_laya=manifest.get("laya") is not None
        )
        started = time.time()
        try:
            state = str(runner.run(until_year=at_year - 1 + years).get("state"))
        except RuntimeError as exc:
            state = f"stopped: {exc}"
        seq0 = src.execute("SELECT event_seq FROM checkpoints WHERE t=?", (at_t,)).fetchone()[0]
        seq1 = src.execute("SELECT event_seq FROM hashes WHERE t=?", (end_t,)).fetchone()[0]
        mine = sqlite3.connect(str(tmp / "archive.sqlite"))
        theirs_ev, mine_ev = src.execute(EVENTS, (seq0, seq1)).fetchall(), mine.execute(EVENTS, (seq0, seq1)).fetchall()
        h_theirs = src.execute("SELECT state_hash FROM hashes WHERE t=?", (end_t,)).fetchone()[0]
        h_mine = (mine.execute("SELECT state_hash FROM hashes WHERE t=?", (end_t,)).fetchone() or [None])[0]
        mine.close()
        first = next((x[0] for x, y in zip(theirs_ev, mine_ev, strict=False) if x != y), None)
        return {
            "run": run,
            "years": f"{at_year}-{at_year + years - 1}",
            "state": state,
            "events_archive": len(theirs_ev),
            "events_reexecuted": len(mine_ev),
            "first_different_seq": first,
            "end_hash_equal": h_theirs == h_mine,
            "identical": first is None and len(theirs_ev) == len(mine_ev) and h_theirs == h_mine,
            "seconds": round(time.time() - started),
        }
    finally:
        src.close()
        shutil.rmtree(tmp, ignore_errors=True)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("run")
    ap.add_argument("at_year", type=int, help="resume from the checkpoint at the start of this year")
    ap.add_argument("years", type=int, nargs="?", default=1)
    args = ap.parse_args()
    print(check(args.run, args.at_year, args.years))


if __name__ == "__main__":
    main()
