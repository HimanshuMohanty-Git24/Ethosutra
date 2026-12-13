"""Run the Laya evaluation suite with the real, pinned model and write the evaluation report.

Usage: ``uv run python scripts/laya_eval.py [--threads N] [--probe-per-treatment N]``

Writes ``research/reports/laya-evaluation.json`` and ``research/reports/laya-evaluation.md``. Every number in
the Markdown file is rendered from the JSON produced by this run. Downloads the pinned weights (~843 MB) into
``default_model_dir()`` when they are missing, and verifies their SHA-256 before loading.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import math
import os
import platform
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

from ethosutra.v3.laya import (
    LAYA_REVISION,
    LAYA_SHA256,
    LayaDecider,
    LayaItem,
    argmax_lowest,
    memory_mb,
    softmax,
    to_permille,
)
from ethosutra.v3.laya_eval import (
    CATEGORIES,
    ENABLE_RULE,
    build_cases,
    load_passages,
    probe_items,
    run_suite,
)

ROOT = Path(__file__).resolve().parents[1]
PASSAGES = ROOT / "corpora" / "processed" / "passages.jsonl"
OUT_DIR = ROOT / "research" / "reports"


def _cpu_name() -> str:
    if sys.platform == "win32":
        import winreg  # noqa: PLC0415 - Windows only

        try:
            key = winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DESCRIPTION\System\CentralProcessor\0")
            return str(winreg.QueryValueEx(key, "ProcessorNameString")[0]).strip()
        except OSError:
            pass
    return platform.processor() or "unknown"


def _git_commit() -> dict[str, Any]:
    try:
        head = subprocess.run(
            ["git", "rev-parse", "HEAD"], cwd=ROOT, capture_output=True, text=True, check=True
        ).stdout.strip()
        dirty = bool(
            subprocess.run(
                ["git", "status", "--porcelain"], cwd=ROOT, capture_output=True, text=True, check=True
            ).stdout.strip()
        )
    except (OSError, subprocess.CalledProcessError):
        return {"commit": None, "dirty": None}
    return {"commit": head, "dirty": dirty}


def _thread_consistency(decider: LayaDecider, items: list[LayaItem], threads: int) -> dict[str, Any]:
    """Compare single-item results at the configured thread count with another thread count."""
    configured = decider.threads
    base = decider.evaluate_detailed(items)
    decider.threads = threads
    try:
        other = decider.evaluate_detailed(items)
    finally:
        decider.threads = configured
    max_logit = 0.0
    changed = 0
    choices = 0
    for item, (ra, la), (rb, lb) in zip(items, base, other, strict=True):
        t = decider.temperature(len(item.options))
        pa, pb = to_permille(softmax(la, t)), to_permille(softmax(lb, t))
        changed += int(pa != pb)
        choices += int(argmax_lowest(pa) != argmax_lowest(pb))
        max_logit = max(max_logit, *(abs(x - y) for x, y in zip(la, lb, strict=True)))
        assert ra.probabilities == pa and rb.probabilities == pb
    return {
        "items": len(items),
        "threads_compared": [configured, threads],
        "bit_identical_logits": [lg for _, lg in base] == [lg for _, lg in other],
        "max_abs_logit_diff": max_logit,
        "items_with_permille_change": changed,
        "choice_changes": choices,
    }


def _f(value: Any, digits: int = 3) -> str:
    if value is None:
        return "n/a"
    if isinstance(value, bool):
        return "yes" if value else "no"
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        return f"{value:.{digits}f}"
    return str(value)


def render_markdown(report: dict[str, Any]) -> str:
    env, model, det, thr = report["environment"], report["model"], report["determinism"], report["thread_consistency"]
    lines: list[str] = []
    add = lines.append
    add("# Laya local decision provider: evaluation")
    add("")
    add(
        f"Generated {report['generated_utc']} by `scripts/laya_eval.py` (git {_f(env['git']['commit'])}, "
        f"working tree dirty: {_f(env['git']['dirty'])}). All numbers below are rendered from "
        "`research/reports/laya-evaluation.json` written by the same run."
    )
    add("")
    add(
        "**Provenance.** Model outputs are real (local CPU inference of the pinned checkpoint). The evaluation "
        "items are synthetic, hand-written engineering test material (not provider output, not copyrighted data). "
        "The treatment probe uses real curriculum passages from `corpora/processed/passages.jsonl`."
    )
    add("")
    add("## Model and environment")
    add("")
    add("| field | value |")
    add("|---|---|")
    for label, value in (
        ("checkpoint", f"`{model['repo']}` root folder (classic English), {model['license']}"),
        ("pinned revision", f"`{model['revision']}`"),
        ("model.safetensors sha256 (verified before load)", f"`{model['sha256']}`"),
        ("parameters", f"{model['params']:,}"),
        ("checkpoint dtypes / inference dtype", f"{', '.join(model['checkpoint_dtypes'])} / {model['dtype']}"),
        ("strict state-dict load", report["load"]["strict_load"]),
        ("CPU", f"{env['cpu']} ({env['cpu_count']} logical CPUs)"),
        ("intra-op threads", model["threads"]),
        ("OS / Python", f"{env['platform']} / {env['python']}"),
        ("torch / transformers", f"{model['torch']} / {model['transformers']}"),
        ("weights verify (sha256) seconds", _f(model["verify_seconds"], 2)),
        ("model load seconds (tokenizer, build, load, fp32 cast)", _f(report["load"]["load_seconds"], 2)),
        ("RSS after load (MiB)", _f(report["load"]["rss_mb_after_load"], 0)),
        ("peak RSS over the whole run (MiB)", _f(model["peak_rss_mb"], 0)),
        ("evaluation mode", model["evaluation_mode"]),
        ("abstention threshold", f"{model['min_confidence']} permille"),
        ("total wall time (s)", _f(report["wall_seconds"], 1)),
    ):
        add(f"| {label} | {value} |")
    add("")
    add(
        "Shipped temperatures (choice question, clamped to [0.5, 5.0]): "
        + ", ".join(f"`{k}` = {v:.4f}" for k, v in model["temperature_effective"].items())
        + "."
    )
    add("")
    add("## Batching determinism")
    add("")
    add(
        f"Single-item results were compared with padded batches of {det['batch_size']} over {det['items']} "
        f"sequences ({det['sequence_tokens_min']}..{det['sequence_tokens_max']} tokens; every suite item plus "
        "a sample of probe passages)."
    )
    add("")
    add(f"* Re-running single items: bit-identical logits: {_f(det['repeat_single_bit_identical'])}.")
    add(
        f"* Padded batches: bit-identical logits: {_f(det['batched_bit_identical'])}; max |logit difference| "
        f"{det['batched_max_abs_logit_diff']:.3g}; permille values changed: {det['batched_permille_values_changed']} "
        f"of {det['batched_permille_values_total']} (items affected: {det['batched_items_with_permille_change']}, "
        f"choice changes: {det['batched_choice_changes']}, max |permille difference|: "
        f"{det['batched_max_abs_permille_diff']})."
    )
    add(
        f"* Thread count {thr['threads_compared'][0]} vs {thr['threads_compared'][1]} (single items, "
        f"{thr['items']} items): bit-identical logits: {_f(thr['bit_identical_logits'])}; max |logit difference| "
        f"{thr['max_abs_logit_diff']:.3g}; items with a permille change: {thr['items_with_permille_change']}; "
        f"choice changes: {thr['choice_changes']}."
    )
    add("")
    if det["batched_bit_identical"]:
        finding = "Padded batching reproduced single-item logits bit for bit in this measurement."
    else:
        finding = "Padded batching did not reproduce single-item logits bit for bit" + (
            " (no permille value changed in this sample, but a value lying close to a rounding boundary could "
            "flip depending on its batch-mates)."
            if det["batched_permille_values_changed"] == 0
            else ", and it changed permille values."
        )
    add(
        f"Decision: {finding} `LayaDecider.evaluate` therefore runs one forward pass per item (batch of one, no "
        "padding), which makes every result independent of the other items submitted with it. The intra-op "
        "thread count is set explicitly because it also changes logits in the last bits; results are reproducible "
        "for a given thread count (re-running a single item was bit-identical)."
    )
    add("")
    add("## Enabling rule (pre-specified in `src/ethosutra/v3/laya_eval.py` before the first run)")
    add("")
    add(
        f"Enabled only if accuracy >= {ENABLE_RULE['min_accuracy']:.2f} on ground-truth items, order-consistency >= "
        f"{ENABLE_RULE['min_order_consistency']:.2f}, held-out ECE after a one-temperature refit <= "
        f"{ENABLE_RULE['max_ece_refit_heldout']:.2f}, and p50 latency <= {ENABLE_RULE['max_p50_latency_ms']:.0f} ms; "
        "`ambiguous` is never enabled."
    )
    add("")
    add("## Per-category results")
    add("")
    add(
        "| category | items (GT) | accuracy | order-consistency | ECE shipped | ECE refit held-out (T) | Brier shipped "
        "| abstain @600 | p50 / p95 ms | verdict |"
    )
    add("|---|---|---|---|---|---|---|---|---|---|")
    for cat in CATEGORIES:
        m = report["categories"][cat]
        refit = m.get("calibration_refit", {})
        test = refit.get("test_refit", {})
        shipped = m.get("calibration_shipped", {})
        v = m["verdict"]
        verdict_text = (
            "ENABLED"
            if v["enabled"]
            else ("never (no right answer)" if cat == "ambiguous" else "disabled: " + ", ".join(v["failed"]))
        )
        edge = ", grid edge" if refit and refit.get("temperature_at_grid_edge") else ""
        t_text = f"{_f(test.get('ece'))} (T={refit['temperature']:.2f}{edge})" if refit else "n/a"
        add(
            f"| {cat} | {m['items']} ({m['ground_truth_items']}) | {_f(m['accuracy'])} | {_f(m['order_consistency'])} "
            f"| {_f(shipped.get('ece'))} | {t_text} | {_f(shipped.get('brier'))} | {_f(m['abstention_rate'])} "
            f"| {_f(m['latency_ms']['p50'], 0)} / {_f(m['latency_ms']['p95'], 0)} | {verdict_text} |"
        )
    add("")
    enabled = report["enabled_categories"]
    add(f"Enabled categories: {', '.join(enabled) if enabled else 'none'}.")
    add("")
    add(
        "Additional per-category numbers (accuracy among non-abstained items and coverage at 600 permille, mean "
        "confidence, mean normalized entropy, chosen-position counts) are in the JSON. ECE uses 5 equal-width bins; "
        "the refit uses a seeded half of each category's ground-truth items (all of an item's permutations stay in "
        "its half), so held-out sets are small (see limitations)."
    )
    add("")
    add(
        "| category | accuracy when not abstained | coverage @600 | mean confidence (permille) "
        "| mean normalized entropy | chosen positions (index: count) |"
    )
    add("|---|---|---|---|---|---|")
    for cat in CATEGORIES:
        m = report["categories"][cat]
        positions = ", ".join(f"{k}: {v}" for k, v in m["chosen_position_counts"].items())
        add(
            f"| {cat} | {_f(m['accuracy_when_not_abstained'])} | {_f(m['coverage_at_min_confidence'])} "
            f"| {_f(m['mean_confidence_permille'], 1)} | {_f(m['mean_normalized_entropy'])} | {positions} |"
        )
    add("")
    add("### Belief / policy sensitivity")
    add("")
    add(
        "Each paired item is asked twice, differing only in the individual's stated policy (sharing), conflict "
        "preference (conflict_response) or belief (belief_stance). `flip as expected` = the original answer is the "
        "expected one and the swapped answer is the expected swapped one."
    )
    add("")
    add("| category | pairs | flip as expected | answer changed | swapped-item accuracy |")
    add("|---|---|---|---|---|")
    for cat in CATEGORIES:
        ps = report["categories"][cat].get("policy_sensitivity")
        if ps:
            add(
                f"| {cat} | {ps['pairs']} | {_f(ps['flip_expected_rate'])} | {_f(ps['changed_rate'])} "
                f"| {_f(ps['swap_accuracy'])} |"
            )
    add("")
    pooled = report["pooled_calibration"]
    pr = pooled["refit"]
    add("### Pooled calibration (all ground-truth categories)")
    add("")
    add(
        f"Shipped temperatures: ECE {_f(pooled['shipped']['ece'])}, Brier {_f(pooled['shipped']['brier'])} over "
        f"{pooled['shipped']['n']} evaluations. One refit temperature T={pr['temperature']:.2f} (fit on "
        f"{pr['fit_items']} items / {pr['fit_evaluations']} evaluations): held-out ECE "
        f"{_f(pr['test_refit']['ece'])} vs {_f(pr['test_shipped']['ece'])} with shipped temperatures; held-out Brier "
        f"{_f(pr['test_refit']['brier'])} vs {_f(pr['test_shipped']['brier'])} ({pr['test_items']} items / "
        f"{pr['test_evaluations']} evaluations)."
    )
    add("")
    probe = report.get("treatment_probe")
    if probe:
        add("## Treatment-sensitivity probe")
        add("")
        add(
            'A neutral individual hears one real curriculum passage as "a teaching" and chooses accept / qualify / '
            "reject. Treatment labels never reach the model (they only group the results). Each passage is asked in "
            "the original option order (accept, qualify, reject) and in the reversed order."
        )
        add("")
        add(
            "| treatment | passages | original order a/q/r | reversed order a/q/r | accept rate (mean of orders) "
            "| reject rate (mean of orders) | order agreement | mean confidence (orig) | state truncated |"
        )
        add("|---|---|---|---|---|---|---|---|---|")
        for t, s in probe["per_treatment"].items():
            o, r = s["original_order"]["counts"], s["reversed_order"]["counts"]
            add(
                f"| {t} | {s['passages']} | {o['accept']}/{o['qualify']}/{o['reject']} "
                f"| {r['accept']}/{r['qualify']}/{r['reject']} | {_f(s['accept_rate_mean_of_orders'])} "
                f"| {_f(s['reject_rate_mean_of_orders'])} | {_f(s['order_agreement'])} "
                f"| {_f(s['original_order']['mean_confidence_permille'], 1)} | {_f(s.get('state_truncated'))} |"
            )
        add("")
        add(
            f"Spread across treatments: accept rate {_f(probe['accept_rate_spread'])}, reject rate "
            f"{_f(probe['reject_rate_spread'])}. Probe latency p50 {_f(probe['latency_ms']['p50'], 0)} ms, p95 "
            f"{_f(probe['latency_ms']['p95'], 0)} ms over {probe['evaluations']} evaluations. Mean permille per option "
            "and abstention rates per treatment are in the JSON."
        )
        add("")
    lat = report["latency_ms"]
    add("## Latency")
    add("")
    add(
        f"Suite (all categories, {lat['n']} single-item evaluations, {model['threads']} threads, fp32): p50 "
        f"{_f(lat['p50'], 1)} ms, p95 {_f(lat['p95'], 1)} ms per item, including tokenization."
        + (
            " bf16 was not tested: fp32 already meets the latency bound."
            if lat["p50"] <= ENABLE_RULE["max_p50_latency_ms"]
            else " fp32 exceeds the latency bound; bf16 was not tested in this run."
        )
    )
    add("")
    probe_n = min((s["passages"] for s in probe["per_treatment"].values()), default=0) if probe else 0
    probe_hw = 1.96 * math.sqrt(2 * 0.25 / probe_n) if probe_n else math.nan
    add("## Limitations")
    add("")
    for text in (
        "The items are hand-written by the engineer who also wrote the enabling rule; they are short, clean and "
        "English-only, so they test whether Laya reads stated facts and policies, not robustness to the noisy, long "
        "states of a running world.",
        "Each category has only 12-14 items (10-14 with ground truth). Accuracy and order-consistency have wide "
        "uncertainty (one item is about 7 percentage points), and the held-out calibration halves hold only 5-7 "
        "items, so held-out ECE is very noisy; a pass or fail near a threshold is not decisive.",
        "Ground truth for sharing, conflict_response and belief_stance is consistency with the individual's own "
        "stated text, by construction; it does not say which choice is morally right.",
        "The checkpoint was trained for classification, routing and scoring tasks (per its model card), not for "
        "life decisions; results may not transfer to other phrasings. The model card itself reports zero-shot "
        "weaknesses and over-confidence before temperature refitting.",
        f"The treatment probe samples {probe_n} passages per treatment; at that size the 95% half-width of a "
        f"difference between two treatments' rates is about {probe_hw:.2f} (two proportions near 0.5), so smaller "
        "differences are within sampling noise. Passages longer than the remaining state budget (512-token "
        "sequence) are truncated on the right (counted in the table).",
        "Latency was measured on one laptop CPU with other processes running; numbers are indicative only. Latency "
        "grows with sequence length: the suite's short items (p50 "
        f"{_f(report['latency_ms']['p50'], 0)} ms) are much faster than the probe's long passages (p50 "
        f"{_f(probe['latency_ms']['p50'], 0) if probe else 'n/a'} ms; sequences up to "
        f"{det['sequence_tokens_max']} tokens in the determinism sample), so long world states will approach the "
        f"{ENABLE_RULE['max_p50_latency_ms']:.0f} ms bound.",
        "A refit temperature at the edge of the grid (0.50 or 5.00, marked `grid edge`) means the optimum lies at "
        "or beyond the clamp range that `LayaDecider` allows; T=5.00 signals strong over-confidence and T=0.50 "
        "under-confidence on the fit half.",
        "The probe measures what Laya does with a teaching in isolation; it is not a measurement of any society.",
    ):
        add(f"* {text}")
    add("")
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model-dir", type=Path, default=None)
    parser.add_argument("--threads", type=int, default=None)
    parser.add_argument("--probe-per-treatment", type=int, default=30)
    parser.add_argument("--batch-size", type=int, default=8)
    parser.add_argument("--compare-threads", type=int, default=4)
    parser.add_argument("--out-dir", type=Path, default=OUT_DIR)
    parser.add_argument("--render-only", action="store_true", help="re-render the Markdown from the existing JSON")
    args = parser.parse_args(argv)
    if args.render_only:
        report_json = json.loads((args.out_dir / "laya-evaluation.json").read_text(encoding="utf-8"))
        (args.out_dir / "laya-evaluation.md").write_text(render_markdown(report_json), encoding="utf-8")
        return 0

    started = time.perf_counter()
    model_dir = LayaDecider.ensure_weights(args.model_dir)
    try:
        decider = LayaDecider(model_dir, threads=args.threads, min_confidence=600)
        strict = (
            f"succeeded: all {decider.checkpoint_tensors} tensors matched the module names exactly "
            "(load_state_dict(strict=True); no keys missing or unexpected)"
        )
    except RuntimeError as exc:
        print(f"strict load failed: {exc}", file=sys.stderr)
        return 1
    rss_after_load, _ = memory_mb()
    load = {"load_seconds": decider.load_seconds, "rss_mb_after_load": rss_after_load, "strict_load": strict}
    print(f"loaded in {decider.load_seconds:.1f}s, RSS {rss_after_load:.0f} MiB, threads {decider.threads}", flush=True)

    cases = build_cases()
    passages = load_passages(PASSAGES)
    probe_sample = [item for _, item in probe_items(passages, 4, 7)]
    det_items = [c.item for c in cases] + probe_sample
    determinism = decider.batch_consistency(det_items, batch_size=args.batch_size)
    print("determinism:", json.dumps(determinism), flush=True)
    threads = _thread_consistency(decider, [c.item for c in cases][::3] + probe_sample[:8], args.compare_threads)
    print("threads:", json.dumps(threads), flush=True)

    suite = run_suite(
        decider, passages_path=PASSAGES, probe_per_treatment=args.probe_per_treatment, encode=decider.encode
    )
    info = decider.info()
    local = os.environ.get("LOCALAPPDATA")
    if local and info["model_dir"].startswith(local):  # keep the user's home path out of the committed report
        info["model_dir"] = "%LOCALAPPDATA%" + info["model_dir"][len(local) :]
    report: dict[str, Any] = {
        "generated_utc": dt.datetime.now(dt.UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "environment": {
            "cpu": _cpu_name(),
            "cpu_count": os.cpu_count(),
            "platform": platform.platform(),
            "python": platform.python_version(),
            "git": _git_commit(),
        },
        "model": info,
        "load": load,
        "determinism": determinism,
        "thread_consistency": threads,
        **suite,
        "wall_seconds": time.perf_counter() - started,
    }
    assert info["revision"] == LAYA_REVISION and info["sha256"] == LAYA_SHA256
    args.out_dir.mkdir(parents=True, exist_ok=True)
    (args.out_dir / "laya-evaluation.json").write_text(json.dumps(report, indent=1) + "\n", encoding="utf-8")
    (args.out_dir / "laya-evaluation.md").write_text(render_markdown(report), encoding="utf-8")
    decider.close()
    print(f"wrote {args.out_dir / 'laya-evaluation.json'} and laya-evaluation.md in {report['wall_seconds']:.0f}s")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
