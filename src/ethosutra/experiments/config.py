"""Validated experiment configuration.

Treatment metadata (which society received which curriculum) is
researcher-only: it is stored in the run manifest but never passed to the
engine, perception or prompts. Societies are identified by neutral ids
(``society-1`` …) and their slot assignment is a seeded permutation.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any, Literal

import yaml
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from ethosutra.core.canonical import canonical_hash
from ethosutra.core.rng import derive_int, seeded_permutation
from ethosutra.world.config import WorldConfig

TREATMENTS: tuple[str, ...] = ("dharmic", "buddhist", "stoic", "confucian", "machiavellian", "control")


class _Cfg(BaseModel):
    model_config = ConfigDict(extra="forbid")


class SocietySpec(_Cfg):
    treatment: str
    label: str | None = None  # optional researcher label, e.g. "control-B" for control-vs-control

    @field_validator("treatment")
    @classmethod
    def _known(cls, v: str) -> str:
        if v not in TREATMENTS:
            raise ValueError(f"unknown treatment {v!r}; locked treatments are {TREATMENTS}")
        return v


class EngineConfig(_Cfg):
    max_decisions_per_day: int = Field(16, ge=1, le=200)
    max_decision_rounds_per_tick: int = Field(2, ge=1, le=5)
    max_plan_steps: int = Field(4, ge=1, le=8)
    offer_ttl_ticks: int = Field(24, ge=1)


class EducationConfig(_Cfg):
    enabled: bool = True
    passages_per_founder: int = Field(6, ge=0, le=40)
    synthesis: bool = True
    anonymize_names: bool = False


CLI_PROVIDERS: tuple[str, ...] = ("codex", "opencode", "antigravity")


class ModelConfig(_Cfg):
    """The inference condition of a universe.

    For the CLI providers (the default V2 architecture) only ``provider``, ``model_id`` and
    ``reasoning_effort`` apply; the clients expose no sampling parameters, so ``temperature``/``top_p``/
    ``max_new_tokens`` are recorded but not applied. The remaining fields belong to the legacy
    Transformers/Kaggle path. Operational settings (concurrency, timeouts, quota ceilings) live in
    ``configs/providers.yaml`` because they do not change what the agents experience.
    """

    provider: Literal["mock", "scripted", "recorded", "codex", "opencode", "antigravity", "transformers"] = "mock"
    model_id: str = ""
    reasoning_effort: str | None = None
    model_path: str | None = None
    revision: str | None = None
    dtype: str = "float16"
    max_new_tokens: int = Field(350, ge=16, le=4096)
    temperature: float = Field(0.7, ge=0.0, le=2.0)
    top_p: float = Field(0.9, gt=0.0, le=1.0)
    batch_size: int = Field(16, ge=1, le=512)
    # KV-cache budget per batch: rows x (longest prompt + max_new_tokens) <= max_batch_tokens
    max_batch_tokens: int | None = Field(None, ge=256)
    # reuse the KV cache of the shared system turn across a batch (transformers provider)
    prefix_cache: bool = False
    # prefill long prompts in chunks of this many tokens (bounds attention/activation memory)
    prefill_chunk_size: int | None = Field(None, ge=16)
    # restrict torch SDPA kernels, e.g. ["efficient", "math"]; None lets torch choose. "math" is
    # required: it is the only kernel that accepts every input (bench-002, "Invalid backend")
    sdpa_backends: list[Literal["flash", "efficient", "cudnn", "math"]] | None = None
    max_prompt_tokens: int = Field(3500, ge=256)
    enable_thinking: bool = False
    devices: list[int] = Field(default_factory=lambda: [0])
    extra: dict[str, Any] = Field(default_factory=dict)

    @field_validator("sdpa_backends")
    @classmethod
    def _math_stays_allowed(cls, v: list[str] | None) -> list[str] | None:
        if v is not None and "math" not in v:
            raise ValueError("sdpa_backends must include 'math', the only kernel that accepts every input")
        return v


class RoutineConfig(_Cfg):
    """Agent-authored conditional routines (simulation.routines); identical for every society."""

    enabled: bool = False


class CognitionConfig(_Cfg):
    policy: Literal["mock", "llm"] = "mock"
    model: ModelConfig = ModelConfig()
    prompt_version: str = "v2"
    routines: RoutineConfig = RoutineConfig()
    max_retries: int = Field(1, ge=0, le=3)
    reflection_interval_days: int = Field(2, ge=0, le=60)
    reflection_hour: int = Field(21, ge=0, le=23)
    memories_in_prompt: int = Field(10, ge=0, le=50)
    beliefs_in_prompt: int = Field(3, ge=0, le=10)
    education: EducationConfig = EducationConfig()


class BudgetConfig(_Cfg):
    max_wall_seconds: int | None = Field(None, ge=1)
    max_completion_tokens: int | None = Field(None, ge=1)
    max_inference_calls: int | None = Field(None, ge=1)
    # pause (status "paused", kind "degraded") when, after at least 20 decisions in a simulated day, more
    # than this fraction of that day's decisions were neutral fallbacks: prefer pausing over fallback
    max_fallback_fraction: float | None = Field(0.25, gt=0.0, le=1.0)


class ExperimentConfig(_Cfg):
    id: str = Field(..., pattern=r"^[a-z0-9][a-z0-9\-]{1,62}$")
    description: str = ""
    seed: int = Field(..., ge=0)
    world_seed: int | None = None
    population_seed: int | None = None
    societies: list[SocietySpec] = Field(..., min_length=1, max_length=12)
    founders_per_society: int = Field(10, ge=1, le=200)
    horizon_days: int = Field(30, ge=1, le=100_000)
    world: WorldConfig = WorldConfig()
    engine: EngineConfig = EngineConfig()
    cognition: CognitionConfig = CognitionConfig()
    budget: BudgetConfig = BudgetConfig()
    checkpoint_every_days: int = Field(1, ge=1)
    corpus_manifest: str = "corpora/manifests/corpus.json"
    engineering_test_data: bool = False
    # Researcher-facing name of the inference universe (e.g. "A"): one provider/model for all societies.
    universe: str | None = Field(None, pattern=r"^[A-Za-z0-9][A-Za-z0-9\-]{0,30}$")

    @model_validator(mode="after")
    def _one_model_per_universe(self) -> ExperimentConfig:
        m = self.cognition.model
        if self.cognition.policy == "llm" and m.provider in CLI_PROVIDERS and not m.model_id:
            raise ValueError("a CLI-provider universe needs an explicit model_id (no automatic model selection)")
        return self

    @model_validator(mode="after")
    def _mock_label(self) -> ExperimentConfig:
        if self.cognition.policy == "mock" and not self.engineering_test_data:
            raise ValueError("mock-policy runs must set engineering_test_data: true")
        if (
            self.cognition.model.provider in ("mock", "scripted")
            and self.cognition.policy == "llm"
            and not self.engineering_test_data
        ):
            raise ValueError("scripted/mock providers produce engineering test data; set engineering_test_data: true")
        return self

    # -- derived values ---------------------------------------------------
    @property
    def resolved_world_seed(self) -> int:
        return self.world_seed if self.world_seed is not None else derive_int(self.seed, "world")

    @property
    def resolved_population_seed(self) -> int:
        return self.population_seed if self.population_seed is not None else derive_int(self.seed, "population")

    def society_assignments(self) -> list[dict[str, Any]]:
        """Neutral society ids with seeded slot assignment (researcher-only mapping)."""
        keys = [f"{i:02d}:{s.treatment}:{s.label or ''}" for i, s in enumerate(self.societies)]
        order = seeded_permutation(self.seed, keys, "society-slots")
        out = []
        for slot, key in enumerate(order):
            idx = int(key.split(":", 1)[0])
            spec = self.societies[idx]
            out.append(
                {
                    "society_id": f"society-{slot + 1}",
                    "slot": slot,
                    "treatment": spec.treatment,
                    "label": spec.label or spec.treatment,
                    "spec_index": idx,
                }
            )
        return out

    def config_hash(self) -> str:
        """Hash of everything that can affect the simulation.

        ``budget`` (wall-clock chunk size, token/call caps) and ``description`` are
        operational: they only decide *where* a run pauses, and resumption is
        tested to be equivalent to an uninterrupted run, so they are excluded.
        """
        data = self.model_dump(mode="json")
        data.pop("budget", None)
        data.pop("description", None)
        return canonical_hash(_floatless(data))

    @classmethod
    def from_yaml(cls, path: str | Path) -> ExperimentConfig:
        data = yaml.safe_load(Path(path).read_text(encoding="utf-8"))
        if "experiment" in data:
            data = data["experiment"]
        return cls.model_validate(data)

    def to_yaml(self) -> str:
        return yaml.safe_dump({"experiment": self.model_dump(mode="json")}, sort_keys=False, allow_unicode=True)


def _floatless(v: Any) -> Any:
    """Map floats to fixed strings so config hashing stays canonical."""
    if isinstance(v, float):
        return f"{v:.6g}"
    if isinstance(v, dict):
        return {k: _floatless(x) for k, x in v.items()}
    if isinstance(v, list | tuple):
        return [_floatless(x) for x in v]
    return v
