"""Build the Ethosutra philosophical corpus reproducibly.

Usage::

    uv run python scripts/build_corpus.py fetch            # download raw sources (network)
    uv run python scripts/build_corpus.py build            # deterministic processing (offline)
    uv run python scripts/build_corpus.py inspect SOURCE   # show extraction boundaries for one source

Inputs: ``corpora/sources.yaml`` (registry + selection protocol).
Raw files (gitignored): ``corpora/raw/`` with hashes in ``corpora/manifests/sources.lock.json``.
Outputs (committed): ``corpora/processed/passages.jsonl`` and ``corpora/manifests/corpus.json``.

The build is deterministic given identical raw files: extraction is rule-based (start/end
markers per source), segmentation is greedy over sentences/paragraphs within sections, and
selection is systematic sampling with an integer, seed-derived start (no floats).
"""

from __future__ import annotations

import argparse
import hashlib
import html
import json
import math
import re
import sys
import time
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from ethosutra.core.rng import derive_int  # noqa: E402

CORPORA = ROOT / "corpora"
RAW = CORPORA / "raw"
REGISTRY = CORPORA / "sources.yaml"
LOCK = CORPORA / "manifests" / "sources.lock.json"
PASSAGES = CORPORA / "processed" / "passages.jsonl"
MANIFEST = CORPORA / "manifests" / "corpus.json"
TOKENIZER_URL = "https://huggingface.co/Qwen/Qwen3-4B/resolve/main/tokenizer.json"
TOKENIZER_PATH = RAW / "tokenizer" / "qwen3-tokenizer.json"
USER_AGENT = "ethosutra-corpus-builder/0.1 (non-commercial research; polite single-threaded client)"
HEADING_MARK = "\x01"


# ----------------------------------------------------------------------------- utilities
def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def http_get(url: str, *, timeout: int = 120, attempts: int = 6) -> bytes:
    """GET with polite retry: honours Retry-After on 429/503 and backs off exponentially."""
    import urllib.error  # noqa: PLC0415

    delay = 5.0
    for attempt in range(attempts):
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                data: bytes = resp.read()
                return data
        except urllib.error.HTTPError as exc:
            if exc.code not in (429, 503) or attempt == attempts - 1:
                raise
            retry_after = exc.headers.get("Retry-After")
            wait = float(retry_after) if retry_after and retry_after.isdigit() else delay
            print(f"  HTTP {exc.code}; waiting {wait:.0f}s before retry")
            time.sleep(wait)
            delay *= 2
    raise RuntimeError("unreachable")


def load_registry() -> dict[str, Any]:
    with REGISTRY.open(encoding="utf-8") as fh:
        reg: dict[str, Any] = yaml.safe_load(fh)
    return reg


def wikisource_titles(src: dict[str, Any]) -> list[str]:
    if "ref_template" in src:
        lo, hi = src["ref_range"]
        return [src["ref_template"].format(n=n) for n in range(lo, hi + 1)]
    return list(src["ref"])


def raw_paths(src: dict[str, Any]) -> list[Path]:
    if src["kind"] == "gutenberg":
        return [RAW / f"pg{src['ref']}.txt"]
    titles = wikisource_titles(src)
    return [RAW / "wikisource" / src["id"] / f"{i:03d}.json" for i in range(len(titles))]


# ----------------------------------------------------------------------------- fetch
def fetch(registry: dict[str, Any], *, refresh: bool = False) -> None:
    lock: dict[str, Any] = json.loads(LOCK.read_text("utf-8")) if LOCK.exists() else {"sources": {}}
    for src in registry["sources"]:
        entries = []
        if src["kind"] == "gutenberg":
            path = raw_paths(src)[0]
            url = f"https://www.gutenberg.org/cache/epub/{src['ref']}/pg{src['ref']}.txt"
            if refresh or not path.exists():
                data = http_get(url)
                if data.lstrip()[:15].lower().startswith((b"<!doctype", b"<html")):
                    raise SystemExit(f"{src['id']}: Gutenberg returned HTML for {url}")
                path.write_bytes(data)
                time.sleep(1.0)
            data = path.read_bytes()
            entries.append(
                {
                    "path": path.relative_to(ROOT).as_posix(),
                    "url": url,
                    "bytes": len(data),
                    "sha256": sha256_bytes(data),
                }
            )
        else:
            for title, path in zip(wikisource_titles(src), raw_paths(src), strict=True):
                api = "https://en.wikisource.org/w/api.php?" + urllib.parse.urlencode(
                    {
                        "action": "parse",
                        "page": title,
                        "prop": "text|revid",
                        "format": "json",
                        "formatversion": 2,
                        "redirects": 1,
                    }
                )
                if refresh or not path.exists():
                    payload = json.loads(http_get(api))
                    if "error" in payload:
                        raise SystemExit(f"{src['id']}: Wikisource error for {title!r}: {payload['error']}")
                    record = {
                        "title": payload["parse"]["title"],
                        "revid": payload["parse"]["revid"],
                        "html": payload["parse"]["text"],
                    }
                    path.parent.mkdir(parents=True, exist_ok=True)
                    path.write_text(json.dumps(record, ensure_ascii=False, sort_keys=True), "utf-8")
                    time.sleep(2.0)
                data = path.read_bytes()
                rec = json.loads(data)
                page_url = "https://en.wikisource.org/wiki/" + urllib.parse.quote(rec["title"].replace(" ", "_"))
                entries.append(
                    {
                        "path": path.relative_to(ROOT).as_posix(),
                        "url": page_url,
                        "revid": rec["revid"],
                        "bytes": len(data),
                        "sha256": sha256_bytes(data),
                    }
                )
        lock["sources"][src["id"]] = {"files": entries, "retrieved": time.strftime("%Y-%m-%d")}
        print(f"fetched {src['id']}: {len(entries)} file(s)")
    if refresh or not TOKENIZER_PATH.exists():
        try:
            TOKENIZER_PATH.parent.mkdir(parents=True, exist_ok=True)
            TOKENIZER_PATH.write_bytes(http_get(TOKENIZER_URL))
            print("fetched tokenizer")
        except OSError as exc:  # optional: token counts fall back to an estimate
            print(f"tokenizer download failed ({exc}); token counts will be estimated")
    if TOKENIZER_PATH.exists():
        lock["tokenizer"] = {"url": TOKENIZER_URL, "sha256": sha256_bytes(TOKENIZER_PATH.read_bytes())}
    LOCK.parent.mkdir(parents=True, exist_ok=True)
    LOCK.write_text(json.dumps(lock, indent=2, sort_keys=True, ensure_ascii=False) + "\n", "utf-8")


# ----------------------------------------------------------------------------- extraction
SKIP_CLASS_PARTS = (
    "noexport",
    "header",
    "reference",
    "pagenum",
    "license",
    "editsection",
    "noprint",
    "navbox",
    "catlinks",
    "mw-cite-backlink",
    "sisitem",
)
SKIP_IDS = {"headertemplate", "nofooter", "toc", "navigation-not-searchable"}
SKIP_TAGS = {"style", "script", "table", "sup", "annotation"}
VOID_TAGS = {"br", "img", "hr", "meta", "link", "input", "wbr", "col", "area", "base", "source"}
PARA_TAGS = {"p", "div", "blockquote", "li", "dd", "dt", "tr", "center", "ol", "ul", "dl"}
HEAD_TAGS = {"h1", "h2", "h3", "h4", "h5", "h6"}


class _WikiText(HTMLParser):
    """MediaWiki parser output -> plain text paragraphs (headings marked)."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.out: list[str] = []
        self.stack: list[tuple[str, bool]] = []

    def _skipping(self) -> bool:
        return any(skip for _, skip in self.stack)

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        a = {k: (v or "") for k, v in attrs}
        if tag in VOID_TAGS:
            if tag == "br" and not self._skipping():
                self.out.append("\n")
            return
        cls = a.get("class", "")
        skip = (
            tag in SKIP_TAGS
            or a.get("id", "") in SKIP_IDS
            or any(part in cls for part in SKIP_CLASS_PARTS)
            or a.get("lang", "").startswith(("zh", "sa", "hi", "pi"))
            or "display:none" in a.get("style", "").replace(" ", "")
        )
        self.stack.append((tag, skip))
        if not self._skipping():
            if tag in HEAD_TAGS:
                self.out.append("\n\n" + HEADING_MARK)
            elif tag in PARA_TAGS:
                self.out.append("\n\n")

    def handle_endtag(self, tag: str) -> None:
        if tag in VOID_TAGS:
            return
        if not any(t == tag for t, _ in self.stack):
            return
        while self.stack:
            t, _ = self.stack.pop()
            if t == tag:
                break
        if not self._skipping() and (tag in HEAD_TAGS or tag in PARA_TAGS):
            self.out.append("\n\n")

    def handle_data(self, data: str) -> None:
        if not self._skipping():
            self.out.append(data)


def wikisource_text(html_text: str) -> str:
    parser = _WikiText()
    parser.feed(html_text)
    parser.close()
    text = "".join(parser.out)
    text = text.replace("\u200b", "").replace("\xa0", " ")
    return html.unescape(text)


def gutenberg_body(raw: str) -> str:
    raw = raw.replace("\r\n", "\n").replace("\r", "\n").lstrip("﻿")
    m_start = re.search(r"^\*\*\* ?START OF (THE|THIS) PROJECT GUTENBERG.*$", raw, re.M)
    m_end = re.search(r"^\*\*\* ?END OF (THE|THIS) PROJECT GUTENBERG.*$", raw, re.M)
    if not m_start or not m_end:
        raise ValueError("Project Gutenberg start/end markers not found")
    return raw[m_start.end() : m_end.start()]


def cut(text: str, start: str | None, end: str | None, label: str) -> str:
    if start:
        m = re.search(start, text, re.M)
        if not m:
            raise ValueError(f"{label}: start marker {start!r} not found")
        text = text[text.rfind("\n", 0, m.start()) + 1 :]
    if end:
        m = re.search(end, text, re.M)
        if not m:
            raise ValueError(f"{label}: end marker {end!r} not found")
        text = text[: m.start()]
    return text


@dataclass
class Block:
    text: str
    heading: str
    page: str
    index: int  # paragraph index within its section


@dataclass
class Extracted:
    source: dict[str, Any]
    blocks: list[Block] = field(default_factory=list)
    words: int = 0


_FOOTNOTE_PARA = re.compile(r"^\s*(\[(Footnote|\w{1,3})\]|↑|Footnote\b|FOOTNOTES?:)", re.I)
_INLINE_NOTE = re.compile(r"\[(?:Footnote[^\]]*|[A-Z0-9]{1,3})\]|\{\d+\}")
_ROMAN = re.compile(r"^[IVXLC]+\.?$")
_HEAD_WORD = re.compile(r"^(CHAPTER|CHAP\.|BOOK|PART|SECTION|LETTER|Chapter|Book|Part|Letter)\b")


def is_heading(par: str, short_headings: bool = False) -> bool:
    if par.startswith(HEADING_MARK):
        return True
    words = par.split()
    if not words or len(words) > 30:
        return False
    if _ROMAN.match(par.strip()) or (len(words) <= 30 and _HEAD_WORD.match(par.strip())):
        return True
    letters = [c for c in par if c.isalpha()]
    if letters and sum(c.isupper() for c in letters) / len(letters) > 0.85 and len(words) <= 30:
        return True
    return short_headings and len(words) <= 8 and not re.search(r"""[.?!:;,'"’”)\]—-]\s*$""", par)


_NON_LATIN = re.compile("[ऀ-ॿঀ-৿⺀-鿿豈-﫿　-〿＀-￯]+")


def clean_paragraph(par: str, src: dict[str, Any]) -> str:
    par = _NON_LATIN.sub("", par)
    par = _INLINE_NOTE.sub("", par)
    par = re.sub(r"\[Illustration[^\]]*\]", "", par, flags=re.I)
    par = re.sub(r"(?<!\w)_([^_]+)_(?!\w)", r"\1", par)
    if src.get("strip_verse_numbers"):  # numbers at the start of physical lines
        par = re.sub(r"(^|\n)[ \t]*\d{1,3}\.[ \t]+", r"\1", par)
    lines = [ln.strip() for ln in par.split("\n")]
    lines = [ln for ln in lines if ln]
    text = "\n".join(lines) if src.get("verse") else re.sub(r"\s+", " ", " ".join(lines)).strip()
    for pat in src.get("strip_patterns", []):
        text = re.sub(pat, "", text)
    if src.get("strip_section_numbers"):
        text = re.sub(r"(^|(?<=[\s.;:!?—]))\d{1,3}\.\s(?=[A-Z‘'\"“(])", "", text)
    return re.sub(r"[ \t]{2,}", " ", text).strip()


def extract(src: dict[str, Any]) -> Extracted:
    pages: list[tuple[str, str]] = []
    for path in raw_paths(src):
        if src["kind"] == "gutenberg":
            text = gutenberg_body(path.read_text("utf-8"))
            pages.append((src["work"], cut(text, src.get("start"), src.get("end"), src["id"])))
        else:
            rec = json.loads(path.read_text("utf-8"))
            text = wikisource_text(rec["html"])
            try:
                text = cut(text, src.get("start"), src.get("end"), f"{src['id']}:{rec['title']}")
            except ValueError as exc:
                print(f"  warning: {exc}; page skipped")
                continue
            pages.append((rec["title"].split("/")[-1], text))
    drop_pars = [re.compile(p) for p in src.get("drop_paragraphs", [])]
    drop_secs = [re.compile(p, re.I) for p in src.get("drop_sections", [])]
    ex = Extracted(src)
    for page, text in pages:
        heading, idx, skipping = "", 0, False
        for raw_par in re.split(r"\n[ \t]*\n", text):
            if not raw_par.strip():
                continue
            if _FOOTNOTE_PARA.match(raw_par) or any(p.search(raw_par) for p in drop_pars):
                continue
            stripped = raw_par.strip()
            if is_heading(stripped, bool(src.get("short_headings"))):
                heading = re.sub(r"\s+", " ", stripped.lstrip(HEADING_MARK)).strip()
                skipping = any(p.search(heading) for p in drop_secs)
                idx = 0
                continue
            if skipping:
                continue
            par = clean_paragraph(raw_par, src)
            if len(par.split()) < 2:
                continue
            idx += 1
            ex.blocks.append(Block(par, heading, page, idx))
            ex.words += len(par.split())
    return ex


# ----------------------------------------------------------------------------- segmentation
_SENT_SPLIT = re.compile(r"(?<=[.!?;:])(['\"’”)]*)\s+(?=[A-Z‘'\"“(])")


def nwords(text: str) -> int:
    return len(text.split())


def split_long(par: str, max_words: int, verse: bool) -> list[str]:
    pieces = par.split("\n") if verse else _SENT_SPLIT.sub(lambda m: m.group(1) + "\x02", par).split("\x02")
    chunks: list[str] = []
    cur: list[str] = []
    joiner = "\n" if verse else " "
    for piece in pieces:
        if nwords(piece) > max_words:  # pathological sentence: hard split on words
            words = piece.split()
            for i in range(0, len(words), max_words):
                if cur:
                    chunks.append(joiner.join(cur))
                    cur = []
                chunks.append(" ".join(words[i : i + max_words]))
            continue
        if cur and nwords(joiner.join([*cur, piece])) > max_words:
            chunks.append(joiner.join(cur))
            cur = []
        cur.append(piece)
    if cur:
        chunks.append(joiner.join(cur))
    return chunks


@dataclass
class Passage:
    source: str
    page: str
    heading: str
    first: int
    last: int
    text: str

    @property
    def words(self) -> int:
        return nwords(self.text)


def segment(ex: Extracted, min_words: int, max_words: int) -> tuple[list[Passage], int]:
    verse = bool(ex.source.get("verse"))
    sep = "\n\n"
    target = (min_words + max_words) // 2
    passages: list[Passage] = []
    dropped = 0

    def flush(cur: list[tuple[str, Block]], section_passages: list[Passage]) -> None:
        nonlocal dropped
        if not cur:
            return
        text = sep.join(t for t, _ in cur)
        blk0, blk1 = cur[0][1], cur[-1][1]
        if nwords(text) >= min_words:
            p = Passage(ex.source["id"], blk0.page, blk0.heading, blk0.index, blk1.index, text)
            section_passages.append(p)
        elif section_passages and section_passages[-1].words + nwords(text) <= max_words:
            prev = section_passages[-1]
            prev.text = prev.text + sep + text
            prev.last = blk1.index
        else:
            dropped += nwords(text)

    # group blocks into sections (same page + heading, consecutive)
    sections: list[list[Block]] = []
    for b in ex.blocks:
        if (
            sections
            and sections[-1][-1].page == b.page
            and sections[-1][-1].heading == b.heading
            and b.index == sections[-1][-1].index + 1
        ):
            sections[-1].append(b)
        else:
            sections.append([b])
    for sec in sections:
        units: list[tuple[str, Block, bool]] = []  # (text, block, ends_paragraph)
        for b in sec:
            if nwords(b.text) <= max_words:
                units.append((b.text, b, True))
            else:
                parts = split_long(b.text, max_words, verse)
                units.extend((p, b, i == len(parts) - 1) for i, p in enumerate(parts))
        section_passages: list[Passage] = []
        cur: list[tuple[str, Block]] = []
        for text, blk, ends_par in units:
            cur_words = sum(nwords(t) for t, _ in cur)
            if cur and cur_words + nwords(text) > max_words:
                flush(cur, section_passages)
                cur = []
            cur.append((text, blk))
            if ends_par and sum(nwords(t) for t, _ in cur) >= target:
                flush(cur, section_passages)
                cur = []
        flush(cur, section_passages)
        passages.extend(section_passages)
    return passages, dropped


# ----------------------------------------------------------------------------- filtering / sampling
def quality_ok(text: str) -> tuple[bool, str]:
    chars = [c for c in text if not c.isspace()]
    if not chars:
        return False, "empty"
    alpha = sum(c.isalpha() for c in chars) / len(chars)
    if alpha < 0.85:
        return False, "non-prose"
    letters = [c for c in chars if c.isalpha()]
    if sum(c.isupper() for c in letters) / len(letters) > 0.3:
        return False, "uppercase"
    if re.search(r"gutenberg|wikisource|transcriber|http[s]?://|\bibid\b|\bop\. cit", text, re.I):
        return False, "editorial"
    return True, ""


def quotas(strata: dict[str, int], total: int) -> dict[str, int]:
    """Largest-remainder apportionment of ``total`` over integer stratum weights."""
    wsum = sum(strata.values())
    base = {s: total * w // wsum for s, w in strata.items()}
    rem = sorted(strata, key=lambda s: (-(total * strata[s] % wsum), s))
    for s in rem[: total - sum(base.values())]:
        base[s] += 1
    return base


def systematic_sample(n_pool: int, k: int, seed: int, *namespace: str) -> list[int]:
    """k indices from range(n_pool), evenly spaced with a seeded integer start (exact arithmetic)."""
    if k >= n_pool:
        return list(range(n_pool))
    offset = derive_int(seed, "corpus", *namespace) % n_pool  # in units of 1/k of a step
    return [(offset + i * n_pool) // k for i in range(k)]


class TokenCounter:
    def __init__(self) -> None:
        self.tok: Any = None
        self.name = "estimate:ceil(chars/4)"
        if TOKENIZER_PATH.exists():
            try:
                from tokenizers import Tokenizer  # noqa: PLC0415 - optional

                self.tok = Tokenizer.from_file(str(TOKENIZER_PATH))
                self.name = "Qwen3 tokenizer (tokenizer.json from Qwen/Qwen3-4B)"
            except ImportError:
                pass

    def count(self, text: str) -> int:
        if self.tok is not None:
            return len(self.tok.encode(text, add_special_tokens=False).ids)
        return math.ceil(len(text) / 4)


def build(registry: dict[str, Any], *, allow_drift: bool = False) -> None:
    lock = json.loads(LOCK.read_text("utf-8")) if LOCK.exists() else {"sources": {}}
    min_w, max_w, pool = registry["min_words"], registry["max_words"], registry["pool_size"]
    seed = registry["sampling_seed"]
    counter = TokenCounter()
    by_stratum: dict[tuple[str, str], list[Passage]] = {}
    src_stats: dict[str, dict[str, Any]] = {}
    src_by_id = {s["id"]: s for s in registry["sources"]}
    for src in registry["sources"]:
        locked = {f["path"]: f["sha256"] for f in lock["sources"].get(src["id"], {}).get("files", [])}
        for path in raw_paths(src):
            rel = path.relative_to(ROOT).as_posix()
            actual = sha256_bytes(path.read_bytes())
            if locked.get(rel) != actual and not allow_drift:
                raise SystemExit(f"{src['id']}: {rel} does not match sources.lock.json (run fetch or --allow-drift)")
        ex = extract(src)
        passages, dropped = segment(ex, min_w, max_w)
        exclude = registry["treatments"][src["treatment"]].get("exclude_words", [])
        excl_re = re.compile(r"\b(" + "|".join(map(re.escape, exclude)) + r")\b", re.I) if exclude else None
        kept: list[Passage] = []
        rejects: dict[str, int] = {}
        for p in passages:
            ok, why = quality_ok(p.text)
            if ok and excl_re is not None and excl_re.search(p.text):
                ok, why = False, "control-exclusion"
            if ok:
                kept.append(p)
            else:
                rejects[why] = rejects.get(why, 0) + 1
        by_stratum.setdefault((src["treatment"], src["stratum"]), []).extend(kept)
        src_stats[src["id"]] = {
            "extracted_words": ex.words,
            "segmented_passages": len(passages),
            "eligible_passages": len(kept),
            "rejected": rejects,
            "words_dropped_in_segmentation": dropped,
        }
        print(
            f"{src['id']:<22} words={ex.words:>7} passages={len(passages):>5} eligible={len(kept):>5} "
            f"rejected={rejects}"
        )

    records: list[dict[str, Any]] = []
    treatment_summary: dict[str, Any] = {}
    seen_ids: set[str] = set()
    for treatment, tcfg in registry["treatments"].items():
        q = quotas(tcfg["strata"], pool)
        tsum: dict[str, Any] = {"strata": {}, "selected": 0}
        for stratum, quota in q.items():
            cand = by_stratum.get((treatment, stratum), [])
            picks = systematic_sample(len(cand), quota, seed, treatment, stratum)
            tsum["strata"][stratum] = {"quota": quota, "eligible": len(cand), "selected": len(picks)}
            for rank, i in enumerate(picks):
                p = cand[i]
                digest = hashlib.sha256(p.text.encode("utf-8")).hexdigest()
                pid = "p" + digest[:11]
                if pid in seen_ids:
                    continue
                seen_ids.add(pid)
                src = src_by_id[p.source]
                locator = " | ".join(x for x in (p.page if p.page != src["work"] else "", p.heading) if x)
                para = f"para {p.first}" if p.first == p.last else f"paras {p.first}-{p.last}"
                records.append(
                    {
                        "id": pid,
                        "treatment": treatment,
                        "stratum": stratum,
                        "source": p.source,
                        "locator": f"{locator} | {para}" if locator else para,
                        "text": p.text,
                        "words": p.words,
                        "tokens": counter.count(p.text),
                        "sha256": digest,
                        "selection": f"systematic sample {rank + 1}/{len(picks)} of {len(cand)} eligible in "
                        f"stratum {stratum}",
                    }
                )
        sel = [r for r in records if r["treatment"] == treatment]
        tsum["selected"] = len(sel)
        tsum["mean_words"] = round(sum(r["words"] for r in sel) / max(1, len(sel)), 1)
        tsum["mean_tokens"] = round(sum(r["tokens"] for r in sel) / max(1, len(sel)), 1)
        tsum["total_tokens"] = sum(r["tokens"] for r in sel)
        treatment_summary[treatment] = tsum
        print(
            f"[{treatment}] selected={len(sel)} mean_words={tsum['mean_words']} "
            f"mean_tokens={tsum['mean_tokens']} strata={tsum['strata']}"
        )

    PASSAGES.parent.mkdir(parents=True, exist_ok=True)
    with PASSAGES.open("w", encoding="utf-8", newline="\n") as fh:
        for r in records:
            fh.write(json.dumps(r, ensure_ascii=False, sort_keys=True) + "\n")
    script_hash = sha256_bytes(Path(__file__).read_bytes())
    manifest = {
        "corpus_version": registry["version"],
        "builder": {
            "script": "scripts/build_corpus.py",
            "script_sha256": script_hash,
            "registry_sha256": sha256_bytes(REGISTRY.read_bytes()),
        },
        "passages_file": PASSAGES.relative_to(ROOT).as_posix(),
        "passages_sha256": sha256_bytes(PASSAGES.read_bytes()),
        "protocol": {
            "pool_size": pool,
            "min_words": min_w,
            "max_words": max_w,
            "sampling_seed": seed,
            "sampling": "systematic, document order, seeded integer start, per stratum",
            "tokenizer": counter.name,
        },
        "treatments": treatment_summary,
        "sources": [
            {
                k: src.get(k)
                for k in (
                    "id",
                    "treatment",
                    "stratum",
                    "work",
                    "author",
                    "translator",
                    "edition",
                    "published",
                    "license",
                    "rationale",
                )
            }
            | {
                "urls": [f["url"] for f in lock["sources"].get(src["id"], {}).get("files", [])],
                "raw_sha256": [f["sha256"] for f in lock["sources"].get(src["id"], {}).get("files", [])],
                "retrieved": lock["sources"].get(src["id"], {}).get("retrieved"),
            }
            | src_stats[src["id"]]
            for src in registry["sources"]
        ],
        "passages": [
            {k: r[k] for k in ("id", "treatment", "source", "locator", "sha256", "words", "tokens", "selection")}
            for r in records
        ],
    }
    MANIFEST.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", "utf-8")
    print(f"wrote {len(records)} passages -> {PASSAGES.relative_to(ROOT)}; manifest -> {MANIFEST.relative_to(ROOT)}")


def inspect(registry: dict[str, Any], source_id: str, show: int) -> None:
    src = next(s for s in registry["sources"] if s["id"] == source_id)
    ex = extract(src)
    passages, dropped = segment(ex, registry["min_words"], registry["max_words"])
    print(
        f"{source_id}: {len(ex.blocks)} paragraphs, {ex.words} words, {len(passages)} passages, {dropped} words dropped"
    )
    headings = []
    for b in ex.blocks:
        if not headings or headings[-1] != (b.page, b.heading):
            headings.append((b.page, b.heading))
    print("sections:", len(headings), "| first:", headings[:4], "| last:", headings[-3:])
    step = max(1, len(passages) // max(1, show))
    for p in passages[::step][:show]:
        print(f"--- [{p.page} | {p.heading} | {p.first}-{p.last}] ({p.words} words)")
        print(p.text[:700])
    print("--- LAST:")
    print(passages[-1].text[-500:] if passages else "")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    f = sub.add_parser("fetch")
    f.add_argument("--refresh", action="store_true")
    b = sub.add_parser("build")
    b.add_argument("--allow-drift", action="store_true")
    i = sub.add_parser("inspect")
    i.add_argument("source")
    i.add_argument("--show", type=int, default=4)
    args = ap.parse_args()
    registry = load_registry()
    if args.cmd == "fetch":
        fetch(registry, refresh=args.refresh)
    elif args.cmd == "build":
        build(registry, allow_drift=args.allow_drift)
    else:
        inspect(registry, args.source, args.show)


if __name__ == "__main__":
    main()
