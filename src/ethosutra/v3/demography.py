"""JIVA: simplified human-inspired biology (documented in docs/simulation/v3-world.md).

Hazards are integrated, not sampled day by day: each person carries, per competing process (death,
conception, infection), an accumulated hazard ``H`` (micro-units) that grows at the current daily rate, and
a threshold ``E`` drawn once from an exponential distribution. The event happens on the first day on which
``H >= E``. This is the "random time change" representation of a Poisson process (as in the next-reaction
method of Gibson & Bruck, 2000): it yields the same distribution as daily Bernoulli draws, but the event day
is known in closed form, so the adaptive scheduler and the daily reference scheduler agree exactly.

Rates change only at discontinuities (monthly age updates, nutrition bands, pregnancy, union, season,
shelter, disease), never continuously, so ageing is never accelerated relative to the rest of the world.
"""

from __future__ import annotations

import math
from functools import lru_cache

from ethosutra.core.rng import stream
from ethosutra.v3.calendar import DAYS_PER_MONTH, DAYS_PER_YEAR
from ethosutra.v3.config import DemographyConfig, HealthConfig, NutritionConfig

MICRO = 1_000_000


def exp_threshold(seed: int, *namespace: int | str) -> int:
    """An Exp(1) threshold in micro-units, from a counter-based stream (deterministic)."""
    g = stream(seed, "E", *namespace)
    u = int(g.integers(1, 2**53)) / 2**53  # (0, 1)
    return int(-math.log(u) * MICRO) + 1


@lru_cache(maxsize=64)
def _siler_table(a1: int, b1: int, a2: int, a3: int, b3: int, share: int) -> tuple[int, ...]:
    """Background hazard (micro per day) by age in months, 0..1499 months."""
    out = []
    for m in range(1500):
        x = (m + 0.5) / 12.0
        yearly = a1 / 1e6 * math.exp(-b1 / 1e3 * x) + a2 / 1e6 + a3 / 1e6 * math.exp(b3 / 1e3 * x)
        yearly = min(yearly, 5.0)
        daily = -math.log(max(1e-12, 1.0 - min(0.999999, 1.0 - math.exp(-yearly)))) / DAYS_PER_YEAR
        out.append(max(1, int(daily * MICRO * share / 1000)))
    return tuple(out)


def background_mortality(d: DemographyConfig, age_days: int) -> int:
    table = _siler_table(
        d.siler_a1_micro,
        d.siler_b1_milli,
        d.siler_a2_micro,
        d.siler_a3_micro,
        d.siler_b3_milli,
        d.background_share_permille,
    )
    return table[min(len(table) - 1, max(0, age_days // DAYS_PER_MONTH))]


def fecundability(d: DemographyConfig, age_days: int) -> int:
    """Daily conception hazard (micro) for a fecund woman in a union, from the monthly probability."""
    years = age_days // DAYS_PER_YEAR
    if years < 15 or years >= 50:
        return 0
    band = str(min(45, (years // 5) * 5))
    f = d.fecundability_permille.get(band, 0)
    if f <= 0:
        return 0
    return int(-math.log(1 - f / 1000) / DAYS_PER_MONTH * MICRO)


def need(n: NutritionConfig, age_days: int, pregnant: bool, nursing: bool) -> int:
    years = age_days // DAYS_PER_YEAR
    base = n.need_by_age[0][1]
    for start, amount in n.need_by_age:
        if years >= start:
            base = amount
    return base + (n.pregnancy_extra if pregnant else 0) + (n.lactation_extra if nursing else 0)


def labor_capacity(
    age_days: int, *, sick: bool, starving: bool, pregnant_late: bool, infant_care: bool, h: HealthConfig
) -> int:
    """Share of a full adult working day (permille)."""
    if sick:
        return 0
    years = age_days // DAYS_PER_YEAR
    if years < 6:
        cap = 0
    elif years < 12:
        cap = 250
    elif years < 16:
        cap = 600
    elif years < 60:
        cap = 1000
    elif years < 70:
        cap = 700
    else:
        cap = 350
    if starving:
        cap = cap * 500 // 1000
    if pregnant_late:
        cap = cap * 600 // 1000
    if infant_care:
        cap = cap * h.child_care_labor_permille // 1000
    return cap


def reserve_band(n: NutritionConfig, reserve: int) -> int:
    """0 = empty, 1 = starving, 2 = hungry, 3 = fed."""
    if reserve <= 0:
        return 0
    if reserve < n.reserve_max * n.severe_permille // 1000:
        return 1
    if reserve < n.reserve_max * n.low_permille // 1000:
        return 2
    return 3


def band_levels(n: NutritionConfig) -> tuple[int, int, int]:
    return (1, n.reserve_max * n.severe_permille // 1000, n.reserve_max * n.low_permille // 1000)


_ONSETS = ("b", "d", "f", "k", "l", "m", "n", "p", "r", "s", "t", "v", "z", "h", "")
_VOWELS = ("a", "e", "i", "o", "u")
_CODAS = ("", "", "", "n", "r", "l", "s")


def make_name(seed: int, *namespace: int | str) -> str:
    """Invented neutral syllables (no real-culture cues); identical rule in every region."""
    g = stream(seed, "name", *namespace)
    while True:
        parts = []
        for i in range(int(g.integers(2, 4))):
            onset = _ONSETS[int(g.integers(0, len(_ONSETS)))]
            if i == 0 and not onset:
                onset = "t"
            parts.append(onset + _VOWELS[int(g.integers(0, len(_VOWELS)))])
        name = ("".join(parts) + _CODAS[int(g.integers(0, len(_CODAS)))]).capitalize()
        if 3 <= len(name) <= 9:
            return name
