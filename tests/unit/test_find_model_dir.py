"""Model directory resolution: exact variation match, fetched snapshots before attached mounts."""

from __future__ import annotations

from pathlib import Path

import pytest

from ethosutra.experiments.config import ModelConfig
from ethosutra.experiments.factory import FactoryError, find_model_dir


def _weights(d: Path) -> Path:
    d.mkdir(parents=True)
    (d / "config.json").write_text("{}")
    (d / "model.safetensors").write_bytes(b"")
    return d


def test_variation_is_matched_as_a_whole_path_component(tmp_path: Path) -> None:
    inp = tmp_path / "input"
    four = _weights(inp / "models/qwen-lm/qwen-3/transformers/4b/1")
    _weights(inp / "models/qwen-lm/qwen-3/transformers/14b/1")
    m = ModelConfig(provider="transformers", model_id="Qwen3-4B", extra={"variation": "4b"})
    assert find_model_dir(m, [inp]) == four


def test_fetched_snapshot_wins_over_an_attached_copy(tmp_path: Path) -> None:
    fetched = _weights(tmp_path / "fetched/qwen3-4b-instruct-2507")
    _weights(tmp_path / "input/notebooks/u/fetch-job/models/qwen3-4b-instruct-2507")
    m = ModelConfig(
        provider="transformers", model_id="Qwen3-4B-Instruct-2507", extra={"variation": "qwen3-4b-instruct-2507"}
    )
    assert find_model_dir(m, [tmp_path / "fetched", tmp_path / "input"]) == fetched
    assert find_model_dir(m, [tmp_path / "missing", tmp_path / "input"]).parts[-4:-1] == ("u", "fetch-job", "models")


def test_no_weights_is_an_error(tmp_path: Path) -> None:
    with pytest.raises(FactoryError, match="no model weights"):
        find_model_dir(ModelConfig(provider="transformers", model_id="Qwen3-4B"), [tmp_path])
