"""Run-level reproducibility: SQLite event replay, checkpoints, resume equivalence, matched societies."""

from __future__ import annotations

import json
from pathlib import Path

from ethosutra.cognition.policy import MockCognition
from ethosutra.experiments.config import ExperimentConfig
from ethosutra.experiments.runner import ExperimentRunner
from ethosutra.persistence.snapshot import read_snapshot, replay_society
from ethosutra.persistence.store import SQLiteEventStore
from ethosutra.simulation.rules import Rules
from tests.conftest import StaticHeritage


def _run(cfg: ExperimentConfig, run_dir: Path) -> ExperimentRunner:
    runner = ExperimentRunner(
        cfg,
        run_dir,
        MockCognition(),
        heritage={t: StaticHeritage() for t in ("control", "stoic")},
        echo=False,
    )
    runner.create()
    runner.run()
    return runner


def test_run_completes_and_replays_from_sqlite(mock_config: ExperimentConfig, tmp_path: Path) -> None:
    run_dir = tmp_path / "run"
    _run(mock_config, run_dir)
    manifest = json.loads((run_dir / "manifest.json").read_text())
    assert manifest["status"] == "completed"
    assert manifest["engineering_test_data"] is True
    assert manifest["simulated_days"] == 3
    final = json.loads((run_dir / "final_state.json").read_text())
    store = SQLiteEventStore(run_dir / "events.sqlite")
    rules = Rules(mock_config.world.physics)
    for sid in store.societies():
        state = replay_society(store, sid, rules, verify_hashes=True)
        assert state.tick == 3 * 24
        assert state.to_dict(include_memories=False)["agents"] == final[sid]["agents"]
        # checkpoint files verify against their recorded hashes
        cp = store.latest_checkpoints()[sid]
        snap, _ = read_snapshot(
            run_dir / cp["path"], expected_sha256=cp["file_sha256"], expected_state_hash=cp["state_hash"]
        )
        assert snap.state_hash() == state.state_hash()
    store.close()


def test_resume_equals_uninterrupted(mock_config: ExperimentConfig, tmp_path: Path) -> None:
    full_dir = tmp_path / "full"
    _run(mock_config, full_dir)
    full_hashes = json.loads((full_dir / "state_hashes.json").read_text())

    part_dir = tmp_path / "part"
    short = mock_config.model_copy(update={"horizon_days": 3})
    runner = ExperimentRunner(
        short,
        part_dir,
        MockCognition(),
        heritage={t: StaticHeritage() for t in ("control", "stoic")},
        echo=False,
    )
    runner.create()
    # simulate an interruption after ~1.5 days by running a bounded number of ticks manually
    for _ in range(36):
        runner._one_tick()
    runner._checkpoint()
    runner._finalize("interrupted", "test interruption")
    manifest = json.loads((part_dir / "manifest.json").read_text())
    assert manifest["status"] == "interrupted" and manifest["resumable"] is True

    resumed = ExperimentRunner(
        short,
        part_dir,
        MockCognition(),
        heritage={t: StaticHeritage() for t in ("control", "stoic")},
        echo=False,
    )
    resumed.resume()
    result = resumed.run()
    assert result.status == "completed"
    part_hashes = json.loads((part_dir / "state_hashes.json").read_text())
    for sid in full_hashes:
        assert [h for _, _, h in part_hashes[sid]][-1] == [h for _, _, h in full_hashes[sid]][-1]


def test_societies_start_matched(mock_config: ExperimentConfig, tmp_path: Path) -> None:
    run_dir = tmp_path / "run"
    runner = ExperimentRunner(mock_config, run_dir, MockCognition(), echo=False)
    runner.create()
    from ethosutra.core.canonical import canonical_dumps

    states = []
    for s in runner.sims.values():
        d = s.state.to_dict(include_memories=True)
        d.pop("society_id")
        states.append(canonical_dumps(d))
    assert all(s == states[0] for s in states[1:]), "initial conditions differ between societies"
    runner.store.close() if runner.store else None  # type: ignore[func-returns-value]


def test_treatment_labels_not_in_engine_state(mock_config: ExperimentConfig, tmp_path: Path) -> None:
    run_dir = tmp_path / "run"
    _run(mock_config, run_dir)
    store = SQLiteEventStore(run_dir / "events.sqlite")
    text = " ".join(e.payload_json() for e in store.iter_events())
    store.close()
    for label in ("stoic", "control", "dharmic", "buddhist", "confucian", "machiavellian"):
        assert label not in text.lower(), f"treatment label {label!r} leaked into the event stream"
