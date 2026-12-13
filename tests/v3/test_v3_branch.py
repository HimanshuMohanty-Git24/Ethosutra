"""The exploratory contact branch (ADR 0013): the contact-introduction rule and branching a run from a checkpoint."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from ethosutra.core.canonical import loose_dumps
from ethosutra.v3 import calendar as cal
from ethosutra.v3.analysis import replay_check
from ethosutra.v3.archive import Archive
from ethosutra.v3.config import CognitionConfig, ExperimentV3Config
from ethosutra.v3.engine import World
from ethosutra.v3.manas import Router, education_situations
from ethosutra.v3.runner import ChroniclesRunner, branch_run
from ethosutra.v3.society import NEWS_OF_STRANGERS


def cfg(introduction: str = "none", run_id: str = "src", **kw: Any) -> ExperimentV3Config:
    base: dict[str, Any] = dict(
        run_id=run_id,
        profile="test",
        seed=13,
        treatments=("control", "control"),
        founders_per_society=4,
        horizon_years=3,
        checkpoint_every_years=1,
        engineering_test_data=True,
        cognition=CognitionConfig(mode="mock", external_budget=40, contact_reserve_per_society=2, laya_enabled=False),
        world={"atlas": {"contact_year": 2, "contact_introduction": introduction}},
    )
    base.update(kw)
    return ExperimentV3Config.model_validate(base)


def opened_world(introduction: str) -> tuple[World, list[dict[str, Any]]]:
    c = cfg(introduction)
    decided: list[dict[str, Any]] = []
    w = World(c)
    w.create()
    w.cognition = Router(c, on_decision=decided.append)
    education_situations(w, {r: [[] for _ in range(c.founders_per_society)] for r in range(w.n_regions)})
    w.run_until(cal.DAYS_PER_YEAR + 31)  # the links open at the start of year 2
    return w, decided


def test_by_default_opening_the_links_introduces_no_one() -> None:
    w, _ = opened_world("none")
    assert w.state.links_open
    assert w.state.contacts == {}
    assert not [e for e in w.events if e["type"] == "contact.first"]


def test_nearest_introduction_gives_every_people_the_same_news() -> None:
    w, decided = opened_world("nearest")
    s = w.state
    firsts = [e for e in w.events if e["type"] == "contact.first"]
    assert len(firsts) == 1 and firsts[0]["payload"]["via"] == "word along the opened routes"
    assert len(s.contacts) == 1
    for sid, st in s.settlements.items():
        if st.abandoned_t is None and st.households:
            assert any(s.settlements[x].region != st.region for x in st.knows), sid
    news = [p for p in s.alive() if any(m.get("x") == NEWS_OF_STRANGERS for m in p.memories)]
    assert {p.pid[:2] for p in news} == {"r1", "r2"}  # both sides, the same words
    assert not [p for p in s.alive() if any("came among us" in str(m.get("x")) for m in p.memories)]
    assert sum(1 for d in decided if d.get("category") == "contact") == 2  # one speaker per side


def _start(run_dir: Path, c: ExperimentV3Config) -> dict[str, Any]:
    run_dir.mkdir(parents=True)
    (run_dir / "config.json").write_text(loose_dumps(c.model_dump(mode="json")), encoding="utf-8")
    return ChroniclesRunner(c, run_dir).run()


def test_a_branch_shares_the_history_up_to_its_year_and_replays_from_genesis(tmp_path: Path) -> None:
    src_dir, dst_dir = tmp_path / "v3" / "src", tmp_path / "v3" / "br"
    assert _start(src_dir, cfg())["state"] == "completed"
    at_t = cal.DAYS_PER_YEAR

    with pytest.raises(ValueError, match="differs in"):
        branch_run(src_dir, dst_dir, cfg("nearest", run_id="br", seed=14), 2, "")
    with pytest.raises(ValueError, match="own run_id"):
        branch_run(src_dir, dst_dir, cfg("nearest"), 2, "")

    bcfg = cfg("nearest", run_id="br")
    info = branch_run(src_dir, dst_dir, bcfg, 2, "run_id: br\n")
    assert info["source_run"] == "src" and info["at_t"] == at_t
    a = Archive(dst_dir / "archive.sqlite", readonly=True)
    assert a.checkpoint_times()[-1] == at_t
    assert not [d for d in a.decisions().values() if int(d.get("t", 0)) >= at_t]
    assert a.last_event()[0] == info["checkpoint_event_seq"]
    a.close()

    st = ChroniclesRunner(bcfg, dst_dir).run()
    assert st["state"] == "completed"
    src, dst = Archive(src_dir / "archive.sqlite", readonly=True), Archive(dst_dir / "archive.sqlite", readonly=True)
    shared = {h["t"]: h["state_hash"] for h in src.hashes() if h["t"] <= at_t}
    assert shared and all(h["state_hash"] == shared[h["t"]] for h in dst.hashes() if h["t"] <= at_t)
    assert [e for e in dst.events(types=["contact.first"])], "the branch introduced its peoples"
    assert not [e for e in src.events(types=["contact.first"]) if e["t"] == at_t]
    assert dst.get_meta("manifest")["branch"]["source_run"] == "src"
    src.close()
    dst.close()
    rc = replay_check(dst_dir, 3)  # genesis to the horizon, through the branch day, with the branch's records
    assert rc["identical"], rc
