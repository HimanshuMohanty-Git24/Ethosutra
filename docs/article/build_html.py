"""Build medium-article.html, a Medium-style draft page, from medium-article.md.

Run from the repository root (standard library only):

    python docs/article/build_html.py

Open the result in a browser and press "Copy article for Medium", then paste into a new Medium story. Medium
imports pasted images only from public web addresses, so every figure points at its copy on the published
site (website/public/media/article/, served at <site>/media/article/). Medium has no tables; the converter
refuses one.

Markdown subset: headings (# title, ## chapter), paragraphs, block quotes, bullet lists, a horizontal rule,
and an image followed by an italic caption line (made into a <figure>). The italic line after the title is
the subtitle and the line starting "By " is the byline. Inline: **bold**, *italic*, `code`, [text](url).
"""

from __future__ import annotations

import html
import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
SRC = HERE / "medium-article.md"
OUT = HERE / "medium-article.html"
SITE_META = ROOT / "website" / "src" / "lib" / "site-meta.json"
TAGS = ["Artificial Intelligence", "Artificial Life", "Philosophy", "Simulation", "Multi-Agent Systems"]

IMG = re.compile(r"^!\[([^\]]*)\]\(([^)]+)\)$")
CAPTION = re.compile(r"^\*(?!\*)(.+)\*$")
WORDS_PER_MINUTE = 265  # Medium's published reading speed

CSS = """
:root{--ink:#242424;--grey:#6b6b6b;--line:#f2f2f2;--sans:"Helvetica Neue",Helvetica,Arial,sans-serif;
--serif:source-serif-pro,Charter,"Bitstream Charter","Sitka Text",Cambria,Georgia,serif;
--mono:Menlo,Monaco,"Courier New",Courier,monospace}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:#fff;color:var(--ink);font-family:var(--sans);-webkit-font-smoothing:antialiased}
.bar{position:sticky;top:0;z-index:5;background:rgba(255,255,255,.96);border-bottom:1px solid var(--line);
backdrop-filter:blur(6px)}
.bar-in{max-width:1192px;margin:0 auto;padding:12px 24px;display:flex;gap:16px;align-items:center;flex-wrap:wrap}
.brand{font:700 15px/1 var(--sans);letter-spacing:-.01em}
.brand span{font-weight:400;color:var(--grey)}
.stats{font-size:13px;color:var(--grey)}
.grow{flex:1}
.copy{font:500 14px/1 var(--sans);color:#fff;background:#1a8917;border:0;border-radius:99px;padding:11px 18px;
cursor:pointer}
.copy:hover{background:#156d12}
.copy:focus-visible{outline:3px solid #0b5c08;outline-offset:2px}
.status{font-size:13px;color:#156d12;min-height:1em}
.status.err{color:#c94a4a}
.help{max-width:728px;margin:20px auto 0;padding:0 24px;font-size:14px;color:var(--grey);line-height:1.55}
.help summary{cursor:pointer;color:var(--ink);font-weight:500}
.help ol{padding-left:20px;margin:10px 0 0}
.help li{margin:4px 0}
main{max-width:728px;margin:0 auto;padding:40px 24px 120px}
#story h1{font:700 42px/52px var(--sans);letter-spacing:-.011em;margin:0}
#story h4.subtitle{font:400 22px/30px var(--sans);color:var(--grey);margin:12px 0 0;letter-spacing:0}
.author{display:flex;gap:12px;align-items:center;margin-top:32px}
.avatar{width:44px;height:44px;border-radius:50%;display:grid;place-items:center;color:#fff;font:700 18px var(--sans);
background:radial-gradient(circle at 30% 30%,#d4bc84,#365d70 70%)}
.who{font-size:16px;line-height:24px}
.who b{font-weight:500}
.who .dot{color:var(--grey);margin:0 6px}
.who .follow{color:#1a8917}
.meta{font-size:14px;line-height:20px;color:var(--grey)}
.actions{display:flex;gap:24px;align-items:center;margin-top:28px;padding:6px 8px;border-top:1px solid var(--line);
border-bottom:1px solid var(--line);color:var(--grey);font-size:14px}
.actions svg{width:22px;height:22px;display:block}
.actions .push{margin-left:auto;display:flex;gap:24px}
#story p,#story li,#story blockquote{font-family:var(--serif);font-size:20px;line-height:32px;letter-spacing:-.003em}
#story p{margin:38px 0 0}
#story h2{font:700 24px/30px var(--sans);letter-spacing:-.016em;margin:56px 0 0}
#story h2+p,#story h2+ul,#story h2+figure,#story h2+blockquote{margin-top:12px}
#story ul{margin:30px 0 0;padding-left:30px}
#story li{margin-top:14px;padding-left:4px}
#story blockquote{margin:38px 0 0 -23px;padding-left:20px;border-left:3px solid var(--ink);font-style:italic}
#story blockquote p{margin:0}
#story a{color:inherit;text-decoration:underline;text-underline-offset:2px}
#story code{font-family:var(--mono);font-size:15px;background:var(--line);padding:3px 4px;border-radius:3px}
#story figure{margin:56px 0 0}
#story figure img{display:block;width:100%;height:auto;margin:0 auto;background:var(--line)}
#story figure.cover{margin-top:40px}
#story figcaption{font:400 14px/20px var(--sans);color:var(--grey);text-align:center;margin-top:10px}
#story hr{border:0;margin:56px 0 0;text-align:center;height:auto;overflow:visible}
#story hr::before{content:"...";display:block;font:400 30px/1 var(--serif);letter-spacing:.6em;color:var(--ink);
padding-left:.6em;position:relative;top:-14px}
.tags{display:flex;flex-wrap:wrap;gap:8px;margin-top:48px}
.tags span{background:var(--line);border-radius:99px;padding:8px 16px;font-size:14px}
.files{margin-top:56px;border-top:1px solid var(--line);padding-top:24px;font-size:14px;line-height:1.55;
color:var(--grey)}
.files h3{font:700 16px var(--sans);color:var(--ink);margin:0 0 6px}
.files ol{padding-left:20px}
.files li{margin:8px 0}
.files a{color:var(--ink)}
@media (max-width:728px){
#story h1{font-size:32px;line-height:38px}
#story h4.subtitle{font-size:20px;line-height:28px}
#story p,#story li,#story blockquote{font-size:18px;line-height:28px}
#story h2{font-size:20px;line-height:24px}
#story blockquote{margin-left:0}
}
""".strip()

# Icons in the decorative action row (not copied with the story).
ICON_CLAP = (
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true">'
    '<path d="M7 11.5 4.6 9.1a1.3 1.3 0 0 1 1.8-1.8l4.3 4.3M9 9.4 6.9 7.3a1.3 1.3 0 0 1 1.8-1.8l4.6 4.6M11.2 7.6'
    " 10 6.4a1.3 1.3 0 0 1 1.8-1.8l5 5c1.9 1.9 2.1 5.2-.3 7.6-2.5 2.5-6 2.4-8.1.3l-4.6-4.6a1.3 1.3 0 0 1 1.8-1.8"
    'l2.3 2.3"/><path d="M14 3.5 14.6 2M17 4.6l1-1.2M11.5 3.4 11 1.9"/></svg>'
)
ICON_COMMENT = (
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true">'
    '<path d="M18 16.8a7.1 7.1 0 0 0 2.3-5.2C20.3 7.4 16.6 4 12 4s-8.3 3.4-8.3 7.6 3.7 7.6 8.3 7.6c1 0 2-.2 2.9'
    '-.5l3.6 1.8-.5-3.7Z"/></svg>'
)
ICON_SAVE = (
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true">'
    '<path d="M17.5 20.5 12 16.6l-5.5 3.9V4.5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1Z"/></svg>'
)
ICON_SHARE = (
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true">'
    '<path d="M12 15V3.5M8 7.5l4-4 4 4M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/>'
    "</svg>"
)

SCRIPT = """
(function () {
  var story = document.getElementById('story');
  var status = document.getElementById('status');
  function say(text, bad) { status.textContent = text; status.className = bad ? 'status err' : 'status'; }
  function clean() {
    var c = story.cloneNode(true);
    c.querySelectorAll('[data-nocopy]').forEach(function (e) { e.remove(); });
    c.querySelectorAll('[class]').forEach(function (e) { e.removeAttribute('class'); });
    return c;
  }
  function fallback(c) {
    var holder = document.createElement('div');
    holder.style.cssText = 'position:fixed;left:-99999px;top:0;width:680px';
    holder.appendChild(c);
    document.body.appendChild(holder);
    var range = document.createRange();
    range.selectNodeContents(c);
    var sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    sel.removeAllRanges();
    holder.remove();
    return ok;
  }
  document.getElementById('copy').addEventListener('click', function () {
    var c = clean();
    var done = function () {
      say('Copied. Open a new Medium story, click into the title and paste (Ctrl+V or Cmd+V).');
    };
    var failed = function () {
      say('Copy was blocked by the browser. Select from the title to the last line and copy.', true);
    };
    if (navigator.clipboard && window.ClipboardItem) {
      var item = new ClipboardItem({
        'text/html': new Blob([c.innerHTML], { type: 'text/html' }),
        'text/plain': new Blob([c.textContent.replace(/\\n{3,}/g, '\\n\\n').trim()], { type: 'text/plain' })
      });
      navigator.clipboard.write([item]).then(done, function () { fallback(clean()) ? done() : failed(); });
    } else {
      fallback(c) ? done() : failed();
    }
  });
})();
""".strip()


def site_url() -> str:
    meta = json.loads(SITE_META.read_text(encoding="utf-8"))
    url = str(meta["site"].get("url") or "").rstrip("/")
    if not url:
        raise SystemExit("site.url is empty in website/src/lib/site-meta.json: Medium needs public image addresses")
    return url


def public_image(src: str, site: str) -> str:
    """The address of an article image on the published site (screenshots are served as JPEG)."""
    path = Path(src)
    name = f"{path.stem}.jpg" if path.suffix == ".webp" else path.name
    return f"{site}/media/article/{name}"


def inline(text: str) -> str:
    out = html.escape(text, quote=False)
    out = re.sub(r"`([^`]+)`", r"<code>\1</code>", out)
    out = re.sub(r"\[([^\]]+)\]\(([^)]+)\)", lambda m: f'<a href="{html.escape(m.group(2))}">{m.group(1)}</a>', out)
    out = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", out)
    out = re.sub(r"(?<![*\w])\*([^*]+)\*(?![*\w])", r"<em>\1</em>", out)
    return out


def reading_minutes(words: int, images: int) -> int:
    """Medium's estimate: 265 words a minute, plus 12 s for the first image, 11 s for the next, down to 3 s."""
    seconds = words / WORDS_PER_MINUTE * 60 + sum(max(12 - k, 3) for k in range(images))
    return max(1, round(seconds / 60))


def visible_words(md: str) -> int:
    lines = [line for line in md.splitlines() if not IMG.match(line.strip()) and not line.startswith("By ")]
    text = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", "\n".join(lines))
    return len(re.findall(r"[\w'’.,%-]+", text))


def convert(md: str, site: str) -> tuple[str, str, str, list[tuple[str, str]]]:
    """Return title, subtitle, story HTML and the (address, alt text) of each image."""
    lines = md.splitlines()
    parts: list[str] = []
    images: list[tuple[str, str]] = []
    title = subtitle = ""
    i = 0
    while i < len(lines):
        line = lines[i].rstrip()
        if not line or line.startswith("By "):
            i += 1
            continue
        if line.startswith("# "):
            title = line[2:].strip()
            parts.append(f"<h1>{inline(title)}</h1>")
            i += 1
            continue
        sub_match = CAPTION.match(line) if title and not subtitle else None
        if sub_match:
            subtitle = sub_match.group(1)
            parts.append(f'<h4 class="subtitle">{inline(subtitle)}</h4>')
            parts.append("{AUTHOR}")
            i += 1
            continue
        if line.startswith("## "):
            parts.append(f"<h2>{inline(line[3:].strip())}</h2>")
            i += 1
            continue
        m = IMG.match(line)
        if m:
            alt, src = m.group(1), public_image(m.group(2), site)
            images.append((src, alt))
            j = i + 1
            while j < len(lines) and not lines[j].strip():
                j += 1
            cap_match = CAPTION.match(lines[j].strip()) if j < len(lines) else None
            cls = ' class="cover"' if len(images) == 1 else ""
            fig = f'<figure{cls}><img src="{html.escape(src)}" alt="{html.escape(alt)}">'
            if cap_match:
                fig += f"<figcaption>{inline(cap_match.group(1))}</figcaption>"
                i = j
            parts.append(fig + "</figure>")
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
                items.append(f"<li>{inline(lines[i][2:].strip())}</li>")
                i += 1
            parts.append("<ul>" + "".join(items) + "</ul>")
            continue
        if line.startswith("|"):
            raise SystemExit(f"line {i + 1}: Medium has no tables; write the table as a list")
        if line == "---":
            parts.append("<hr>")
            i += 1
            continue
        buf = []
        while i < len(lines) and lines[i].strip() and not lines[i].startswith(("#", ">", "- ", "|", "![")):
            buf.append(lines[i].strip())
            i += 1
        parts.append(f"<p>{inline(' '.join(buf))}</p>")
    return title, subtitle, "\n".join(parts), images


def main() -> None:
    site = site_url()
    md = SRC.read_text(encoding="utf-8")
    title, subtitle, story, images = convert(md, site)
    words = visible_words(md)
    minutes = reading_minutes(words, len(images))
    author = (
        '<div class="author" data-nocopy><div class="avatar" aria-hidden="true">H</div><div>'
        '<div class="who"><b>Hima</b><span class="dot">·</span><span class="follow">Follow</span></div>'
        f'<div class="meta">HimaBuilds<span class="dot"> · </span>{minutes} min read</div></div></div>'
        f'<div class="actions" data-nocopy aria-hidden="true"><span>{ICON_CLAP}</span><span>{ICON_COMMENT}</span>'
        f'<span class="push"><span>{ICON_SAVE}</span><span>{ICON_SHARE}</span></span></div>'
    )
    story = story.replace("{AUTHOR}", author, 1)
    tags = "".join(f"<span>{html.escape(t)}</span>" for t in TAGS)
    files = "".join(
        f'<li><a href="{html.escape(src)}">{html.escape(src.rsplit("/", 1)[1])}</a><br>'
        f"Alt text: {html.escape(alt)}</li>"
        for src, alt in images
    )
    doc = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="{html.escape(subtitle)}">
<title>{html.escape(title)} (Medium draft)</title>
<style>
{CSS}
</style>
</head>
<body>
<div class="bar"><div class="bar-in">
<span class="brand">Medium-ready draft <span>· Ethosutra</span></span>
<span class="stats">{words:,} words · {len(images)} images · {minutes} min read</span>
<span class="grow"></span>
<span class="status" id="status" role="status" aria-live="polite"></span>
<button class="copy" id="copy" type="button">Copy article for Medium</button>
</div></div>
<details class="help">
<summary>How to paste this into Medium</summary>
<ol>
<li>Open <a href="https://medium.com/new-story">medium.com/new-story</a> while signed in.</li>
<li>Press <b>Copy article for Medium</b> above, click into the empty title of the new story and paste.</li>
<li>The title, subtitle, chapters, quotes, lists, links and all {len(images)} images come across. Medium fetches
the images from ethosutra.pages.dev; give it a few seconds.</li>
<li>Check each image: if its caption landed as a paragraph below it, click the image and type the caption into
the caption line. Add the alt text from the list at the bottom of this page (image menu, "Alt text").</li>
<li>When you publish, add the tags shown under the article and check the preview title and subtitle.</li>
</ol>
</details>
<main>
<article id="story">
{story}
</article>
<div class="tags" aria-label="Tags">{tags}</div>
<section class="files">
<h3>Image files</h3>
<p>If Medium does not import an image, download it here and drag it into the story.</p>
<ol>{files}</ol>
</section>
</main>
<script>
{SCRIPT}
</script>
</body>
</html>
"""
    OUT.write_text(doc, encoding="utf-8", newline="\n")
    print(f"wrote {OUT.relative_to(ROOT)}: {words:,} words, {len(images)} images, {minutes} min read")


if __name__ == "__main__":
    main()
