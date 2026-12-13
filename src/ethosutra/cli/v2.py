"""V2 commands: providers, experiments (start/status/pause/resume/stop/export/evaluate), live, replay.

A RUN argument is a run directory or the id of a run under ``artifacts/runs``.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Any

import typer

providers_app = typer.Typer(no_args_is_help=True, help="Intelligence providers: eligibility and readiness.")
experiment_app = typer.Typer(no_args_is_help=True, help="Universes: start, observe, pause, resume, stop, export.")

PROVIDERS = ("codex", "opencode", "antigravity")


def _echo(obj: Any) -> None:
    typer.echo(json.dumps(obj, indent=2, default=str))


def runs_root() -> Path:
    from ethosutra.experiments.factory import project_root  # noqa: PLC0415

    env = os.environ.get("ETHOSUTRA_RUNS")
    return Path(env) if env else project_root() / "artifacts" / "runs"


def resolve_run(run: str) -> Path:
    p = Path(run)
    if p.is_dir():
        return p
    q = runs_root() / run
    if q.is_dir():
        return q
    raise typer.BadParameter(f"no run directory {run!r} (looked in {runs_root()})")


# ------------------------------------------------------------------------------------------- providers
@providers_app.command("list")
def providers_list() -> None:
    """Eligibility decision and installation state of every candidate provider (no network, no inference)."""
    from ethosutra.gateway.eligibility import eligibility  # noqa: PLC0415
    from ethosutra.gateway.registry import CLASSES, load_operational, settings_for  # noqa: PLC0415

    op = load_operational(None)
    out = []
    for name in PROVIDERS:
        p = CLASSES[name](settings_for(name, "-", None, operational=op))
        el = eligibility(name)
        out.append(
            {
                "provider": name,
                "installed": bool(getattr(p, "binary", None)),
                "binary": getattr(p, "binary", None),
                "eligibility": el.status,
                "inference_allowed": el.inference_allowed,
                "conditions": list(el.conditions),
            }
        )
    _echo(out)


@providers_app.command("check")
def providers_check(
    name: str = typer.Argument(None, help="codex | opencode | antigravity (default: all)"),
    model: str = typer.Option(None, help="Model id to check (default: the provider's recommended model)."),
    limits: bool = typer.Option(True, help="Read the plan's allowance snapshot (Codex; no model call)."),
) -> None:
    """Readiness: binary, version, sign-in, model catalogue, eligibility, allowance. Sends no prompt."""
    from ethosutra.experiments.factory import providers_config_path  # noqa: PLC0415
    from ethosutra.gateway import registry  # noqa: PLC0415

    op = registry.load_operational(providers_config_path())
    names = [name] if name else list(PROVIDERS)
    _echo([registry.check(n, model, operational=op, limits=limits) for n in names])


# ------------------------------------------------------------------------------------------- experiments
def _status_of(run_dir: Path) -> dict[str, Any]:
    from ethosutra.experiments.runner import RunLock  # noqa: PLC0415

    def load(p: Path) -> dict[str, Any]:
        try:
            return dict(json.loads(p.read_text(encoding="utf-8")))
        except (OSError, json.JSONDecodeError):
            return {}

    m = load(run_dir / "manifest.json")
    prog = load(run_dir / "live" / "progress.json")
    sup = load(run_dir / "live" / "supervisor.json")
    holder = RunLock(run_dir).holder()
    pu = m.get("provider_usage_total") or m.get("provider_usage") or {}
    return {
        "run_id": m.get("run_id", run_dir.name),
        "run_dir": str(run_dir),
        "universe": m.get("universe"),
        "status": m.get("status"),
        "status_reason": m.get("status_reason"),
        "active_pid": holder.get("pid") if holder else None,
        "supervisor": {k: sup.get(k) for k in ("state", "until_unix", "why", "resumes", "pid")} if sup else None,
        "simulated_days": round(float(m.get("simulated_days") or 0), 3),
        "horizon_days": m.get("horizon_days"),
        "alive": prog.get("alive"),
        "model": (m.get("model") or {}).get("model_id"),
        "provider": (m.get("model") or {}).get("provider"),
        "requests": pu.get("requests"),
        "tokens_in": pu.get("tokens_in"),
        "tokens_out": pu.get("tokens_out"),
        "engineering_test_data": m.get("engineering_test_data"),
    }


@experiment_app.command("list")
def experiment_list() -> None:
    """Runs under artifacts/runs with their status."""
    root = runs_root()
    rows = [_status_of(d) for d in sorted(root.iterdir()) if (d / "manifest.json").exists()] if root.exists() else []
    _echo([{k: r[k] for k in ("run_id", "status", "simulated_days", "provider", "model", "active_pid")} for r in rows])


def _spawn_supervisor(run_dir: Path, config: Path | None) -> int:
    """Start ``experiment supervise`` as a detached background process; returns its pid."""
    run_dir.mkdir(parents=True, exist_ok=True)
    argv = [sys.executable, "-m", "ethosutra.cli.main", "experiment", "supervise", str(run_dir)]
    if config is not None:
        argv += ["--config", str(config)]
    log = (run_dir / "supervisor.log").open("ab")
    kwargs: dict[str, Any] = {"stdin": subprocess.DEVNULL, "stdout": log, "stderr": subprocess.STDOUT}
    if sys.platform == "win32":
        # A hidden console rather than DETACHED_PROCESS: Windows ignores CREATE_NO_WINDOW alongside
        # DETACHED_PROCESS, and the venv launcher's real interpreter would then open a visible console.
        base = subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.CREATE_NO_WINDOW
        try:  # leave the caller's job object so closing the terminal does not end the universe
            proc = subprocess.Popen(argv, creationflags=base | subprocess.CREATE_BREAKAWAY_FROM_JOB, **kwargs)
        except OSError:
            proc = subprocess.Popen(argv, creationflags=base, **kwargs)
    else:
        proc = subprocess.Popen(argv, start_new_session=True, **kwargs)
    return int(proc.pid)


@experiment_app.command("start")
def experiment_start(
    config: Path,
    run_dir: Path = typer.Option(None, help="Defaults to artifacts/runs/<id>."),
    detach: bool = typer.Option(True, help="Run unattended in the background (supervised)."),
) -> None:
    """Create a universe and run it to completion, pausing and resuming with the provider's allowance."""
    from ethosutra.experiments.config import ExperimentConfig  # noqa: PLC0415

    cfg = ExperimentConfig.from_yaml(config)
    rd = run_dir or runs_root() / cfg.id
    if (rd / "events.sqlite").exists():
        raise typer.BadParameter(f"{rd} already holds a run; use `ethosutra experiment resume {cfg.id}`")
    if detach:
        pid = _spawn_supervisor(rd, config.resolve())
        _echo({"started": cfg.id, "run_dir": str(rd), "supervisor_pid": pid, "log": str(rd / "supervisor.log")})
        return
    from ethosutra.experiments.supervisor import supervise  # noqa: PLC0415

    _echo(supervise(rd, config_path=config, echo=True))


@experiment_app.command("ensure")
def experiment_ensure(config: Path) -> None:
    """Start the configured universe, or resume it after an unclean exit or an allowance pause.

    Never starts a second instance: an active universe (run lock or live supervisor) is left alone, and
    anything a person decided or must decide (operator pause or stop, degraded day, budget, sign-in) is
    reported instead of resumed. Used by scripts/start-ethosutra.ps1.
    """
    import time  # noqa: PLC0415

    from ethosutra.experiments.config import ExperimentConfig  # noqa: PLC0415
    from ethosutra.experiments.supervisor import active_supervisor, startup_action  # noqa: PLC0415

    cfg = ExperimentConfig.from_yaml(config)
    rd = runs_root() / cfg.id
    if not (rd / "events.sqlite").exists():
        pid = _spawn_supervisor(rd, config.resolve())
        _echo({"action": "started", "run_id": cfg.id, "run_dir": str(rd), "supervisor_pid": pid})
        return
    st = _status_of(rd)
    busy = st["active_pid"] or active_supervisor(rd)
    if busy:
        _echo({"action": "active", "run_id": st["run_id"], "pid": busy, "status": st["status"]})
        return
    manifest = json.loads((rd / "manifest.json").read_text(encoding="utf-8"))
    what, why = startup_action(manifest, time.time())
    if what == "resume":
        ctl = rd / "control.json"
        if ctl.exists():
            ctl.replace(rd / "control.honoured.json")
        pid = _spawn_supervisor(rd, None)
        _echo({"action": "resumed", "run_id": st["run_id"], "why": why, "supervisor_pid": pid})
        return
    _echo(
        {
            "action": "none",
            "run_id": st["run_id"],
            "status": st["status"],
            "why": why,
            "hint": ""
            if st["status"] in ("completed", "failed", "invalidated")
            else f"ethosutra experiment resume {cfg.id}",
        }
    )


@experiment_app.command("supervise", hidden=True)
def experiment_supervise(run_dir: Path, config: Path = typer.Option(None)) -> None:
    """(internal) Run a universe until it completes or needs a person."""
    from ethosutra.experiments.supervisor import supervise  # noqa: PLC0415

    _echo(supervise(run_dir, config_path=config, echo=True))


@experiment_app.command("resume")
def experiment_resume(run: str, detach: bool = typer.Option(True)) -> None:
    """Resume a paused / quota-exhausted / interrupted universe with its stored configuration."""
    from ethosutra.experiments.supervisor import active_supervisor  # noqa: PLC0415

    rd = resolve_run(run)
    st = _status_of(rd)
    if st["active_pid"]:
        raise typer.BadParameter(f"run is active in process {st['active_pid']}")
    if (sup := active_supervisor(rd)) is not None:
        raise typer.BadParameter(f"a supervisor (pid {sup}) is already running or waiting for this universe")
    ctl = rd / "control.json"
    if ctl.exists():
        ctl.replace(rd / "control.honoured.json")
    if detach:
        _echo({"resumed": st["run_id"], "supervisor_pid": _spawn_supervisor(rd, None)})
        return
    from ethosutra.experiments.supervisor import supervise  # noqa: PLC0415

    _echo(supervise(rd, echo=True))


@experiment_app.command("status")
def experiment_status(run: str) -> None:
    """Status, progress, supervisor state and usage of a universe."""
    _echo(_status_of(resolve_run(run)))


def _control(run: str, command: str, reason: str) -> None:
    from ethosutra.experiments.runner import write_control  # noqa: PLC0415

    rd = resolve_run(run)
    p = write_control(rd, command, reason)
    st = _status_of(rd)
    _echo({"written": str(p), "command": command, "active_pid": st["active_pid"], "supervisor": st["supervisor"]})


@experiment_app.command("pause")
def experiment_pause(run: str, reason: str = typer.Option("operator request")) -> None:
    """Pause at the next tick boundary (resumable with `experiment resume`)."""
    _control(run, "pause", reason)


@experiment_app.command("stop")
def experiment_stop(run: str, reason: str = typer.Option("operator request")) -> None:
    """Stop at the next tick boundary (status interrupted; still resumable)."""
    _control(run, "stop", reason)


@experiment_app.command("export")
def experiment_export(run: str, out: Path = typer.Option(None)) -> None:
    """Export events, decisions, inference records and daily statistics."""
    from ethosutra.cli.main import export  # noqa: PLC0415

    export(resolve_run(run), out)


@experiment_app.command("evaluate")
def experiment_evaluate(run: str, out: Path = typer.Option(None, help="Defaults to RUN/evaluation.")) -> None:
    """Deterministic comparative analytics and the anonymized evidence pack for qualitative review."""
    from ethosutra.analytics.observatory import evaluate_run  # noqa: PLC0415

    rd = resolve_run(run)
    _echo(evaluate_run(rd, out or rd / "evaluation"))


# ------------------------------------------------------------------------------------------- live / replay
def live(
    port: int = typer.Option(8765, help="Loopback port."),
    run: str = typer.Option(None, help="Open this run first (default: the most recently updated)."),
    open_browser: bool = typer.Option(False, "--open", help="Open the dashboard in a browser."),
) -> None:
    """Serve Ethosutra Live on http://127.0.0.1:PORT (read-only views of runs; controls write control files)."""
    from ethosutra.live.server import serve  # noqa: PLC0415

    serve(runs_root(), port=port, initial_run=run, open_browser=open_browser)


def replay(
    run: str,
    port: int = typer.Option(8766),
    open_browser: bool = typer.Option(False, "--open"),
) -> None:
    """Historical replay of a run from its event log (no inference): a V2 universe or a V3 run."""
    from ethosutra.live.server import serve  # noqa: PLC0415

    root, name = replay_target(run)
    serve(root, port=port, initial_run=name, open_browser=open_browser, replay_only=True)


def replay_target(run: str) -> tuple[Path, str]:
    """The runs root to serve and the run in it. V3 runs live under ``<runs root>/v3`` and are served from the
    runs root, since the dashboard looks for them there."""
    p = Path(run)
    if p.is_dir() and (p / "archive.sqlite").is_file():
        return p.parent.parent, p.name
    if not p.is_dir() and not (runs_root() / run).is_dir() and (runs_root() / "v3" / run / "archive.sqlite").is_file():
        return runs_root(), run
    rd = resolve_run(run)
    return rd.parent, rd.name
