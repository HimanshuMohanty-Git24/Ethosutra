"""Stateless, counter-based random streams.

Design (see docs/decisions/0003-stateless-random-streams.md):

Every random draw in the engine comes from a generator derived from a tuple
``(root_seed, namespace..., tick)`` through NumPy's ``SeedSequence``. Because
generators are *derived* rather than *advanced*, the engine never needs to
persist RNG state: resuming from any tick boundary reproduces exactly the
same random numbers. It also guarantees stream independence:

* ``external`` streams depend only on the experiment seed, so environmental
  shocks are identical across matched societies regardless of what agents do.
* ``society`` streams additionally depend on a society *slot* index (not on
  the treatment), so endogenous randomness in one world can never perturb
  another world's sequence.
"""

from __future__ import annotations

import hashlib
from collections.abc import Sequence

import numpy as np

_MASK32 = 0xFFFFFFFF


def _word(token: int | str) -> list[int]:
    """Map a namespace token to 32-bit words deterministically."""
    if isinstance(token, bool):
        raise TypeError("bool is not a valid RNG namespace token")
    if isinstance(token, int):
        if token < 0:
            raise ValueError("negative RNG namespace tokens are not permitted")
        words = []
        t = token
        while True:
            words.append(t & _MASK32)
            t >>= 32
            if t == 0:
                break
        return [len(words), *words]
    digest = hashlib.sha256(token.encode("utf-8")).digest()
    return [int.from_bytes(digest[i : i + 4], "little") for i in range(0, 16, 4)]


def derive_seed_words(root_seed: int, namespace: Sequence[int | str]) -> list[int]:
    words = _word(root_seed)
    for token in namespace:
        words.extend(_word(token))
    return words


def stream(root_seed: int, *namespace: int | str) -> np.random.Generator:
    """Return a fresh generator for ``(root_seed, *namespace)``.

    Identical arguments always yield an identical sequence.
    """
    return np.random.Generator(np.random.PCG64(np.random.SeedSequence(derive_seed_words(root_seed, namespace))))


def derive_int(root_seed: int, *namespace: int | str, bits: int = 63) -> int:
    """Derive a deterministic non-negative integer (e.g. a child seed)."""
    gen = stream(root_seed, *namespace)
    return int(gen.integers(0, 2**bits, dtype=np.uint64))


def seeded_permutation(root_seed: int, items: Sequence[str], *namespace: int | str) -> list[str]:
    """Deterministic fair ordering of ``items`` (sorted first to remove input-order bias)."""
    ordered = sorted(items)
    if len(ordered) <= 1:
        return ordered
    gen = stream(root_seed, *namespace)
    idx = gen.permutation(len(ordered))
    return [ordered[int(i)] for i in idx]


def bernoulli_permille(gen: np.random.Generator, permille: int) -> bool:
    """Integer-probability Bernoulli draw: True with probability permille/1000."""
    if permille <= 0:
        return False
    if permille >= 1000:
        return True
    return int(gen.integers(0, 1000)) < permille


def stochastic_round(gen: np.random.Generator, numerator: int, denominator: int) -> int:
    """Round numerator/denominator to an int, rounding up with probability equal to the remainder.

    Uses only integer arithmetic so results are platform independent.
    """
    if denominator <= 0:
        raise ValueError("denominator must be positive")
    if numerator <= 0:
        return 0
    q, r = divmod(numerator, denominator)
    if r and int(gen.integers(0, denominator)) < r:
        q += 1
    return q
