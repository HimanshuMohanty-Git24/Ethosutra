"""Canonical serialization and hashing.

Every authoritative state and event payload must serialize to exactly one byte
sequence so that state hashes are stable across processes, platforms and
replays. Rules:

* JSON with sorted keys, no insignificant whitespace, UTF-8, ``ensure_ascii``
  disabled.
* Floats are forbidden in authoritative state (fixed-point integers are used
  instead). A float reaching the canonical encoder raises ``TypeError`` so that
  nondeterministic numeric drift cannot silently enter a hash.
* Tuples serialize as lists; sets must be converted by the caller (sorted).
* NumPy integer scalars and integer arrays are converted to Python ints/lists.
"""

from __future__ import annotations

import hashlib
import json
from typing import Any

import numpy as np


class CanonicalEncodingError(TypeError):
    """Raised when a value cannot be represented canonically."""


def _normalize(value: Any, path: str = "$") -> Any:
    if value is None or isinstance(value, bool | str):
        return value
    if isinstance(value, int):
        return int(value)
    if isinstance(value, np.integer):
        return int(value)
    if isinstance(value, float | np.floating):
        raise CanonicalEncodingError(f"float at {path} is not permitted in canonical state: {value!r}")
    if isinstance(value, np.ndarray):
        if not np.issubdtype(value.dtype, np.integer) and value.dtype != np.bool_:
            raise CanonicalEncodingError(f"non-integer ndarray at {path}: dtype={value.dtype}")
        return value.astype(np.int64).tolist()
    if isinstance(value, dict):
        out = {}
        for k, v in value.items():
            if not isinstance(k, str):
                raise CanonicalEncodingError(f"non-string key at {path}: {k!r}")
            out[k] = _normalize(v, f"{path}.{k}")
        return out
    if isinstance(value, list | tuple):
        return [_normalize(v, f"{path}[{i}]") for i, v in enumerate(value)]
    if isinstance(value, set | frozenset):
        raise CanonicalEncodingError(f"set at {path}: convert to a sorted list first")
    raise CanonicalEncodingError(f"unsupported type at {path}: {type(value).__name__}")


def canonical_dumps(value: Any) -> str:
    """Serialize ``value`` to its canonical JSON text."""
    return json.dumps(_normalize(value), sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def canonical_bytes(value: Any) -> bytes:
    return canonical_dumps(value).encode("utf-8")


def sha256_hex(data: bytes | str) -> str:
    if isinstance(data, str):
        data = data.encode("utf-8")
    return hashlib.sha256(data).hexdigest()


def canonical_hash(value: Any) -> str:
    """SHA-256 of the canonical serialization of ``value``."""
    return sha256_hex(canonical_bytes(value))


def loose_dumps(value: Any) -> str:
    """Deterministic JSON for *non-authoritative* records (may contain floats).

    Used for logs, inference metadata and analytics where floats such as
    latencies are legitimate. Never use for state hashing.
    """

    def default(o: Any) -> Any:
        if isinstance(o, np.integer):
            return int(o)
        if isinstance(o, np.floating):
            return float(o)
        if isinstance(o, np.ndarray):
            return o.tolist()
        if isinstance(o, set | frozenset):
            return sorted(o)
        raise TypeError(f"not JSON serializable: {type(o).__name__}")

    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, default=default)
