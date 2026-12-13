"""Job-spec payload expansion: embedded experiment configs and pinned in-job model fetches."""

from __future__ import annotations

import pytest

from ethosutra.experiments.factory import project_root
from ethosutra.remote.kaggle import RemoteError, resolve_payload

FETCH = "configs/remote/fetch-qwen3-4b-2507.yaml"


def test_config_file_is_embedded_with_its_hash() -> None:
    p = resolve_payload({"kind": "simulate", "payload": {"config_file": "configs/legacy/kaggle/val-001.yaml"}})
    assert p["config"]["id"] == "val-001" and len(p["config_hash"]) >= 16
    assert "config_file" not in p


def test_fetch_specs_inline_pinned_hashed_payloads() -> None:
    p = resolve_payload({"kind": "benchmark", "internet": True, "payload": {"models": [], "fetch_specs": [FETCH]}})
    (f,) = p["fetch"]
    assert f["repo"] == "Qwen/Qwen3-4B-Instruct-2507" and len(f["revision"]) == 40
    assert all(x.get("sha256") or x.get("git_sha1") for x in f["files"])
    assert "fetch_specs" not in p


def test_fetch_without_internet_is_refused() -> None:
    with pytest.raises(RemoteError, match="internet"):
        resolve_payload({"kind": "benchmark", "payload": {"fetch_specs": [FETCH]}}, project_root())


def test_fetch_spec_must_be_a_pinned_fetch_model_spec() -> None:
    spec = {"kind": "benchmark", "internet": True, "payload": {"fetch_specs": ["configs/remote/val-001.yaml"]}}
    with pytest.raises(RemoteError, match="not a fetch_model spec"):
        resolve_payload(spec)
