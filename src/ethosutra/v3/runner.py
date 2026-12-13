"""V3 run orchestration: provenance, the run lock, control (pause/stop), checkpoints, resume and replay.

A run lives in ``artifacts/runs/<run_id>/``: ``archive.sqlite`` (ITIHASA), ``manifest.json``, ``status.json``,
``run.lock`` while a process advances it, ``control.json`` for pause/stop requests and, when finished,
``checksums.sha256``. Resuming loads the latest checkpoint, drops the events recorded after it, and re-executes
from there; every cognitive decision made after the checkpoint is replayed from the archive, so the world
re-traces exactly the same history before it continues.
"""

from __future__ import annotations

import json
import sqlite3
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

from ethosutra.core.canonical import loose_dumps
from ethosutra.experiments.runner import (
    RunLock,
    code_fingerprint,
    environment_info,
    git_commit,
    read_control,
    write_checksums,
)
from ethosutra.inference.base import GenerationRequest, ProviderPaused
from ethosutra.v3 import calendar as cal
from ethosutra.v3.archive import Archive
from ethosutra.v3.config import ExperimentV3Config
from ethosutra.v3.engine import SCHEMA_VERSION, World
from ethosutra.v3.manas import (
    DEFAULT_TIER_CAPS,
    ROUTER_VERSION,
    LayaGate,
    Router,
    deliberation_schema,
    education_situations,
)
from ethosutra.v3.state import load_world_state
from ethosutra.v3.views import frame

LAYA_PER_REGION_MONTH = 2


def project_root() -> Path:
    from ethosutra.experiments.factory import project_root as pr  # noqa: PLC0415

    return pr()


def runs_root() -> Path:
    from ethosutra.cli.v2 import runs_root as rr  # noqa: PLC0415

    return rr()


# ======================================================================================= heritage
def heritage_for(
    cfg: ExperimentV3Config, root: Path
) -> tuple[dict[int, list[list[str]]], dict[int, list[list[str]]], dict[str, Any]]:
    """Curriculum passages per region and founder (texts and ids). The treatment selects the passage pool
    and nothing else; founders are identified only by their region-local ids."""
    from ethosutra.philosophy.corpus import Corpus  # noqa: PLC0415
    from ethosutra.v3.state import region_tag  # noqa: PLC0415

    corpus = Corpus.load(root=root)
    texts: dict[int, list[list[str]]] = {}
    ids: dict[int, list[list[str]]] = {}
    for r, treatment in enumerate(cfg.treatments):
        her = corpus.heritage(
            treatment,
            seed=cfg.seed,
            passages_per_founder=cfg.cognition.education_passages,
            anonymize=cfg.corpus_anonymize,
        )
        founders = [f"{region_tag(r)}-p{i + 1:04d}" for i in range(cfg.founders_per_society)]
        cur = her.curriculum(founders)
        texts[r] = [[her.text(p) for p in cur[f]] for f in founders]
        ids[r] = [[p.id for p in cur[f]] for f in founders]
    info = {
        "manifest_sha256": corpus.manifest.get("passages_sha256"),
        "passages_per_founder": cfg.cognition.education_passages,
        "anonymize": cfg.corpus_anonymize,
    }
    return texts, ids, info


# =================================================================================== external caller
MAX_FAILED_BATCHES = 3


class CodexCaller:
    """Calls the Codex gateway, one provider per service level, under one global pace for all levels."""

    def __init__(self, cfg: ExperimentV3Config, root: Path, activity: Any = None) -> None:
        from ethosutra.experiments.factory import providers_config_path  # noqa: PLC0415
        from ethosutra.gateway import registry  # noqa: PLC0415

        self.cfg = cfg
        self.registry = registry
        self.operational = registry.load_operational(providers_config_path(root))
        self.interval = float(self.operational.get(cfg.cognition.provider, {}).get("min_interval_s", 24.0))
        self.activity = activity
        self.providers: dict[str, Any] = {}
        self.schema = deliberation_schema()
        self.sent = 0
        self._next_start = 0.0
        self.usage: dict[str, int] = {}
        self.failed_batches = 0  # consecutive batches in which every request failed
        self.sent_base = 0  # requests sent by earlier sessions of this run (the budget caps the total)
        self.on_reply: Callable[[dict[str, Any], dict[str, Any]], None] | None = None  # persist as it arrives
        self.on_sent: Callable[[int], None] | None = None

    def sent_total(self) -> int:
        return self.sent_base + self.sent

    def _provider(self, tier: str) -> Any:
        if tier not in self.providers:
            spec = self.cfg.cognition.tiers[tier]
            self.providers[tier] = self.registry.build(
                self.cfg.cognition.provider,
                spec.model,
                spec.reasoning_effort,
                operational=self.operational,
                activity=self.activity,
            )
        return self.providers[tier]

    def __call__(self, tier: str, items: list[dict[str, Any]]) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        conc = max(1, int(self.operational.get(self.cfg.cognition.provider, {}).get("concurrency", 2)))
        for i in range(0, len(items), conc):
            batch = items[i : i + conc]
            if self.sent_total() + len(batch) > self.cfg.cognition.external_budget:
                raise ProviderPaused(
                    "budget_guard",
                    f"external budget of {self.cfg.cognition.external_budget} reached",
                    provider=self.cfg.cognition.provider,
                )
            wait = self._next_start - time.time()
            if wait > 0:
                time.sleep(wait)
            self._next_start = time.time() + self.interval * len(batch)
            reqs = [
                GenerationRequest(
                    request_id=it["sid"],
                    messages=tuple(it["messages"]),
                    max_new_tokens=1800,
                    metadata={"purpose": "v3.deliberation", "schema": self.schema, "tier": tier},
                )
                for it in batch
            ]
            results = self._provider(tier).generate(reqs)
            self.sent += len(batch)
            self.usage[tier] = self.usage.get(tier, 0) + len(batch)
            self.failed_batches = self.failed_batches + 1 if all(r.error for r in results) else 0
            if self.failed_batches >= MAX_FAILED_BATCHES:
                # provider loss: pause rather than let the run continue on local fallbacks (AGENTS.md)
                raise ProviderPaused(
                    "provider_unavailable",
                    f"{self.failed_batches} consecutive failed batches; last error: {str(results[-1].error)[:200]}",
                    provider=self.cfg.cognition.provider,
                )
            for it, r in zip(batch, results, strict=True):
                entry = {
                    "text": r.text,
                    "error": r.error,
                    "model": r.model,
                    "latency_ms": r.latency_ms,
                    "tokens": [r.prompt_tokens, r.completion_tokens],
                    "extra": r.extra,
                }
                out.append(entry)
                if self.on_reply is not None and not r.error:
                    self.on_reply(it, entry)
            if self.on_sent is not None:
                self.on_sent(self.sent_total())
        return out

    def limits(self) -> dict[str, Any] | None:
        for p in self.providers.values():
            if getattr(p, "limits_last", None):
                snap: dict[str, Any] = p.limits_last
                return snap
        return None

    def close(self) -> None:
        for p in self.providers.values():
            p.close()


# =========================================================================================== runner
class ChroniclesRunner:
    def __init__(
        self,
        cfg: ExperimentV3Config,
        run_dir: Path | None = None,
        *,
        root: Path | None = None,
        caller: Any = None,
        laya_factory: Any = None,
        use_laya: bool | None = None,
        replay_failures: bool = False,
    ) -> None:
        self.cfg = cfg
        self.root = root or project_root()
        self.run_dir = run_dir or runs_root() / cfg.run_id
        self.run_dir.mkdir(parents=True, exist_ok=True)
        self.archive = Archive(self.run_dir / "archive.sqlite")
        self.lock = RunLock(self.run_dir)
        self.caller = caller
        self.laya_factory = laya_factory
        self.use_laya = use_laya
        # replay verification reproduces recorded failures (local fallbacks); a resume asks those calls again
        self.replay_failures = replay_failures
        self.world: World | None = None
        self.router: Router | None = None
        self.laya: LayaGate | None = None
        self.status: dict[str, Any] = {}
        self._session_started = time.time()
        self._laya_verified = False

    # -- manifest -------------------------------------------------------------------------------
    def _manifest(self, heritage_info: dict[str, Any], w: World) -> dict[str, Any]:
        old = self.archive.get_meta("manifest") or {}
        sessions = list(old.get("sessions", []))
        sessions.append(
            {
                "started_unix": self._session_started,
                "git_commit": git_commit(self.root),
                "code_fingerprint": code_fingerprint(),
                "resumed_from_t": w.state.t,
            }
        )
        laya_info = None
        if self.laya is not None:
            from ethosutra.v3.laya import LAYA_MODEL_ID, LAYA_SHA256  # noqa: PLC0415

            laya_info = {
                "model": LAYA_MODEL_ID,
                "sha256": LAYA_SHA256,
                "act_categories": sorted(self.laya.act),
                "shadow": self.laya.shadow,
                "per_region_month": self.laya.cap,
                "shadow_per_region_month": self.laya.shadow_cap,
                "min_confidence": self.laya.min_conf,
            }
        return {
            "run_id": self.cfg.run_id,
            "profile": self.cfg.profile,
            "engine": "v3",
            "schema_version": SCHEMA_VERSION,
            "router_version": ROUTER_VERSION,
            "config": self.cfg.model_dump(mode="json"),
            "config_hash": self.cfg.hash(),
            "world_params_hash": self.cfg.world.hash(),
            "atlas_hash": w.atlas.hash(),
            "treatments_by_region": {f"r{i + 1}": t for i, t in enumerate(self.cfg.treatments)},
            "engineering_test_data": self.cfg.engineering_test_data or self.cfg.cognition.mode == "mock",
            "cognition_mode": self.cfg.cognition.mode,
            "tiers": {k: v.model_dump() for k, v in self.cfg.cognition.tiers.items()},
            "tier_caps": DEFAULT_TIER_CAPS,
            "external_budget": self.cfg.cognition.external_budget,
            "heritage": heritage_info,
            "laya": laya_info,
            "branch": self.archive.get_meta("branch"),  # set when the run shares another run's early history
            "environment": environment_info(),
            "sessions": sessions,
            "created_unix": old.get("created_unix", self._session_started),
        }

    # -- setup ----------------------------------------------------------------------------------
    def _setup(self) -> tuple[World, dict[str, Any]]:
        cfg = self.cfg
        texts, ids, info = heritage_for(cfg, self.root)
        recorded = self.archive.decisions()
        # a recorded external decision is replayed; one whose call failed is asked again (situations before the
        # checkpoint are never raised again, so only those after it can be retried, and the new record replaces it)
        situ = {
            k: v
            for k, v in recorded.items()
            if v.get("kind") == "situation"
            and v.get("layer") in ("external", "mock")
            and (self.replay_failures or not v.get("error"))
        }
        replies = {str(v["sid"]): v for v in recorded.values() if v.get("kind") == "reply"}
        laya_rec = {k: v for k, v in recorded.items() if v.get("kind") == "laya"}
        use_laya = self.use_laya
        if use_laya is None:
            use_laya = cfg.cognition.laya_enabled and cfg.cognition.mode != "mock"
        if use_laya:
            factory = self.laya_factory
            if factory is None:
                from ethosutra.v3.laya import LayaDecider, laya_available  # noqa: PLC0415

                if not laya_available():
                    # never let a run silently change how a category is decided
                    raise RuntimeError("Laya is enabled for this run but its pinned model is not available")
                if not self._laya_verified:
                    from ethosutra.v3.laya import default_model_dir, verify_weights  # noqa: PLC0415

                    verify_weights(default_model_dir())  # pinned SHA-256, checked before the run starts
                    self._laya_verified = True

                def factory() -> Any:
                    return LayaDecider(min_confidence=cfg.cognition.laya_min_confidence_permille)

            acts = tuple(cfg.cognition.laya_categories)  # empty: Laya acts on nothing (shadow only)
            self.laya = LayaGate(
                factory,
                act_categories=acts,
                shadow=cfg.cognition.laya_shadow,
                per_region_month=LAYA_PER_REGION_MONTH,
                min_confidence=cfg.cognition.laya_min_confidence_permille,
                temperature_permille=dict(cfg.cognition.laya_temperature_permille),
                recorded=laya_rec,
                on_decision=self.archive.put_decision,
            )
        if cfg.cognition.mode == "external" and self.caller is None:
            self.caller = CodexCaller(cfg, self.root)
        if isinstance(self.caller, CodexCaller):
            caller = self.caller
            caller.sent_base = int(self.archive.get_meta("requests_sent", 0)) - caller.sent
            caller.on_reply = lambda it, res: self.archive.put_decision(
                {
                    "id": f"reply:{it['sid']}",
                    "kind": "reply",
                    "sid": it["sid"],
                    "t": it.get("t", 0),
                    "region": it.get("region", -1),
                    "tier": it["tier"],
                    "prompt_hash": it["prompt_hash"],
                    **res,
                }
            )
            caller.on_sent = lambda total: self.archive.set_meta("requests_sent", total)
        self.router = Router(
            cfg,
            heritage=texts,
            caller=self.caller,
            recorded=situ,
            on_decision=self.archive.put_decision,
            laya=self.laya,
            replies=replies,
        )
        ck = self.archive.checkpoint()
        w = World(cfg)
        if ck is None:
            self.archive.truncate_events_after(0)
            self.archive.delete_after(-1)
            w.create()
            w.cognition = self.router
            w.laya = self.laya
            education_situations(w, ids)
        else:
            t, state, h, seq = ck
            w.state = load_world_state(state)
            if w.state.state_hash() != h:
                raise RuntimeError(f"checkpoint at day {t} does not reproduce its stored hash")
            if w.state.links_open:
                pass
            self.archive.truncate_events_after(seq)
            self.archive.delete_after(t)
            w.rebuild_schedule()
            w.cognition = self.router
            w.laya = self.laya
        w.on_frame = self._on_frame
        self.world = w
        manifest = self._manifest(info, w)
        self.archive.set_meta("manifest", manifest)
        (self.run_dir / "manifest.json").write_text(loose_dumps(manifest), encoding="utf-8")
        return w, manifest

    def _flush(self) -> None:
        w = self.world
        assert w is not None
        if w.events:
            self.archive.append_events(w.events)
            w.events = []

    def _on_frame(self, w: World) -> None:
        self._flush()
        if w.state.t % self.cfg.frame_every_days == 0:
            self.archive.put_frame(w.state.t, frame(w, tiles=w.state.t % cal.DAYS_PER_YEAR == 0))
            self.archive.commit()

    def _write_status(self, state: str, **extra: Any) -> None:
        w = self.world
        b = self.router.budget if self.router else None
        alive = w.state.alive() if w else []
        self.status = {
            "run_id": self.cfg.run_id,
            "state": state,
            "t": w.state.t if w else 0,
            "year": cal.year_of(w.state.t) if w else 0,
            "horizon_years": self.cfg.horizon_years,
            "population": len(alive),
            "max_generation": max((p.generation for p in alive), default=0),
            "events": self.archive.last_event()[0],
            "external_used": b.total_used if b else 0,
            "external_budget": self.cfg.cognition.external_budget,
            # requests actually sent to the provider in all sessions (includes calls asked again after a pause)
            "requests_sent": int(self.archive.get_meta("requests_sent", 0)),
            "tiers_used": dict(b.st["tiers"]) if b else {},
            "router": dict(self.router.stats) if self.router else {},
            "laya": dict(self.laya.stats) if self.laya else None,
            "updated_unix": time.time(),
            "elapsed_s": round(time.time() - self._session_started, 1),
            **extra,
        }
        if self.caller is not None and hasattr(self.caller, "limits"):
            self.status["provider_limits"] = self.caller.limits()
        tmp = self.run_dir / "status.json.tmp"
        tmp.write_text(loose_dumps(self.status), encoding="utf-8")
        tmp.replace(self.run_dir / "status.json")
        self.archive.set_meta("status", self.status)

    def checkpoint(self) -> None:
        w = self.world
        assert w is not None
        self._flush()
        rh = [w.state.region_hash(r, w.n_region_tiles) for r in range(w.n_regions)]
        self.archive.put_checkpoint(w.state.t, w.state.to_dict(), w.state.state_hash(), rh)

    # -- main loop -------------------------------------------------------------------------------
    def run(self, *, until_year: int | None = None, max_seconds: float | None = None) -> dict[str, Any]:
        self.lock.acquire()
        try:
            w, _ = self._setup()
            end_t = min(self.cfg.horizon_years, until_year or self.cfg.horizon_years) * cal.DAYS_PER_YEAR
            self._write_status("running")
            started = time.time()
            if w.state.t == 0 and not self.archive.checkpoint_times():
                try:
                    w.run_until(1)  # day 0: founding and education
                except ProviderPaused as exc:
                    self._flush()
                    self._write_status(
                        "paused",
                        pause_kind=exc.kind,
                        pause_reason=str(exc)[:400],
                        resume_after_unix=getattr(exc, "resume_after_unix", None),
                    )
                    return self.status
                self._flush()
                self.checkpoint()
            while w.state.t < end_t:
                nxt = min(end_t, (w.state.t // cal.DAYS_PER_MONTH + 1) * cal.DAYS_PER_MONTH)
                try:
                    w.run_until(nxt)
                except ProviderPaused as exc:
                    self._flush()
                    self._write_status(
                        "paused",
                        pause_kind=exc.kind,
                        pause_reason=str(exc)[:400],
                        resume_after_unix=getattr(exc, "resume_after_unix", None),
                    )
                    return self.status
                self._flush()
                if w.state.t % cal.DAYS_PER_YEAR == 0:
                    rh = [w.state.region_hash(r, w.n_region_tiles) for r in range(w.n_regions)]
                    self.archive.put_hash(w.state.t, w.state.state_hash(), rh)
                    if (w.state.t // cal.DAYS_PER_YEAR) % self.cfg.checkpoint_every_years == 0:
                        self.checkpoint()
                    self._write_status("running")
                ctl = read_control(self.run_dir)
                if ctl is not None or (max_seconds is not None and time.time() - started > max_seconds):
                    self.checkpoint()
                    (self.run_dir / "control.json").unlink(missing_ok=True)
                    self._write_status(
                        "paused" if (ctl or {}).get("command") != "stop" else "stopped",
                        pause_kind="control" if ctl else "time_limit",
                    )
                    return self.status
                if not w.state.alive():
                    self.checkpoint()
                    self._write_status("extinct")
                    return self.status
            self.checkpoint()
            ok, n = self.archive.verify_chain()
            self._write_status("completed", chain_ok=ok, chain_events=n)
            if until_year is None or until_year >= self.cfg.horizon_years:
                self.archive.commit()
                write_checksums(self.run_dir)
            return self.status
        finally:
            if self.caller is not None and hasattr(self.caller, "close"):
                self.caller.close()
            self.lock.release()


def run_status(run_dir: Path) -> dict[str, Any]:
    p = run_dir / "status.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}


# ------------------------------------------------------------------------------------------------- branching
# A branch may differ from its source only in these fields (anything else would make the shared history a lie).
BRANCH_FREE_FIELDS = ("run_id", "notes")
BRANCH_FREE_WORLD = ("contact_introduction",)


def _branch_comparable(cfg: ExperimentV3Config) -> dict[str, Any]:
    d = cfg.model_dump(mode="json")
    for k in BRANCH_FREE_FIELDS:
        d.pop(k, None)
    for k in BRANCH_FREE_WORLD:
        d["world"]["atlas"].pop(k, None)
    return d


def branch_run(src_dir: Path, dst_dir: Path, cfg: ExperimentV3Config, at_year: int, config_text: str) -> dict[str, Any]:
    """Create the run ``dst_dir`` sharing ``src_dir``'s recorded history up to the start of ``at_year`` (ADR 0013).

    The source must be finished (not locked) and hold a checkpoint at the start of that year. The branch's config
    may differ from the source's only in run id, notes and ``world.atlas.contact_introduction``. The copy keeps the
    events, decisions, hashes, frames and checkpoints from before that day and drops everything after, including
    the source's later decisions, so the branch decides afresh from there. ``chronicles resume`` then continues
    it; replaying it from genesis reproduces the source up to the branch day."""
    src_cfg = ExperimentV3Config.model_validate_json((src_dir / "config.json").read_text(encoding="utf-8"))
    if cfg.run_id == src_cfg.run_id:
        raise ValueError("a branch needs its own run_id")
    a, b = _branch_comparable(src_cfg), _branch_comparable(cfg)
    if a != b:
        diff = sorted(k for k in set(a) | set(b) if a.get(k) != b.get(k))
        raise ValueError(
            f"a branch may differ from its source only in {BRANCH_FREE_FIELDS + BRANCH_FREE_WORLD}; differs in {diff}"
        )
    if RunLock(src_dir).holder():
        raise ValueError(f"{src_dir.name} is being advanced by a process: branch it when it has finished")
    if dst_dir.exists() and any(dst_dir.iterdir()):
        raise ValueError(f"{dst_dir} already exists")
    at_t = (at_year - 1) * cal.DAYS_PER_YEAR
    src = Archive(src_dir / "archive.sqlite", readonly=True)
    ck = src.checkpoint(at_t)
    if ck is None:
        raise ValueError(f"{src_dir.name} has no checkpoint at the start of year {at_year} (day {at_t})")
    _, _, ck_hash, ck_seq = ck
    dst_dir.mkdir(parents=True, exist_ok=True)
    out = sqlite3.connect(dst_dir / "archive.sqlite")
    src.db.backup(out)
    out.close()
    src.close()
    dst = Archive(dst_dir / "archive.sqlite")
    for table in ("checkpoints", "hashes", "frames"):
        dst.db.execute(f"DELETE FROM {table} WHERE t > ?", (at_t,))
    dst.db.execute("DELETE FROM events WHERE seq > ?", (ck_seq,))
    dst.db.execute("DELETE FROM decisions WHERE t >= ?", (at_t,))
    dst.db.execute("DELETE FROM meta WHERE key = 'status'")
    dst.db.commit()
    replies = int(dst.db.execute("SELECT COUNT(*) FROM decisions WHERE kind = 'reply'").fetchone()[0])
    info = {
        "source_run": src_cfg.run_id,
        "source_config_hash": src_cfg.hash(),
        "at_year": at_year,
        "at_t": at_t,
        "checkpoint_hash": ck_hash,
        "checkpoint_event_seq": ck_seq,
        "differs_in": {"world.atlas.contact_introduction": cfg.world.atlas.contact_introduction},
        "created_unix": time.time(),
    }
    dst.set_meta("branch", info)
    dst.set_meta("requests_sent", replies)  # requests behind the shared history (failed ones were not stored)
    dst.close()
    (dst_dir / "config.json").write_text(loose_dumps(cfg.model_dump(mode="json")), encoding="utf-8")
    (dst_dir / "config.yaml").write_text(config_text, encoding="utf-8")
    return {**info, "run_dir": str(dst_dir), "requests_sent": replies}
