"""Exact piecewise-linear quantities (CHRONOS adaptive time).

Between discontinuities every continuously changing quantity of the world (body reserves, hazard
accumulators, household stores, tile stocks, project progress) changes at a constant integer rate per
day. A ``LazyTable`` stores, per cell, the value at a reference day, the rate and the reference day, so
the value on any later day is ``v0 + rate * (t - t0)``: integrating k days in one step is *exactly* the
same integer arithmetic as integrating one day k times. A rate may only change at a day boundary, and
changing it first re-bases the cell.

Threshold crossings are computed in closed form: the first day boundary at which a value has crossed a
level. The adaptive scheduler jumps straight to the earliest crossing of any quantity; the reference
scheduler instead re-bases every cell every day and scans the levels (``tests/v3/test_v3_world.py``
checks the two produce identical histories). Every cell carries a version number, drawn from one clock per
table, that changes with its rate; a scheduled crossing that is no longer valid is recognised and ignored,
and a version is never reused by another cell.
"""

from __future__ import annotations

from typing import Any

import numpy as np


class LazyTable:
    """Rows are entities (persons, households, tiles, projects); columns are quantities."""

    def __init__(self, columns: tuple[str, ...], capacity: int = 64) -> None:
        self.columns = columns
        self.col = {c: i for i, c in enumerate(columns)}
        k = len(columns)
        self.n = 0
        self.v0 = np.zeros((capacity, k), dtype=np.int64)
        self.rate = np.zeros((capacity, k), dtype=np.int64)
        self.t0 = np.zeros((capacity, k), dtype=np.int64)
        self.version = np.zeros((capacity, k), dtype=np.int64)
        self.clock = 0

    # -- rows ---------------------------------------------------------------------------------------
    def add_row(self, t: int, values: dict[str, int] | None = None) -> int:
        if self.n >= self.v0.shape[0]:
            grow = max(64, self.v0.shape[0])
            k = len(self.columns)
            for name in ("v0", "rate", "t0", "version"):
                arr = getattr(self, name)
                setattr(self, name, np.concatenate([arr, np.zeros((grow, k), dtype=np.int64)]))
        r = self.n
        self.n += 1
        self.t0[r, :] = t
        self.clock += 1
        self.version[r, :] = self.clock  # never the version of a cell that existed before
        if values:
            for c, v in values.items():
                self.v0[r, self.col[c]] = int(v)
        return r

    # -- reading ------------------------------------------------------------------------------------
    def value(self, r: int, c: str | int, t: int) -> int:
        j = self.col[c] if isinstance(c, str) else c
        return int(self.v0[r, j] + self.rate[r, j] * (t - self.t0[r, j]))

    def values(self, c: str, t: int) -> np.ndarray:
        """Column ``c`` for every row at day ``t`` (vectorised)."""
        j = self.col[c]
        n = self.n
        out: np.ndarray = self.v0[:n, j] + self.rate[:n, j] * (t - self.t0[:n, j])
        return out

    def get_rate(self, r: int, c: str) -> int:
        return int(self.rate[r, self.col[c]])

    # -- writing ------------------------------------------------------------------------------------
    def rebase(self, r: int, j: int, t: int) -> None:
        if self.t0[r, j] != t:
            self.v0[r, j] = self.v0[r, j] + self.rate[r, j] * (t - self.t0[r, j])
            self.t0[r, j] = t

    def set_rate(self, r: int, c: str, t: int, rate: int) -> bool:
        """Change a rate at day ``t``; returns True if it actually changed (version bumped)."""
        j = self.col[c]
        self.rebase(r, j, t)
        if self.rate[r, j] == rate:
            return False
        self.rate[r, j] = int(rate)
        self._bump(r, j)
        return True

    def add(self, r: int, c: str, t: int, delta: int) -> int:
        """Add a discrete amount at day ``t`` (rate unchanged, version bumped). Returns the new value."""
        j = self.col[c]
        self.rebase(r, j, t)
        self.v0[r, j] += int(delta)
        self._bump(r, j)
        return int(self.v0[r, j])

    def set_value(self, r: int, c: str, t: int, value: int) -> None:
        j = self.col[c]
        self.rebase(r, j, t)
        self.v0[r, j] = int(value)
        self._bump(r, j)

    def rebase_all(self, t: int) -> None:
        """Integrate every cell to day ``t`` (used by the daily reference scheduler)."""
        n = self.n
        self.v0[:n] = self.v0[:n] + self.rate[:n] * (t - self.t0[:n])
        self.t0[:n] = t

    def _bump(self, r: int, j: int) -> None:
        # one clock for the whole table, so a version is never reused by another row: a stale scheduled
        # crossing can never match a cell that was created or reassigned after it (resume == continuous run)
        self.clock += 1
        self.version[r, j] = self.clock

    def cell_version(self, r: int, c: str) -> int:
        return int(self.version[r, self.col[c]])

    # -- serialisation ---------------------------------------------------------------------------------
    def to_state(self, t: int) -> dict[str, Any]:
        """Canonical form: values at ``t`` and rates (reference days are not part of the state)."""
        n = self.n
        vals = self.v0[:n] + self.rate[:n] * (t - self.t0[:n])
        return {"columns": list(self.columns), "values": vals.copy(), "rates": self.rate[:n].copy()}

    def load_state(self, d: dict[str, Any], t: int) -> None:
        vals = np.array(d["values"], dtype=np.int64).reshape((-1, len(self.columns)))
        rates = np.array(d["rates"], dtype=np.int64).reshape((-1, len(self.columns)))
        n = vals.shape[0]
        cap = max(64, n + 64)
        k = len(self.columns)
        self.v0 = np.zeros((cap, k), dtype=np.int64)
        self.rate = np.zeros((cap, k), dtype=np.int64)
        self.t0 = np.full((cap, k), t, dtype=np.int64)
        self.version = np.zeros((cap, k), dtype=np.int64)
        self.clock = 0
        self.v0[:n] = vals
        self.rate[:n] = rates
        self.n = n


def first_day_below(v0: int, rate: int, t0: int, level: int, after: int) -> int | None:
    """First day ``tau > after`` with ``v0 + rate*(tau - t0) < level`` (None if never)."""
    if rate >= 0:
        return None
    d = (v0 - level) // (-rate) + 1  # smallest d with v0 + rate*d < level
    tau = t0 + d
    return tau if tau > after else after + 1


def first_day_at_least(v0: int, rate: int, t0: int, level: int, after: int) -> int | None:
    """First day ``tau > after`` with ``v0 + rate*(tau - t0) >= level`` (None if never)."""
    if rate <= 0:
        return None
    d = -((v0 - level) // rate)  # ceil((level - v0) / rate)
    tau = t0 + max(d, 0)
    return tau if tau > after else after + 1
