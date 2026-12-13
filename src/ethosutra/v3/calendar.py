"""CHRONOS calendar: one integer clock, in simulated days.

Every V3 timestamp ``t`` is a whole number of days since the world began (day 0 = year 1, month 1,
day 1). Events of the same day are ordered by phase, then by kind (``engine.PRIO``: a death before a birth),
then by entity key and only then by scheduling sequence, which gives fine-grained, deterministic ordering
without fractional time. The calendar is fixed (not configurable) so that age, pregnancy,
seasons, schooling and production keep biologically meaningful relationships:

* a week is 6 days (5 weeks per month), a month 30 days, a season 3 months, a year 360 days;
* seasons: spring, summer, autumn, winter (in that order, starting with spring).

The 360-day year is a documented simplification (docs/simulation/v3-world.md). Ageing advances with
the same clock as everything else: wall-clock acceleration never changes the rate of ageing.
"""

from __future__ import annotations

DAYS_PER_WEEK = 6
DAYS_PER_MONTH = 30
MONTHS_PER_SEASON = 3
DAYS_PER_SEASON = DAYS_PER_MONTH * MONTHS_PER_SEASON
SEASONS = ("spring", "summer", "autumn", "winter")
DAYS_PER_YEAR = DAYS_PER_SEASON * len(SEASONS)
MONTHS_PER_YEAR = DAYS_PER_YEAR // DAYS_PER_MONTH

# Ordering of things that happen on the same day (lower first).
PHASE_DISCRETE = 0  # threshold crossings and scheduled individual events (deaths, births, completions)
PHASE_MONTH = 10  # monthly processes (demography, learning, regrowth, spoilage)
PHASE_SEASON = 20  # seasonal processes (sowing/harvest windows, shocks)
PHASE_YEAR = 30  # annual summaries
PHASE_WEEK = 40  # weekly household planning (after the state of the day is settled)
PHASE_COGNITION = 50  # cognitive situations raised during the day


def year_of(t: int) -> int:
    """Calendar year, starting at 1."""
    return t // DAYS_PER_YEAR + 1


def day_of_year(t: int) -> int:
    return t % DAYS_PER_YEAR


def season_index(t: int) -> int:
    return day_of_year(t) // DAYS_PER_SEASON


def season_of(t: int) -> str:
    return SEASONS[season_index(t)]


def month_index(t: int) -> int:
    """0..11 within the year."""
    return day_of_year(t) // DAYS_PER_MONTH


def is_week_start(t: int) -> bool:
    return t % DAYS_PER_WEEK == 0


def is_month_start(t: int) -> bool:
    return t % DAYS_PER_MONTH == 0


def is_season_start(t: int) -> bool:
    return t % DAYS_PER_SEASON == 0


def is_year_start(t: int) -> bool:
    return t % DAYS_PER_YEAR == 0


def next_multiple(t: int, period: int) -> int:
    """The first time strictly after ``t`` that is a multiple of ``period``."""
    return (t // period + 1) * period


def years(n: int) -> int:
    return n * DAYS_PER_YEAR


def age_years(birth_t: int, t: int) -> int:
    return (t - birth_t) // DAYS_PER_YEAR


def age_months(birth_t: int, t: int) -> int:
    return (t - birth_t) // DAYS_PER_MONTH


def fmt(t: int) -> str:
    """Human-readable date, e.g. ``Y12 autumn d31``."""
    return f"Y{year_of(t)} {season_of(t)} d{day_of_year(t) % DAYS_PER_SEASON + 1}"
