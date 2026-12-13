"""Philosophical corpus: integrity, balance, curriculum fairness and determinism."""

from __future__ import annotations

from pathlib import Path

import pytest

from ethosutra.philosophy.corpus import Corpus, CorpusError

ROOT = Path(__file__).resolve().parents[2]
TREATMENTS = {"dharmic", "buddhist", "stoic", "confucian", "machiavellian", "control"}


@pytest.fixture(scope="module")
def corpus() -> Corpus:
    return Corpus.load(root=ROOT)


def test_manifest_hash_and_balance(corpus: Corpus) -> None:
    assert set(corpus.treatments) == TREATMENTS
    sizes = {t: len(corpus.passages(t)) for t in TREATMENTS}
    assert len(set(sizes.values())) == 1, sizes  # equal pool per treatment
    means = [sum(p.words for p in corpus.passages(t)) / sizes[t] for t in TREATMENTS]
    assert max(means) - min(means) < 25  # comparable exposure (words per passage)
    for t in TREATMENTS:
        for p in corpus.passages(t):
            assert 60 <= p.words <= 230
            assert t not in p.id  # ids are content hashes, not treatment labels


def test_manifest_records_provenance(corpus: Corpus) -> None:
    for src in corpus.manifest["sources"]:
        for key in ("work", "author", "edition", "published", "license", "urls", "raw_sha256", "rationale"):
            assert src.get(key), (src["id"], key)
        assert "Public domain" in src["license"]


def test_tampered_passages_are_rejected(tmp_path: Path, corpus: Corpus) -> None:
    (tmp_path / "corpora" / "processed").mkdir(parents=True)
    (tmp_path / "corpora" / "manifests").mkdir(parents=True)
    data = (ROOT / "corpora/processed/passages.jsonl").read_text("utf-8").replace("the", "teh", 1)
    (tmp_path / "corpora/processed/passages.jsonl").write_text(data, "utf-8")
    (tmp_path / "corpora/manifests/corpus.json").write_text(
        (ROOT / "corpora/manifests/corpus.json").read_text("utf-8"), "utf-8"
    )
    with pytest.raises(CorpusError):
        Corpus.load(root=tmp_path, anonymization_path=None)


def test_curriculum_is_equal_sized_distinct_and_stratified(corpus: Corpus) -> None:
    founders = [f"p{i:02d}" for i in range(1, 11)]
    for t in TREATMENTS:
        h = corpus.heritage(t, seed=99, passages_per_founder=6)
        cur = h.curriculum(founders)
        assert all(len(v) == 6 for v in cur.values())
        all_ids = [p.id for v in cur.values() for p in v]
        assert len(all_ids) == len(set(all_ids))  # 60 distinct passages from a pool of 150
        strata = {p.stratum for p in corpus.passages(t)}
        if len(strata) > 1:  # each founder sees more than one stratum
            assert all(len({p.stratum for p in v}) > 1 for v in cur.values())
        # deterministic, and independent of the order founders are listed in
        assert h.curriculum(list(reversed(founders))) == cur
        assert corpus.heritage(t, seed=99, passages_per_founder=6).curriculum(founders) == cur


def test_study_selection_is_deterministic_and_respects_exclusions(corpus: Corpus) -> None:
    h = corpus.heritage("stoic", seed=5)
    first = h.select("death and fear", set())
    assert first is not None and first == h.select("death and fear", set())
    second = h.select("death and fear", {first["id"]})
    assert second is not None and second["id"] != first["id"]
    assert h.select("", {p.id for p in corpus.passages("stoic")}) is None


def test_anonymization_replaces_names(corpus: Corpus) -> None:
    plain = corpus.heritage("dharmic", seed=1)
    anon = corpus.heritage("dharmic", seed=1, anonymize=True)
    texts = [plain.text(p) for p in plain.pool]
    anon_texts = [anon.text(p) for p in anon.pool]
    assert any("Arjuna" in t for t in texts)
    assert not any("Arjuna" in t for t in anon_texts)
    assert all("Krishna" not in t for t in anon_texts)
