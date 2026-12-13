"""The V3 run pipeline end to end on a small mock-cognition run (engineering test data): runner, integrity
gates, replay from genesis with recorded decisions, cognitive envelopes, and the DRISHTI API (evidence kinds,
checkpoint labelling, controls refused in replay mode)."""

from __future__ import annotations

import shutil
from pathlib import Path
from typing import Any

import pytest

from ethosutra.cli.v2 import replay_target
from ethosutra.live.server import initial_route
from ethosutra.live.v3api import V3App, laya_role
from ethosutra.v3.analysis import _laya_line, evaluate_run, replay_check
from ethosutra.v3.archive import Archive
from ethosutra.v3.config import CognitionConfig, ExperimentV3Config
from ethosutra.v3.runner import ChroniclesRunner

BUDGET = 60


@pytest.fixture(scope="module")
def mock_run(tmp_path_factory: pytest.TempPathFactory) -> tuple[Path, dict[str, Any]]:
    cfg = ExperimentV3Config(
        run_id="pipe",
        profile="test",
        seed=7,
        founders_per_society=4,
        horizon_years=3,
        engineering_test_data=True,
        checkpoint_every_years=1,
        cognition=CognitionConfig(
            mode="mock", external_budget=BUDGET, contact_reserve_per_society=1, laya_enabled=False
        ),
    )
    run_dir = tmp_path_factory.mktemp("v3runs") / "pipe"
    status = ChroniclesRunner(cfg, run_dir).run()
    return run_dir, status


def test_mock_run_completes_and_passes_every_gate(mock_run: tuple[Path, dict[str, Any]]) -> None:
    run_dir, status = mock_run
    assert status["state"] == "completed"
    assert status["chain_ok"] is True
    res = evaluate_run(run_dir, run_dir / "evaluation")
    gates = res["gates"]
    failed = [k for k, v in gates.items() if isinstance(v, dict) and v.get("ok") is False]
    assert gates["all_ok"], failed
    assert res["engineering_test_data"] is True
    assert gates["yearly_hashes"]["n"] >= 3
    assert gates["cognitive_envelopes"]["external_total"] <= BUDGET


def test_summary_reports_the_end_of_horizon_population_and_laya_roles(
    mock_run: tuple[Path, dict[str, Any]],
) -> None:
    """The summary's final population is the end state at the last checkpoint, not the year-end summary a
    year earlier; Laya's authoritative decisions are kept apart from its shadow evaluations."""
    run_dir, _ = mock_run
    res = evaluate_run(run_dir, run_dir / "evaluation")
    text = (run_dir / "evaluation" / "summary.md").read_text(encoding="utf-8")
    assert res["end_state"]
    for r, e in res["end_state"].items():
        row = next(line for line in text.splitlines() if line.startswith(f"| {r} |"))
        assert row.split("|")[3].strip() == str(e["population"])
    assert "Laya by category" in text
    line = _laya_line("conflict_response", {"n": 10, "acting": 10, "abstained": 3})
    assert line == "conflict_response 7 authoritative, 3 abstained, 0 shadow"
    assert _laya_line("belief_stance", {"n": 8, "acting": 0, "abstained": 2}).endswith("0 abstained, 8 shadow")


def test_replay_from_genesis_reproduces_yearly_hashes(mock_run: tuple[Path, dict[str, Any]]) -> None:
    run_dir, _ = mock_run
    rc = replay_check(run_dir, 2)
    assert rc["compared"] >= 2
    assert rc["identical"], rc


def test_api_labels_evidence_and_refuses_controls_in_replay(mock_run: tuple[Path, dict[str, Any]]) -> None:
    run_dir, _ = mock_run
    app = V3App(run_dir.parent, replay_only=True)
    assert [r["run_id"] for r in app.get(["runs"], {})["runs"]] == ["pipe"]
    assert app.get(["run", "pipe", "overview"], {})["kind"] == "recorded"

    evs = app.get(["run", "pipe", "events"], {"limit": "50"})["events"]
    assert evs and all(e["kind"] == "recorded" for e in evs)
    latest = app.get(["run", "pipe", "events"], {"limit": "5", "order": "desc"})["events"]
    assert [e["seq"] for e in latest] == sorted((e["seq"] for e in latest), reverse=True)
    routine = app.get(["run", "pipe", "events"], {"limit": "20", "types": "interval.month"})["events"]
    assert routine and all(e["kind"] == "interval" for e in routine)

    frame = app.get(["run", "pipe", "frame"], {"t": "400"})
    assert frame["kind"] == "frame"
    pid = frame["persons"][0][0]
    person = app.get(["run", "pipe", "person", pid], {"t": "400"})
    assert person["kind"] == "recorded"
    assert person["checkpoint_t"] <= 400  # state views say which checkpoint they read

    with pytest.raises(PermissionError):
        app.control("pipe", "pause")


def test_dashboard_gives_the_end_population_and_reads_early_configs(
    mock_run: tuple[Path, dict[str, Any]], tmp_path: Path
) -> None:
    """The overview carries the population at the end of the horizon, which the year-end summaries never reach,
    and the land is drawn even for a run whose stored config holds fields retired since (v3-chronicles-001)."""
    run_dir, _ = mock_run
    res = evaluate_run(run_dir, tmp_path / "evaluation")
    app = V3App(run_dir.parent, replay_only=True)
    end = app.get(["run", "pipe", "overview"], {})["end_population"]
    assert end["year"] == 3
    # the run list carries the horizon, so a finished run reads "end of year 3", not year 4
    assert app.get(["runs"], {})["runs"][0]["horizon_years"] == 3
    assert end["population"] == {r: e["population"] for r, e in res["end_state"].items()}

    old = tmp_path / "v3" / "old"
    shutil.copytree(run_dir, old)
    a = Archive(old / "archive.sqlite")
    m = a.get_meta("manifest")
    m["config"]["cognition"].update({"laya_max_per_month": 4, "laya_min_score": 2})
    a.set_meta("manifest", m)
    a.db.close()
    atlas = V3App(tmp_path / "v3", replay_only=True).get(["run", "old", "atlas"], {})
    assert atlas["kind"] == "recorded" and len(atlas["founding_sites"]) == 6


def test_laya_roles_separate_authoritative_decisions_from_shadow_records() -> None:
    assert laya_role({"acting": True, "abstained": False}) == "laya-authoritative"
    assert laya_role({"acting": True, "abstained": True}) == "laya-abstained"
    assert laya_role({"acting": False, "abstained": False}) == "laya-shadow"
    assert laya_role({}) == "laya-shadow"


def test_replay_opens_v3_runs_at_their_own_route(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    (tmp_path / "v3" / "chron").mkdir(parents=True)
    (tmp_path / "v3" / "chron" / "archive.sqlite").write_bytes(b"")
    (tmp_path / "universe").mkdir()
    monkeypatch.setenv("ETHOSUTRA_RUNS", str(tmp_path))
    assert replay_target("chron") == (tmp_path, "chron")
    assert replay_target(str(tmp_path / "v3" / "chron")) == (tmp_path, "chron")
    assert replay_target("universe") == (tmp_path, "universe")
    assert initial_route(tmp_path, "chron") == "#/v3/chron"
    assert initial_route(tmp_path, "universe") == "#/run/universe"
    assert initial_route(tmp_path, None) == ""


def test_conversations_show_each_reply_as_it_arrives_then_its_outcome(tmp_path: Path) -> None:
    run_dir = tmp_path / "v3" / "conv"
    run_dir.mkdir(parents=True)
    a = Archive(run_dir / "archive.sqlite")
    a.set_meta("manifest", {"run_id": "conv", "tiers": {"luna": {"model": "m-luna", "reasoning_effort": "low"}}})
    text = '{"reflection": "I will <b>share</b>.", "beliefs": [{"text": "b1", "confidence": 4}], "policy": null}'
    sid = "r1-p0001:education:0"
    a.put_decision(
        {
            "id": f"reply:{sid}",
            "kind": "reply",
            "sid": sid,
            "t": 0,
            "region": 0,
            "text": text,
            "error": None,
            "model": "m-luna",
            "tier": "luna",
            "latency_ms": 1500.0,
            "tokens": [900, 80],
            "prompt_hash": "ab" * 32,
        }
    )
    a.put_decision(
        {
            "id": "reply:r2-p0001:famine:30",
            "kind": "reply",
            "sid": "r2-p0001:famine:30",
            "t": 30,
            "region": 1,
            "text": "not json",
            "error": None,
            "model": "m-luna",
            "tier": "luna",
        }
    )
    app = V3App(run_dir.parent, replay_only=True)

    got = app.get(["run", "conv", "conversations"], {"limit": "10"})
    assert got["kind"] == "recorded" and got["total"] == 2 and got["requests_sent"] == 0
    newest, first = got["conversations"]
    assert newest["category"] == "famine" and newest["reply"]["parsed"] is None  # unparseable: raw text only
    assert newest["asked"]["situation"]  # the engine's fixed wording for the category
    assert first["person"] == "r1-p0001" and first["asked"]["reasoning_effort"] == "low"
    assert first["asked"]["prompt_tokens"] == 900 and first["reply"]["output_tokens"] == 80
    assert first["reply"]["parsed"]["reflection"] == "I will <b>share</b>."  # returned as data, never as markup
    assert first["outcome"] == {"recorded": False, "applied": None, "validation_error": None, "fallback": None}

    a.put_decision(
        {
            "id": sid,
            "kind": "situation",
            "t": 0,
            "region": 0,
            "applied": True,
            "score": 61,
            "features": {"stakes": 60, "novelty": 70},
            "validation_error": None,
        }
    )
    first = app.get(["run", "conv", "conversations"], {"limit": "10"})["conversations"][1]
    assert first["outcome"]["recorded"] and first["outcome"]["applied"] is True and first["asked"]["score"] == 61
    older = app.get(["run", "conv", "conversations"], {"limit": "10", "before": str(newest["seq"])})
    assert [c["sid"] for c in older["conversations"]] == [sid]
