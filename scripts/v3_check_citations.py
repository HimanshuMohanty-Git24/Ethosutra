"""Check the citations and quotations of a Season One document against the run archives.

Every ``[CODE #seq]`` citation (``[002 #149547]``, ``[BR #135031–#135037]``, ``[002 #1119, #1312]``) must name an
event that exists in that run's archive, and every quotation attributed to a model reply (a ``>`` block ending in
`` `reply:…` ``) must occur, word for word, in that reply's recorded text (an ellipsis ``…`` in the quotation stands
for omitted words). Prints every cited event (type, year, actors) for review and exits 1 on any failure.

    uv run python scripts/v3_check_citations.py research/season-one/historical-archive.md
"""

from __future__ import annotations

import json
import re
import sqlite3
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1] / "artifacts" / "runs" / "v3"
RUNS = {
    "002": "v3-chronicles-002",
    "BR": "v3-chronicles-002-contact",
    "LOC": "v3-chronicles-local",
    "NUL": "v3-null-local",
    "HYB": "v3-null-hybrid",
}
CITE = re.compile(r"\[((?:002|BR|LOC|NUL|HYB) #[^\]]*)\]")
TOKEN = re.compile(r"(?:(002|BR|LOC|NUL|HYB)\s+)?#(\d+)(?:\s*[–-]\s*#(\d+))?")
QUOTE_END = re.compile(r"`(reply:[^`]+)`")


def _db(code: str, cache: dict[str, sqlite3.Connection]) -> sqlite3.Connection:
    if code not in cache:
        cache[code] = sqlite3.connect(f"file:{(ROOT / RUNS[code] / 'archive.sqlite').as_posix()}?mode=ro", uri=True)
    return cache[code]


def _norm(s: str) -> str:
    return re.sub(r"\s+", " ", s.replace("’", "'").replace("‘", "'")).strip()


def _reply_texts(rid: str, cache: dict[str, sqlite3.Connection]) -> list[tuple[str, str]]:
    out = []
    for code, run in RUNS.items():
        if not (ROOT / run / "archive.sqlite").exists():
            continue
        row = _db(code, cache).execute("SELECT data FROM decisions WHERE id=?", (rid,)).fetchone()
        if not row:
            continue
        data: dict[str, Any] = json.loads(row[0])
        try:
            txt = json.loads(data.get("text") or "{}")
        except json.JSONDecodeError:
            txt = {"raw": data.get("text") or ""}
        parts = [str(v) for v in txt.values() if isinstance(v, str)]
        parts += [str(x) for v in txt.values() if isinstance(v, list) for x in v]
        out.append((code, _norm(" ".join(parts))))
    return out


def check(doc: Path) -> int:
    cache: dict[str, sqlite3.Connection] = {}
    text = doc.read_text(encoding="utf-8")
    bad = 0
    n_cites = 0
    for lineno, line in enumerate(text.splitlines(), 1):
        for m in CITE.finditer(line):
            code = ""
            for t in TOKEN.finditer(m.group(1)):
                code = t.group(1) or code
                lo = int(t.group(2))
                hi = int(t.group(3)) if t.group(3) else lo
                for seq in sorted({lo, hi}):
                    n_cites += 1
                    row = (
                        _db(code, cache)
                        .execute("SELECT t, type, region, actors FROM events WHERE seq=?", (seq,))
                        .fetchone()
                    )
                    if row is None:
                        print(f"MISSING line {lineno}: {code} #{seq}")
                        bad += 1
                    else:
                        print(f"line {lineno}: {code} #{seq} year {row[0] // 360 + 1} {row[1]} r{row[2] + 1} {row[3]}")
    # quotations: a run of '>' lines whose last line names a reply
    block: list[str] = []
    n_quotes = 0
    for line in [*text.splitlines(), ""]:
        s = line.strip()
        if s.startswith(">"):
            block.append(s.lstrip("> ").rstrip())
            continue
        if block:
            joined = " ".join(block)
            rm = QUOTE_END.search(joined)
            qm = re.search(r"“([^”]*)”|\"([^\"]*)\"", joined)
            if rm and qm:
                n_quotes += 1
                quote = _norm(qm.group(1) or qm.group(2) or "")
                pieces = [p.strip(" .,") for p in quote.split("…") if p.strip(" .,")]
                found = [code for code, t in _reply_texts(rm.group(1), cache) if all(p in t for p in pieces)]
                if found:
                    print(f"quote ok in {','.join(found)}: {rm.group(1)}")
                else:
                    print(f"QUOTE NOT FOUND: {rm.group(1)}: {quote[:80]}")
                    bad += 1
            block = []
    print(f"{n_cites} cited events, {n_quotes} quotations, {bad} failures")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(check(Path(sys.argv[1])))
