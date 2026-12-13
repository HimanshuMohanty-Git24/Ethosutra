"""Build medium-article.html from medium-article.md.

Run from the repository root (standard library only):

    python docs/article/build_html.py

It understands only the small Markdown subset the article uses: headings, paragraphs, block quotes, bullet
lists, one table, a horizontal rule, and an image followed by an italic caption line (made into a <figure>).
Inline: **bold**, *italic*, `code`, [text](url). The output is plain semantic HTML with no scripts and
relative image paths, ready to open in a browser and paste into Medium's editor.
"""
from __future__ import annotations

import html
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
SRC = HERE / "medium-article.md"
OUT = HERE / "medium-article.html"

CSS = """
body{margin:0;background:#fbfaf7;color:#1d211e;font:18px/1.65 Georgia,'Times New Roman',serif}
article{max-width:720px;margin:0 auto;padding:48px 20px 80px}
h1{font-size:2.2em;line-height:1.15;margin:0 0 .3em}
h2{font-size:1.45em;line-height:1.25;margin:2em 0 .6em}
.subtitle{font-size:1.15em;color:#4f564f;margin:0 0 .6em}
.byline{color:#6b726a;font-size:.95em}
figure{margin:2em 0}
img{max-width:100%;height:auto;display:block;margin:0 auto}
figcaption{font-size:.85em;color:#5c635b;margin-top:.6em;line-height:1.5}
blockquote{margin:1.4em 0;padding-left:1em;border-left:3px solid #b49a62;font-style:italic}
table{border-collapse:collapse;font-size:.85em;margin:1.4em 0;width:100%}
th,td{border-bottom:1px solid #d9d6cc;padding:.4em .5em;text-align:left;vertical-align:top}
code{font-size:.85em}
hr{border:0;border-top:1px solid #d9d6cc;margin:2.5em 0}
""".strip()


def inline(text: str) -> str:
    out = html.escape(text, quote=False)
    out = re.sub(r"`([^`]+)`", r"<code>\1</code>", out)
    out = re.sub(r"\[([^\]]+)\]\(([^)]+)\)", lambda m: f'<a href="{html.escape(m.group(2))}">{m.group(1)}</a>', out)
    out = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", out)
    out = re.sub(r"(?<![*\w])\*([^*]+)\*(?![*\w])", r"<em>\1</em>", out)
    return out


IMG = re.compile(r"^!\[([^\]]*)\]\(([^)]+)\)$")
CAPTION = re.compile(r"^\*(?!\*)(.+)\*$")


def convert(md: str) -> tuple[str, str]:
    lines = md.splitlines()
    parts: list[str] = []
    title = ""
    i = 0
    header_done = False
    while i < len(lines):
        line = lines[i].rstrip()
        if not line:
            i += 1
            continue
        if line.startswith("# "):
            title = line[2:].strip()
            parts.append("<header>")
            parts.append(f"<h1>{inline(title)}</h1>")
            i += 1
            continue
        if not header_done and title:
            # subtitle and byline follow the title
            m = CAPTION.match(line)
            if m:
                parts.append(f'<p class="subtitle">{inline(m.group(1))}</p>')
                i += 1
                continue
            if line.startswith("By "):
                parts.append(f'<p class="byline">{inline(line)}</p>')
                parts.append("</header>")
                header_done = True
                i += 1
                continue
        if line.startswith("## "):
            parts.append(f"<h2>{inline(line[3:].strip())}</h2>")
            i += 1
            continue
        m = IMG.match(line)
        if m:
            alt, src = m.group(1), m.group(2)
            cap = ""
            j = i + 1
            while j < len(lines) and not lines[j].strip():
                j += 1
            if j < len(lines) and CAPTION.match(lines[j].strip()):
                cap = CAPTION.match(lines[j].strip()).group(1)
                i = j
            fig = f'<figure>\n  <img src="{html.escape(src)}" alt="{html.escape(alt)}">'
            if cap:
                fig += f"\n  <figcaption>{inline(cap)}</figcaption>"
            parts.append(fig + "\n</figure>")
            i += 1
            continue
        if line.startswith(">"):
            buf = []
            while i < len(lines) and lines[i].startswith(">"):
                buf.append(lines[i].lstrip(">").strip())
                i += 1
            parts.append(f"<blockquote><p>{inline(' '.join(buf))}</p></blockquote>")
            continue
        if line.startswith("- "):
            items = []
            while i < len(lines) and lines[i].startswith("- "):
                items.append(f"  <li>{inline(lines[i][2:].strip())}</li>")
                i += 1
            parts.append("<ul>\n" + "\n".join(items) + "\n</ul>")
            continue
        if line.startswith("|"):
            rows = []
            while i < len(lines) and lines[i].startswith("|"):
                rows.append([c.strip() for c in lines[i].strip().strip("|").split("|")])
                i += 1
            head, body = rows[0], [r for r in rows[1:] if not all(set(c) <= set("-: ") for c in r)]
            t = ["<table>", "  <thead><tr>" + "".join(f"<th>{inline(c)}</th>" for c in head) + "</tr></thead>", "  <tbody>"]
            t += ["    <tr>" + "".join(f"<td>{inline(c)}</td>" for c in r) + "</tr>" for r in body]
            t += ["  </tbody>", "</table>"]
            parts.append("\n".join(t))
            continue
        if line == "---":
            parts.append("<hr>")
            i += 1
            continue
        # paragraph: gather until blank line
        buf = []
        while i < len(lines) and lines[i].strip() and not lines[i].startswith(("#", ">", "- ", "|", "![")):
            buf.append(lines[i].strip())
            i += 1
        text = " ".join(buf)
        m = CAPTION.match(text)
        if m and text.startswith("*") and not text.startswith("**"):
            parts.append(f'<p class="note"><em>{inline(m.group(1))}</em></p>')
        else:
            parts.append(f"<p>{inline(text)}</p>")
    return title, "\n".join(parts)


def main() -> None:
    title, body = convert(SRC.read_text(encoding="utf-8"))
    doc = (
        "<!DOCTYPE html>\n"
        '<html lang="en">\n<head>\n<meta charset="utf-8">\n'
        '<meta name="viewport" content="width=device-width, initial-scale=1">\n'
        f"<title>{html.escape(title)}</title>\n<style>\n{CSS}\n</style>\n</head>\n<body>\n<article>\n"
        f"{body}\n</article>\n</body>\n</html>\n"
    )
    OUT.write_text(doc, encoding="utf-8")
    print(f"wrote {OUT.relative_to(HERE.parents[1])}")


if __name__ == "__main__":
    main()
