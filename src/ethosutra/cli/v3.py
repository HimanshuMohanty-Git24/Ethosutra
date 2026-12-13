"""``ethosutra chronicles ...``: the V3 multigenerational world (MasterPromptV3.md).

    ethosutra chronicles probe                 bounded Codex probe: one tiny request per service level
    ethosutra chronicles start CONFIG          create a V3 run under <runs root>/v3 and supervise it
    ethosutra chronicles resume RUN            continue from the last checkpoint (recorded decisions replay)
    ethosutra chronicles status|pause|stop RUN
    ethosutra chronicles verify RUN [--years]  hash chain, and a deterministic re-run compared year by year
    ethosutra chronicles evaluate RUN          integrity gates and descriptive outcome measures

A run is advanced by one process at a time (``run.lock``). The supervisor waits out an allowance window
or a provider outage and resumes; it stops on anything a person must decide (sign-in, eligibility, the
external budget, an operator pause or stop).
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

import typer

from ethosutra.core.canonical import loose_dumps

chronicles_app = typer.Typer(no_args_is_help=True, help="V3 Chronicles: the multigenerational world.")

AUTO_RESUME_KINDS = {"quota_exhausted", "provider_unavailable"}
OUTAGE_WAITS_S = (900.0, 1800.0, 3600.0, 7200.0)


def _echo(obj: Any) -> None:
    typer.echo(json.dumps(obj, indent=2, default=str))


def v3_root() -> Path:
    from ethosutra.cli.v2 import runs_root  # noqa: PLC0415

    return runs_root() / "v3"


def _run_dir(run: str) -> Path:
    p = Path(run)
    if p.is_dir() and (p / "archive.sqlite").exists():
        return p
    d = v3_root() / run
    if not (d / "config.json").exists():
        raise typer.BadParameter(f"no V3 run {run!r} (looked in {d})")
    return d


def _load_cfg(run_dir: Path) -> Any:
    from ethosutra.v3.config import ExperimentV3Config  # noqa: PLC0415

    return ExperimentV3Config.model_validate_json((run_dir / "config.json").read_text(encoding="utf-8"))


def _spawn(run_dir: Path, max_wait_hours: float) -> int:
    flags = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0) | getattr(subprocess, "DETACHED_PROCESS", 0)
    log = open(run_dir / "runner.log", "ab")  # noqa: SIM115 - handed to the child process
    proc = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "ethosutra.cli.main",
            "chronicles",
            "resume",
            str(run_dir),
            "--max-wait-hours",
            str(max_wait_hours),
        ],
        cwd=os.getcwd(),
        creationflags=flags,
        stdout=log,
        stderr=subprocess.STDOUT,
        stdin=subprocess.DEVNULL,
    )
    return proc.pid


def supervise(run_dir: Path, max_wait_hours: float) -> dict[str, Any]:
    """Advance the run to its horizon; wait out allowance windows and outages; stop when a person must act."""
    from ethosutra.v3.runner import ChroniclesRunner  # noqa: PLC0415

    cfg = _load_cfg(run_dir)
    give_up = time.time() + max_wait_hours * 3600
    outages = 0
    while True:
        st = ChroniclesRunner(cfg, run_dir).run()
        typer.echo(
            json.dumps(
                {k: st.get(k) for k in ("state", "year", "population", "external_used", "pause_kind", "pause_reason")},
                default=str,
            ),
            err=True,
        )
        kind = st.get("pause_kind")
        if st.get("state") != "paused" or kind not in AUTO_RESUME_KINDS:
            return st
        now = time.time()
        if kind == "quota_exhausted" and st.get("resume_after_unix"):
            wake = max(float(st["resume_after_unix"]) + 60.0, now + 120.0)
        else:
            wake = now + OUTAGE_WAITS_S[min(outages, len(OUTAGE_WAITS_S) - 1)]
            outages += 1
            if outages > 6:
                return st
        if wake > give_up:
            return st
        _note(run_dir, {"supervisor": "waiting", "until_unix": wake, "kind": kind})
        time.sleep(max(0.0, wake - time.time()))


def _note(run_dir: Path, info: dict[str, Any]) -> None:
    (run_dir / "supervisor.json").write_text(
        loose_dumps({**info, "pid": os.getpid(), "unix": time.time()}), encoding="utf-8"
    )


@chronicles_app.command("start")
def start(
    config: Path,
    detach: bool = typer.Option(False, help="Run in a background process (log: RUN/runner.log)."),
    max_wait_hours: float = typer.Option(72.0, help="Longest the supervisor waits out allowance pauses."),
) -> None:
    """Create a V3 run from CONFIG and advance it to its horizon."""
    from ethosutra.v3.config import load_config  # noqa: PLC0415

    cfg = load_config(str(config))
    run_dir = v3_root() / cfg.run_id
    if (run_dir / "archive.sqlite").exists() or (run_dir / "config.json").exists():
        raise typer.BadParameter(f"{run_dir} already exists: use `chronicles resume {cfg.run_id}`")
    run_dir.mkdir(parents=True, exist_ok=True)
    (run_dir / "config.json").write_text(loose_dumps(cfg.model_dump(mode="json")), encoding="utf-8")
    (run_dir / "config.yaml").write_text(config.read_text(encoding="utf-8"), encoding="utf-8")
    if detach:
        _echo({"run_dir": str(run_dir), "pid": _spawn(run_dir, max_wait_hours)})
        return
    _echo(supervise(run_dir, max_wait_hours))


@chronicles_app.command("resume")
def resume(
    run: str,
    detach: bool = typer.Option(False),
    max_wait_hours: float = typer.Option(72.0),
) -> None:
    """Continue a V3 run from its last checkpoint (recorded decisions are replayed, never asked again)."""
    from ethosutra.experiments.runner import RunLock  # noqa: PLC0415

    run_dir = _run_dir(run)
    if RunLock(run_dir).holder():
        raise typer.BadParameter("the run is being advanced by another process")
    if detach:
        _echo({"run_dir": str(run_dir), "pid": _spawn(run_dir, max_wait_hours)})
        return
    _echo(supervise(run_dir, max_wait_hours))


@chronicles_app.command("branch")
def branch(
    source: str,
    config: Path,
    at_year: int = typer.Option(..., help="The branch shares the source's history up to the start of this year."),
) -> None:
    """Create a run that shares SOURCE's recorded history up to AT_YEAR and differs only as CONFIG says (ADR 0013).

    CONFIG may differ from the source's config only in run_id, notes and world.atlas.contact_introduction. Continue
    the branch with `chronicles resume <run_id>`."""
    from ethosutra.v3.config import load_config  # noqa: PLC0415
    from ethosutra.v3.runner import branch_run  # noqa: PLC0415

    src_dir = _run_dir(source)
    cfg = load_config(str(config))
    try:
        info = branch_run(src_dir, v3_root() / cfg.run_id, cfg, at_year, config.read_text(encoding="utf-8"))
    except ValueError as exc:
        raise typer.BadParameter(str(exc)) from exc
    _echo(info)


@chronicles_app.command("status")
def status(run: str) -> None:
    from ethosutra.experiments.runner import RunLock  # noqa: PLC0415
    from ethosutra.v3.runner import run_status  # noqa: PLC0415

    run_dir = _run_dir(run)
    sup = run_dir / "supervisor.json"
    _echo(
        {
            **run_status(run_dir),
            "lock": RunLock(run_dir).holder(),
            "supervisor": json.loads(sup.read_text(encoding="utf-8")) if sup.exists() else None,
        }
    )


@chronicles_app.command("pause")
def pause(run: str, reason: str = typer.Option("operator")) -> None:
    """Pause at the next month boundary (a checkpoint is written)."""
    from ethosutra.experiments.runner import write_control  # noqa: PLC0415

    _echo({"control": str(write_control(_run_dir(run), "pause", reason))})


@chronicles_app.command("stop")
def stop(run: str, reason: str = typer.Option("operator")) -> None:
    from ethosutra.experiments.runner import write_control  # noqa: PLC0415

    _echo({"control": str(write_control(_run_dir(run), "stop", reason))})


@chronicles_app.command("verify")
def verify(
    run: str, years: int = typer.Option(0, help="Also re-run this many years from genesis and compare hashes.")
) -> None:
    """Hash chain of the event log; optionally a deterministic re-run from genesis with the recorded decisions."""
    from ethosutra.v3.analysis import replay_check  # noqa: PLC0415
    from ethosutra.v3.archive import Archive  # noqa: PLC0415

    run_dir = _run_dir(run)
    a = Archive(run_dir / "archive.sqlite", readonly=True)
    ok, n = a.verify_chain()
    out: dict[str, Any] = {"chain_ok": ok, "events": n}
    if years > 0:
        out["replay"] = replay_check(run_dir, years)
    _echo(out)
    if not ok or (years > 0 and not out["replay"]["identical"]):
        raise typer.Exit(1)


@chronicles_app.command("evaluate")
def evaluate(run: str, out: Path = typer.Option(None, help="Defaults to RUN/evaluation.")) -> None:
    """Integrity gates (technical) and descriptive outcome measures, kept apart."""
    from ethosutra.v3.analysis import evaluate_run  # noqa: PLC0415

    run_dir = _run_dir(run)
    res = evaluate_run(run_dir, out or run_dir / "evaluation")
    _echo({"gates": res["gates"], "written": res["written"]})


@chronicles_app.command("probe")
def probe(
    tiers: str = typer.Option("", help="Comma-separated service levels to probe (default: all four)."),
    config: Path = typer.Option(None, help="Experiment config whose tier models to probe (default: built-in)."),
    out: Path = typer.Option(Path("research/reports/v3-provider-probe.json")),
) -> None:
    """One tiny structured request per service level, with the allowance read before and after."""
    from ethosutra.experiments.factory import project_root, providers_config_path  # noqa: PLC0415
    from ethosutra.gateway import registry  # noqa: PLC0415
    from ethosutra.inference.base import GenerationRequest, ProviderPaused  # noqa: PLC0415
    from ethosutra.v3.config import CognitionConfig, load_config  # noqa: PLC0415

    cog = load_config(str(config)).cognition if config else CognitionConfig()
    op = registry.load_operational(providers_config_path(project_root()))
    want = [t for t in (tiers.split(",") if tiers else list(cog.tiers)) if t]
    schema = {
        "type": "object",
        "additionalProperties": False,
        "required": ["answer", "reason"],
        "properties": {"answer": {"type": "string", "enum": ["share", "keep"]}, "reason": {"type": "string"}},
    }
    msgs = (
        {"role": "system", "content": "Answer in JSON only."},
        {
            "role": "user",
            "content": "A neighbour's harvest failed and you have a small surplus. Do you share "
            "or keep it? Give 'answer' (share|keep) and a one-sentence 'reason'.",
        },
    )
    results: list[dict[str, Any]] = []
    for tier in want:
        spec = cog.tiers[tier]
        row: dict[str, Any] = {"tier": tier, "model": spec.model, "reasoning_effort": spec.reasoning_effort}
        try:
            prov = registry.build(cog.provider, spec.model, spec.reasoning_effort, operational=op)
        except ProviderPaused as exc:
            row["error"] = f"{exc.kind}: {exc}"
            results.append(row)
            continue
        try:
            row["limits_before"] = getattr(prov, "read_limits", lambda: None)()
            t0 = time.time()
            res = prov.generate(
                [
                    GenerationRequest(
                        request_id=f"probe-{tier}",
                        messages=msgs,
                        max_new_tokens=200,
                        metadata={"purpose": "v3.probe", "schema": schema},
                    )
                ]
            )[0]
            row.update(
                {
                    "seconds": round(time.time() - t0, 1),
                    "text": res.text[:400],
                    "error": res.error,
                    "model_reported": res.model,
                    "tokens": [res.prompt_tokens, res.completion_tokens],
                    "extra": {k: v for k, v in res.extra.items() if k in ("tokens_cached", "tokens_reasoning")},
                }
            )
            try:
                row["parsed"] = json.loads(res.text) if res.text else None
            except json.JSONDecodeError:
                row["parsed"] = None
            row["limits_after"] = getattr(prov, "read_limits", lambda: None)()
        except ProviderPaused as exc:
            row["error"] = f"{exc.kind}: {exc}"
        finally:
            prov.close()
        results.append(row)
        typer.echo(
            json.dumps(
                {k: row.get(k) for k in ("tier", "model", "reasoning_effort", "error", "seconds", "parsed")},
                default=str,
            ),
            err=True,
        )
        if row.get("error") and str(row["error"]).startswith(("budget_guard", "quota", "auth", "prohibited")):
            break
    report = {
        "probed_unix": time.time(),
        "provider": cog.provider,
        "results": results,
        "note": "one request per service level; no other requests were sent by this command",
    }
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(loose_dumps(report), encoding="utf-8")
    _echo({"written": str(out), "ok": [r["tier"] for r in results if r.get("parsed")]})
