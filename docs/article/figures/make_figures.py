"""Figures for the Ethosutra Season One article (docs/article/).

Every chart is drawn from recorded data in this repository; nothing is typed in by hand except labels:

- research/season-one/evidence/*.json      (comparison, contrasts, per-run evidence; generated from the archives)
- website/public/data/world/atlas.json     (the recorded atlas, hash-checked against every run)
- website/public/data/runs/<run>/years.json and people/index.json   (yearly aggregates, life records)

The architecture diagram is a drawing of the design in docs/simulation/v3-cognition.md and ADRs 0009-0011.
The cover is a data visualization (population lines of the experiment's six regions), not an illustration.

Run from the repository root:

    uv run --with matplotlib --with pillow --with fonttools --with brotli python docs/article/figures/make_figures.py

Fonts: if website/node_modules is installed (cd website && npm ci), the site's Fraunces, Inter and IBM Plex Mono
(SIL OFL 1.1, via Fontsource) are instanced into a temporary folder; otherwise matplotlib's defaults are used.
"""

from __future__ import annotations

import json
import math
import tempfile
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib import font_manager  # noqa: E402
from matplotlib.collections import LineCollection, PatchCollection  # noqa: E402
from matplotlib.patches import FancyArrowPatch, FancyBboxPatch, Wedge  # noqa: E402

ROOT = Path(__file__).resolve().parents[3]
OUT = Path(__file__).resolve().parent
ARTICLE = OUT.parent
EVID = ROOT / "research" / "season-one" / "evidence"
DATA = ROOT / "website" / "public" / "data"

# ---- palette: website/src/styles/tokens.css ------------------------------------------------------------------
BG = "#101411"
SURFACE = "#1b211c"
SURFACE2 = "#222a24"
TEXT = "#f1ebdd"
TEXT2 = "#b4baae"
TEXT3 = "#858d82"
GOLD = "#b49a62"
GOLD2 = "#d4bc84"
LINE = (241 / 255, 235 / 255, 221 / 255, 0.11)
LINE2 = (241 / 255, 235 / 255, 221 / 255, 0.22)
OCEAN2 = "#6a9ab1"
MOSS = "#6f8a5b"
TERRACOTTA = "#b5654a"
REGION_COLOR = {"r1": "#5b93d6", "r2": "#d27440", "r3": "#3aa287", "r4": "#c2932b", "r5": "#d9607f", "r6": "#9a88e6"}
CURR = {"r1": "Stoic", "r2": "Buddhist", "r3": "Control", "r4": "Dharmic", "r5": "Confucian", "r6": "Machiavellian"}
REGIONS = ["r1", "r2", "r3", "r4", "r5", "r6"]
# website/src/lib/world.ts
TERRAIN = ["sea", "lake", "mountain", "hills", "forest", "plains", "fertile", "marsh", "highland"]
TERRAIN_COLOR = {
    "sea": "#21404f",
    "lake": "#2c5566",
    "mountain": "#5d5b57",
    "hills": "#77714f",
    "forest": "#34502f",
    "plains": "#7f8b50",
    "fertile": "#5a8a3c",
    "marsh": "#4b5b4a",
    "highland": "#7a7466",
}

DISPLAY: str | list[str] = "serif"
SANS: str | list[str] = "sans-serif"
SANS_B: str | list[str] = "sans-serif"
MONO: str | list[str] = "monospace"
WIDTH_IN, DPI = 9.0, 200  # 1800 px wide


def load_json(p: Path) -> dict:
    return json.loads(p.read_text(encoding="utf-8"))


# ---- fonts ---------------------------------------------------------------------------------------------------
def setup_fonts() -> None:
    global DISPLAY, SANS, SANS_B, MONO
    nm = ROOT / "website" / "node_modules"
    fr = nm / "@fontsource-variable/fraunces/files/fraunces-latin-full-normal.woff2"
    it = nm / "@fontsource-variable/inter/files/inter-latin-standard-normal.woff2"
    mo = nm / "@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2"
    if not (fr.exists() and it.exists() and mo.exists()):
        print("fonts: website/node_modules not installed; using matplotlib defaults")
        return
    try:
        from fontTools.ttLib import TTFont
        from fontTools.varLib import instancer
    except ImportError:
        print("fonts: fontTools not available; using matplotlib defaults")
        return
    tmp = Path(tempfile.mkdtemp(prefix="ethosutra-fonts-"))

    def make(src: Path, axes: dict[str, float] | None, family: str) -> str:
        f = TTFont(src)
        if axes is not None and "fvar" in f:
            f = instancer.instantiateVariableFont(f, axes)
        f.flavor = None
        for rec in f["name"].names:
            if rec.nameID in (1, 4, 6, 16):
                rec.string = family.replace(" ", "") if rec.nameID == 6 else family
            if rec.nameID in (2, 17):
                rec.string = "Regular"
        out = tmp / f"{family.replace(' ', '')}.ttf"
        f.save(out)
        font_manager.fontManager.addfont(str(out))
        return family

    # DejaVu Sans (bundled with matplotlib) supplies symbols the Latin subsets lack (● ○ ■ →)
    DISPLAY = [make(fr, {"opsz": 72, "wght": 380, "SOFT": 0, "WONK": 0}, "Ethos Display"), "DejaVu Sans"]
    SANS = [make(it, {"opsz": 14, "wght": 400}, "Ethos Sans"), "DejaVu Sans"]
    SANS_B = [make(it, {"opsz": 14, "wght": 600}, "Ethos Sans Semi"), "DejaVu Sans"]
    MONO = [make(mo, None, "Ethos Mono"), "DejaVu Sans"]


def style() -> None:
    plt.rcParams.update(
        {
            "figure.facecolor": BG,
            "axes.facecolor": BG,
            "savefig.facecolor": BG,
            "text.color": TEXT,
            "axes.labelcolor": TEXT2,
            "axes.edgecolor": LINE2,
            "xtick.color": TEXT3,
            "ytick.color": TEXT3,
            "font.family": SANS,
            "font.size": 10,
            "axes.grid": False,
            "axes.spines.top": False,
            "axes.spines.right": False,
        }
    )


def frame(fig, title: str, subtitle: str, source: str) -> None:
    """Title block at the top (offsets in inches, so it works for any figure height), source line at the bottom."""
    h = fig.get_figheight()
    top = 1 - 0.32 / h
    fig.text(0.96, 1 - 0.14 / h, "ETHOSUTRA · SEASON ONE", fontfamily=MONO, fontsize=6.8, color=GOLD, va="top", ha="right")
    fig.text(0.04, top, title, fontfamily=DISPLAY, fontsize=20, color=TEXT, va="top")
    if subtitle:
        fig.text(0.04, top - 0.46 / h, subtitle, fontfamily=SANS, fontsize=9.6, color=TEXT2, va="top", wrap=True)
    fig.text(0.04, 0.12 / h, source, fontfamily=MONO, fontsize=6.6, color=TEXT3, va="bottom")


def save(fig, name: str, webp: bool = False) -> None:
    png = OUT / f"{name}.png"
    fig.savefig(png, dpi=DPI)
    plt.close(fig)
    if webp:
        from PIL import Image

        Image.open(png).convert("RGB").save(OUT / f"{name}.webp", quality=88, method=6)
    print("wrote", png.relative_to(ROOT))


def ax_clean(ax, grid_y: bool = True) -> None:
    ax.spines["left"].set_visible(False)
    ax.spines["bottom"].set_color(LINE2)
    ax.tick_params(length=0, labelsize=8.5)
    if grid_y:
        ax.yaxis.grid(True, color=LINE, linewidth=0.8)
        ax.set_axisbelow(True)


def years(run: str) -> dict:
    return load_json(DATA / "runs" / run / "years.json")


# ---- 1. cover --------------------------------------------------------------------------------------------------
def cover() -> None:
    y2 = years("v3-chronicles-002")
    yh = years("v3-null-hybrid")
    fig = plt.figure(figsize=(10.0, 5.25), dpi=200)  # 2000 x 1050 px
    ax = fig.add_axes((0.0, 0.0, 1.0, 1.0))
    ax.set_xlim(-6, 117)
    ax.set_ylim(-14, 150)
    ax.axis("off")
    xs = y2["year"]
    # the neutral world, faint: the same land and founders, one curriculum
    for r in REGIONS:
        ax.plot(xs, yh["regions"][r]["alive"], color=TEXT, alpha=0.07, linewidth=1.0)
    for r in REGIONS:
        ys = y2["regions"][r]["alive"]
        c = REGION_COLOR[r]
        for w, a in ((9, 0.05), (5, 0.10), (2.6, 0.28)):
            ax.plot(xs, ys, color=c, linewidth=w, alpha=a, solid_capstyle="round")
        ax.plot(xs, ys, color=c, linewidth=1.25, alpha=0.95)
        ax.scatter([xs[-1]], [ys[-1]], s=14, color=c, zorder=5)
        ax.text(xs[-1] + 1.5, ys[-1], f"{CURR[r]} {ys[-1]}", fontfamily=MONO, fontsize=6.8, color=c, va="center")
    for yr in range(0, 101, 10):
        ax.text(yr, -9, f"{yr}", fontfamily=MONO, fontsize=6, color=TEXT3, ha="center")
    ax.text(50, -13.3, "year", fontfamily=MONO, fontsize=6, color=TEXT3, ha="center")
    fig.text(0.05, 0.86, "ETHOSUTRA", fontfamily=DISPLAY, fontsize=46, color=TEXT, va="top")
    fig.text(0.052, 0.725, "Different beliefs. Different worlds?", fontfamily=DISPLAY, fontsize=17, color=GOLD2, va="top")
    fig.text(
        0.052,
        0.655,
        "Six artificial societies · five philosophies and a neutral control · one hundred simulated years",
        fontfamily=SANS,
        fontsize=9,
        color=TEXT2,
        va="top",
    )
    fig.text(
        0.052,
        0.06,
        "Data visualization: population of each region of v3-chronicles-002, years 0–100 (end of horizon).\n"
        "Faint lines: the same six regions in the neutral world v3-null-hybrid. Region colours are identifiers, not rankings.",
        fontfamily=MONO,
        fontsize=6.3,
        color=TEXT3,
        va="bottom",
        linespacing=1.5,
    )
    png = ARTICLE / "cover.png"
    fig.savefig(png, dpi=200)
    plt.close(fig)
    from PIL import Image

    Image.open(png).convert("RGB").save(ARTICLE / "cover.webp", quality=90, method=6)
    print("wrote", png.relative_to(ROOT), "and cover.webp")


# ---- 2. the six founding regions --------------------------------------------------------------------------------
S, LL, LW = 32, 12, 5
UNITS = 6 * (S + LL)
DTH = 2 * math.pi / UNITS
R_MID = UNITS / (2 * math.pi)
R_OUT = R_MID + 16
THETA0 = -2 * math.pi / 3 - (S / 2) * DTH


def regions_map() -> None:
    atlas = load_json(DATA / "world" / "atlas.json")
    rt = atlas["region"]["terrain"]
    lt = atlas["link"]["terrain"]
    fx, fy = atlas["founding_site_local"]
    fig = plt.figure(figsize=(WIDTH_IN, 8.4), dpi=DPI)
    ax = fig.add_axes((0.03, 0.05, 0.6, 0.82))
    ax.set_aspect("equal")
    ax.axis("off")
    patches, colors = [], []
    deg = 180 / math.pi
    for k in range(6):
        for i in range(S * S):
            x, y = i % S, i // S
            a0 = THETA0 + (k * (S + LL) + x) * DTH
            r1 = R_OUT - y
            patches.append(Wedge((0, 0), r1, -(a0 + DTH) * deg, -a0 * deg, width=1.0))
            colors.append(TERRAIN_COLOR[TERRAIN[int(rt[i])]])
        for j in range(LL * LW):
            xx, yy = j // LW, j % LW
            a0 = THETA0 + (k * (S + LL) + S + xx) * DTH
            r1 = R_OUT - (14 + yy)
            patches.append(Wedge((0, 0), r1, -(a0 + DTH) * deg, -a0 * deg, width=1.0))
            colors.append(TERRAIN_COLOR[TERRAIN[int(lt[j])]])
    pc = PatchCollection(patches, facecolors=colors, edgecolors="none", linewidths=0, antialiased=True)
    ax.add_collection(pc)
    lim = R_OUT + 21
    ax.set_xlim(-lim, lim)
    ax.set_ylim(-lim, lim)
    for k, r in enumerate(REGIONS):
        # founding site (same local tile in every region)
        a = THETA0 + (k * (S + LL) + fx + 0.5) * DTH
        rr = R_OUT - fy - 0.5
        ax.scatter([math.cos(a) * rr], [-math.sin(a) * rr], s=46, facecolor=GOLD2, edgecolor=BG, linewidth=1.2, zorder=4)
        ac = THETA0 + (k * (S + LL) + S / 2) * DTH
        lr = R_OUT + 6.0 + 7.0 * abs(math.cos(ac))  # side labels sit further out
        ha = "center"
        ax.text(
            math.cos(ac) * lr,
            -math.sin(ac) * lr,
            f"{r}\n{CURR[r]}",
            color=REGION_COLOR[r],
            fontfamily=SANS_B,
            fontsize=9.5,
            ha=ha,
            va="center",
            linespacing=1.25,
        )
    ax.text(0, 2.2, "central sea", fontfamily=MONO, fontsize=7.5, color=TEXT3, ha="center")
    ax.text(0, -2.8, "(display only)", fontfamily=MONO, fontsize=6.5, color=TEXT3, ha="center")
    # legend + notes
    lx = 0.665
    fig.text(lx, 0.80, "Terrain", fontfamily=SANS_B, fontsize=10, color=TEXT)
    present = [t for t in TERRAIN if atlas["terrain_counts"].get(t, 0) > 0]
    for n, t in enumerate(present):
        yy = 0.765 - n * 0.032
        fig.patches.append(FancyBboxPatch((lx, yy - 0.006), 0.022, 0.016, boxstyle="round,pad=0.002", transform=fig.transFigure, facecolor=TERRAIN_COLOR[t], edgecolor="none"))
        fig.text(lx + 0.032, yy + 0.002, f"{t}  ·  {atlas['terrain_counts'][t]} per region", fontfamily=SANS, fontsize=8.5, color=TEXT2, va="center")
    yy = 0.765 - len(present) * 0.032 - 0.02
    fig.text(lx, yy, "●", color=GOLD2, fontsize=11, va="center")
    fig.text(lx + 0.032, yy, "founding site (identical in every region)", fontfamily=SANS, fontsize=8.5, color=TEXT2, va="center")
    notes = (
        "Six identical 32 × 32 regions in a ring\n"
        "around a central sea, joined by six 12 × 5\n"
        "mountain passes that open in year 60.\n"
        "Same land, same 20 founders, same shocks;\n"
        "only the curriculum differs (labels shown:\n"
        "v3-chronicles-002).\n\n"
        "Every founding site is inland: no boat could\n"
        "be built, and no people met another in any\n"
        "pre-registered run.\n\n"
        "The ring is the world's topology; drawing it\n"
        "as an annulus is a display choice."
    )
    fig.text(lx, yy - 0.05, notes, fontfamily=SANS, fontsize=8.0, color=TEXT2, va="top", linespacing=1.45)
    frame(
        fig,
        "One world, six identical lands",
        "The recorded atlas of Season One (seed 20261213)",
        "Source: website/public/data/world/atlas.json (rebuilt from the seed; hash-checked against every run's manifest)",
    )
    save(fig, "02-six-regions")


# ---- 3. architecture ------------------------------------------------------------------------------------------
def architecture() -> None:
    fig = plt.figure(figsize=(WIDTH_IN, 7.6), dpi=DPI)
    ax = fig.add_axes((0, 0.04, 1, 0.8))
    ax.set_xlim(0, 100)
    ax.set_ylim(0, 85)
    ax.axis("off")
    LOCAL, EXT, LAYA, STORE = MOSS, OCEAN2, GOLD, TEXT2

    def box(x, y, w, h, title, body, color, dashed=False):
        ax.add_patch(
            FancyBboxPatch(
                (x, y), w, h, boxstyle="round,pad=0.4,rounding_size=1.2", facecolor=SURFACE, edgecolor=color,
                linewidth=1.4, linestyle=(0, (4, 3)) if dashed else "solid",
            )
        )
        ax.text(x + 1.4, y + h - 1.6, title, fontfamily=SANS_B, fontsize=9.6, color=color, va="top")
        ax.text(x + 1.4, y + h - 5.2, body, fontfamily=SANS, fontsize=7.6, color=TEXT2, va="top", linespacing=1.4)

    def arrow(x0, y0, x1, y1, color=TEXT3, text="", tx=0.0, ty=0.0, dashed=False, rad=0.0):
        ax.add_patch(
            FancyArrowPatch(
                (x0, y0), (x1, y1), arrowstyle="-|>", mutation_scale=10, color=color, linewidth=1.1,
                linestyle=(0, (3, 3)) if dashed else "solid", connectionstyle=f"arc3,rad={rad}",
            )
        )
        if text:
            ax.text((x0 + x1) / 2 + tx, (y0 + y1) / 2 + ty, text, fontfamily=MONO, fontsize=6.0, color=TEXT3, ha="center")

    # row 1: engine -> router -> external model
    box(2, 57, 30, 23, "World engine (deterministic)",
        "CHRONOS: integer day clock, adaptive\ntime (event to event), exact state\n"
        "PRAKRITI land · JIVA births, ageing,\ndeath · SAMAAJ households, farming,\ntrade, institutions · SMRITI knowledge", LOCAL)
    box(39, 57, 24, 23, "MANAS router",
        "Life events raise situations, scored\nby category, stakes and novelty\n(treatment-blind). Equal envelope\n"
        "per society: 100 requests (20\neducation, 70 life, 10 contact)", TEXT)
    box(70, 57, 28, 23, "External reasoning (LLM)",
        "Codex CLI at four service levels:\nluna · terra · sol · astra\nWrites a declarative personal policy,\n"
        "beliefs, a reflection, sometimes an\ninstitution charter. Never code.", EXT)
    # row 2: Laya <- local cognition <- validation
    box(2, 29, 30, 21, "Laya (local model): shadow",
        "Scores belief stances beside the local\nrule; the score is never applied.\nMay act on conflict responses, but no\n"
        "conflict reached it: 0 authoritative\ndecisions in every run.", LAYA, dashed=True)
    box(39, 29, 24, 21, "Local cognition (every day)",
        "Household planner turns policies\ninto work. Rule-based sharing,\nunions, migration, institutions,\n"
        "conflict. Local resolver answers\nsituations not sent out.", LOCAL)
    box(70, 29, 28, 21, "Deterministic validation",
        "Every reply is untrusted: parsed,\nchecked against bounded schemas,\napplied only through engine\n"
        "functions. Invalid output falls back\nto a local decision (recorded).", TEXT)
    # row 3: archive -> views
    box(2, 3, 46, 18, "Event store (ITIHASA)",
        "Hash-chained SQLite archive: every event, every routed decision with its\nprompt hash and raw output, checkpoints, yearly state hashes.\n"
        "Replay from genesis with the recorded decisions: no model calls.", STORE)
    box(54, 3, 44, 18, "Historical replay and public views",
        "Local observatory (DRISHTI, loopback only) and the static\nwebsite: read-only exports of the five archives with their\nhashes. Nothing here runs the world or calls a model.", STORE)
    # arrows
    arrow(32.6, 69, 38.4, 69, text="situation", ty=1.3)
    arrow(63.6, 69, 69.4, 69, text="score ≥ 45\n+ budget", ty=1.3)
    arrow(84, 56.4, 84, 50.6, text="reply", tx=3.2, ty=-0.6)
    arrow(69.4, 40, 63.6, 40, text="policy", ty=1.3)
    arrow(51, 56.4, 51, 50.6, text="otherwise", tx=-4.8, ty=-0.6)
    arrow(38.4, 46, 32.6, 57.5, text="acts", tx=2.6, ty=1.0)
    arrow(38.4, 36, 32.6, 36, color=LAYA, text="asks", ty=1.3, dashed=True)
    arrow(45, 28.4, 34, 21.6, text="every change\nis an event", tx=9.5, ty=-1.2)
    arrow(48.6, 12, 53.4, 12)
    # legend
    for n, (c, t, d) in enumerate(((LOCAL, "local rules and engine", False), (EXT, "external LLM reasoning", False), (LAYA, "shadow only", True))):
        x = 4 + n * 30
        ax.plot([x, x + 4], [82.6, 82.6], color=c, linewidth=2, linestyle=(0, (3, 2)) if d else "solid")
        ax.text(x + 5, 82.6, t, fontfamily=SANS, fontsize=8, color=TEXT2, va="center")
    frame(
        fig,
        "Hybrid cognition",
        "Local rules live the life; a language model writes the policies. Laya is recorded in shadow only.",
        "Source: docs/simulation/v3-cognition.md; ADR 0009 (engine), 0010 (MANAS), 0011 (Laya). Diagram, not data.",
    )
    save(fig, "03-architecture")


# ---- 4. the century -----------------------------------------------------------------------------------------
def century() -> None:
    y2 = years("v3-chronicles-002")
    yh = years("v3-null-hybrid")
    fig, axes = plt.subplots(1, 2, figsize=(WIDTH_IN, 5.6), dpi=DPI, sharey=True)
    fig.subplots_adjust(left=0.07, right=0.885, top=0.78, bottom=0.14, wspace=0.36)
    for ax, y, name, lab in (
        (axes[0], y2, "The experiment: six curricula", True),
        (axes[1], yh, "The neutral world: control curriculum everywhere", False),
    ):
        ax_clean(ax)
        xs = y["year"]
        ends = []
        for r in REGIONS:
            ys = y["regions"][r]["alive"]
            ax.plot(xs, ys, color=REGION_COLOR[r], linewidth=1.6)
            ends.append((ys[-1], r))
        # de-overlap end labels
        ends.sort()
        placed: list[float] = []
        for v, r in ends:
            p = float(v)
            while placed and p - placed[-1] < 7.5:
                p = placed[-1] + 7.5
            placed.append(p)
            label = f"{CURR[r] if lab else 'control'} {r} · {v}"
            ax.text(102, p, label, fontfamily=SANS, fontsize=7.4, color=REGION_COLOR[r], va="center",
                    clip_on=False, zorder=10)
        ax.patch.set_alpha(0)  # so the right panel never hides the left panel's end labels
        ax.set_xlim(0, 100)
        ax.set_ylim(0, 145)
        ax.set_xticks(range(0, 101, 20))
        ax.set_title(name, fontfamily=SANS_B, fontsize=9.5, color=TEXT, loc="left", pad=10)
        ax.set_xlabel("simulated year", fontsize=8.5)
        total = sum(y["regions"][r]["alive"][-1] for r in REGIONS)
        ax.text(2, 138, f"{total} people at the end of year 100", fontfamily=MONO, fontsize=7.2, color=TEXT3)
    axes[0].set_ylabel("people alive", fontsize=8.5)
    frame(
        fig,
        "A century in two worlds that decided with the same model",
        "Population of each region, years 0–100. Same land, founders and shocks; v3-chronicles-002 (left), v3-null-hybrid (right).",
        "Source: website/public/data/runs/<run>/years.json (yearly checkpoints; year 100 = end state at day 36,000). Each line is one history.",
    )
    save(fig, "04-population-century")


# ---- 5. Bovi ----------------------------------------------------------------------------------------------------
def bovi() -> None:
    fig, axes = plt.subplots(1, 2, figsize=(WIDTH_IN, 6.2), dpi=DPI, sharey=True, gridspec_kw={"width_ratios": [3, 2]})
    fig.subplots_adjust(left=0.14, right=0.97, top=0.74, bottom=0.2, wspace=0.08)
    stats = {}
    for ax, run in ((axes[0], "v3-chronicles-002"), (axes[1], "v3-null-hybrid")):
        idx = load_json(DATA / "runs" / run / "people" / "index.json")
        f = {n: i for i, n in enumerate(idx["fields"])}
        rows = {r[f["id"]]: r for r in idx["rows"]}
        alive_flag = idx["flags"]["alive_at_end"]
        kids: dict[str, list[str]] = {}
        for pid, r in rows.items():
            for par in (r[f["parent_a"]], r[f["parent_b"]]):
                if par:
                    kids.setdefault(par, []).append(pid)
        root = "r3-p0011"
        seen = {root}
        order = [root]
        for pid in order:  # every descendant, in order of discovery
            for c in sorted(kids.get(pid, []), key=lambda c: rows[c][f["birth_t"]]):
                if c not in seen:
                    seen.add(c)
                    order.append(c)
        # rows use the recorded generation (1 + the deeper parent's generation; founders are 0), so a child
        # of a cousin union can sit below the shortest line of descent from Bovi
        depth = {p: rows[p][f["generation"]] for p in order}
        desc = [p for p in order if p != root]
        living = [p for p in desc if rows[p][f["flags"]] & alive_flag]
        stats[run] = (len(kids.get(root, [])), len(desc), len(living))
        ax_clean(ax, grid_y=False)
        ax.set_xlim(-3, 101)
        ax.set_ylim(5.7, -0.7)
        ax.set_yticks(range(0, 6))
        ax.set_yticklabels(["Bovi (founder)", "generation 1", "generation 2", "generation 3", "generation 4", "generation 5"], fontsize=7.6)
        ax.tick_params(axis="y", colors=TEXT2)
        ax.set_xlabel("year of birth (Bovi: founder, aged 16 at the founding)", fontsize=8)
        jitter = {}
        pos = {}
        for p in order:
            d = depth[p]
            bt = rows[p][f["birth_t"]]
            x = 0.0 if p == root else bt / 360
            k = jitter.get(d, 0)
            jitter[d] = k + 1
            yv = d + ((k * 0.618) % 1 - 0.5) * 0.55 if d > 0 else 0
            pos[p] = (x, yv)
        segs = []
        for p in desc:
            for par in (rows[p][f["parent_a"]], rows[p][f["parent_b"]]):
                if par in pos:
                    segs.append([pos[par], pos[p]])
        ax.add_collection(LineCollection(segs, colors=[(0.23, 0.64, 0.53, 0.22)], linewidths=0.6))
        xs_l = [pos[p][0] for p in living]
        ys_l = [pos[p][1] for p in living]
        dead = [p for p in desc if p not in living]
        ax.scatter([pos[p][0] for p in dead], [pos[p][1] for p in dead], s=9, facecolor="none", edgecolor=TEXT3, linewidth=0.6, zorder=3)
        ax.scatter(xs_l, ys_l, s=11, color=REGION_COLOR["r3"], zorder=4)
        ax.scatter([0], [0], s=90, color=GOLD2, zorder=5, edgecolor=BG, linewidth=1.2)
        death = rows[root][f["death_t"]]
        ax.plot([0, death / 360], [0, 0], color=GOLD2, linewidth=1.2, alpha=0.6)
        ax.text(death / 360 + 1.2, 0.0, f"dies, year {math.ceil(death / 360)}", fontfamily=MONO, fontsize=6.8, color=GOLD2, va="center")
    c2, d2, l2 = stats["v3-chronicles-002"]
    ch, dh, lh = stats["v3-null-hybrid"]
    axes[0].set_title(
        f"v3-chronicles-002 · region r3\n{c2} children · {d2} descendants born · {l2} alive at the end (of 136 in r3)",
        fontfamily=SANS_B, fontsize=8.8, color=TEXT, loc="left", pad=8, linespacing=1.4,
    )
    axes[1].set_title(
        f"v3-null-hybrid · region r3\n{ch} children · no union · 40 people in r3 at the end",
        fontfamily=SANS_B, fontsize=8.8, color=TEXT, loc="left", pad=8, linespacing=1.4,
    )
    axes[1].text(
        3, 2.6,
        "Day 120: the model's reply sets her\npolicy to stop seeking a partner\n[HYB #1697]. In the other world the\n"
        "reply to the same situation does not\n[002 #1791]. Many later replies\ndiffered too: this is a recorded\ndivergence, not a controlled test.",
        fontfamily=SANS, fontsize=7.6, color=TEXT2, va="top", linespacing=1.45,
    )
    fig.text(0.14, 0.085, "●", color=REGION_COLOR["r3"], fontsize=9, va="center")
    fig.text(0.155, 0.085, "descendant alive at the end of year 100", fontfamily=SANS, fontsize=7.8, color=TEXT2, va="center")
    fig.text(0.45, 0.085, "○", color=TEXT3, fontsize=9, va="center")
    fig.text(0.465, 0.085, "died before the end", fontfamily=SANS, fontsize=7.8, color=TEXT2, va="center")
    fig.text(0.65, 0.085, "lines: parent → child", fontfamily=SANS, fontsize=7.8, color=TEXT2, va="center")
    frame(
        fig,
        "Bovi's two lives",
        "Founder 11 of the control region: identical education prompt in both worlds (r3 is the built-in replicate).",
        "Source: website/public/data/runs/<run>/people/index.json (life records at day 36,000); historical-archive.md §1, §10.1",
    )
    save(fig, "05-bovi-genealogy")


# ---- 6. hybrid vs local --------------------------------------------------------------------------------------------
def hybrid_vs_local() -> None:
    comp = load_json(EVID / "comparison.json")
    runs = {r["run"]: r for r in comp["runs"]}
    worlds = [
        ("v3-chronicles-002", "experiment · model + local rules", "#c0962f"),
        ("v3-null-hybrid", "neutral world · model + local rules", "#4f97d1"),
        ("v3-chronicles-local", "local rules only (twin = local null world)", "#4fa36a"),
    ]
    fig = plt.figure(figsize=(WIDTH_IN, 6.0), dpi=DPI)
    ax = fig.add_axes((0.08, 0.17, 0.42, 0.56))
    ax_clean(ax)
    for run, lab, c in worlds:
        y = years(run)
        tot = [sum(y["regions"][r]["alive"][i] for r in REGIONS) for i in range(len(y["year"]))]
        ax.plot(y["year"], tot, color=c, linewidth=1.8)
        off = {"v3-chronicles-002": 45, "v3-null-hybrid": -45}.get(run, 0)
        ax.text(101.5, tot[-1] + off, f"{tot[-1]:,}", fontfamily=MONO, fontsize=7.4, color=c, va="center")
    ax.set_xlim(0, 100)
    ax.set_ylim(0, 2400)
    ax.set_xlabel("simulated year", fontsize=8.5)
    ax.set_ylabel("people alive, all six regions", fontsize=8.5)
    ax.set_title("Population", fontfamily=SANS_B, fontsize=9.5, color=TEXT, loc="left", pad=8)
    ax.text(3, 2250, "the hybrid worlds: 304 and 278", fontfamily=MONO, fontsize=7, color=TEXT3)
    # policies at the end: per-region values as dots
    measures = [
        ("honesty", "honesty (0–10)", (0, 10)),
        ("food_reserve_days", "food reserve aimed for (days)", (0, 130)),
        ("not_seeking_partner", "unpartnered adults 16–45 not\nseeking a partner (%)", (0, 100)),
    ]
    for n, (m, lab, lim) in enumerate(measures):
        a = fig.add_axes((0.6, 0.62 - n * 0.22, 0.36, 0.1))
        ax_clean(a, grid_y=False)
        a.set_xlim(lim[0] - 0.03 * (lim[1] - lim[0]), lim[1] * 1.02)
        a.set_ylim(-0.6, 2.6)
        a.set_yticks([])
        a.set_title(lab, fontfamily=SANS, fontsize=8, color=TEXT2, loc="left", pad=3, linespacing=1.3)
        for row, (run, _, c) in enumerate(worlds):
            vals = [runs[run]["regions"][r][m] for r in REGIONS if runs[run]["regions"][r][m] is not None]
            a.scatter(vals, [2 - row] * len(vals), s=16, color=c, alpha=0.85, zorder=3)
            a.plot([min(vals), max(vals)], [2 - row, 2 - row], color=c, linewidth=0.8, alpha=0.5)
    fig.text(0.6, 0.775, "Policies at the end, one dot per region", fontfamily=SANS_B, fontsize=9.5, color=TEXT)
    for n, (run, lab, c) in enumerate(worlds):
        fig.text(0.08 + n * 0.3, 0.075, "■", color=c, fontsize=9, va="center")
        fig.text(0.095 + n * 0.3, 0.075, lab, fontfamily=SANS, fontsize=7.6, color=TEXT2, va="center")
    frame(
        fig,
        "Same founders, same land, a different decision-maker",
        "With the model: fewer unions, larger food reserves, honesty near 10, no raids. Local rules only: 2,276 people, three raids.",
        "Source: website/public/data/runs/<run>/years.json; research/season-one/evidence/comparison.json",
    )
    save(fig, "06-hybrid-vs-local")


# ---- 7. philosophy or chance ------------------------------------------------------------------------------------
def philosophy_or_chance() -> None:
    comp = load_json(EVID / "comparison.json")
    con = load_json(EVID / "contrasts.json")["measures"]
    runs = {r["run"]: r for r in comp["runs"]}
    exp, hyb = runs["v3-chronicles-002"]["regions"], runs["v3-null-hybrid"]["regions"]
    measures = [
        ("population", "people at the end"),
        ("births", "births"),
        ("unions", "unions formed"),
        ("trades", "trade exchanges"),
        ("institutions", "institutions founded"),
        ("share_strangers", "sharing with strangers (0–10)"),
    ]
    fig = plt.figure(figsize=(WIDTH_IN, 8.0), dpi=DPI)
    top, h, gap = 0.73, 0.072, 0.038
    for n, (m, lab) in enumerate(measures):
        a = fig.add_axes((0.27, top - n * (h + gap), 0.44, h))
        ax_clean(a, grid_y=False)
        a.set_yticks([])
        hv = [hyb[r][m] for r in REGIONS]
        ev = [exp[r][m] for r in REGIONS]
        lo, hi = min(hv), max(hv)
        span = max(ev + hv) - min(ev + hv) or 1
        a.set_xlim(min(ev + hv) - 0.06 * span, max(ev + hv) + 0.06 * span)
        a.set_ylim(-1, 1)
        a.axvspan(lo, hi, color=TEXT, alpha=0.08, linewidth=0)
        a.scatter(hv, [-0.45] * 6, s=22, facecolor="none", edgecolor=TEXT3, linewidth=0.9, zorder=3)
        for r in REGIONS:
            a.scatter([exp[r][m]], [0.45], s=30, color=REGION_COLOR[r], zorder=4, edgecolor=BG, linewidth=0.6)
        a.plot([exp["r3"][m], hyb["r3"][m]], [0.45, -0.45], color=REGION_COLOR["r3"], linewidth=1.0, linestyle=(0, (2, 2)))
        fig.text(0.04, top - n * (h + gap) + h * 0.62, lab, fontfamily=SANS_B, fontsize=8.6, color=TEXT, va="center")
        fig.text(0.04, top - n * (h + gap) + h * 0.2, f"neutral range {lo:g}–{hi:g}", fontfamily=MONO, fontsize=6.8, color=TEXT3, va="center")
        verdict = con[m]["C3_label"]
        verdict = verdict.replace("not reproduced by the neutral world", "not reproduced by\nthe neutral world")
        fig.text(0.74, top - n * (h + gap) + h * 0.5, verdict, fontfamily=MONO, fontsize=7, color=GOLD2 if "not" in verdict else TEXT2, va="center", linespacing=1.4)
        a.tick_params(axis="x", labelsize=7)
    y0 = 0.115
    fig.text(0.04, y0, "Filled dots: the experiment's six regions (colour = region).  Hollow: the neutral world's six control regions.", fontfamily=SANS, fontsize=7.6, color=TEXT2)
    fig.text(0.04, y0 - 0.028, "Shaded band: the neutral range.  Dashed line: r3, the same curriculum and the same inputs in both worlds.", fontfamily=SANS, fontsize=7.6, color=TEXT2)
    # legend: a coloured dot and the region's own colour for each label, so colour is never the only key
    for k, r in enumerate(REGIONS):
        x = 0.04 + k * 0.118
        fig.text(x, y0 - 0.056, "●", fontfamily=SANS, fontsize=7.4, color=REGION_COLOR[r], va="baseline")
        fig.text(x + 0.013, y0 - 0.056, f"{r} {CURR[r]}", fontfamily=MONO, fontsize=6.6, color=REGION_COLOR[r])
    fig.text(0.74, top + h + 0.012, "pre-registered label", fontfamily=MONO, fontsize=6.8, color=TEXT3)
    frame(
        fig,
        "Philosophy or chance?",
        "Six of the 15 measures. By rules fixed before the run, 13 of 15 are compatible with chance (descriptive, no test).",
        "Source: research/season-one/evidence/comparison.json and contrasts.json (scripts/v3_null_hybrid_compare.py). One history per region.",
    )
    save(fig, "07-philosophy-or-chance")


# ---- 8. contact ------------------------------------------------------------------------------------------------
def contact() -> None:
    ev = load_json(EVID / "v3-chronicles-002-contact.json")["contact"]
    pairs = [tuple(sorted(e["regions"])) for e in ev["events"] if e.get("first_between_peoples")]
    exch = ev["exchanges_between_peoples"]
    count: dict[tuple, int] = {}
    for e in exch:
        key = tuple(sorted({s.split("-")[0] for s in e["settlements"]}))
        count[key] = count.get(key, 0) + 1
    fig = plt.figure(figsize=(WIDTH_IN, 5.8), dpi=DPI)
    a = fig.add_axes((0.0, 0.08, 0.5, 0.7))
    a.set_aspect("equal")
    a.axis("off")
    a.set_xlim(-1.75, 1.75)
    a.set_ylim(-1.3, 1.3)
    ang = {r: (-120 + 60 * k) for k, r in enumerate(REGIONS)}
    pt = {r: (0.8 * math.cos(math.radians(ang[r])), -0.8 * math.sin(math.radians(ang[r]))) for r in REGIONS}
    for p in pairs:
        n = count.get(p, 0)
        (x0, y0), (x1, y1) = pt[p[0]], pt[p[1]]
        if n:
            a.plot([x0, x1], [y0, y1], color=GOLD2, linewidth=0.8 + n * 0.55, alpha=0.85, solid_capstyle="round")
        else:
            a.plot([x0, x1], [y0, y1], color=TEXT3, linewidth=0.9, linestyle=(0, (3, 3)))
        a.text((x0 + x1) / 2 * 0.74, (y0 + y1) / 2 * 0.74, str(n), fontfamily=MONO, fontsize=8, color=GOLD2 if n else TEXT3, ha="center", va="center")
    for r in REGIONS:
        x, y = pt[r]
        a.scatter([x], [y], s=360, color=REGION_COLOR[r], zorder=4, edgecolor=BG, linewidth=2)
        lab = f"{r} {CURR[r]}"
        if abs(y) < 0.1:  # side nodes: beside, outward
            a.text(x + (0.17 if x > 0 else -0.17), y, lab, fontfamily=SANS_B, fontsize=8, color=REGION_COLOR[r], ha="left" if x > 0 else "right", va="center")
        else:
            below = y < 0
            a.text(x, y + (-0.17 if below else 0.17), lab, fontfamily=SANS_B, fontsize=8, color=REGION_COLOR[r], ha="center", va="top" if below else "bottom")
    a.text(0, 0.08, "six pairs\nintroduced\nin year 60", fontfamily=MONO, fontsize=6.8, color=TEXT3, ha="center", va="center", linespacing=1.4)
    # timeline
    t = fig.add_axes((0.54, 0.31, 0.42, 0.4))
    ax_clean(t, grid_y=False)
    borders = sorted(count.keys(), key=lambda k: (REGIONS.index(k[0]), REGIONS.index(k[1])))
    t.set_yticks(range(len(borders)))
    t.set_yticklabels([f"{k[0]}–{k[1]}" for k in borders], fontsize=8)
    t.set_xlim(58, 101)
    t.set_ylim(-0.7, len(borders) - 0.3)
    t.axvline(60, color=TEXT3, linewidth=0.8, linestyle=(0, (2, 2)))
    t.text(60.5, len(borders) - 0.45, "passes open", fontfamily=MONO, fontsize=6.6, color=TEXT3)
    stack: dict[tuple, int] = {}
    for e in exch:
        key = tuple(sorted({s.split("-")[0] for s in e["settlements"]}))
        yr = e["year"]
        k = stack.get((key, yr), 0)
        stack[(key, yr)] = k + 1
        t.scatter([yr + (k - 0.5) * 0.45], [borders.index(key)], s=26, color=GOLD2, zorder=3, edgecolor=BG, linewidth=0.5)
    t.set_xlabel("simulated year", fontsize=8.5)
    t.set_title(f"{len(exch)} exchanges between peoples, years 71–100", fontfamily=SANS_B, fontsize=9.5, color=TEXT, loc="left", pad=8)
    fig.text(
        0.54, 0.06,
        "Typically food went one way, and pottery, cloth or stone the other.\nOne reciprocal transfer of technique (year 81). No raid, dispute,\ntreaty or marriage between peoples.",
        fontfamily=SANS, fontsize=7.6, color=TEXT2, linespacing=1.45, va="bottom",
    )
    frame(
        fig,
        "First contact, in an exploratory branch",
        "Branch v3-chronicles-002-contact (not pre-registered): at year 60 each settlement heard of its nearest foreign settlement.",
        "Source: research/season-one/evidence/v3-chronicles-002-contact.json (contact). The branch also carries the resume defect from year 60.",
    )
    save(fig, "08-contact")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    setup_fonts()
    style()
    cover()
    regions_map()
    architecture()
    century()
    bovi()
    hybrid_vs_local()
    philosophy_or_chance()
    contact()


if __name__ == "__main__":
    main()
