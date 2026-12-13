"""Tests for the local Laya decision provider and its evaluation suite.

Everything except the ``slow`` tests runs without the model weights (pure helpers, a fake tokenizer and fake
deciders). The ``slow`` tests load the real pinned checkpoint and are skipped when it is not present.
"""

from __future__ import annotations

import math
import random
import subprocess
import sys
from collections import Counter
from pathlib import Path
from typing import Any

import pytest

from ethosutra.v3.laya import (
    LAYA_MODEL_ID,
    LAYA_REVISION,
    OPTION_TOKEN_CAP,
    LayaDecider,
    LayaIntegrityError,
    LayaItem,
    LayaResult,
    argmax_lowest,
    build_sequence,
    decide,
    default_model_dir,
    laya_available,
    render_options,
    resolve_temperature,
    softmax,
    temperature_bucket,
    to_permille,
    validate_item,
    verify_weights,
)
from ethosutra.v3.laya_eval import (
    CATEGORIES,
    ECE_BINS,
    EvalCase,
    brier,
    build_cases,
    ece,
    fit_temperature,
    nll,
    permute,
    quantile,
    run_probe,
    run_suite,
    seeded_permutations,
    split_half,
    verdict,
)

# --------------------------------------------------------------------------------------------- fakes


class FakeTokenizer:
    """Whitespace tokenizer with a growing vocabulary and BERT-style special tokens."""

    mask_token = "[MASK]"
    pad_token_id = 0
    cls_token_id = 1
    sep_token_id = 2
    mask_token_id = 4

    def __init__(self) -> None:
        self.vocab: dict[str, int] = {}

    def __call__(self, text: str, *, add_special_tokens: bool = True) -> dict[str, list[int]]:
        assert add_special_tokens is False
        return {"input_ids": [self.vocab.setdefault(w, 100 + len(self.vocab)) for w in text.split()]}


def _item(n_options: int = 3, item_id: str = "x", state: str = "I am hungry.") -> LayaItem:
    return LayaItem(
        item_id, "survival", "What do I do?", tuple((f"k{i}", f"option {i}") for i in range(n_options)), state
    )


def _base_id(item_id: str) -> str:
    return item_id.split("#", maxsplit=1)[0]


class OracleDecider:
    """Knows every correct key; key-dependent (order-independent) logits where there is no right answer."""

    min_confidence = 600

    def __init__(self) -> None:
        self.answers: dict[str, str | None] = {}
        for case in build_cases():
            self.answers[case.item.item_id] = case.correct
            if case.swap_item is not None:
                self.answers[case.swap_item.item_id] = case.swap_correct
        self.seen: list[LayaItem] = []

    def temperature(self, n_options: int) -> float:
        return 1.5

    def _logits(self, item: LayaItem) -> tuple[float, ...]:
        correct = self.answers.get(_base_id(item.item_id))
        if correct is None:
            return tuple(sum(map(ord, key)) % 97 / 10.0 for key, _ in item.options)
        return tuple(5.0 if key == correct else 0.0 for key, _ in item.options)

    def evaluate_detailed(self, items: list[LayaItem]) -> list[tuple[LayaResult, tuple[float, ...]]]:
        self.seen.extend(items)
        out = []
        for item in items:
            logits = self._logits(item)
            out.append((decide(item.item_id, logits, self.temperature(len(logits)), self.min_confidence, 1.0), logits))
        return out


class FirstOptionDecider(OracleDecider):
    """Always prefers whatever option is listed first (pure position bias)."""

    def _logits(self, item: LayaItem) -> tuple[float, ...]:
        return tuple(3.0 if i == 0 else 0.0 for i in range(len(item.options)))


# --------------------------------------------------------------------------------------------- helpers


def test_render_options_with_and_without_description() -> None:
    assert render_options([("eat", "eat bread"), ("sleep", "")]) == ["eat: eat bread", "sleep"]


@pytest.mark.parametrize(
    ("n", "bucket"),
    [
        (1, "choice:2"),
        (2, "choice:2"),
        (3, "choice:3-5"),
        (5, "choice:3-5"),
        (6, "choice:6-10"),
        (8, "choice:6-10"),
        (10, "choice:6-10"),
        (11, "choice:11+"),
    ],
)
def test_temperature_bucket(n: int, bucket: str) -> None:
    assert temperature_bucket(n) == bucket


def test_temperature_bucket_rejects_zero() -> None:
    with pytest.raises(ValueError, match="at least one"):
        temperature_bucket(0)


def test_resolve_temperature_precedence_and_clamp() -> None:
    table = {"choice:2": 1.9, "choice:3-5": 1.76, "choice:11+": 0.1006}
    assert resolve_temperature(2, table, 1.6) == 1.9
    assert resolve_temperature(7, table, 1.6) == 1.6  # bucket missing -> default
    assert resolve_temperature(3, table, 1.6, {"choice:3-5": 2.5}) == 2.5  # override wins
    assert resolve_temperature(12, table, 1.6) == 0.5  # clamped up
    assert resolve_temperature(3, table, 1.6, {"choice:3-5": 9.0}) == 5.0  # clamped down
    with pytest.raises(ValueError, match="positive"):
        resolve_temperature(3, table, 1.6, {"choice:3-5": -1.0})


def test_softmax_and_temperature() -> None:
    p = softmax([2.0, 0.0])
    assert math.isclose(sum(p), 1.0)
    assert softmax([2.0, 0.0], 2.0)[0] < p[0]  # higher temperature flattens
    with pytest.raises(ValueError, match="non-finite"):
        softmax([math.inf, 0.0])


def test_to_permille_sums_to_1000_and_breaks_ties_low() -> None:
    rng = random.Random(3)
    for _ in range(500):
        k = rng.randint(2, 8)
        probs = softmax([rng.uniform(-6, 6) for _ in range(k)])
        permille = to_permille(probs)
        assert sum(permille) == 1000
        assert all(isinstance(v, int) and v >= 0 for v in permille)
        assert all(abs(v - p * 1000) < 1.0 for v, p in zip(permille, probs, strict=True))
    assert to_permille([1 / 3, 1 / 3, 1 / 3]) == (334, 333, 333)
    assert to_permille([0.5, 0.5]) == (500, 500)
    with pytest.raises(ValueError, match="invalid"):
        to_permille([0.5, -0.1])


def test_argmax_ties_go_to_lowest_index() -> None:
    assert argmax_lowest([500, 500]) == 0
    assert argmax_lowest([100, 450, 450]) == 1
    assert argmax_lowest([1, 2, 3]) == 2


def test_decide_abstention_threshold_is_inclusive() -> None:
    logits = (math.log(1.5), 0.0)  # p = (0.6, 0.4) at T = 1
    kept = decide("a", logits, 1.0, 600, 2.5)
    assert kept.probabilities == (600, 400) and kept.choice == 0 and kept.confidence == 600
    assert kept.abstained is False and kept.model == LAYA_MODEL_ID and kept.latency_ms == 2.5
    assert decide("a", logits, 1.0, 601, 2.5).abstained is True
    tie = decide("t", (0.0, 0.0), 1.0, 600, 0.0)
    assert tie.choice == 0 and tie.probabilities == (500, 500) and tie.abstained


@pytest.mark.parametrize("n", [2, 5, 8])
def test_validate_item_accepts_2_to_8_options(n: int) -> None:
    validate_item(_item(n))


@pytest.mark.parametrize(
    ("item", "message"),
    [
        (_item(1), "2..8"),
        (_item(9), "2..8"),
        (LayaItem("d", "c", "q?", (("a", ""), ("a", "x")), "s"), "unique"),
        (LayaItem("e", "c", "q?", (("a", ""), (" ", "x")), "s"), "non-empty"),
        (LayaItem("", "c", "q?", (("a", ""), ("b", "")), "s"), "item_id"),
        (LayaItem("f", "c", "  ", (("a", ""), ("b", "")), "s"), "instructions"),
    ],
)
def test_validate_item_rejects(item: LayaItem, message: str) -> None:
    with pytest.raises(ValueError, match=message):
        validate_item(item)


# --------------------------------------------------------------------------------------------- encoding


def test_build_sequence_layout() -> None:
    tok = FakeTokenizer()
    enc = build_sequence(tok, "my store is empty", "what now?", [("eat", "find food"), ("rest", "")])
    ids = list(enc.ids)
    assert ids[0] == tok.cls_token_id and ids[-1] == tok.sep_token_id
    assert len(enc.markers) == 2 and all(ids[m] == tok.mask_token_id for m in enc.markers)
    assert ids[enc.markers[0] - 1] == tok.sep_token_id  # [SEP] closes the question head
    head = [tok.vocab[w] for w in ["choice", "question:", "what", "now?"]]
    assert ids[1 : 1 + len(head)] == head
    state = [tok.vocab[w] for w in ["my", "store", "is", "empty"]]
    assert ids[-1 - len(state) : -1] == state
    assert enc.state_tokens == enc.state_kept == 4 and not enc.state_truncated


def test_build_sequence_scrubs_mask_tokens_and_truncates_state() -> None:
    tok = FakeTokenizer()
    enc = build_sequence(tok, "word " * 600, "a [MASK] question", [("a", "x [MASK] y"), ("b", "")], max_len=64)
    assert len(enc.ids) <= 64 and enc.state_truncated
    assert [i for i in enc.ids if i == tok.mask_token_id] == [enc.ids[m] for m in enc.markers]


def test_build_sequence_caps_and_shrinks_options() -> None:
    tok = FakeTokenizer()
    long_text = " ".join(f"w{i}" for i in range(80))
    enc = build_sequence(tok, "s", "q", [("a", long_text), ("b", "short")])
    assert enc.markers[1] - enc.markers[0] == 1 + OPTION_TOKEN_CAP  # [MASK] + 48 option tokens
    many = [(f"k{i}", long_text) for i in range(8)]
    enc8 = build_sequence(tok, "s", "q", many)
    gaps = {b - a for a, b in zip(enc8.markers, enc8.markers[1:], strict=False)}
    assert gaps == {(192 - 16) // 8} and len(enc8.markers) == 8  # evenly shrunk to 22 tokens each


# --------------------------------------------------------------------------------------------- weights


def test_import_does_not_load_torch() -> None:
    code = "import sys, ethosutra.v3.laya, ethosutra.v3.laya_eval; print('torch' in sys.modules)"
    out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=True).stdout.strip()
    assert out == "False"


def test_default_model_dir_is_outside_repo_and_pinned(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.delenv("ETHOSUTRA_LAYA_DIR", raising=False)
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    assert default_model_dir() == tmp_path / "ethosutra" / "models" / f"laya-{LAYA_REVISION[:7]}"
    monkeypatch.setenv("ETHOSUTRA_LAYA_DIR", str(tmp_path / "x"))
    assert default_model_dir() == tmp_path / "x"


def test_missing_or_wrong_weights_are_refused(tmp_path: Path) -> None:
    assert laya_available(tmp_path) is False
    with pytest.raises(LayaIntegrityError, match="missing"):
        verify_weights(tmp_path)
    for name in (
        "rl_agent_config.json",
        "encoder/config.json",
        "tokenizer/tokenizer.json",
        "tokenizer/tokenizer_config.json",
        "model.safetensors",
    ):
        (tmp_path / name).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / name).write_bytes(b"{}")
    assert laya_available(tmp_path) is False
    with pytest.raises(LayaIntegrityError, match="refusing to load"):
        verify_weights(tmp_path)
    with pytest.raises(LayaIntegrityError):
        LayaDecider(tmp_path)


def test_decider_argument_validation_happens_before_loading(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="min_confidence"):
        LayaDecider(tmp_path, min_confidence=1001)
    with pytest.raises(ValueError, match="threads"):
        LayaDecider(tmp_path, threads=0)
    with pytest.raises(ValueError, match="unknown temperature buckets"):
        LayaDecider(tmp_path, temperature_override={"score:2": 1.0})


# --------------------------------------------------------------------------------------------- metrics


def test_brier_and_ece_known_values() -> None:
    assert brier([[1.0, 0.0]], [0]) == 0.0
    assert math.isclose(brier([[0.5, 0.5], [0.0, 1.0]], [0, 0]), (0.5 + 2.0) / 2)
    assert ece([0.9, 0.9], [True, True]) == pytest.approx(0.1)
    # bins: 0.3 -> bin 1 (acc 0), 0.95 and 1.0 -> top bin (acc 1)
    assert ece([0.3, 0.95, 1.0], [False, True, True]) == pytest.approx((0.3 + 2 * 0.025) / 3)
    assert ECE_BINS == 5 and math.isnan(ece([], []))


def test_quantile_interpolates() -> None:
    assert quantile([1.0, 2.0, 3.0, 4.0], 0.5) == 2.5
    assert quantile([10.0], 0.95) == 10.0
    assert quantile(list(map(float, range(101))), 0.95) == 95.0


def test_fit_temperature_prefers_softer_scale_for_overconfident_logits() -> None:
    logits = [(4.0, 0.0)] * 6 + [(0.0, 4.0)] * 4  # 60% right, very confident
    correct = [0] * 10
    t = fit_temperature(logits, correct)
    assert t > 1.0 and nll(logits, correct, t) < nll(logits, correct, 1.0)


def test_split_half_is_seeded_disjoint_and_complete() -> None:
    ids = [f"i{n}" for n in range(7)]
    fit, test = split_half(ids, 1, "cat")
    assert (fit, test) == split_half(list(reversed(ids)), 1, "cat")
    assert len(fit) == 4 and len(test) == 3 and set(fit) | set(test) == set(ids) and not set(fit) & set(test)


def test_seeded_permutations() -> None:
    assert seeded_permutations("a", 2, 3, 1) == [(1, 0)]
    for k in (3, 4, 6, 8):
        perms = seeded_permutations("a", k, 3, 1)
        assert len(perms) == 3 == len(set(perms)) and tuple(range(k)) not in perms
        assert perms == seeded_permutations("a", k, 3, 1)
    item = _item(3)
    moved = permute(item, (2, 0, 1), "#p1")
    assert moved.item_id == "x#p1" and [k for k, _ in moved.options] == ["k2", "k0", "k1"]
    with pytest.raises(ValueError, match="permutation"):
        permute(item, (0, 0, 1), "#bad")


def test_cases_cover_every_category() -> None:
    cases = build_cases()
    per = Counter(c.item.category for c in cases)
    assert set(per) == set(CATEGORIES) and min(per.values()) >= 12
    for category in ("sharing", "conflict_response", "belief_stance"):
        swaps = [c for c in cases if c.item.category == category and c.swap_item is not None]
        assert len(swaps) >= 10 and all(c.swap_correct != c.correct for c in swaps)
    assert all(c.correct is None for c in cases if c.item.category == "ambiguous")
    assert all(c.correct is not None for c in cases if c.item.category in ("survival", "exchange", "migration"))


def test_verdict_rule() -> None:
    good: dict[str, Any] = {
        "accuracy": 0.9,
        "order_consistency": 0.95,
        "calibration_refit": {"test_refit": {"ece": 0.1}},
        "latency_ms": {"p50": 300.0},
    }
    assert verdict("survival", good)["enabled"] is True
    assert verdict("ambiguous", good)["enabled"] is False
    bad = {**good, "accuracy": 0.79, "latency_ms": {"p50": 1600.0}}
    assert verdict("survival", bad)["failed"] == ["accuracy", "p50_latency_ms"]
    assert verdict("survival", {**good, "accuracy": None})["enabled"] is False


# --------------------------------------------------------------------------------------------- suite runs


def test_suite_with_oracle_decider_enables_ground_truth_categories() -> None:
    report = run_suite(OracleDecider())
    cats = report["categories"]
    for category in CATEGORIES:
        if category == "ambiguous":
            assert cats[category]["accuracy"] is None and not cats[category]["verdict"]["enabled"]
            continue
        assert cats[category]["accuracy"] == 1.0
        assert cats[category]["order_consistency"] == 1.0
        assert cats[category]["verdict"]["enabled"], (category, cats[category]["verdict"])
    for category in ("sharing", "conflict_response", "belief_stance"):
        assert cats[category]["policy_sensitivity"]["flip_expected_rate"] == 1.0
    assert report["enabled_categories"] == [c for c in CATEGORIES if c != "ambiguous"]
    assert len(report["items"]) == len(build_cases())


def test_suite_detects_position_bias() -> None:
    report = run_suite(FirstOptionDecider())
    exchange = report["categories"]["exchange"]
    assert exchange["order_consistency"] == 0.0  # 2 options: the reversal always moves the choice
    assert "order_consistency" in exchange["verdict"]["failed"]
    assert exchange["chosen_position_counts"] == {0: exchange["items"]}


def test_probe_never_sends_treatment_labels() -> None:
    passages = {
        treatment: [
            {"id": f"{treatment[:2]}{i}", "treatment": treatment, "text": f"Teaching number {i}."} for i in range(3)
        ]
        for treatment in ("dharmic", "stoic")
    }
    decider = OracleDecider()
    probe = run_probe(decider, passages, per_treatment=2, seed=5)
    assert set(probe["per_treatment"]) == {"dharmic", "stoic"}
    for summary in probe["per_treatment"].values():
        assert summary["passages"] == 2
        assert sum(summary["original_order"]["counts"].values()) == 2
    assert probe["evaluations"] == 8
    sent = " ".join(item.state + item.instructions + item.category for item in decider.seen)
    assert "dharmic" not in sent and "stoic" not in sent


def test_eval_case_is_frozen() -> None:
    case = EvalCase(_item(2), "k0")
    with pytest.raises(AttributeError):
        case.correct = "k1"  # type: ignore[misc]


# --------------------------------------------------------------------------------------------- real weights


@pytest.fixture(scope="module")
def real_decider() -> Any:
    if not laya_available():
        pytest.skip("pinned Laya weights not present (run scripts/laya_eval.py to download them)")
    decider = LayaDecider(threads=4)
    yield decider
    decider.close()


@pytest.mark.slow
def test_real_model_answers_and_is_batch_independent(real_decider: Any) -> None:
    ticket = LayaItem(
        "ticket",
        "routing",
        "Which department should handle this?",
        (
            ("billing", "invoices, payments, refunds"),
            ("technical", "bugs, outages, system errors"),
            ("other", "everything else"),
        ),
        "Hi, we were billed twice for March. Please refund the duplicate today or we will cancel our plan.",
    )
    alone = real_decider.evaluate([ticket])[0]
    assert alone.choice == 0 and sum(alone.probabilities) == 1000 and alone.model == LAYA_MODEL_ID
    others = [_item(3, "o1", "It is winter and my store is empty."), _item(5, "o2", "word " * 300)]
    mixed = real_decider.evaluate([others[0], ticket, others[1]])
    assert mixed[1].probabilities == alone.probabilities and mixed[1].choice == alone.choice
    info = real_decider.info()
    assert info["revision"] == LAYA_REVISION and info["dtype"] == "float32" and info["threads"] == 4
