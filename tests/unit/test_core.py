from __future__ import annotations

import numpy as np
import pytest

from ethosutra.core.canonical import CanonicalEncodingError, canonical_dumps, canonical_hash
from ethosutra.core.rng import derive_int, seeded_permutation, stochastic_round, stream


def test_canonical_sorted_and_compact() -> None:
    assert canonical_dumps({"b": 1, "a": [1, 2]}) == '{"a":[1,2],"b":1}'
    assert canonical_hash({"x": 1, "y": 2}) == canonical_hash({"y": 2, "x": 1})


def test_canonical_rejects_floats_and_sets() -> None:
    with pytest.raises(CanonicalEncodingError):
        canonical_dumps({"x": 1.5})
    with pytest.raises(CanonicalEncodingError):
        canonical_dumps({"x": {1, 2}})
    with pytest.raises(CanonicalEncodingError):
        canonical_dumps(np.array([0.1]))


def test_canonical_numpy_ints() -> None:
    assert canonical_dumps({"a": np.int64(3), "b": np.array([1, 2], dtype=np.uint8)}) == '{"a":3,"b":[1,2]}'


def test_streams_are_reproducible_and_independent() -> None:
    a = stream(1, "society", 0, "gather", 10).integers(0, 1000, size=5)
    b = stream(1, "society", 0, "gather", 10).integers(0, 1000, size=5)
    c = stream(1, "society", 1, "gather", 10).integers(0, 1000, size=5)
    assert a.tolist() == b.tolist()
    assert a.tolist() != c.tolist()
    assert derive_int(9, "world") == derive_int(9, "world")
    assert derive_int(9, "world") != derive_int(9, "population")


def test_seeded_permutation_ignores_input_order() -> None:
    items = ["p03", "p01", "p02", "p04"]
    p1 = seeded_permutation(5, items, "order", 1)
    p2 = seeded_permutation(5, list(reversed(items)), "order", 1)
    assert p1 == p2
    assert sorted(p1) == sorted(items)


def test_stochastic_round_bounds() -> None:
    gen = stream(3, "x")
    for num in range(0, 5000, 37):
        v = stochastic_round(gen, num, 1000)
        assert num // 1000 <= v <= num // 1000 + 1


def test_permutation_fairness_over_many_ticks() -> None:
    """No identifier is systematically first (scheduler fairness, MasterPrompt §14)."""
    items = [f"p{i:02d}" for i in range(6)]
    firsts = {i: 0 for i in items}
    for t in range(3000):
        firsts[seeded_permutation(42, items, "order", t)[0]] += 1
    for count in firsts.values():
        assert 400 < count < 600  # expected 500 each
