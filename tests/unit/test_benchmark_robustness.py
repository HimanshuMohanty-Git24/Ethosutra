"""bench-002 regressions: SDPA math fallback, partial benchmark results, model release between models."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest

from ethosutra.experiments.config import ModelConfig
from ethosutra.inference import benchmark as B
from ethosutra.inference.base import GenerationRequest, GenerationResult
from ethosutra.inference.transformers_provider import TransformersProvider

ROOT = Path(__file__).resolve().parents[2]


class _Flags:
    def __init__(self) -> None:
        self.state: dict[str, bool] = {}

    def __getattr__(self, name: str) -> Any:
        return lambda on: self.state.__setitem__(name, on)


def _sdpa_stub() -> SimpleNamespace:
    flags = _Flags()
    return SimpleNamespace(
        SDPA_BACKENDS=TransformersProvider.SDPA_BACKENDS,
        torch=SimpleNamespace(backends=SimpleNamespace(cuda=flags)),
        flags=flags,
        sdpa_backends=None,
    )


def test_sdpa_backends_must_keep_the_math_fallback() -> None:
    stub = _sdpa_stub()
    with pytest.raises(ValueError, match="math"):
        TransformersProvider.set_sdpa_backends(stub, ["efficient"])  # type: ignore[arg-type]
    assert stub.flags.state == {}  # nothing was switched before the refusal
    TransformersProvider.set_sdpa_backends(stub, ["efficient", "math"])  # type: ignore[arg-type]
    assert stub.flags.state["enable_math_sdp"] is True
    assert stub.flags.state["enable_flash_sdp"] is False
    with pytest.raises(ValueError, match="math"):
        ModelConfig(sdpa_backends=["efficient"])
    assert ModelConfig(sdpa_backends=["efficient", "math"]).sdpa_backends == ["efficient", "math"]


def test_no_attention_variant_disables_math() -> None:
    for name, settings in B.ATTENTION_VARIANTS:
        assert "math" in settings.get("sdpa_backends", ["math"]), name


class _FailingProvider:
    """Answers ``ok_calls`` generate() calls, then raises like bench-002's first unpadded batch."""

    model_name = "stub"

    def __init__(self, ok_calls: int) -> None:
        self.ok_calls = ok_calls
        self.batch_size = 1

    def info(self) -> dict[str, Any]:
        return {"model": self.model_name}

    def generate(self, requests: list[GenerationRequest]) -> list[GenerationResult]:
        if self.ok_calls == 0:
            raise RuntimeError("Invalid backend")
        self.ok_calls -= 1
        return [GenerationResult(r.request_id, "{}", 10, 5, 1.0, "stop", "stub") for r in requests]


def _prompt_set(n: int = 4) -> dict[str, list[dict[str, Any]]]:
    items = [{"id": f"d{i}", "system": "s", "user": "u", "busy": False} for i in range(n)]
    return {"decision": items, "education": [], "reflection": []}


def test_benchmark_keeps_finished_phases_when_a_later_one_raises() -> None:
    report: dict[str, Any] = {}
    phases: list[str] = []
    with pytest.raises(RuntimeError, match="Invalid backend"):
        B.run_benchmark(
            _FailingProvider(ok_calls=2), _prompt_set(), batch_sizes=(1, 2), report=report, on_phase=phases.append
        )
    assert [t["batch_size"] for t in report["throughput"]] == [1, 2]
    assert phases == ["throughput@1", "throughput@2"]
    assert set(report["phase_seconds"]) == {"throughput@1", "throughput@2"}
    assert report["best_batch_size"] in (1, 2)


def _load_entry(tmp: Path, monkeypatch: pytest.MonkeyPatch) -> Any:
    path = ROOT / "infrastructure/kaggle/runner/entry.py"
    spec = importlib.util.spec_from_file_location("ethosutra_entry_under_test", path)
    assert spec is not None and spec.loader is not None
    entry = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(entry)
    monkeypatch.setattr(entry, "REPORT", tmp / "job_report.json")
    return entry


def test_entry_releases_a_failed_model_before_loading_the_next(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    # the Kaggle entry point imports torch itself (legacy GPU path); skip where the inference extra is not installed
    pytest.importorskip("torch")
    from ethosutra.experiments import factory

    live: list[str] = []
    seen_live_at_build: list[list[str]] = []

    class Provider:
        def __init__(self, name: str) -> None:
            self.name = name
            live.append(name)

        def info(self) -> dict[str, Any]:
            return {"model": self.name}

        def close(self) -> None:
            live.remove(self.name)

    def build_provider(cfg: ModelConfig) -> Provider:
        seen_live_at_build.append(list(live))
        return Provider(cfg.model_id)

    def bench(provider: Provider, prompt_set: Any, *, report: dict[str, Any], on_phase: Any, **_: Any) -> None:
        report["throughput"] = [{"batch_size": 4}]
        on_phase("throughput@4")
        if provider.name == "first":
            raise RuntimeError("Invalid backend")
        report["validity"] = {"decision": {"parse_ok_rate": 1.0}}

    entry = _load_entry(tmp_path, monkeypatch)
    monkeypatch.setattr(factory, "build_provider", build_provider)
    monkeypatch.setattr(B, "build_prompt_set", lambda *a, **k: _prompt_set())
    monkeypatch.setattr(B, "run_benchmark", bench)
    job = {
        "wall_seconds": 10**6,
        "payload": {"models": [{"model_id": n, "model": {"model_id": n}} for n in ("first", "second")]},
    }
    report: dict[str, Any] = {}
    entry.run_benchmark(job, report)

    assert seen_live_at_build == [[], []]  # the failed first model was closed before the second loaded
    assert live == []
    first, second = report["models"]["first"], report["models"]["second"]
    assert first["error"] == "RuntimeError: Invalid backend" and first["throughput"] == [{"batch_size": 4}]
    assert first["provider_after"] == {"model": "first"}
    assert "error" not in second and second["validity"]["decision"]["parse_ok_rate"] == 1.0
    on_disk = json.loads((tmp_path / "job_report.json").read_text("utf-8"))
    assert on_disk["models"]["first"]["throughput"] == [{"batch_size": 4}]
