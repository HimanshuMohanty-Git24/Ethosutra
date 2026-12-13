"""Experiment orchestration: matched societies advanced in lockstep.

All societies of an experiment advance tick by tick in one process. At each
tick, decision requests from every society are gathered and handed to the
cognitive policy together (so an LLM can batch them on the GPU). Worlds
remain fully isolated: separate states, separate event streams, separate
endogenous random streams (keyed by slot), identical rules.

Run statuses (MasterPrompt §32, V2 §19): running, completed, checkpointed,
paused, quota_exhausted, interrupted, failed, budget_exhausted, invalidated.
An incomplete run is never reported as completed.

Pauses (V2 §11/§19): when the provider reports an exhausted allowance, a lost
sign-in, an outage or a budget-guard ceiling, it raises ``ProviderPaused``. The
runner then discards the uncommitted events of the current tick, restores the
in-memory societies to the last committed tick, checkpoints and stops with a
resumable status. Replies that already arrived are kept in the run's response
cache, so the resumed tick re-issues nothing it has already paid for and
produces exactly the events an uninterrupted run would have produced. There is
no silent switch to another provider or model.

Operator control: ``control.json`` in the run directory (written by
``ethosutra experiment pause|stop``) is honoured between ticks. A lock file
prevents two processes from advancing the same run.
"""

from __future__ import annotations

import hashlib
import json
import os
import platform
import subprocess
import sys
import time
import traceback
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from ethosutra import __version__
from ethosutra.agents.population import generate_founders
from ethosutra.analytics.daily import daily_stats
from ethosutra.cognition.policy import CognitivePolicy
from ethosutra.core.canonical import loose_dumps
from ethosutra.core.logging import close_run_logger, get_run_logger, log
from ethosutra.experiments.config import ExperimentConfig
from ethosutra.inference.base import ProviderPaused
from ethosutra.persistence.snapshot import restore_latest, write_snapshot
from ethosutra.persistence.store import SQLiteEventStore
from ethosutra.simulation.engine import EngineSettings, Heritage, SocietySimulation
from ethosutra.simulation.rules import Rules
from ethosutra.world.generation import build_world_payload, generate_shock_schedule

TERMINAL = {"completed", "failed", "invalidated"}
RESUMABLE = {"checkpointed", "paused", "quota_exhausted", "interrupted", "budget_exhausted"}
PAUSE_STATUS = {
    "quota_exhausted": "quota_exhausted",
    "cancelled": "interrupted",
}  # every other pause kind -> "paused"
FALLBACK_MIN_DECISIONS = 20


class RunError(RuntimeError):
    pass


@dataclass
class RunResult:
    run_id: str
    status: str
    ticks: int
    days: float
    wall_seconds: float
    run_dir: Path


_REPO_ROOT = Path(__file__).resolve().parents[3]


def git_commit(repo: Path | None = None) -> str | None:
    try:
        out = subprocess.run(
            ["git", "rev-parse", "HEAD"],
            capture_output=True,
            text=True,
            timeout=10,
            cwd=str(repo) if repo else None,
            check=False,
        )
        sha = out.stdout.strip()
        if out.returncode != 0 or not sha:
            return None
        dirty = subprocess.run(
            ["git", "status", "--porcelain", "--untracked-files=no"],
            capture_output=True,
            text=True,
            timeout=10,
            cwd=str(repo) if repo else None,
            check=False,
        ).stdout.strip()
        return sha + ("-dirty" if dirty else "")
    except Exception:
        return None


def environment_info() -> dict[str, Any]:
    info: dict[str, Any] = {
        "python": sys.version,
        "platform": platform.platform(),
        "machine": platform.machine(),
        "engine_version": __version__,
    }
    from importlib import metadata  # noqa: PLC0415

    for dist in ("numpy", "pydantic", "PyYAML", "torch", "transformers", "accelerate", "polars", "pyarrow"):
        try:
            info[f"{dist.lower()}_version"] = metadata.version(dist)
        except metadata.PackageNotFoundError:
            info[f"{dist.lower()}_version"] = None
    try:
        if "torch" not in sys.modules:  # never import the GPU stack just to describe it
            raise ImportError
        import torch  # noqa: PLC0415 - optional GPU dependency

        if torch.cuda.is_available():
            info["gpus"] = [torch.cuda.get_device_name(i) for i in range(torch.cuda.device_count())]
    except Exception:
        pass
    return info


def code_fingerprint(root: Path | None = None) -> str:
    """sha256 over the engine's source files (detects code changes between sessions of one run)."""
    base = root or Path(__file__).resolve().parents[1]
    h = hashlib.sha256()
    for f in sorted(base.rglob("*.py")):
        h.update(f.relative_to(base).as_posix().encode())
        h.update(b"\0")
        h.update(f.read_bytes().replace(b"\r\n", b"\n"))
        h.update(b"\0")
    return h.hexdigest()


def pid_alive(pid: int) -> bool:
    if pid <= 0:
        return False
    if sys.platform == "win32":
        import ctypes  # noqa: PLC0415

        kernel32 = ctypes.windll.kernel32
        handle = kernel32.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
        if not handle:
            return False
        try:
            code = ctypes.c_ulong()
            if not kernel32.GetExitCodeProcess(handle, ctypes.byref(code)):
                return False
            return code.value == 259  # STILL_ACTIVE
        finally:
            kernel32.CloseHandle(handle)
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


class RunLock:
    """``run.lock`` holding the pid of the process advancing a run."""

    def __init__(self, run_dir: Path) -> None:
        self.path = Path(run_dir) / "run.lock"
        self.held = False

    def holder(self) -> dict[str, Any] | None:
        if not self.path.exists():
            return None
        try:
            info = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return None
        return info if pid_alive(int(info.get("pid", -1))) else None

    def acquire(self) -> None:
        other = self.holder()
        if other is not None and int(other.get("pid", -1)) != os.getpid():
            raise RunError(f"run is already being advanced by process {other.get('pid')}")
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps({"pid": os.getpid(), "since_unix": time.time()}), encoding="utf-8")
        self.held = True

    def release(self) -> None:
        if self.held:
            self.path.unlink(missing_ok=True)
            self.held = False


def read_control(run_dir: Path) -> dict[str, Any] | None:
    p = Path(run_dir) / "control.json"
    if not p.exists():
        return None
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    return data if isinstance(data, dict) and data.get("command") in ("pause", "stop") else None


def write_control(run_dir: Path, command: str, reason: str = "") -> Path:
    assert command in ("pause", "stop")
    p = Path(run_dir) / "control.json"
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps({"command": command, "reason": reason, "unix": time.time()}), encoding="utf-8")
    tmp.replace(p)
    return p


def write_checksums(run_dir: Path) -> None:
    """``checksums.sha256`` (sha256sum format) over every file of a finished run."""
    lines = []
    for f in sorted(p for p in run_dir.rglob("*") if p.is_file()):
        rel = f.relative_to(run_dir).as_posix()
        if rel in ("checksums.sha256", "run.lock", "control.json") or rel.endswith(("-wal", "-shm", ".tmp")):
            continue
        if rel.startswith("live/"):  # dashboard views, rewritten while a run is active
            continue
        h = hashlib.sha256()
        with f.open("rb") as fh:
            for chunk in iter(lambda: fh.read(1 << 20), b""):
                h.update(chunk)
        lines.append(f"{h.hexdigest()}  {rel}")
    (run_dir / "checksums.sha256").write_text("\n".join(lines) + "\n", encoding="utf-8")


def _sum_usage(a: dict[str, Any], b: dict[str, Any]) -> dict[str, Any]:
    """Add numeric usage counters (recursively); non-numeric values come from ``b``."""
    out: dict[str, Any] = {}
    for k in sorted(set(a) | set(b)):
        x, y = a.get(k), b.get(k)
        if isinstance(x, dict) or isinstance(y, dict):
            out[k] = _sum_usage(x if isinstance(x, dict) else {}, y if isinstance(y, dict) else {})
        elif isinstance(x, int | float) and isinstance(y, int | float) and not isinstance(x, bool):
            out[k] = round(x + y, 3) if isinstance(x, float) or isinstance(y, float) else x + y
        else:
            out[k] = y if y is not None else x
    return out


class ExperimentRunner:
    def __init__(
        self,
        config: ExperimentConfig,
        run_dir: Path,
        policy: CognitivePolicy,
        *,
        heritage: dict[str, Heritage | None] | None = None,
        echo: bool = True,
    ) -> None:
        self.config = config
        self.run_dir = Path(run_dir)
        self.policy = policy
        self.heritage_by_treatment = heritage or {}
        self.rules = Rules(config.world.physics)
        self.assignments = config.society_assignments()
        self.logger = get_run_logger(f"ethosutra.run.{config.id}", self.run_dir / "execution.log", echo=echo)
        self.store: SQLiteEventStore | None = None
        self.sims: dict[str, SocietySimulation] = {}
        self.started_wall = time.time()
        self.manifest: dict[str, Any] = {}
        self.lock = RunLock(self.run_dir)
        self._day_marks = (0, 0)  # (decisions, fallbacks) at the start of the current day
        self.pause: ProviderPaused | None = None

    # ------------------------------------------------------------------
    # setup
    # ------------------------------------------------------------------
    @property
    def manifest_path(self) -> Path:
        return self.run_dir / "manifest.json"

    def _engine_settings(self) -> EngineSettings:
        e = self.config.engine
        return EngineSettings(
            max_decisions_per_day=e.max_decisions_per_day,
            max_decision_rounds_per_tick=e.max_decision_rounds_per_tick,
            max_plan_steps=e.max_plan_steps,
            offer_ttl_ticks=e.offer_ttl_ticks,
        )

    def _make_sims(self) -> dict[str, SocietySimulation]:
        assert self.store is not None
        schedule = generate_shock_schedule(
            self.config.world.environment, self.rules, self.config.seed, self.config.horizon_days
        )
        sims = {}
        for a in self.assignments:
            sims[a["society_id"]] = SocietySimulation(
                society_id=a["society_id"],
                slot=a["slot"],
                seed=self.config.seed,
                rules=self.rules,
                sink=self.store,
                settings=self._engine_settings(),
                heritage=self.heritage_by_treatment.get(a["treatment"]),
                shock_schedule=schedule,
            )
        self.shock_schedule = schedule
        return sims

    def create(self) -> None:
        if (self.run_dir / "events.sqlite").exists():
            raise RunError(f"run directory {self.run_dir} already contains a run; use resume")
        self.run_dir.mkdir(parents=True, exist_ok=True)
        self.lock.acquire()
        (self.run_dir / "config.yaml").write_text(self.config.to_yaml(), encoding="utf-8")
        (self.run_dir / "environment.json").write_text(json.dumps(environment_info(), indent=2), encoding="utf-8")
        self.store = SQLiteEventStore(self.run_dir / "events.sqlite")
        self.store.set_meta("config_hash", self.config.config_hash())
        self.store.set_meta("run_id", self.config.id)
        self.sims = self._make_sims()
        world = build_world_payload(self.config.world, self.config.resolved_world_seed)
        founders = generate_founders(
            count=self.config.founders_per_society,
            population_seed=self.config.resolved_population_seed,
            rules=self.rules,
            spawn=(world["spawn"][0], world["spawn"][1]),
        )
        for _sid, sim in sorted(self.sims.items()):
            sim.initialize(world, founders)
        (self.run_dir / "initial_state.json").write_text(
            json.dumps(
                {
                    "world_seed": world["world_seed"],
                    "spawn": world["spawn"],
                    "width": world["width"],
                    "height": world["height"],
                    "physics_hash": world["physics_hash"],
                    "founders": founders,
                    "shock_schedule": self.shock_schedule,
                    "initial_state_hashes": {sid: s.state.state_hash() for sid, s in sorted(self.sims.items())},
                },
                indent=2,
            ),
            encoding="utf-8",
        )
        self.store.commit()
        self.manifest["code_fingerprint_initial"] = code_fingerprint()
        self.manifest["git_commit"] = git_commit(_REPO_ROOT)  # the commit the run was created on
        self._write_manifest("running")
        log(self.logger, "run created", run_id=self.config.id, societies=len(self.sims))
        self._educate()

    def _educate(self) -> None:
        """Founder education; a pause leaves the run resumable (replies so far are cached)."""
        assert self.store is not None
        if self.config.cognition.education.enabled:
            t0 = time.time()
            curricula = {a["society_id"]: self.heritage_by_treatment.get(a["treatment"]) for a in self.assignments}
            try:
                self.policy.educate(self.sims, curricula)
            except ProviderPaused as exc:
                self._rollback()
                self.pause = exc
                log(self.logger, "education paused", **exc.to_dict())
                return
            self._drain_inference_logs()
            self.store.commit()
            log(self.logger, "education complete", seconds=round(time.time() - t0, 1))
        self.store.set_meta("education_complete", True)
        for sid, sim in sorted(self.sims.items()):
            self.store.record_hash(sid, sim.state.tick, sim.state.state_hash())
        self._checkpoint()

    def resume(self) -> None:
        cfg_path = self.run_dir / "config.yaml"
        if not cfg_path.exists():
            raise RunError("no config.yaml in run directory")
        self.lock.acquire()
        self.store = SQLiteEventStore(self.run_dir / "events.sqlite")
        stored_hash = self.store.get_meta("config_hash")
        if stored_hash != self.config.config_hash():
            raise RunError("configuration differs from the one this run was created with")
        self.manifest = json.loads(self.manifest_path.read_text(encoding="utf-8"))
        if self.manifest.get("status") in TERMINAL:
            raise RunError(f"run status is {self.manifest.get('status')}; refusing to resume")
        ctl = self.run_dir / "control.json"
        if ctl.exists():
            ctl.replace(self.run_dir / "control.honoured.json")
        self.sims = self._make_sims()
        self._restore_committed()
        ticks = {s.state.tick for s in self.sims.values()}
        if len(ticks) != 1:
            raise RunError(f"societies are at different ticks {ticks}; the store is inconsistent")
        self.manifest["usage_prior_sessions"] = self.manifest.get("usage_total", self.manifest.get("usage", {}))
        self.manifest["provider_usage_prior_sessions"] = self.manifest.get("provider_usage_total", {})
        self.manifest["sessions"] = int(self.manifest.get("sessions", 1)) + 1
        fp = code_fingerprint()
        prints = self.manifest.setdefault("code_fingerprints", [])
        if not prints or prints[-1] != fp:
            prints.append(fp)
        commit = git_commit(_REPO_ROOT)
        commits = self.manifest.setdefault("git_commits", [])
        if not commits or commits[-1] != commit:
            commits.append(commit)
        log(self.logger, "run resumed", tick=ticks.pop())
        self._write_manifest("running")
        if not self.store.get_meta("education_complete", False):
            self._educate()

    def _restore_committed(self) -> None:
        assert self.store is not None
        for sid, sim in self.sims.items():
            sim.state = restore_latest(self.store, sid, self.rules, self.run_dir)

    def _rollback(self) -> None:
        """Return to the last committed tick: drop buffered events and rebuild the societies from the store."""
        assert self.store is not None
        self.store.discard_uncommitted()
        self.policy.drain_logs()  # provenance of a discarded tick; its replies stay in the response cache
        self.sims = self._make_sims()
        self._restore_committed()

    # ------------------------------------------------------------------
    # main loop
    # ------------------------------------------------------------------
    def tick(self) -> int:
        return next(iter(self.sims.values())).state.tick

    def _budget_exhausted(self) -> tuple[str, str] | None:
        """Return (status, reason) when a stop condition is reached.

        A wall-clock limit is a *planned* chunk boundary (status ``checkpointed``);
        token/call limits mean the permitted compute is spent (``budget_exhausted``).
        Both are resumable. The same policy applies to every society.
        """
        b = self.config.budget
        if b.max_wall_seconds is not None and time.time() - self.started_wall >= b.max_wall_seconds:
            return ("checkpointed", "wall-clock chunk limit reached")
        u = self.policy.usage()
        if b.max_completion_tokens is not None and u.get("tokens_out", 0) >= b.max_completion_tokens:
            return ("budget_exhausted", "completion-token budget reached")
        if b.max_inference_calls is not None and u.get("calls", u.get("decisions", 0)) >= b.max_inference_calls:
            return ("budget_exhausted", "inference-call budget reached")
        return None

    def _pause_status(self, exc: ProviderPaused) -> tuple[str, str]:
        self.manifest.setdefault("pauses", []).append({**exc.to_dict(), "tick": self.tick(), "unix": time.time()})
        return PAUSE_STATUS.get(exc.kind, "paused"), f"{exc.kind}: {exc.message}"

    def _control_stop(self) -> tuple[str, str] | None:
        ctl = read_control(self.run_dir)
        if ctl is None:
            return None
        (self.run_dir / "control.json").replace(self.run_dir / "control.honoured.json")
        why = ctl.get("reason") or "operator request"
        return (
            ("paused", f"paused by operator: {why}")
            if ctl["command"] == "pause"
            else (
                "interrupted",
                f"stopped by operator: {why}",
            )
        )

    def _fallback_guard(self) -> tuple[str, str] | None:
        """At a day boundary: pause when too many of the day's decisions were neutral fallbacks."""
        limit = self.config.budget.max_fallback_fraction
        u = self.policy.usage()
        now = (int(u.get("decisions", 0)), int(u.get("fallbacks", 0)))
        d, f = now[0] - self._day_marks[0], now[1] - self._day_marks[1]
        self._day_marks = now
        if limit is None or d < FALLBACK_MIN_DECISIONS or f / d <= limit:
            return None
        return ("paused", f"degraded: {f} of {d} decisions on the last day were fallbacks (limit {limit:.0%})")

    def run(self) -> RunResult:
        assert self.store is not None
        cfg = self.config
        tpd = self.rules.ticks_per_day
        horizon = cfg.horizon_days * tpd
        status, reason = "running", ""
        u0 = self.policy.usage()
        self._day_marks = (int(u0.get("decisions", 0)), int(u0.get("fallbacks", 0)))
        try:
            if self.pause is not None:  # education paused before the first tick
                status, reason = self._pause_status(self.pause)
            else:
                while self.tick() < horizon:
                    stop = self._budget_exhausted() or self._control_stop()
                    if stop:
                        status, reason = stop
                        break
                    try:
                        self._one_tick()
                    except ProviderPaused as exc:
                        self._rollback()
                        self.pause = exc
                        status, reason = self._pause_status(exc)
                        log(self.logger, "run paused", **exc.to_dict())
                        break
                    if self.tick() % tpd == 0:
                        stop = self._fallback_guard()
                        if stop:
                            status, reason = stop
                            break
                else:
                    status = "completed"
        except KeyboardInterrupt:
            self._rollback()
            status, reason = "interrupted", "keyboard interrupt"
        except Exception as exc:
            self.store.discard_uncommitted()
            status, reason = "failed", f"{type(exc).__name__}: {exc}"
            log(self.logger, "run failed", error=reason, traceback=traceback.format_exc())
        if status != "failed" and self.store.get_meta("education_complete", False):
            try:
                self._checkpoint()
            except Exception as exc:
                status, reason = "failed", f"final checkpoint failed: {exc}"
        if status in RESUMABLE:
            self.manifest.setdefault("stops", []).append(
                {"status": status, "reason": reason, "tick": self.tick(), "unix": time.time()}
            )
        self._finalize(status, reason)
        days = self.tick() / tpd
        return RunResult(cfg.id, status, self.tick(), days, time.time() - self.started_wall, self.run_dir)

    def _drain_inference_logs(self) -> None:
        assert self.store is not None
        for rec in self.policy.drain_logs():
            self.store.log_inference(rec)

    def _one_tick(self) -> None:
        assert self.store is not None
        cfg = self.config
        tpd = self.rules.ticks_per_day
        sims = self.sims
        for sid in sorted(sims):
            sims[sid].pre_decision()
        tick = self.tick()
        cog = cfg.cognition
        if (
            cog.reflection_interval_days > 0
            and self.rules.hour_of(tick) == cog.reflection_hour
            and self.rules.day_of(tick) % cog.reflection_interval_days == cog.reflection_interval_days - 1
        ):
            targets = [(sid, a.id) for sid in sorted(sims) for a in sims[sid].state.living_agents() if not a.collapsed]
            if targets:
                self.policy.reflect(sims, targets)
        for _ in range(cfg.engine.max_decision_rounds_per_tick):
            reqs = [r for sid in sorted(sims) for r in sims[sid].pending_decisions()]
            if not reqs:
                break
            decisions = self.policy.decide(sims, reqs)
            for d in decisions:
                sims[d.society].apply_decision(d)
        for sid in sorted(sims):
            sims[sid].post_decision()
        new_tick = self.tick()
        if new_tick % tpd == 0:
            day = new_tick // tpd
            for sid in sorted(sims):
                st = sims[sid].state
                self.store.record_hash(sid, new_tick, st.state_hash())
                self.store.record_daily_stats(sid, day, daily_stats(st, self.rules))
            if day % 1 == 0:
                u = self.policy.usage()
                alive = {sid: len(s.state.living_agents()) for sid, s in sorted(sims.items())}
                log(
                    self.logger,
                    "day complete",
                    day=day,
                    alive=alive,
                    wall=round(time.time() - self.started_wall, 1),
                    usage=u,
                )
        self._drain_inference_logs()
        self.store.commit()
        if new_tick % (tpd * cfg.checkpoint_every_days) == 0:
            self._checkpoint()
        self._write_progress("running")

    def _write_progress(self, status: str, reason: str = "") -> None:
        """``live/progress.json``: a small, frequently rewritten view for the live dashboard."""
        tpd = self.rules.ticks_per_day
        tick = self.tick() if self.sims else 0
        provider = getattr(self.policy, "provider", None)
        body = {
            "run_id": self.config.id,
            "universe": self.config.universe,
            "status": status,
            "status_reason": reason,
            "tick": tick,
            "day": tick // tpd,
            "hour": tick % tpd,
            "horizon_days": self.config.horizon_days,
            "alive": {sid: len(s.state.living_agents()) for sid, s in sorted(self.sims.items())},
            "usage": self.policy.usage(),
            "provider_usage": provider.usage() if provider is not None and hasattr(provider, "usage") else None,
            "pid": os.getpid(),
            "updated_unix": time.time(),
        }
        p = self.run_dir / "live" / "progress.json"
        try:
            p.parent.mkdir(parents=True, exist_ok=True)
            tmp = p.with_suffix(".tmp")
            tmp.write_text(loose_dumps(body), encoding="utf-8")
            tmp.replace(p)
        except OSError:
            pass  # a view only; the event store is authoritative

    # ------------------------------------------------------------------
    # checkpoints & manifest
    # ------------------------------------------------------------------
    def _checkpoint(self) -> None:
        assert self.store is not None
        self.store.commit()
        for sid, sim in sorted(self.sims.items()):
            st = sim.state
            rel = Path("checkpoints") / sid / f"tick-{st.tick:07d}.json.gz"
            info = write_snapshot(st, self.run_dir / rel, sseq=self.store.last_sseq(sid))
            self.store.record_checkpoint(
                tick=st.tick,
                society=sid,
                sseq=info["sseq"],
                path=rel.as_posix(),
                file_sha256=info["file_sha256"],
                state_hash=info["state_hash"],
            )
            self._prune_checkpoints(sid)

    def _prune_checkpoints(self, sid: str, keep: int = 3) -> None:
        """Keep the newest ``keep`` snapshot files per society (all are recorded in the store)."""
        d = self.run_dir / "checkpoints" / sid
        files = sorted(d.glob("tick-*.json.gz"))
        for f in files[:-keep]:
            # Day-boundary snapshots older than the newest few are redundant with the event log.
            f.unlink(missing_ok=True)

    def _write_manifest(self, status: str, reason: str = "") -> None:
        cfg = self.config
        cog = cfg.cognition
        m = self.manifest
        m.update(
            {
                "format": "ethosutra.manifest/1",
                "run_id": cfg.id,
                "status": status,
                "status_reason": reason,
                "engine_version": __version__,
                "config_hash": cfg.config_hash(),
                "seeds": {
                    "experiment": cfg.seed,
                    "world": cfg.resolved_world_seed,
                    "population": cfg.resolved_population_seed,
                },
                "societies": self.assignments,  # researcher-only treatment mapping
                "founders_per_society": cfg.founders_per_society,
                "horizon_days": cfg.horizon_days,
                "policy": self.policy.name,
                "engineering_test_data": cfg.engineering_test_data,
                "model": cog.model.model_dump(mode="json") if cog.policy == "llm" else None,
                "universe": cfg.universe,
                "routines": cog.routines.enabled,
                "prompt_version": cog.prompt_version,
                "corpus_manifest": cfg.corpus_manifest,
                "physics_hash": self.rules.config_hash(),
                "ticks_per_day": self.rules.ticks_per_day,
                "updated_unix": time.time(),
            }
        )
        m.setdefault("created_unix", time.time())
        if self.sims:
            tick = self.tick()
            m["simulated_ticks"] = tick
            m["simulated_days"] = tick / self.rules.ticks_per_day
            usage = self.policy.usage()
            m["usage"] = usage
            provider = getattr(self.policy, "provider", None)
            if provider is not None and hasattr(provider, "info"):
                m["inference_runtime"] = provider.info()  # model provenance, isolation, devices, batching
            if provider is not None and hasattr(provider, "usage"):
                m["provider_usage"] = provider.usage()  # requests actually sent, tokens, errors, pauses
                m["provider_usage_total"] = _sum_usage(m.get("provider_usage_prior_sessions", {}), m["provider_usage"])
            m["usage_total"] = _sum_usage(m.get("usage_prior_sessions", {}), usage)
            m["wall_seconds_this_session"] = round(time.time() - self.started_wall, 1)
        tmp = self.manifest_path.with_suffix(".tmp")
        tmp.write_text(loose_dumps(m), encoding="utf-8")
        tmp.replace(self.manifest_path)

    def _finalize(self, status: str, reason: str) -> None:
        assert self.store is not None
        final = {sid: sim.state.to_dict(include_memories=False) for sid, sim in sorted(self.sims.items())}
        (self.run_dir / "final_state.json").write_text(loose_dumps(final), encoding="utf-8")
        hashes = {sid: self.store.hashes(sid) for sid in sorted(self.sims)}
        (self.run_dir / "state_hashes.json").write_text(json.dumps(hashes, indent=1), encoding="utf-8")
        self.manifest["resumable"] = status in RESUMABLE
        if self.pause is not None and status in RESUMABLE:
            self.manifest["resume_after_unix"] = self.pause.resume_after_unix
        self._write_manifest(status, reason)
        self._write_progress(status, reason)
        self.store.close()
        log(self.logger, "run finished", status=status, reason=reason, tick=self.tick())
        close_run_logger(self.logger)
        write_checksums(self.run_dir)
        self.lock.release()
