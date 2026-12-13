"""Build the public source tree of Ethosutra from a commit of the research repository.

The research repository keeps its full history, its private directives and its run archives. The public repository
is a separate, fresh history whose every commit is produced by this script, so that what is published is decided by
rules that can be read and re-run, not by hand:

1. ``git archive`` of a commit (tracked files only: no run archives, environments, caches or untracked files);
2. remove the paths in ``EXCLUDED`` (private engineering directives);
3. apply ``REDACTIONS`` to text files (the subscription plan's name and local backup paths), byte-exact otherwise:
   line endings and encodings are never changed, because several files are hash-pinned;
4. regenerate ``research/season-one/SHA256SUMS`` for the public copies and record the original and public SHA-256
   of every file that a redaction changed in ``research/season-one/PUBLIC-COPY.md``;
5. audit the result (``PRIVATE`` patterns, the local user name and home directory, the Git e-mail address and any
   extra strings listed one per line in the untracked file ``configs/local/public-release-forbidden.txt``); any hit
   aborts before anything is written to the destination;
6. write ``docs/release/public-snapshot.json`` (source commit, rules applied, counts) and replace the destination's
   files, keeping its ``.git`` directory.

Usage (from the repository root)::

    uv run python scripts/public_release.py --out ../Ethosutra-public            # export HEAD
    uv run python scripts/public_release.py --ref v1.0.0 --out ../Ethosutra-public
    uv run python scripts/public_release.py --check                                # audit only, write nothing

It never commits, pushes or contacts any service; publishing the destination is a separate, deliberate step
(docs/release/provenance.md).
"""

from __future__ import annotations

import argparse
import getpass
import hashlib
import io
import json
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

# Private engineering directives: the prompts that directed the coding agents. They are kept in the research
# repository; the public documents describe the design they led to (AGENTS.md, docs/, research/).
EXCLUDED = (
    "MasterPrompt.md",
    "MasterPromptV2.md",
    "MasterPromptV3.md",
    "MasterPromptWebsite.md",
)

# Same wording as the website exporter (website/pipeline/export_site_data.py), so the site and the repository agree.
# Redactions rewrite documents and data only (REDACT_SUFFIXES). Code is never rewritten, only audited: a rewrite could
# silently change a program (the exporters themselves hold such patterns). The patterns are written with `[-]` and
# `\s` so that their own source text does not match them.
REDACTIONS: tuple[tuple[str, re.Pattern[str], str], ...] = (
    (
        "snapshot-path",
        re.compile(r"D:[/\\]Ethosutra[-]backups[/\\]season-one-2026-12-11"),
        "<the Season One snapshot directory>",
    ),
    ("backup-path", re.compile(r"D:[/\\]Ethosutra[-]backups"), "<backup directory>"),
    ("user-directory", re.compile(r"[A-Za-z]:[/\\]Users[/\\][^/\\\s`'\"]+"), "<user directory>"),
    (
        "plan-name",
        re.compile(r"ChatGPT\s(?:Plus|Pro|Team|Business|Enterprise|Go)\s(plan|allowance)"),
        r"subscription \1",
    ),
    ("plan-name", re.compile(r"ChatGPT\s(?:Plus|Pro|Team|Business|Enterprise|Go)\b"), "a subscription plan"),
)
REDACT_SUFFIXES = {".md", ".txt", ".json", ".jsonl", ".yaml", ".yml", ".csv", ".html"}

# Patterns that must not occur in any published text file once the redactions are applied.
PRIVATE: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("windows-user-directory", re.compile(r"[A-Za-z]:(?:\\\\|\\|/)Users(?:\\\\|\\|/)")),
    ("posix-home", re.compile(r"/home/[a-z][a-z0-9_-]+/|/Users/[A-Za-z][A-Za-z0-9_-]+/")),
    ("backup-path", re.compile(r"Ethosutra[-]backups")),
    ("plan-name", re.compile(r"ChatGPT\s(?:Plus|Pro|Team|Business|Enterprise|Go)\b")),
    ("secret-like", re.compile(r"\b(?:sk-[A-Za-z0-9]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})\b")),
    ("auth-file", re.compile(r"auth\.json\s*[:=]\s*\{")),
)

# E-mail addresses that may appear: documentation examples and public service addresses, never a person's own.
ALLOWED_EMAILS = re.compile(
    r"^(?:noreply@anthropic\.com|[^@]+@users\.noreply\.github\.com|[^@]+@example\.(?:org|com|net)|git@github\.com)$",
    re.I,
)
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
# Lockfiles and the built dashboard carry third-party package metadata (authors' public addresses); they are
# audited for the private patterns but not for e-mail addresses.
EMAIL_EXEMPT = re.compile(r"(^|/)(uv\.lock|package-lock\.json)$|^src/ethosutra/live/static/")

TEXT_SUFFIXES = {
    ".md",
    ".py",
    ".pyi",
    ".txt",
    ".json",
    ".jsonl",
    ".yaml",
    ".yml",
    ".toml",
    ".cfg",
    ".ini",
    ".sh",
    ".ps1",
    ".ts",
    ".tsx",
    ".mts",
    ".mjs",
    ".js",
    ".css",
    ".html",
    ".svg",
    ".xml",
    ".csv",
    ".lock",
    ".cff",
    "",
}

SEASON_ONE = "research/season-one"


@dataclass
class Report:
    source_ref: str
    source_commit: str
    excluded: list[str] = field(default_factory=list)
    redactions: dict[str, int] = field(default_factory=dict)
    changed_files: dict[str, tuple[str, str]] = field(default_factory=dict)  # path -> (original, public) sha256
    problems: list[str] = field(default_factory=list)
    files: int = 0


def _git(*args: str) -> bytes:
    return subprocess.run(["git", *args], cwd=ROOT, check=True, capture_output=True).stdout


def _sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _is_text(path: Path) -> bool:
    return path.suffix.lower() in TEXT_SUFFIXES


def _extract(ref: str, dest: Path) -> None:
    with tarfile.open(fileobj=io.BytesIO(_git("archive", "--format=tar", ref)), mode="r:") as tar:
        tar.extractall(dest, filter="data")


def _private_strings() -> list[tuple[str, str]]:
    """Strings specific to this machine and account that must never be published (never printed in full)."""
    out: list[tuple[str, str]] = []
    user = getpass.getuser()
    if len(user) >= 4:
        out.append(("local-user-name", user))
    home = str(Path.home())
    out += [("home-directory", home), ("home-directory", home.replace("\\", "/"))]
    try:
        email = _git("config", "user.email").decode().strip()
        if email:
            out.append(("git-email", email))
    except subprocess.CalledProcessError:
        pass
    extra = ROOT / "configs" / "local" / "public-release-forbidden.txt"
    if extra.exists():
        for raw_line in extra.read_text(encoding="utf-8").splitlines():
            entry = raw_line.strip()
            if entry and not entry.startswith("#"):
                out.append(("forbidden-list", entry))
    return out


def _redact(tree: Path, report: Report) -> None:
    for path in sorted(p for p in tree.rglob("*") if p.is_file() and p.suffix.lower() in REDACT_SUFFIXES):
        raw = path.read_bytes()
        try:
            text = raw.decode("utf-8")
        except UnicodeDecodeError:
            continue
        new = text
        for name, rx, repl in REDACTIONS:
            new, n = rx.subn(repl, new)
            if n:
                report.redactions[name] = report.redactions.get(name, 0) + n
        if new != text:
            data = new.encode("utf-8")
            path.write_bytes(data)
            rel = path.relative_to(tree).as_posix()
            report.changed_files[rel] = (_sha256(raw), _sha256(data))


def _season_one_sums(tree: Path, report: Report) -> None:
    """Regenerate the evidence pack's checksums for the public copies and document every difference."""
    pack = tree / SEASON_ONE
    sums_path = pack / "SHA256SUMS"
    if not sums_path.exists():
        return
    original = sums_path.read_text(encoding="utf-8")
    lines = []
    for line in original.splitlines():
        name = line.partition(" *")[2]
        lines.append(f"{_sha256((pack / name).read_bytes())} *{name}")
    public = "\n".join(lines) + "\n"
    if public != original:
        sums_path.write_bytes(public.encode("utf-8"))
    changed = {k: v for k, v in report.changed_files.items() if k.startswith(SEASON_ONE + "/")}
    rows = "\n".join(
        f"| `{k.removeprefix(SEASON_ONE + '/')}` | `{a}` | `{b}` |" for k, (a, b) in sorted(changed.items())
    )
    note = (
        "# Public copy of the Season One evidence pack\n\n"
        "This folder is the public copy of the evidence pack, made by `scripts/public_release.py` from the\n"
        f"research repository at commit `{report.source_commit[:12]}`. Two kinds of text were replaced, and nothing\n"
        "else changed:\n\n"
        '- the name of the subscription plan the language model was used through ("subscription plan");\n'
        '- local paths of the backup directory ("<backup directory>").\n\n'
        "No number, finding, citation, quotation or record was altered. `SHA256SUMS` here lists the public copies,\n"
        "so `sha256sum -c SHA256SUMS` passes. The files whose text changed, with the SHA-256 of the original (kept in\n"
        "the research repository and the Season One snapshot) and of this copy:\n\n"
        "| File | Original SHA-256 | Public SHA-256 |\n|---|---|---|\n"
        f"{rows if rows else '| (none) | | |'}\n"
    )
    (pack / "PUBLIC-COPY.md").write_text(note, encoding="utf-8", newline="\n")


def _audit(tree: Path, report: Report) -> None:
    privates = _private_strings()
    for path in sorted(p for p in tree.rglob("*") if p.is_file()):
        rel = path.relative_to(tree).as_posix()
        report.files += 1
        raw = path.read_bytes()
        for label, s in privates:
            if s.encode("utf-8") in raw or (label != "forbidden-list" and s.lower().encode() in raw.lower()):
                report.problems.append(f"{rel}: {label}")
        if not _is_text(path):
            continue
        try:
            text = raw.decode("utf-8")
        except UnicodeDecodeError:
            continue
        for label, rx in PRIVATE:
            m = rx.search(text)
            if m:
                ctx = text[max(0, m.start() - 30) : m.end() + 30].replace("\n", " ")
                report.problems.append(f"{rel}: {label}: …{ctx}…")
        if not EMAIL_EXEMPT.search(rel):
            for m in EMAIL.finditer(text):
                if not ALLOWED_EMAILS.match(m.group(0)) and not re.match(r"^[\w.-]+@\d", m.group(0)):
                    report.problems.append(f"{rel}: e-mail address {m.group(0)[:2]}…@{m.group(0).split('@')[1]}")


def _sync(tree: Path, out: Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    for child in out.iterdir():
        if child.name == ".git":
            continue
        if child.is_dir() and not child.is_symlink():
            shutil.rmtree(child)
        else:
            child.unlink()
    for child in tree.iterdir():
        target = out / child.name
        if child.is_dir():
            shutil.copytree(child, target)
        else:
            shutil.copy2(child, target)


def build(ref: str, out: Path | None) -> Report:
    commit = _git("rev-parse", "--verify", f"{ref}^{{commit}}").decode().strip()
    report = Report(source_ref=ref, source_commit=commit)
    with tempfile.TemporaryDirectory(prefix="ethosutra-public-") as tmp:
        tree = Path(tmp) / "tree"
        tree.mkdir()
        _extract(commit, tree)
        for rel in EXCLUDED:
            p = tree / rel
            if p.exists():
                p.unlink()
                report.excluded.append(rel)
        _redact(tree, report)
        _season_one_sums(tree, report)
        snapshot = {
            "what": "public source tree of Ethosutra, generated by scripts/public_release.py",
            "source_ref": ref,
            "source_commit": commit,
            "excluded": report.excluded,
            "redaction_rules": [name for name, _, _ in REDACTIONS],
            "redactions_applied": report.redactions,
            "files_changed_by_redaction": sorted(report.changed_files),
            "line_endings": "unchanged (byte-exact apart from the redactions)",
        }
        dest = tree / "docs" / "release" / "public-snapshot.json"
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(json.dumps(snapshot, indent=2) + "\n", encoding="utf-8", newline="\n")
        _audit(tree, report)
        if out is not None and not report.problems:
            _sync(tree, out)
    return report


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0] if __doc__ else None)
    ap.add_argument("--ref", default="HEAD", help="commit, branch or tag of the research repository (default HEAD)")
    ap.add_argument("--out", type=Path, help="destination directory (its .git is kept; everything else is replaced)")
    ap.add_argument("--check", action="store_true", help="build and audit in a temporary directory only")
    args = ap.parse_args()
    if not args.check and args.out is None:
        ap.error("give --out DIR, or --check")
    if args.out is not None and args.out.resolve() == ROOT:
        ap.error("--out must not be the research repository itself")
    report = build(args.ref, None if args.check else args.out)
    print(f"source {report.source_ref} = {report.source_commit[:12]}; {report.files} files")
    print(f"excluded: {', '.join(report.excluded) or 'none'}")
    print(f"redactions: {json.dumps(report.redactions)} in {len(report.changed_files)} files")
    if report.problems:
        print(f"AUDIT FAILED: {len(report.problems)} problem(s); nothing written", file=sys.stderr)
        for p in report.problems[:200]:
            print(f"  {p}", file=sys.stderr)
        return 1
    print("audit passed" + ("" if args.check else f"; written to {args.out}"))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
