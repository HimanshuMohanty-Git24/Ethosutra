"""Runtime access to the philosophical corpus (MasterPrompt §18–§19).

The corpus is built offline by ``scripts/build_corpus.py`` into
``corpora/processed/passages.jsonl`` with a manifest whose SHA-256 is checked
on load. At runtime a :class:`TreatmentHeritage` provides, for one treatment:

* ``curriculum(agent_ids)`` — the founder education assignment: every founder
  receives the same *number* of passages, interleaved across the treatment's
  strata and dealt so founders read different passages (comparable exposure);
* ``select(topic, exclude)`` — the passage returned by the in-world ``study``
  action (engine ``Heritage`` protocol). It is a pure function of its inputs,
  the corpus and the seed, so replay stays deterministic.

Treatment names are never placed in agent-visible text. Optional name
anonymization replaces identifying proper names (e.g. teachers, places) with
neutral descriptions to probe pretrained associations; it is deliberately
partial (doctrinal content stays recognizable) and documented as such.
"""

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass
from fractions import Fraction
from pathlib import Path
from typing import Any

import yaml

from ethosutra.core.rng import seeded_permutation
from ethosutra.memory.retrieval import tokens

DEFAULT_PASSAGES = Path("corpora/processed/passages.jsonl")
DEFAULT_MANIFEST = Path("corpora/manifests/corpus.json")
DEFAULT_ANONYMIZATION = Path("corpora/anonymization.yaml")


class CorpusError(RuntimeError):
    pass


@dataclass(frozen=True)
class Passage:
    id: str
    treatment: str
    stratum: str
    source: str
    locator: str
    text: str
    words: int
    tokens: int


class Anonymizer:
    """Ordered regex replacements for one treatment (longest patterns first)."""

    def __init__(self, replacements: dict[str, str]) -> None:
        items = sorted(replacements.items(), key=lambda kv: (-len(kv[0]), kv[0]))
        self.rules = [(re.compile(rf"\b{pat}\b"), rep) for pat, rep in items]

    def __call__(self, text: str) -> str:
        for rx, rep in self.rules:
            text = rx.sub(rep, text)
        return text


class Corpus:
    def __init__(self, passages: list[Passage], manifest: dict[str, Any], anonymization: dict[str, Any]) -> None:
        self.manifest = manifest
        self.anonymization = anonymization
        self._by_treatment: dict[str, list[Passage]] = {}
        for p in passages:
            self._by_treatment.setdefault(p.treatment, []).append(p)
        self._by_id = {p.id: p for p in passages}
        if len(self._by_id) != len(passages):
            raise CorpusError("duplicate passage ids in corpus")

    @classmethod
    def load(
        cls,
        manifest_path: Path | str = DEFAULT_MANIFEST,
        *,
        root: Path | str = ".",
        anonymization_path: Path | str | None = DEFAULT_ANONYMIZATION,
        verify: bool = True,
    ) -> Corpus:
        root = Path(root)
        mpath = root / manifest_path
        manifest = json.loads(mpath.read_text("utf-8"))
        ppath = root / manifest.get("passages_file", str(DEFAULT_PASSAGES))
        data = ppath.read_bytes()
        if verify and hashlib.sha256(data).hexdigest() != manifest["passages_sha256"]:
            raise CorpusError(f"{ppath} does not match the corpus manifest hash")
        passages = []
        for line in data.decode("utf-8").splitlines():
            if not line.strip():
                continue
            r = json.loads(line)
            passages.append(
                Passage(
                    r["id"], r["treatment"], r["stratum"], r["source"], r["locator"], r["text"], r["words"], r["tokens"]
                )
            )
        anon: dict[str, Any] = {}
        if anonymization_path is not None and (root / anonymization_path).exists():
            anon = yaml.safe_load((root / anonymization_path).read_text("utf-8")) or {}
        return cls(passages, manifest, anon)

    @property
    def treatments(self) -> list[str]:
        return sorted(self._by_treatment)

    def passages(self, treatment: str) -> list[Passage]:
        return list(self._by_treatment.get(treatment, []))

    def get(self, passage_id: str) -> Passage:
        return self._by_id[passage_id]

    def heritage(
        self, treatment: str, *, seed: int, passages_per_founder: int = 6, anonymize: bool = False
    ) -> TreatmentHeritage:
        pool = self.passages(treatment)
        if not pool:
            raise CorpusError(f"no passages for treatment {treatment!r}")
        anonymizer = None
        if anonymize:
            anonymizer = Anonymizer(dict(self.anonymization.get("treatments", {}).get(treatment, {}) or {}))
        return TreatmentHeritage(
            treatment, pool, seed=seed, passages_per_founder=passages_per_founder, anonymizer=anonymizer
        )


class TreatmentHeritage:
    """Curriculum + ``study`` access for one treatment. Satisfies the engine ``Heritage`` protocol."""

    def __init__(
        self,
        treatment: str,
        pool: list[Passage],
        *,
        seed: int,
        passages_per_founder: int,
        anonymizer: Anonymizer | None = None,
    ) -> None:
        self.treatment = treatment
        self.pool = sorted(pool, key=lambda p: p.id)
        self.seed = seed
        self.passages_per_founder = passages_per_founder
        self.anonymizer = anonymizer
        self._tokens = {p.id: tokens(p.text) for p in self.pool}
        self._order = self._interleaved_order()

    # -- helpers -----------------------------------------------------------
    def text(self, p: Passage) -> str:
        return self.anonymizer(p.text) if self.anonymizer else p.text

    def _interleaved_order(self) -> list[Passage]:
        """Seeded permutation within each stratum, merged so strata are spread evenly along the sequence."""
        by_stratum: dict[str, list[Passage]] = {}
        for p in self.pool:
            by_stratum.setdefault(p.stratum, []).append(p)
        keyed: list[tuple[Fraction, str, Passage]] = []
        for stratum, items in sorted(by_stratum.items()):
            ids = seeded_permutation(self.seed, [p.id for p in items], "curriculum", self.treatment, stratum)
            lookup = {p.id: p for p in items}
            n = len(ids)
            for j, pid in enumerate(ids):
                keyed.append((Fraction(2 * j + 1, 2 * n), stratum, lookup[pid]))
        keyed.sort(key=lambda t: (t[0], t[1]))
        return [p for _, _, p in keyed]

    # -- curriculum ---------------------------------------------------------
    def curriculum(self, agent_ids: list[str]) -> dict[str, list[Passage]]:
        """Founder f (sorted ids) reads the f-th contiguous block of the stratum-interleaved order.

        Contiguous blocks of the interleaved sequence mix strata in proportion to their
        quotas, and blocks do not overlap until the pool is exhausted (then they wrap).
        """
        founders = sorted(agent_ids)
        k, n = self.passages_per_founder, len(self._order)
        out: dict[str, list[Passage]] = {}
        for f, aid in enumerate(founders):
            picks: list[Passage] = []
            seen: set[str] = set()
            for i in range(k):
                p = self._order[(f * k + i) % n]
                if p.id in seen:  # tiny pools only
                    continue
                seen.add(p.id)
                picks.append(p)
            out[aid] = picks
        return out

    # -- in-world study (engine Heritage protocol) ----------------------------
    def select(self, topic: str, exclude: set[str]) -> dict[str, Any] | None:
        query = tokens(topic or "")
        best: tuple[int, str, Passage] | None = None
        for p in self.pool:
            if p.id in exclude:
                continue
            overlap = len(query & self._tokens[p.id])
            tie = hashlib.sha256(f"{self.seed}|{topic}|{p.id}".encode()).hexdigest()
            key = (-overlap, tie, p)
            if best is None or key[:2] < best[:2]:
                best = key
        if best is None:
            return None
        p = best[2]
        return {"id": p.id, "text": self.text(p)}
