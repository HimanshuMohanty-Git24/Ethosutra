"""Model provenance records and run checksums (MasterPrompt §32)."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

from ethosutra.experiments.config import ExperimentConfig
from ethosutra.experiments.factory import run_experiment
from ethosutra.inference.transformers_provider import model_provenance
from tests.conftest import SMALL_WORLD

ROOT = Path(__file__).resolve().parents[2]


def _model_dir(d: Path) -> Path:
    d.mkdir(parents=True)
    (d / "config.json").write_text('{"model_type": "qwen3"}', "utf-8")
    (d / "model.safetensors").write_bytes(b"\0" * 128)
    return d


def test_kaggle_mount_is_identified_and_weights_not_claimed_hashed(tmp_path: Path) -> None:
    d = _model_dir(tmp_path / "input" / "models" / "qwen-lm" / "qwen-3" / "transformers" / "4b" / "1")
    prov = model_provenance(str(d))
    assert prov["kaggle_model"] == "qwen-lm/qwen-3/transformers/4b/1"
    assert isinstance(prov["weights_sha256"], str) and prov["weights_sha256"].startswith("not computed")
    files = {f["name"]: f for f in prov["files"]}
    assert files["config.json"]["sha256"] == hashlib.sha256(b'{"model_type": "qwen3"}').hexdigest()
    assert "sha256" not in files["model.safetensors"] and files["model.safetensors"]["size"] == 128


def test_fetched_model_manifest_is_carried(tmp_path: Path) -> None:
    d = _model_dir(tmp_path / "out" / "models" / "qwen3-4b-instruct-2507")
    (d / "ethosutra_model_manifest.json").write_text(
        json.dumps(
            {
                "repo": "Qwen/X",
                "revision": "abc",
                "license": "apache-2.0",
                "verified": True,
                "files": [{"path": "model.safetensors", "size": 128, "sha256": "f" * 64}],
            }
        ),
        "utf-8",
    )
    prov = model_provenance(str(d))
    assert prov["repo"] == "Qwen/X" and prov["revision"] == "abc" and prov["verified"] is True
    assert prov["weights_sha256"] == {"model.safetensors": "f" * 64}
    assert "kaggle_model" not in prov


def test_finished_run_has_verifiable_checksums(tmp_path: Path) -> None:
    cfg = ExperimentConfig.model_validate(
        {
            "id": "checksums",
            "seed": 3,
            "societies": [{"treatment": "control"}],
            "founders_per_society": 3,
            "horizon_days": 1,
            "world": SMALL_WORLD.model_dump(mode="json"),
            "cognition": {"policy": "mock", "education": {"enabled": False}},
            "engineering_test_data": True,
        }
    )
    run = tmp_path / "run"
    run_experiment(cfg, run, root=ROOT, echo=False)
    lines = (run / "checksums.sha256").read_text("utf-8").splitlines()
    listed = {line.split("  ", 1)[1]: line.split("  ", 1)[0] for line in lines}
    assert {"manifest.json", "config.yaml", "events.sqlite", "final_state.json", "execution.log"} <= set(listed)
    for rel, digest in listed.items():
        assert hashlib.sha256((run / rel).read_bytes()).hexdigest() == digest, rel
