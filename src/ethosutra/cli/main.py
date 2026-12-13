"""Ethosutra command-line interface.

ethosutra doctor                       environment, corpus and provider check (no inference)
ethosutra providers list|check         intelligence providers: eligibility, readiness, allowance
ethosutra experiment start CONFIG      create a universe and run it unattended (supervised)
ethosutra experiment list|status|pause|resume|stop|export|evaluate RUN
ethosutra chronicles probe|start|resume|branch|status|pause|stop|verify|evaluate   V3 multigenerational world
ethosutra live [--port]                Ethosutra Live dashboard on 127.0.0.1
ethosutra replay RUN                   historical replay of a run (no inference)
ethosutra validate CONFIG              validate an experiment config
ethosutra world CONFIG                 render the generated world (ASCII)
ethosutra simulate CONFIG [--run-dir]  create and run an experiment locally
ethosutra resume RUN_DIR               continue a checkpointed run
ethosutra verify RUN_DIR               replay every society from the event log and check hashes
ethosutra export RUN_DIR               write JSONL/CSV (and Parquet if available) exports
ethosutra report RUN_DIR               descriptive validation report from a run's history
ethosutra corpus-stats                 summarize the philosophical corpus
ethosutra remote ...                   legacy Kaggle bundle / jobs / ledger (optional; see docs/legacy/kaggle.md)
"""

from __future__ import annotations

import csv
import json
import platform
import sys
from pathlib import Path
from typing import Any

import typer

from ethosutra import __version__
from ethosutra.cli.v2 import experiment_app, live, providers_app, replay
from ethosutra.cli.v3 import chronicles_app

app = typer.Typer(add_completion=False, no_args_is_help=True, help="Ethosutra artificial-life research platform.")
remote_app = typer.Typer(
    no_args_is_help=True, help="Legacy, optional: Kaggle remote execution (private bundle, kernels, ledger)."
)
app.add_typer(remote_app, name="remote")
app.add_typer(providers_app, name="providers")
app.add_typer(experiment_app, name="experiment")
app.add_typer(chronicles_app, name="chronicles")
app.command("live")(live)
app.command("replay")(replay)


def _echo(obj: Any) -> None:
    typer.echo(json.dumps(obj, indent=2, default=str))


@app.command()
def doctor() -> None:
    """Report interpreter, packages, corpus integrity and provider installation (no inference)."""
    from importlib import metadata  # noqa: PLC0415

    from ethosutra.experiments.factory import project_root  # noqa: PLC0415
    from ethosutra.philosophy.corpus import Corpus  # noqa: PLC0415

    info: dict[str, Any] = {"ethosutra": __version__, "python": sys.version.split()[0], "platform": platform.platform()}
    for dist in ("numpy", "pydantic", "PyYAML", "typer", "polars", "mcp"):
        try:
            info[dist] = metadata.version(dist)
        except metadata.PackageNotFoundError:
            info[dist] = None
    try:
        c = Corpus.load(root=project_root())
        info["corpus"] = {t: len(c.passages(t)) for t in c.treatments}
    except Exception as exc:
        info["corpus"] = f"ERROR: {exc}"
    from ethosutra.gateway.eligibility import eligibility  # noqa: PLC0415
    from ethosutra.gateway.registry import CLASSES, load_operational, settings_for  # noqa: PLC0415

    op = load_operational(None)
    info["providers"] = {
        name: {
            "installed": bool(getattr(cls(settings_for(name, "-", None, operational=op)), "binary", None)),
            "eligibility": eligibility(name).status,
        }
        for name, cls in CLASSES.items()
    }
    _echo(info)


@app.command()
def validate(config: Path) -> None:
    """Validate an experiment configuration file."""
    from ethosutra.experiments.config import ExperimentConfig  # noqa: PLC0415

    cfg = ExperimentConfig.from_yaml(config)
    _echo({"id": cfg.id, "config_hash": cfg.config_hash(), "societies": cfg.society_assignments()})


@app.command()
def world(config: Path) -> None:
    """Render the world generated for a configuration."""
    from ethosutra.experiments.config import ExperimentConfig  # noqa: PLC0415
    from ethosutra.world.terrain import generate_terrain, render_ascii  # noqa: PLC0415

    cfg = ExperimentConfig.from_yaml(config)
    res = generate_terrain(cfg.world.terrain, cfg.resolved_world_seed)
    typer.echo(render_ascii(res.terrain, {(res.spawn[0], res.spawn[1]): "@"}))


@app.command()
def simulate(
    config: Path,
    run_dir: Path = typer.Option(None, help="Defaults to artifacts/runs/<id>."),
    quiet: bool = typer.Option(False, help="Do not echo progress logs."),
) -> None:
    """Create and run an experiment locally."""
    from ethosutra.experiments.config import ExperimentConfig  # noqa: PLC0415
    from ethosutra.experiments.factory import project_root, run_experiment  # noqa: PLC0415

    cfg = ExperimentConfig.from_yaml(config)
    rd = run_dir or project_root() / "artifacts" / "runs" / cfg.id
    result, _ = run_experiment(cfg, rd, echo=not quiet)
    _echo({"status": result.status, "days": result.days, "run_dir": str(result.run_dir)})


@app.command()
def resume(run_dir: Path, quiet: bool = typer.Option(False)) -> None:
    """Resume a checkpointed or interrupted run with its stored configuration."""
    from ethosutra.experiments.config import ExperimentConfig  # noqa: PLC0415
    from ethosutra.experiments.factory import run_experiment  # noqa: PLC0415

    cfg = ExperimentConfig.from_yaml(run_dir / "config.yaml")
    result, _ = run_experiment(cfg, run_dir, resume=True, echo=not quiet)
    _echo({"status": result.status, "days": result.days})


@app.command()
def verify(run_dir: Path) -> None:
    """Replay every society from the event log, verifying recorded state hashes and the final state."""
    from ethosutra.experiments.config import ExperimentConfig  # noqa: PLC0415
    from ethosutra.persistence.snapshot import replay_society  # noqa: PLC0415
    from ethosutra.persistence.store import SQLiteEventStore  # noqa: PLC0415
    from ethosutra.simulation.rules import Rules  # noqa: PLC0415

    cfg = ExperimentConfig.from_yaml(run_dir / "config.yaml")
    rules = Rules(cfg.world.physics)
    store = SQLiteEventStore(run_dir / "events.sqlite")
    final_path = run_dir / "final_state.json"
    final = json.loads(final_path.read_text("utf-8")) if final_path.exists() else {}
    out: dict[str, Any] = {}
    ok = True
    for sid in store.societies():
        st = replay_society(store, sid, rules, verify_hashes=True)
        match = None
        if sid in final:
            match = st.to_dict(include_memories=False)["agents"] == final[sid]["agents"]
            ok = ok and match
        out[sid] = {"tick": st.tick, "events": store.count_events(sid), "final_state_match": match}
    store.close()
    _echo({"verified": ok, "societies": out})
    if not ok:
        raise typer.Exit(1)


@app.command()
def export(run_dir: Path, out: Path = typer.Option(None, help="Defaults to RUN_DIR/export.")) -> None:
    """Export events, decisions, inference records and daily statistics."""
    from ethosutra.persistence.store import SQLiteEventStore  # noqa: PLC0415

    dest = out or run_dir / "export"
    dest.mkdir(parents=True, exist_ok=True)
    store = SQLiteEventStore(run_dir / "events.sqlite")
    n_ev = n_dec = 0
    with (
        (dest / "events.jsonl").open("w", encoding="utf-8") as fe,
        (dest / "decisions.jsonl").open("w", encoding="utf-8") as fd,
    ):
        for ev in store.iter_events():
            rec = ev.to_record()
            fe.write(json.dumps(rec, sort_keys=True) + "\n")
            n_ev += 1
            if ev.type == "decision_made":
                fd.write(json.dumps(rec, sort_keys=True) + "\n")
                n_dec += 1
    n_inf = 0
    with (dest / "inference.jsonl").open("w", encoding="utf-8") as fi:
        for r in store.iter_inference():
            fi.write(json.dumps(r, default=str) + "\n")
            n_inf += 1
    rows = store.daily_stats()
    store.close()
    flat = [_flatten(r) for r in rows]
    if flat:
        keys = sorted({k for r in flat for k in r})
        with (dest / "daily_stats.csv").open("w", newline="", encoding="utf-8") as fh:
            w = csv.DictWriter(fh, fieldnames=keys)
            w.writeheader()
            w.writerows(flat)
    parquet: dict[str, str] = {}
    try:
        import polars as pl  # noqa: PLC0415
    except ImportError:
        pl = None  # type: ignore[assignment]
    if pl is not None and flat:
        try:
            pl.DataFrame(flat, infer_schema_length=None).write_parquet(dest / "daily_stats.parquet")
            parquet["daily_stats"] = "ok"
        except Exception as exc:
            parquet["daily_stats"] = f"skipped: {exc}"[:120]
    if pl is not None and n_dec:
        try:  # nested payloads are kept as JSON text columns for a stable schema
            rows = [
                {
                    k: (json.dumps(v, sort_keys=True) if isinstance(v, dict | list) else v)
                    for k, v in json.loads(x).items()
                }
                for x in (dest / "decisions.jsonl").read_text("utf-8").splitlines()
            ]
            pl.DataFrame(rows, infer_schema_length=None).write_parquet(dest / "decisions.parquet")
            parquet["decisions"] = "ok"
        except Exception as exc:
            parquet["decisions"] = f"skipped: {exc}"[:120]
    _echo(
        {
            "events": n_ev,
            "decisions": n_dec,
            "inference": n_inf,
            "daily_rows": len(flat),
            "parquet": parquet,
            "dir": str(dest),
        }
    )


def _flatten(d: dict[str, Any], prefix: str = "") -> dict[str, Any]:
    out: dict[str, Any] = {}
    for k, v in d.items():
        key = f"{prefix}{k}"
        if isinstance(v, dict):
            out.update(_flatten(v, key + "."))
        elif isinstance(v, list):
            out[key] = json.dumps(v)
        else:
            out[key] = v
    return out


@app.command()
def report(run_dir: Path, out: Path = typer.Option(None, help="Defaults to RUN_DIR/validation_report.json.")) -> None:
    """Descriptive validation report (cognition, survival, social, memory, inference) from a run's history."""
    from ethosutra.analytics.validation import render_markdown, validation_report  # noqa: PLC0415

    rep = validation_report(run_dir)
    dest = out or run_dir / "validation_report.json"
    dest.write_text(json.dumps(rep, indent=2, ensure_ascii=False), "utf-8")
    dest.with_name("experiment_report.md").write_text(render_markdown(rep), "utf-8")
    if sum(1 for r in rep["societies"].values() if r.get("treatment") == "control") >= 2:
        from ethosutra.analytics.compare import compare, render_comparison  # noqa: PLC0415

        cmp = compare(rep)
        dest.with_name("comparison.json").write_text(json.dumps(cmp, indent=2), "utf-8")
        dest.with_name("comparison.md").write_text(render_comparison(cmp), "utf-8")
    _echo({"report": str(dest), "societies": {s: r["cognition"]["decisions"] for s, r in rep["societies"].items()}})


@app.command("corpus-stats")
def corpus_stats() -> None:
    """Summarize the corpus manifest (per-treatment exposure balance)."""
    from ethosutra.experiments.factory import project_root  # noqa: PLC0415
    from ethosutra.philosophy.corpus import Corpus  # noqa: PLC0415

    c = Corpus.load(root=project_root())
    _echo(c.manifest["treatments"])


# ----------------------------------------------------------------------------- remote
@remote_app.command("quota")
def remote_quota() -> None:
    """Show Kaggle GPU quota and the campaign ledger total."""
    from ethosutra.remote import kaggle as K  # noqa: PLC0415

    _echo(
        {"kaggle_quota": K.quota(), "campaign_hours_booked": campaign_hours(), "ledger_entries": len(K.read_ledger())}
    )


@remote_app.command("bundle")
def remote_bundle(push: bool = typer.Option(False, help="Also upload as the private bundle dataset.")) -> None:
    """Build the deterministic code+corpus bundle (and optionally push it)."""
    from ethosutra.remote import kaggle as K  # noqa: PLC0415

    b = K.build_bundle()
    info: dict[str, Any] = {"path": str(b.path), "sha256": b.sha256, "files": b.files, "git_commit": b.git_commit}
    if push:
        info["dataset"] = K.push_bundle(b)
    _echo(info)


@remote_app.command("submit")
def remote_submit(
    name: str = typer.Argument(..., help="Job name, e.g. bench-001."),
    spec: Path = typer.Option(..., help="YAML/JSON job spec: kind, payload, model_sources, wall_seconds, ..."),
    planned_hours: float = typer.Option(..., help="Upper bound on GPU hours this job may use."),
    cap_hours: float = typer.Option(10.0, help="Campaign GPU-hour cap (MasterPrompt §31)."),
    yes: bool = typer.Option(False, help="Skip the confirmation prompt."),
) -> None:
    """Bundle, upload, prepare and push a Kaggle job after checking the compute cap."""
    import yaml  # noqa: PLC0415

    from ethosutra.remote import kaggle as K  # noqa: PLC0415

    job_spec = yaml.safe_load(spec.read_text("utf-8"))
    payload = K.resolve_payload(job_spec)
    if "config" in payload:
        _echo({"experiment": payload["config"]["id"], "config_hash": payload["config_hash"]})
    if payload.get("fetch"):
        _echo({"fetch_in_job": [f"{f['repo']}@{f['revision'][:12]}" for f in payload["fetch"]]})
    gpu = bool(job_spec.get("gpu", True))
    if gpu:
        used = campaign_hours()
        _echo(K.check_quota(planned_hours, campaign_cap_hours=cap_hours, campaign_used_hours=used))
    else:
        _echo({"gpu": False, "note": "CPU-only job: no GPU quota is consumed"})
    if not yes:
        typer.confirm("Submit this job?", abort=True)
    b = K.build_bundle()
    K.push_bundle(b)
    job = K.prepare_job(
        name,
        kind=job_spec["kind"],
        payload=payload,
        bundle=b,
        model_sources=job_spec.get("model_sources", []),
        kernel_sources=job_spec.get("kernel_sources", []),
        wall_seconds=int(job_spec["wall_seconds"]),
        gpu=gpu,
        internet=bool(job_spec.get("internet", False)),
    )
    out = K.submit(job, purpose=job_spec.get("purpose", job_spec["kind"]), planned_hours=planned_hours)
    _echo({"job": name, "kernel": job.kernel_ref, "push": out.strip()[:300]})


@remote_app.command("model-spec")
def remote_model_spec(
    repo: str = typer.Argument(..., help="Hugging Face repo id, e.g. Qwen/Qwen3-4B-Instruct-2507."),
    name: str = typer.Option(..., help="Directory name the weights get in the kernel output."),
    out: Path = typer.Option(..., help="Job spec to write (YAML)."),
    revision: str = typer.Option("main", help="Branch, tag or commit; pinned to a commit in the spec."),
) -> None:
    """Write a CPU fetch_model job spec with the pinned revision and per-file hashes."""
    import yaml  # noqa: PLC0415

    from ethosutra.remote import kaggle as K  # noqa: PLC0415

    payload = K.hf_fetch_payload(repo, name=name, revision=revision)
    spec = {
        "kind": "fetch_model",
        "purpose": f"download + verify {repo}@{payload['revision'][:12]} (CPU, no GPU quota)",
        "gpu": False,
        "internet": True,
        "wall_seconds": 3600,
        "payload": payload,
    }
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(yaml.safe_dump(spec, sort_keys=False), "utf-8")
    _echo(
        {
            "spec": str(out),
            "revision": payload["revision"],
            "license": payload["license"],
            "files": len(payload["files"]),
            "gb": round(payload["total_bytes"] / 1e9, 2),
        }
    )


@remote_app.command("status")
def remote_status(name: str) -> None:
    from ethosutra.remote import kaggle as K  # noqa: PLC0415

    _echo({"job": name, "status": K.status(K.load_job(name))})


@remote_app.command("fetch")
def remote_fetch(
    name: str,
    pattern: str = typer.Option(None, help="Regex on file names; e.g. 'json$|log$' to skip model weights."),
) -> None:
    """Download a finished job's outputs into artifacts/remote/<job>/output."""
    from ethosutra.remote import kaggle as K  # noqa: PLC0415

    job = K.load_job(name)
    dest = K.fetch(job, pattern)
    path = dest / "job_report.json"
    report = json.loads(path.read_text("utf-8")) if path.exists() else None
    booked = K.record_result(job, report)
    _echo({"dir": str(dest), "ledger": booked, "campaign_hours": campaign_hours()})


@remote_app.command("ledger")
def remote_ledger() -> None:
    from ethosutra.remote import kaggle as K  # noqa: PLC0415

    _echo({"campaign_hours": campaign_hours(), "jobs": K.read_ledger()})


def campaign_hours() -> float:
    """GPU hours consumed by finished jobs (measured), plus the planned bound for unfinished ones."""
    from ethosutra.remote import kaggle as K  # noqa: PLC0415

    latest: dict[str, dict[str, Any]] = {}
    for e in K.read_ledger():
        latest[e["job"]] = {**latest.get(e["job"], {}), **e}
    total = 0.0
    for e in latest.values():
        if e.get("gpu_hours_measured") is not None:
            total += float(e["gpu_hours_measured"])
        elif e.get("status") == "complete" and e.get("runtime_seconds_reported") is not None:
            total += float(e["runtime_seconds_reported"]) / 3600
        else:
            total += float(e.get("planned_hours", 0.0))
    return round(total, 3)


if __name__ == "__main__":
    app()
