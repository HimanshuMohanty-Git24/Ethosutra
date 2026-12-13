"""Assemble a runnable experiment (provider, cognition policy, heritage) from a config.

Shared by the CLI, the live service and the (legacy) Kaggle entry point so every run is built
identically. CLI providers (Codex, OpenCode, Antigravity) come from ``ethosutra.gateway`` with the
operational settings of ``configs/providers.yaml``; their replies are recorded in the run's response
cache (``inference/responses.jsonl``) so a paused tick never pays twice. For the legacy Transformers
path, model weights are located from ``model.model_path`` or, on Kaggle, by searching the weights the
job fetched itself (``FETCHED_MODELS``) and then the mounted ``/kaggle/input`` tree.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from ethosutra.cognition.llm_policy import LLMCognition
from ethosutra.cognition.policy import CognitivePolicy, MockCognition
from ethosutra.experiments.config import CLI_PROVIDERS, ExperimentConfig, ModelConfig
from ethosutra.experiments.runner import ExperimentRunner, RunResult
from ethosutra.inference.base import InferenceProvider
from ethosutra.inference.cache import ResponseCache
from ethosutra.philosophy.corpus import Corpus, TreatmentHeritage

KAGGLE_INPUT = Path(os.environ.get("ETHOSUTRA_KAGGLE_INPUT", "/kaggle/input"))
# Verified Hugging Face snapshots downloaded by the job itself (entry.py `fetch`), on local disk:
# reading an 8 GB attached kernel output took 27 min in bench-001, the hub download under a minute.
FETCHED_MODELS = Path(os.environ.get("ETHOSUTRA_FETCH_DIR", "/tmp/ethosutra-models"))


class FactoryError(RuntimeError):
    pass


def project_root() -> Path:
    env = os.environ.get("ETHOSUTRA_ROOT")
    if env:
        return Path(env)
    here = Path(__file__).resolve()
    for parent in here.parents:
        if (parent / "corpora" / "manifests").is_dir():
            return parent
    return Path.cwd()


def find_model_dir(model: ModelConfig, search_roots: list[Path] | None = None) -> Path:
    """Resolve the directory holding ``config.json`` + weights for ``model``."""
    if model.model_path:
        p = Path(model.model_path)
        if (p / "config.json").exists():
            return p
        raise FactoryError(f"model_path {p} has no config.json")
    roots = search_roots if search_roots is not None else [FETCHED_MODELS, KAGGLE_INPUT]
    # Kaggle Models mount as .../<owner>/<model>/<framework>/<variation>/<version>; match the
    # variation (e.g. "4b") exactly as a path component.
    token = str(model.extra.get("variation") or model.model_id.lower().split("-")[-1])
    for root in roots:  # the first root with a match wins
        if not root.exists():
            continue
        candidates = [
            cfg.parent
            for cfg in root.rglob("config.json")
            if any(cfg.parent.glob("*.safetensors")) and token in [p.lower() for p in cfg.parent.parts]
        ]
        if candidates:
            return sorted(candidates, key=lambda d: (len(str(d)), str(d)))[0]
    raise FactoryError(f"no model weights found for {model.model_id!r} under {roots}")


def providers_config_path(root: Path | None = None) -> Path:
    env = os.environ.get("ETHOSUTRA_PROVIDERS")
    return Path(env) if env else (root or project_root()) / "configs" / "providers.yaml"


def build_provider(
    model: ModelConfig,
    *,
    search_roots: list[Path] | None = None,
    activity: Any = None,
    routines: bool = False,
    root: Path | None = None,
) -> InferenceProvider:
    if model.provider in CLI_PROVIDERS:
        from ethosutra.gateway import registry  # noqa: PLC0415

        return registry.build(
            model.provider,
            model.model_id,
            model.reasoning_effort,
            operational=registry.load_operational(providers_config_path(root)),
            activity=activity,
            routines=routines,
        )
    if model.provider == "transformers":
        from ethosutra.inference.transformers_provider import TransformersProvider  # noqa: PLC0415

        path = find_model_dir(model, search_roots)
        return TransformersProvider(
            str(path),
            model_name=model.model_id or path.name,
            devices=model.devices,
            dtype=model.dtype,
            batch_size=model.batch_size,
            enable_thinking=model.enable_thinking,
            max_prompt_tokens=model.max_prompt_tokens,
            attn_implementation=model.extra.get("attn_implementation", "sdpa"),
            max_batch_tokens=model.max_batch_tokens,
            prefix_cache=model.prefix_cache,
            prefill_chunk_size=model.prefill_chunk_size,
            sdpa_backends=list(model.sdpa_backends) if model.sdpa_backends else None,
        )
    raise FactoryError(f"provider {model.provider!r} cannot be built from configuration alone")


def build_heritage(cfg: ExperimentConfig, root: Path | None = None) -> dict[str, TreatmentHeritage]:
    root = root or project_root()
    corpus = Corpus.load(cfg.corpus_manifest, root=root)
    edu = cfg.cognition.education
    out: dict[str, TreatmentHeritage] = {}
    for spec in cfg.societies:
        if spec.treatment not in out:
            out[spec.treatment] = corpus.heritage(
                spec.treatment,
                seed=cfg.seed,
                passages_per_founder=edu.passages_per_founder,
                anonymize=edu.anonymize_names,
            )
    return out


def build_policy(
    cfg: ExperimentConfig,
    provider: InferenceProvider | None = None,
    *,
    run_dir: Path | None = None,
    root: Path | None = None,
) -> CognitivePolicy:
    if cfg.cognition.policy == "mock":
        return MockCognition()
    if provider is None:
        activity = None
        if run_dir is not None and cfg.cognition.model.provider in CLI_PROVIDERS:
            from ethosutra.gateway.base import ActivityLog  # noqa: PLC0415

            activity = ActivityLog(Path(run_dir) / "live" / "activity.json")
        provider = build_provider(
            cfg.cognition.model, activity=activity, routines=cfg.cognition.routines.enabled, root=root
        )
    cache = ResponseCache(Path(run_dir) / "inference" / "responses.jsonl") if run_dir is not None else None
    return LLMCognition(provider, cfg.cognition, seed=cfg.seed, max_plan_steps=cfg.engine.max_plan_steps, cache=cache)


def run_experiment(
    cfg: ExperimentConfig,
    run_dir: Path,
    *,
    resume: bool = False,
    provider: InferenceProvider | None = None,
    root: Path | None = None,
    echo: bool = True,
) -> tuple[RunResult, ExperimentRunner]:
    heritage: dict[str, Any] = build_heritage(cfg, root)
    policy = build_policy(cfg, provider, run_dir=run_dir, root=root)
    runner = ExperimentRunner(cfg, run_dir, policy, heritage=heritage, echo=echo)
    if resume:
        runner.resume()
    else:
        runner.create()
    result = runner.run()
    return result, runner
