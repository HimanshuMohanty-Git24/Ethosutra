"""Model benchmark on the real Ethosutra workload (MasterPrompt §17).

A fixed, seeded prompt set is built from the actual prompt templates:

* decision prompts captured from a short mock-policy simulation (varied states,
  inboxes, nearby people), with placeholder education beliefs so prompt length
  matches a real run;
* education prompts drawn evenly from every treatment's corpus;
* reflection prompts from the same simulation.

Every candidate model receives the identical prompt set and sampling settings.
We record throughput (sequences/s, tokens/s), latency, peak VRAM and output
validity (JSON parse rate, schema-valid plans, truncation, stance distribution).
The prompt set is engineering material; benchmark outputs are not simulation
results.
"""

from __future__ import annotations

import time
from collections import Counter
from collections.abc import Callable
from pathlib import Path
from typing import Any

from ethosutra.agents.population import generate_founders
from ethosutra.cognition import prompts as P
from ethosutra.cognition.llm_policy import _parse_education, _parse_reflection
from ethosutra.cognition.mock_policy import mock_decide
from ethosutra.cognition.parsing import parse_decision
from ethosutra.cognition.perception import perceive
from ethosutra.events.sink import MemorySink
from ethosutra.inference.base import GenerationRequest, InferenceProvider
from ethosutra.memory.retrieval import memories_since
from ethosutra.philosophy.corpus import Corpus
from ethosutra.simulation.engine import SocietySimulation
from ethosutra.simulation.rules import Rules
from ethosutra.world.config import WorldConfig
from ethosutra.world.generation import build_world_payload, generate_shock_schedule

PLACEHOLDER_BELIEFS = (
    "Hard work today spares hunger tomorrow.",
    "People who share with me deserve my trust.",
    "It is wise to know where the water is before night falls.",
)


def build_prompt_set(
    root: Path, *, seed: int = 11, founders: int = 10, sim_days: int = 4, n_decisions: int = 96, n_education: int = 48
) -> dict[str, list[dict[str, Any]]]:
    world = WorldConfig()
    rules = Rules(world.physics)
    payload = build_world_payload(world, seed)
    people = generate_founders(
        count=founders, population_seed=seed + 1, rules=rules, spawn=(payload["spawn"][0], payload["spawn"][1])
    )
    sim = SocietySimulation(
        society_id="society-1",
        slot=0,
        seed=seed,
        rules=rules,
        sink=MemorySink(),
        shock_schedule=generate_shock_schedule(world.environment, rules, seed, sim_days + 1),
    )
    sim.initialize(payload, people)
    for a in sorted(sim.state.agents.values(), key=lambda x: x.id):
        for i, text in enumerate(PLACEHOLDER_BELIEFS):
            sim.emit(
                "belief_formed",
                {
                    "belief": {
                        "id": a.next_id("b"),
                        "statement": text,
                        "status": "accepted",
                        "origin": "education",
                        "created_tick": 0,
                        "sources": [f"bench{i}"],
                        "supporting": [],
                        "contradicting": [],
                        "conviction": 3,
                        "revisions": [],
                    }
                },
                actor=a.id,
            )
    system = P.system_prompt(rules)
    decisions: list[dict[str, Any]] = []
    reflections: list[dict[str, Any]] = []
    total_ticks = sim_days * rules.ticks_per_day
    stride = max(1, total_ticks * founders // max(1, n_decisions * 2))
    for _ in range(total_ticks):
        sim.pre_decision()
        reqs = sim.pending_decisions()
        for r in reqs:
            if (r.tick * 31 + int(r.agent_id[1:])) % stride == 0 and len(decisions) < n_decisions:
                agent = sim.state.agents[r.agent_id]
                obs = perceive(sim.state, agent, rules).data
                user, _, _ = P.decision_prompt(obs, agent, rules, memories_k=10, beliefs_k=3, tick=r.tick)
                decisions.append(
                    {
                        "id": f"dec-{len(decisions):03d}",
                        "system": system,
                        "user": user,
                        "busy": obs["self"]["current_action"] is not None,
                    }
                )
        for d in mock_decide(sim, reqs):
            sim.apply_decision(d)
        sim.post_decision()
        if rules.hour_of(sim.state.tick) == 21 and len(reflections) < founders:
            for a in sim.state.living_agents():
                mems = memories_since(a, 0, 20)
                if mems and len(reflections) < founders:
                    reflections.append(
                        {
                            "id": f"ref-{len(reflections):03d}",
                            "system": P.REFLECTION_SYSTEM,
                            "user": P.reflection_prompt(a, rules, sim.state.tick, mems),
                            "memory_ids": [m.id for m in a.memories],
                            "belief_ids": list(a.beliefs),
                        }
                    )
    corpus = Corpus.load(root=root)
    education: list[dict[str, Any]] = []
    agent = sim.state.agents["p01"]
    per = max(1, n_education // len(corpus.treatments))
    for t in corpus.treatments:  # evenly from every treatment, deterministic choice
        pool = sorted(corpus.passages(t), key=lambda p: p.id)
        for k in range(per):
            p = pool[(k * 37) % len(pool)]
            education.append(
                {
                    "id": f"edu-{t[:3]}-{k:02d}",
                    "system": P.EDUCATION_SYSTEM,
                    "user": P.education_prompt(agent, p.text, "a teaching passed down among your people", k + 1, per),
                }
            )
    return {"decision": decisions, "education": education, "reflection": reflections}


def _requests(
    items: list[dict[str, Any]], max_new_tokens: int, temperature: float, top_p: float, seed: int
) -> list[GenerationRequest]:
    return [
        GenerationRequest(
            request_id=it["id"],
            messages=({"role": "system", "content": it["system"]}, {"role": "user", "content": it["user"]}),
            max_new_tokens=max_new_tokens,
            temperature=temperature,
            top_p=top_p,
            seed=seed + i,
        )
        for i, it in enumerate(items)
    ]


def sdpa_probe(provider: Any, length: int = 512) -> dict[str, str]:
    """Which torch SDPA kernels run on this GPU, with and without a left-padding mask and with GQA.

    bench-001 ran out of memory allocating a full fp32 attention matrix during prefill on a T4: with
    a padding mask transformers calls SDPA with a mask, and if no fused kernel accepts it torch falls
    back to the O(L^2) math kernel. Each kernel is tried alone, so an ineligible one raises instead of
    silently falling back.
    """
    torch = provider.torch
    if not torch.cuda.is_available():
        return {"skipped": "no CUDA device"}
    import torch.nn.functional as F  # noqa: PLC0415
    from torch.nn.attention import SDPBackend, sdpa_kernel  # noqa: PLC0415

    cfg = provider.models[0].config
    heads = int(cfg.num_attention_heads)
    kv_heads = int(getattr(cfg, "num_key_value_heads", heads) or heads)
    dim = int(getattr(cfg, "head_dim", None) or cfg.hidden_size // heads)
    dev = provider.models[0].device
    q = torch.randn(2, heads, length, dim, device=dev, dtype=torch.float16)
    kv = torch.randn(2, heads, length, dim, device=dev, dtype=torch.float16)
    kv_small = torch.randn(2, kv_heads, length, dim, device=dev, dtype=torch.float16)
    mask = torch.ones(length, length, device=dev, dtype=torch.bool).tril().expand(2, 1, length, length).clone()
    mask[1, :, :, : length // 4] = False  # row 1 is left-padded
    mask[1, :, : length // 4, 0] = True  # padded queries keep one key, as transformers does
    cases = {
        "causal": {"k": kv, "attn_mask": None, "is_causal": True},
        "masked": {"k": kv, "attn_mask": mask, "is_causal": False},
        "masked_gqa": {"k": kv_small, "attn_mask": mask, "is_causal": False, "enable_gqa": True},
    }
    backends = {"flash": "FLASH_ATTENTION", "efficient": "EFFICIENT_ATTENTION", "cudnn": "CUDNN_ATTENTION"}
    backends["math"] = "MATH"
    out: dict[str, str] = {}
    for name, attr in backends.items():
        be = getattr(SDPBackend, attr, None)
        if be is None:
            continue
        for case, spec in cases.items():
            kw = dict(spec)
            k = kw.pop("k")
            try:
                with sdpa_kernel([be]):
                    F.scaled_dot_product_attention(q, k, k, **kw)
                torch.cuda.synchronize()
                out[f"{name}/{case}"] = "ok"
            except Exception as exc:
                out[f"{name}/{case}"] = f"{type(exc).__name__}: {str(exc).strip().splitlines()[0][:160]}"
    del q, kv, kv_small, mask
    provider.release_memory()
    return out


def out_of_time_at(deadline: float | None) -> bool:
    return deadline is not None and time.time() > deadline


# (name, provider settings). Each is timed on the same greedy decision batch, one batch per replica.
# No variant restricts SDPA kernels: math must stay enabled (see set_sdpa_backends), and with math on,
# torch already prefers the fused kernels that accept an input (flash and cuDNN do not run on a T4).
ATTENTION_VARIANTS: tuple[tuple[str, dict[str, Any]], ...] = (
    ("default", {}),
    ("chunked_prefill_512", {"prefill_chunk_size": 512}),
    ("prefix_cache", {"prefix_cache": True}),
    ("prefix_cache+chunked_prefill_512", {"prefix_cache": True, "prefill_chunk_size": 512}),
)


def _apply(provider: Any, settings: dict[str, Any]) -> None:
    provider.prefix_cache = bool(settings.get("prefix_cache", False))
    provider.prefill_chunk_size = settings.get("prefill_chunk_size")
    provider.set_sdpa_backends(settings.get("sdpa_backends"))
    provider._oom_cap = None  # a cap learned under one variant must not shape the next


def attention_variants(
    provider: Any,
    prompts: list[dict[str, Any]],
    *,
    rows_per_replica: int,
    max_new_tokens: int = 32,
    seed: int = 90_000,
    deadline: float | None = None,
) -> dict[str, Any]:
    """Time prefill-dominated greedy generation under each attention variant; pick the fastest sound one.

    A variant is eligible when it ran without error or out-of-memory splits and its greedy texts match
    the default variant's for at least half the rows (fp16 kernels may legitimately diverge late).
    """
    torch = provider.torch
    replicas = len(provider.models)
    rows = min(len(prompts), rows_per_replica * replicas)
    reqs = _requests(prompts[:rows], max_new_tokens, 0.0, 1.0, seed)
    saved_batch = provider.batch_size
    provider.batch_size = rows_per_replica
    results: dict[str, Any] = {}
    reference: list[str] | None = None
    for name, settings in ATTENTION_VARIANTS:
        if deadline is not None and time.time() > deadline:
            results[name] = {"skipped": "deadline"}
            continue
        _apply(provider, settings)
        provider.reset_peak_memory()
        ooms = int(provider.stats.get("oom_splits", 0))
        row: dict[str, Any] = {"settings": settings, "rows": rows}
        texts: list[str] | None = None
        t0 = time.time()
        try:
            texts = [r.text for r in provider.generate(reqs)]
        except Exception as exc:
            row["error"] = f"{type(exc).__name__}: {str(exc).strip().splitlines()[0][:200]}"
        if texts is not None:
            row["seconds"] = round(time.time() - t0, 2)
        provider.release_memory()
        row["oom_splits"] = int(provider.stats.get("oom_splits", 0)) - ooms
        if torch.cuda.is_available():
            row["peak_vram_gb"] = [round(torch.cuda.max_memory_allocated(d) / 1e9, 2) for d in provider.devices]
        if texts is not None:
            if name == "default":
                reference = texts
            if reference is not None:
                same = sum(a == b for a, b in zip(texts, reference, strict=True))
                row["same_text_as_default"] = round(same / rows, 3)
        results[name] = row
    _apply(provider, {})
    provider.batch_size = saved_batch
    sound = {
        n: r["seconds"]
        for n, r in results.items()
        if "seconds" in r and not r.get("oom_splits") and r.get("same_text_as_default", 1.0) >= 0.5
    }
    # Within 5 % of the fastest, the simplest variant wins (declaration order): timing noise is not a reason.
    best = min(sound.values(), default=0.0)
    selected = next((n for n, _ in ATTENTION_VARIANTS if n in sound and sound[n] <= 1.05 * best), "default")
    return {"variants": results, "selected": selected, "selected_settings": dict(ATTENTION_VARIANTS)[selected]}


def run_benchmark(
    provider: InferenceProvider,
    prompt_set: dict[str, list[dict[str, Any]]],
    *,
    batch_sizes: tuple[int, ...] = (8, 16, 32),
    max_new_tokens: int = 350,
    temperature: float = 0.7,
    top_p: float = 0.9,
    seed: int = 1000,
    deadline: float | None = None,
    attention: dict[str, Any] | None = None,
    report: dict[str, Any] | None = None,
    on_phase: Callable[[str], None] | None = None,
) -> dict[str, Any]:
    """Optional attention phase, throughput sweep, then output validity.

    ``attention`` = ``{"rows_per_replica": n, "select": bool}`` probes SDPA kernels, times the attention
    variants and, with ``select``, runs the rest of the benchmark under the fastest sound variant.
    ``deadline`` (unix time) skips remaining phases.

    Results go into ``report`` (a new dict if None) as each phase finishes, and ``on_phase(name)`` is
    called after it, so a caller keeps every finished measurement when a later phase raises. bench-002
    lost 11 minutes of measurements because the report was only returned at the end.
    """
    if report is None:
        report = {}
    report.update({"provider": provider.info(), "throughput": [], "validity": {}, "samples": {}})
    report["phase_seconds"] = {}
    t_phase = time.time()

    def done(phase: str) -> None:
        nonlocal t_phase
        report["phase_seconds"][phase] = round(time.time() - t_phase, 1)
        t_phase = time.time()
        if on_phase is not None:
            on_phase(phase)

    decisions = prompt_set["decision"]
    if attention and hasattr(provider, "set_sdpa_backends") and not out_of_time_at(deadline):
        report["sdpa_probe"] = sdpa_probe(provider)
        att = attention_variants(
            provider, decisions, rows_per_replica=int(attention.get("rows_per_replica", 8)), deadline=deadline
        )
        report["attention"] = att
        if attention.get("select"):
            _apply(provider, att["selected_settings"])
        report["provider"] = provider.info()
        done("attention")

    def out_of_time(phase: str) -> bool:
        if deadline is not None and time.time() > deadline:
            report.setdefault("skipped_phases", []).append(phase)
            return True
        return False

    def stat(key: str) -> int:
        return int(getattr(provider, "stats", {}).get(key, 0))

    # -- throughput sweep on decision prompts (the dominant workload)
    for bs in batch_sizes:
        if out_of_time(f"throughput@{bs}"):
            continue
        if hasattr(provider, "batch_size"):
            provider.batch_size = bs
        if hasattr(provider, "reset_peak_memory"):
            provider.reset_peak_memory()
        n = min(len(decisions), max(bs * 4, 32))
        reqs = _requests(decisions[:n], max_new_tokens, temperature, top_p, seed)
        ooms, batches = stat("oom_splits"), stat("batches")
        t0 = time.time()
        res = provider.generate(reqs)
        dt = max(time.time() - t0, 1e-6)
        toks_in = sum(r.prompt_tokens for r in res)
        toks_out = sum(r.completion_tokens for r in res)
        report["throughput"].append(
            {
                "batch_size": bs,
                "batches": stat("batches") - batches,
                "oom_splits": stat("oom_splits") - ooms,
                "peak_vram_gb": provider.info().get("peak_vram_gb"),
                "sequences": n,
                "seconds": round(dt, 2),
                "seq_per_s": round(n / dt, 3),
                "prompt_tok_per_s": round(toks_in / dt, 1),
                "completion_tok_per_s": round(toks_out / dt, 1),
                "mean_prompt_tokens": round(toks_in / n, 1),
                "mean_completion_tokens": round(toks_out / n, 1),
                "truncated": sum(r.finish_reason == "length" for r in res),
            }
        )
        done(f"throughput@{bs}")
    if not report["throughput"]:
        return report
    best = max(report["throughput"], key=lambda r: r["seq_per_s"])
    if hasattr(provider, "batch_size"):
        provider.batch_size = best["batch_size"]
    report["best_batch_size"] = best["batch_size"]
    # -- validity on the full sets at the best batch size
    if out_of_time("validity"):
        return report
    t0 = time.time()
    res = provider.generate(_requests(decisions, max_new_tokens, temperature, top_p, seed + 50_000))
    ok = 0
    types: Counter[str] = Counter()
    steps: list[int] = []
    errors: Counter[str] = Counter()
    for item, r in zip(decisions, res, strict=True):
        pd = parse_decision(r.text, max_steps=4, busy=item["busy"])
        if pd.ok:
            ok += 1
            steps.append(len(pd.plan))
            types.update(s["type"] for s in pd.plan)
        for e in pd.errors:
            errors[e.split(":")[0][:60]] += 1
    report["validity"]["decision"] = {
        "n": len(decisions),
        "parse_ok_rate": round(ok / max(1, len(decisions)), 3),
        "mean_plan_steps": round(sum(steps) / max(1, len(steps)), 2),
        "action_types": dict(types.most_common()),
        "error_kinds": dict(errors.most_common(8)),
        "truncated": sum(r.finish_reason == "length" for r in res),
        "seconds": round(time.time() - t0, 2),
        "mean_completion_tokens": round(sum(r.completion_tokens for r in res) / max(1, len(res)), 1),
        "max_completion_tokens": max((r.completion_tokens for r in res), default=0),
    }
    report["samples"]["decision"] = [r.text for r in res[:4]]
    done("validity/decision")
    if out_of_time("education"):
        return report
    edu = prompt_set["education"]
    res = provider.generate(_requests(edu, max_new_tokens, temperature, top_p, seed + 60_000))
    stances: Counter[str] = Counter()
    eok = 0
    for r in res:
        good, parsed, _ = _parse_education(r.text)
        if good:
            eok += 1
            stances[parsed["stance"]] += 1
    report["validity"]["education"] = {
        "n": len(edu),
        "parse_ok_rate": round(eok / max(1, len(edu)), 3),
        "stances": dict(stances),
        "truncated": sum(r.finish_reason == "length" for r in res),
    }
    report["samples"]["education"] = [r.text for r in res[:: max(1, len(res) // 6)]][:6]
    done("validity/education")
    refl = prompt_set["reflection"]
    if refl and not out_of_time("reflection"):
        res = provider.generate(_requests(refl, max_new_tokens, temperature, top_p, seed + 70_000))
        rok = 0
        for item, r in zip(refl, res, strict=True):
            good, _, _ = _parse_reflection(r.text, set(item["memory_ids"]), set(item["belief_ids"]))
            rok += int(good)
        report["validity"]["reflection"] = {
            "n": len(refl),
            "parse_ok_rate": round(rok / len(refl), 3),
            "truncated": sum(r.finish_reason == "length" for r in res),
        }
        report["samples"]["reflection"] = [r.text for r in res[:2]]
        done("validity/reflection")
    report["provider_after"] = provider.info()
    return report
