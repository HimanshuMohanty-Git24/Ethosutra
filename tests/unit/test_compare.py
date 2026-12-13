"""Noise-floor comparison arithmetic on a synthetic validation report (test data only)."""

from __future__ import annotations

import pytest

from ethosutra.analytics.compare import compare, render_comparison


def _soc(treatment: str, gifts: int, deaths: int) -> dict:
    return {"treatment": treatment, "social": {"gifts": gifts, "flag": True}, "survival": {"deaths": deaths}}


def test_effect_is_compared_with_control_vs_control_noise() -> None:
    rep = {
        "run_id": "t",
        "societies": {
            "society-1": _soc("control", 10, 0),
            "society-2": _soc("control", 14, 0),
            "society-3": _soc("machiavellian", 30, 1),
        },
    }
    cmp = compare(rep)
    rows = {r["metric"]: r for r in cmp["metrics"]}
    assert set(rows) == {"social.gifts", "survival.deaths"}  # booleans are not metrics
    g = rows["social.gifts"]
    assert g["noise"] == 4 and g["society-3"]["effect"] == 18 and g["society-3"]["exceeds_noise"]
    d = rows["survival.deaths"]
    assert d["noise"] == 0 and d["society-3"]["exceeds_noise"]  # any difference exceeds a zero noise floor
    assert "screening heuristic" in cmp["caveat"]
    assert "society-3 (machiavellian)" in render_comparison(cmp)


def test_needs_two_controls() -> None:
    with pytest.raises(ValueError, match="two control"):
        compare({"societies": {"society-1": _soc("control", 1, 0), "society-2": _soc("stoic", 2, 0)}})
