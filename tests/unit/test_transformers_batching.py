"""Batch formation and out-of-memory recovery of the Transformers provider (no model needed)."""

from __future__ import annotations

import sys
import threading
from typing import Any

import pytest

from ethosutra.inference.base import GenerationRequest, GenerationResult

torch = pytest.importorskip("torch")
transformers_provider = pytest.importorskip("ethosutra.inference.transformers_provider")


class _Tok:
    """Whitespace 'tokenizer': one token per word."""

    def __call__(self, text: str, add_special_tokens: bool = False) -> dict[str, list[str]]:
        return {"input_ids": text.split()}


def _provider(batch_size: int, max_batch_tokens: int | None, replicas: int = 1) -> Any:
    p = object.__new__(transformers_provider.TransformersProvider)
    p.torch = torch
    p.tokenizer = _Tok()
    p.batch_size = batch_size
    p.max_batch_tokens = max_batch_tokens
    p.max_prompt_tokens = 10_000
    p._oom_cap = None
    p.prefix_cache = False
    p.models = [object()] * replicas
    p._locks = [threading.Lock() for _ in range(replicas)]
    p._stats_lock = threading.Lock()
    p.stats = {"oom_splits": 0, "batches": 0}
    p.release_memory = lambda: None
    return p


def _req(i: int, words: int, max_new: int = 10) -> tuple[GenerationRequest, str]:
    r = GenerationRequest(
        request_id=f"r{i:02d}",
        messages=({"role": "user", "content": "x"},),
        max_new_tokens=max_new,
        temperature=0.7,
        top_p=0.9,
        seed=i,
    )
    return r, " ".join(["w"] * words)


def test_batches_respect_row_cap_and_sort_by_length() -> None:
    p = _provider(batch_size=3, max_batch_tokens=None)
    rendered = [_req(i, words) for i, words in enumerate([50, 10, 40, 20, 30, 60, 5])]
    batches = p._make_batches(rendered)
    assert [len(b) for b in batches] == [3, 3, 1]
    lengths = [len(text.split()) for b in batches for _, text in b]
    assert lengths == sorted(lengths)


def test_small_groups_spread_over_replicas_in_even_batches() -> None:
    two = _provider(batch_size=12, max_batch_tokens=None, replicas=2)
    assert [len(b) for b in two._make_batches([_req(i, 10) for i in range(10)])] == [5, 5]
    assert [len(b) for b in two._make_batches([_req(i, 10) for i in range(13)])] == [7, 6]
    assert [len(b) for b in two._make_batches([_req(0, 10)])] == [1]
    one = _provider(batch_size=12, max_batch_tokens=None, replicas=1)
    assert [len(b) for b in one._make_batches([_req(i, 10) for i in range(10)])] == [10]
    assert [len(b) for b in one._make_batches([_req(i, 10) for i in range(13)])] == [7, 6]


def test_batches_respect_kv_token_budget() -> None:
    # rows x (longest prompt + max_new) <= 300 -> prompts of ~90 words + 10 new: at most 3 rows
    p = _provider(batch_size=16, max_batch_tokens=300)
    rendered = [_req(i, 90) for i in range(7)]
    batches = p._make_batches(rendered)
    assert all(len(b) * (90 + 10) <= 300 for b in batches)
    assert sum(len(b) for b in batches) == 7
    # a single over-budget prompt still forms its own batch rather than being dropped
    big = _provider(batch_size=16, max_batch_tokens=50)._make_batches([_req(0, 90)])
    assert [len(b) for b in big] == [1]


def test_sampling_settings_never_mix() -> None:
    p = _provider(batch_size=8, max_batch_tokens=None)
    a = [_req(i, 10, max_new=10) for i in range(3)]
    b = [_req(10 + i, 10, max_new=20) for i in range(3)]
    batches = p._make_batches(a + b)
    for batch in batches:
        assert len({r.max_new_tokens for r, _ in batch}) == 1


def test_oom_splits_batch_and_caps_later_batches() -> None:
    p = _provider(batch_size=8, max_batch_tokens=None)
    calls: list[int] = []

    def fake_once(replica: int, batch: list[tuple[GenerationRequest, str]]) -> list[GenerationResult]:
        calls.append(len(batch))
        if len(batch) > 2:
            raise torch.cuda.OutOfMemoryError("simulated")
        return [GenerationResult(r.request_id, "ok", 1, 1, 1.0, "stop", "m") for r, _ in batch]

    p._generate_once = fake_once
    batch = [_req(i, 5) for i in range(8)]
    out = p._generate_batch(0, batch)
    assert [r.request_id for r in out] == [r.request_id for r, _ in batch]  # order preserved
    assert p.stats["oom_splits"] == 3  # 8 -> 4+4 -> each 4 -> 2+2
    assert p._oom_cap == 2
    assert max(len(b) for b in p._make_batches([_req(i, 5) for i in range(8)])) == 2

    # Retries must run outside the except block: the active exception's traceback would keep the failed
    # attempt's activations alive on the GPU (bench-001: every retry down to one row ran out of memory).
    handling: list[bool] = []

    def record_once(replica: int, batch: list[tuple[GenerationRequest, str]]) -> list[GenerationResult]:
        handling.append(sys.exc_info()[0] is not None)
        if len(batch) > 1:
            raise torch.cuda.OutOfMemoryError("simulated")
        return [GenerationResult(r.request_id, "ok", 1, 1, 1.0, "stop", "m") for r, _ in batch]

    p._generate_once = record_once
    p._generate_batch(0, [_req(i, 5) for i in range(4)])
    assert handling and not any(handling)

    def always_oom(replica: int, batch: list[tuple[GenerationRequest, str]]) -> list[GenerationResult]:
        raise torch.cuda.OutOfMemoryError("simulated")

    p._generate_once = always_oom
    with pytest.raises(torch.cuda.OutOfMemoryError):
        p._generate_batch(0, [_req(0, 5)])


def test_work_queue_uses_every_replica_and_returns_in_request_order() -> None:
    p = _provider(batch_size=2, max_batch_tokens=None, replicas=2)
    used: set[int] = set()
    lock = threading.Lock()
    p._render = lambda messages: "w " * 5

    def fake_once(replica: int, batch: list[tuple[GenerationRequest, str]]) -> list[GenerationResult]:
        with lock:
            used.add(replica)
        threading.Event().wait(0.01)
        return [GenerationResult(r.request_id, f"rep{replica}", 1, 1, 1.0, "stop", "m") for r, _ in batch]

    p._generate_once = fake_once
    reqs = [_req(i, 5)[0] for i in range(10)]
    out = p.generate(reqs)
    assert [r.request_id for r in out] == [r.request_id for r in reqs]
    assert used == {0, 1}
