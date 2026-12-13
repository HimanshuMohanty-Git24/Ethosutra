"""Render a benchmark job_report.json as markdown tables (numbers are copied, never retyped).

uv run python scripts/bench_report.py artifacts/remote/bench-001/output/job_report.json > out.md
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from typing import Any

# The account name appears in Kaggle input paths; committed reports use {user} instead.
_OWNER = re.compile(r"(/kaggle/input/(?:notebooks|datasets)/)[^/\s`'\"]+/")


def redact(text: str) -> str:
    return _OWNER.sub(r"\1{user}/", text)


def _f(v: Any, nd: int = 3) -> str:
    if v is None:
        return "—"
    if isinstance(v, float):
        return f"{v:.{nd}g}"
    return str(v)


def render(rep: dict[str, Any]) -> str:
    out = [
        f"Job `{rep.get('job')}` — status **{rep.get('status')}**, elapsed {rep.get('elapsed_seconds')} s; "
        f"GPU: {rep.get('gpu', {}).get('devices')}; torch {rep.get('gpu', {}).get('torch')}.",
        f"Prompt set sizes: {rep.get('prompt_set_sizes')}.",
        "",
    ]
    for name, m in (rep.get("models") or {}).items():
        out.append(f"### {name}")
        out.append("")
        if "skipped" in m:
            out += [f"**skipped:** `{m['skipped']}`", ""]
            continue
        if "error" in m:  # partial results (kept since bench-003) are rendered below the error
            out += [f"**error:** `{m['error'][:400]}`", ""]
        if m.get("phase_seconds"):
            out += [f"- phase seconds: {m['phase_seconds']}", ""]
        prov = m.get("provider", {})
        after = m.get("provider_after", {})
        if not prov:
            continue
        if not m.get("throughput") and not m.get("validity"):
            out += [
                f"- load {prov.get('load_seconds')} s from `{prov.get('path')}`, wall {m.get('wall_seconds')} s; "
                f"**no measurements** (skipped phases: {m.get('skipped_phases')})",
                "",
            ]
            continue
        if m.get("sdpa_probe"):
            ok = sorted(k for k, v in m["sdpa_probe"].items() if v == "ok")
            out += [f"- SDPA kernels that ran on the GPU: {ok or 'none'}", ""]
        att = m.get("attention")
        if att:
            out += [
                f"Attention variants (greedy, {next(iter(att['variants'].values())).get('rows')} decision prompts,"
                f" 32 new tokens); selected **{att['selected']}**:",
                "",
                "| variant | sec | OOM splits | peak VRAM GB | same text as default | error |",
                "| --- | --- | --- | --- | --- | --- |",
            ]
            for n, r in att["variants"].items():
                out.append(
                    f"| {n} | {_f(r.get('seconds'))} | {r.get('oom_splits')} | {r.get('peak_vram_gb')} "
                    f"| {_f(r.get('same_text_as_default'))} | {r.get('error') or r.get('skipped') or ''} |"
                )
            out.append("")
        out += [
            f"- load {prov.get('load_seconds')} s on devices {prov.get('devices')}, "
            f"transformers {prov.get('transformers_version')}, wall {m.get('wall_seconds')} s",
            f"- peak VRAM after run (GB per device): {after.get('peak_vram_gb')}; "
            f"OOM splits total: {after.get('stats', {}).get('oom_splits')}",
            f"- generation defaults: {prov.get('generation_defaults')}; best batch size {m.get('best_batch_size')}",
            f"- skipped phases: {m.get('skipped_phases') or 'none'}",
            "",
            "| batch | seqs | batches | sec | seq/s | prompt tok/s | gen tok/s | mean prompt | mean gen "
            "| truncated | OOM | peak VRAM GB |",
            "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
        ]
        for t in m.get("throughput", []):
            out.append(
                f"| {t['batch_size']} | {t['sequences']} | {t.get('batches')} | {t['seconds']} | {t['seq_per_s']} "
                f"| {t['prompt_tok_per_s']} | {t['completion_tok_per_s']} | {t['mean_prompt_tokens']} "
                f"| {t['mean_completion_tokens']} | {t['truncated']} | {t.get('oom_splits')} "
                f"| {t.get('peak_vram_gb')} |"
            )
        v = m.get("validity", {})
        d, e, r = v.get("decision", {}), v.get("education", {}), v.get("reflection", {})
        out += [
            "",
            "| validity | n | parse ok | truncated | other |",
            "| --- | --- | --- | --- | --- |",
            f"| decision | {d.get('n')} | {_f(d.get('parse_ok_rate'))} | {d.get('truncated')} | "
            f"mean steps {d.get('mean_plan_steps')}, mean/max gen tokens {d.get('mean_completion_tokens')}/"
            f"{d.get('max_completion_tokens')}, {d.get('seconds')} s |",
            f"| education | {e.get('n')} | {_f(e.get('parse_ok_rate'))} | {e.get('truncated')} "
            f"| stances {e.get('stances')} |",
            f"| reflection | {r.get('n')} | {_f(r.get('parse_ok_rate'))} | {r.get('truncated')} | |",
            "",
            f"Decision action types: {d.get('action_types')}",
            "",
            f"Decision error kinds: {d.get('error_kinds') or 'none'}",
            "",
            "Sample decision outputs (verbatim, truncated):",
            "",
        ]
        for s in (m.get("samples", {}).get("decision") or [])[:3]:
            out.append("    " + s.replace("\n", " ")[:600])
        out.append("")
    return redact("\n".join(out))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[attr-defined]
    print(render(json.loads(Path(sys.argv[1]).read_text("utf-8"))))
