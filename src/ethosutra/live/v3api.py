"""DRISHTI: read-only API over V3 run archives (``/api/v3/...``), served by Ethosutra Live (loopback only).

Every response says what kind of evidence it is: ``recorded`` (events and checkpointed state), ``interval``
(aggregated routine records such as ``interval.month``), or ``frame`` (a derived monthly snapshot; positions
between two frames are interpolated by the client and must be shown as such). Person, family, belief,
technology and institution views read the yearly checkpoint at or before the requested day, plus the
recorded events since it.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import threading
from functools import lru_cache
from pathlib import Path
from typing import Any

from ethosutra.v3 import calendar as cal
from ethosutra.v3.archive import Archive
from ethosutra.v3.knowledge import TECHS, ancestors
from ethosutra.v3.manas import SITUATION_TEXT

ROUTINE_TYPES = ("interval.month",)


class NoCheckpoint(LookupError):
    """State views read checkpoints; a run that has not written its first one yet has no state to show."""


def list_v3_runs(root: Path) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    if not root.exists():
        return out
    for d in sorted(root.iterdir()):
        if (d / "archive.sqlite").exists():
            st = {}
            if (d / "status.json").exists():
                try:
                    st = json.loads((d / "status.json").read_text(encoding="utf-8"))
                except (OSError, json.JSONDecodeError):
                    st = {}
            out.append(
                {
                    "run_id": d.name,
                    "state": st.get("state"),
                    "year": st.get("year"),
                    "horizon_years": st.get("horizon_years"),
                    "population": st.get("population"),
                    "updated_unix": st.get("updated_unix"),
                }
            )
    return out


def laya_role(d: dict[str, Any]) -> str:
    """How a recorded Laya evaluation was used. Only an evaluation in an acting category where Laya did not abstain
    decided anything; abstentions fell back to the local rule, and every other evaluation is a shadow record."""
    if not d.get("acting"):
        return "laya-shadow"
    return "laya-abstained" if d.get("abstained") else "laya-authoritative"


class V3RunView:
    def __init__(self, run_dir: Path) -> None:
        self.run_dir = run_dir
        self.archive = Archive(run_dir / "archive.sqlite", readonly=True)
        self._lock = threading.Lock()
        self._ck_cache: dict[int, dict[str, Any]] = {}
        self._end_pop: dict[str, Any] | None = None

    # -- basics -----------------------------------------------------------------------------------
    def manifest(self) -> dict[str, Any]:
        m: dict[str, Any] = self.archive.get_meta("manifest") or {}
        return m

    def status(self) -> dict[str, Any]:
        p = self.run_dir / "status.json"
        if p.exists():
            try:
                out: dict[str, Any] = json.loads(p.read_text(encoding="utf-8"))
                return out
            except (OSError, json.JSONDecodeError):
                pass
        st: dict[str, Any] = self.archive.get_meta("status") or {}
        return st

    def overview(self) -> dict[str, Any]:
        m = self.manifest()
        frames = self.archive.frame_times()
        with self._lock:
            summaries = self.archive.events(types=["year.summary"], limit=100_000)
        series: dict[str, list[dict[str, Any]]] = {}
        for e in summaries:
            series.setdefault(f"r{e['region'] + 1}", []).append(e["payload"])
        return {
            "kind": "recorded",
            "run_id": m.get("run_id"),
            "profile": m.get("profile"),
            "engineering_test_data": m.get("engineering_test_data"),
            "cognition_mode": m.get("cognition_mode"),
            "treatments_by_region": m.get("treatments_by_region"),
            "config": m.get("config"),
            "tiers": m.get("tiers"),
            "tier_caps": m.get("tier_caps"),
            "external_budget": m.get("external_budget"),
            "laya": m.get("laya"),
            "status": self.status(),
            "frame_t": [frames[0], frames[-1]] if frames else None,
            "n_frames": len(frames),
            "checkpoints": self.archive.checkpoint_times(),
            "year_series": series,
            "end_population": self.end_population(),
            "event_counts": self.archive.count_events(),
            "calendar": {"days_per_year": cal.DAYS_PER_YEAR, "seasons": list(cal.SEASONS)},
        }

    @lru_cache(maxsize=1)  # noqa: B019 - one atlas per view
    def atlas(self) -> dict[str, Any]:
        from ethosutra.v3.atlas import TERRAIN, build_atlas  # noqa: PLC0415
        from ethosutra.v3.config import AtlasConfig  # noqa: PLC0415
        from ethosutra.v3.views import ACTIVITY_CODES  # noqa: PLC0415

        # The land depends only on the atlas settings and the seed. Validating just those keeps the view working for
        # early runs whose stored configs hold cognition fields that were retired later (v3-chronicles-001).
        conf = self.manifest()["config"]
        atlas_cfg = AtlasConfig.model_validate(((conf.get("world") or {}).get("atlas")) or {})
        a = build_atlas(atlas_cfg, int(conf["seed"]))
        return {
            "kind": "recorded",
            "S": a.S,
            "L": a.L,
            "W": a.W,
            "n_tiles": a.n_tiles,
            "terrain_names": list(TERRAIN),
            "terrain": a.terrain.astype(int).tolist(),
            "river": a.river.astype(int).tolist(),
            "region": a.region.astype(int).tolist(),
            "link": a.link.astype(int).tolist(),
            "lx": a.lx.astype(int).tolist(),
            "ly": a.ly.astype(int).tolist(),
            "elevation": a.elevation.astype(int).tolist(),
            "activity_codes": list(ACTIVITY_CODES),
            "founding_sites": [a.founding_site(r) for r in range(6)],
            "contact_year": atlas_cfg.contact_year,
            "layout": "six identical regions in a ring around a central sea; link k joins region k to region k+1",
        }

    def frame(self, t: int) -> dict[str, Any]:
        with self._lock:
            f = self.archive.frame(t)
            times = self.archive.frame_times()
        if f is None:
            return {"kind": "frame", "t": None}
        nxt = next((x for x in times if x > f["t"]), None)
        f["kind"] = "frame"
        f["next_t"] = nxt
        f["note"] = "monthly snapshot; positions between frames are interpolated for display only"
        f["person_fields"] = [
            "pid",
            "tile",
            "activity",
            "age",
            "sex(0=f)",
            "household",
            "generation",
            "reserve_days",
            "sick",
        ]
        return f

    def events(self, q: dict[str, str]) -> dict[str, Any]:
        """Recorded events; routine intervals are left out (in the query, so ``limit`` counts what is returned)
        unless ``routine=1`` or explicit ``types`` are asked for; ``order=desc`` returns the latest first."""
        types = [x for x in q.get("types", "").split(",") if x] or None
        with self._lock:
            evs = self.archive.events(
                t0=int(q["t0"]) if q.get("t0") else None,
                t1=int(q["t1"]) if q.get("t1") else None,
                types=types,
                exclude_types=list(ROUTINE_TYPES) if q.get("routine") != "1" and types is None else None,
                region=int(q["region"]) if q.get("region") not in (None, "") else None,
                actor=q.get("actor") or None,
                limit=min(2000, int(q.get("limit", 300))),
                offset=int(q.get("offset", 0)),
                descending=q.get("order") == "desc",
            )
        for e in evs:
            e["kind"] = "interval" if e["type"] in ROUTINE_TYPES else "recorded"
        return {"events": evs}

    def after(self, seq: int, limit: int = 300) -> list[dict[str, Any]]:
        with self._lock:
            rows = self.archive.db.execute(
                "SELECT seq, t, type, region, actors, payload FROM events WHERE seq > ? AND type != 'interval.month' "
                "ORDER BY seq LIMIT ?",
                (seq, limit),
            ).fetchall()
        return [
            {
                "seq": r[0],
                "t": r[1],
                "type": r[2],
                "region": r[3],
                "actors": json.loads(r[4]),
                "payload": json.loads(r[5]),
                "kind": "recorded",
            }
            for r in rows
        ]

    def last_seq(self) -> int:
        with self._lock:
            return self.archive.last_event()[0]

    def end_population(self) -> dict[str, Any] | None:
        """Population per region at the last checkpoint of a finished run (for a completed run, the end of the
        horizon). The year-end summaries stop a year earlier, so final counts must come from here."""
        if self.status().get("state") not in ("completed", "extinct", "stopped"):
            return None
        with self._lock:
            times = self.archive.checkpoint_times()
        if not times:
            return None
        if self._end_pop is None or self._end_pop["t"] != times[-1]:
            ct, st = self.state_at(times[-1])
            hh = st.get("households") or {}
            pop: dict[str, int] = {f"r{k + 1}": 0 for k in range(6)}  # six regions in every V3 world
            for p in (st.get("persons") or {}).values():
                h = hh.get(p.get("household") or "")
                if p.get("alive") and h is not None:
                    k = f"r{int(h['region']) + 1}"
                    pop[k] = pop.get(k, 0) + 1
            self._end_pop = {"t": ct, "year": ct // cal.DAYS_PER_YEAR, "population": dict(sorted(pop.items()))}
        return self._end_pop

    # -- checkpointed state ------------------------------------------------------------------------
    def state_at(self, t: int) -> tuple[int, dict[str, Any]]:
        with self._lock:
            times = self.archive.checkpoint_times()
            cand = [x for x in times if x <= t] or times[:1]
            if not cand:
                raise NoCheckpoint("no checkpoint yet: state views start at the run's first yearly checkpoint")
            ct = cand[-1]
            if ct not in self._ck_cache:
                ck = self.archive.checkpoint(ct)
                assert ck is not None
                if len(self._ck_cache) > 3:
                    self._ck_cache.pop(next(iter(self._ck_cache)))
                self._ck_cache[ct] = ck[1]
            return ct, self._ck_cache[ct]

    def person(self, pid: str, t: int) -> dict[str, Any]:
        ct, st = self.state_at(t)
        p = st["persons"].get(pid)
        if p is None:
            return {"error": "unknown person at this time", "checkpoint_t": ct}
        beliefs = [
            {
                "id": b,
                **h,
                "text": st["beliefs"].get(b, {}).get("text"),
                "origin": st["beliefs"].get(b, {}).get("origin"),
                "parent": st["beliefs"].get(b, {}).get("parent"),
            }
            for b, h in p["beliefs"].items()
        ]
        names = {k: v["name"] for k, v in st["persons"].items()}
        rel = sorted(([k, names.get(k, k), v[0], v[1]] for k, v in p["rel"].items()), key=lambda r: -abs(r[2]))[:15]
        with self._lock:
            evs = self.archive.events(actor=pid, t0=ct, t1=t + 1, limit=300)
            decisions = [d for d in self.archive.decision_list(t0=0, t1=t + 1, limit=100_000) if d.get("person") == pid]
        return {
            "kind": "recorded",
            "checkpoint_t": ct,
            "as_of": t,
            "note": "state at the checkpoint on or before this day, plus the person's recorded events since",
            "person": {k: v for k, v in p.items() if k not in ("rel", "beliefs", "known")},
            "age_years": (t - p["birth_t"]) // 360,
            "beliefs": beliefs,
            "relationships": rel,
            "household": st["households"].get(p.get("household") or ""),
            "events_since": evs,
            "decisions": [
                {
                    k: d.get(k)
                    for k in (
                        "id",
                        "t",
                        "category",
                        "score",
                        "tier",
                        "layer",
                        "model",
                        "text",
                        "applied",
                        "validation_error",
                        "data",
                    )
                }
                for d in decisions[-20:]
            ],
        }

    def family(self, pid: str, t: int) -> dict[str, Any]:
        ct, st = self.state_at(t)
        P = st["persons"]
        if pid not in P:
            return {"error": "unknown person", "checkpoint_t": ct}
        nodes: dict[str, Any] = {}

        def add(x: str) -> None:
            if x in P and x not in nodes:
                q = P[x]
                nodes[x] = {
                    "pid": x,
                    "name": q["name"],
                    "sex": q["sex"],
                    "birth_t": q["birth_t"],
                    "death_t": q["death_t"],
                    "mother": q["mother"],
                    "father": q["father"],
                    "generation": q["generation"],
                    "partner": q["partner"],
                    "lineage": q["lineage"],
                }

        from types import SimpleNamespace  # noqa: PLC0415

        shim = SimpleNamespace(
            persons={k: SimpleNamespace(mother=v["mother"], father=v["father"]) for k, v in P.items()}
        )
        for x in ancestors(shim, pid, 3) | {pid}:  # type: ignore[arg-type]
            add(x)
        frontier = [pid]
        for _ in range(3):
            nxt = []
            for x in frontier:
                for c in P[x]["children"]:
                    add(c)
                    nxt.append(c)
                if P[x].get("partner"):
                    add(P[x]["partner"])
            frontier = nxt
        return {"kind": "recorded", "checkpoint_t": ct, "root": pid, "nodes": list(nodes.values())}

    def beliefs(self, t: int, region: int | None) -> dict[str, Any]:
        ct, st = self.state_at(t)
        holders: dict[str, dict[str, int]] = {}
        for p in st["persons"].values():
            if not p["alive"]:
                continue
            r = f"r{int(p['pid'][1 : p['pid'].index('-')])}"
            for b in p["beliefs"]:
                holders.setdefault(b, {})
                holders[b][r] = holders[b].get(r, 0) + 1
        nodes = []
        for bid, b in st["beliefs"].items():
            if region is not None and b["region0"] != region:
                continue
            nodes.append({**b, "holders": holders.get(bid, {}), "alive_holders": sum(holders.get(bid, {}).values())})
        nodes.sort(key=lambda b: (-b["alive_holders"], b["bid"]))
        return {"kind": "recorded", "checkpoint_t": ct, "beliefs": nodes[:600], "total": len(nodes)}

    def techs(self, t: int) -> dict[str, Any]:
        ct, st = self.state_at(t)
        counts: dict[str, dict[str, int]] = {x: {} for x in TECHS}
        for p in st["persons"].values():
            if p["alive"] and p.get("household"):
                r = f"r{st['households'][p['household']]['region'] + 1}"
                for x in p["techs"]:
                    counts[x][r] = counts[x].get(r, 0) + 1
        with self._lock:
            disc = self.archive.events(types=["discovery"], t1=t + 1, limit=10_000)
        return {
            "kind": "recorded",
            "checkpoint_t": ct,
            "techs": [
                {
                    "id": x.tid,
                    "name": x.name,
                    "prereqs": list(x.prereqs),
                    "basic": x.basic,
                    "effort_days": x.effort_days,
                    "materials": x.materials,
                    "description": x.description,
                    "knowers": counts[x.tid],
                }
                for x in TECHS.values()
            ],
            "discoveries": [
                {"t": e["t"], "region": e["region"], "tech": e["payload"]["tech"], "by": e["actors"][0]} for e in disc
            ],
        }

    def institutions(self, t: int) -> dict[str, Any]:
        ct, st = self.state_at(t)
        names = {k: v["name"] for k, v in st["persons"].items()}
        out = []
        for i in st["institutions"].values():
            out.append(
                {
                    **{
                        k: i[k]
                        for k in (
                            "iid",
                            "region",
                            "name",
                            "purpose",
                            "founded_t",
                            "founder",
                            "scope_settlement",
                            "rules",
                            "treasury_food",
                            "dissolved_t",
                        )
                    },
                    "members": len(i["members"]),
                    "leaders": [names.get(k, k) for k, r in i["roles"].items() if r == "leader"],
                    "founder_name": names.get(i["founder"]),
                }
            )
        return {"kind": "recorded", "checkpoint_t": ct, "institutions": out}

    def demography(self, t: int) -> dict[str, Any]:
        ct, st = self.state_at(t)
        pyramid: dict[str, dict[str, list[int]]] = {}
        for p in st["persons"].values():
            if not p["alive"] or not p.get("household"):
                continue
            r = f"r{st['households'][p['household']]['region'] + 1}"
            band = min(16, (ct - p["birth_t"]) // 360 // 5)
            d = pyramid.setdefault(r, {"female": [0] * 17, "male": [0] * 17})
            d[p["sex"]][band] += 1
        with self._lock:
            deaths = self.archive.db.execute(
                "SELECT region, json_extract(payload, '$.cause'), COUNT(*) FROM events "
                "WHERE type='person.died' AND t <= ? "
                "GROUP BY 1, 2",
                (t,),
            ).fetchall()
            births = self.archive.db.execute(
                "SELECT region, t / 360, COUNT(*) FROM events WHERE type='person.born' AND t <= ? GROUP BY 1, 2", (t,)
            ).fetchall()
        return {
            "kind": "recorded",
            "checkpoint_t": ct,
            "pyramid_5y": pyramid,
            "deaths_by_cause": [[r, c, n] for r, c, n in deaths],
            "births_by_year": [[r, y, n] for r, y, n in births],
        }

    def trade(self, t: int) -> dict[str, Any]:
        with self._lock:
            rows = self.archive.db.execute(
                "SELECT region, t / 360, json_extract(payload, '$.venue'), "
                "json_extract(payload, '$.between_peoples'), COUNT(*) "
                "FROM events WHERE type='exchange' AND t <= ? GROUP BY 1, 2, 3, 4",
                (t,),
            ).fetchall()
        return {
            "kind": "recorded",
            "exchanges": [
                {"region": r, "year": y + 1, "venue": v, "between_peoples": bool(b), "n": n} for r, y, v, b, n in rows
            ],
        }

    def diplomacy(self, t: int) -> dict[str, Any]:
        with self._lock:
            evs = self.archive.events(
                types=[
                    "contact.opening",
                    "contact.first",
                    "conflict.raid",
                    "conflict.battle",
                    "treaty",
                    "conflict.resolved",
                    "conflict.dispute",
                ],
                t1=t + 1,
                limit=5000,
            )
        return {"kind": "recorded", "events": evs}

    def cognition(self, t: int) -> dict[str, Any]:
        with self._lock:
            ds = self.archive.decision_list(t0=0, t1=t + 1, limit=100_000)
        by: dict[str, dict[str, int]] = {}
        for d in ds:
            key = f"r{int(d.get('region', -1)) + 1}"
            layer = d.get("tier") or d.get("layer") or d.get("kind")
            if d.get("kind") == "laya":
                layer = laya_role(d)
            b = by.setdefault(key, {})
            b[str(layer)] = b.get(str(layer), 0) + 1
        recent = [
            {
                k: d.get(k)
                for k in (
                    "id",
                    "kind",
                    "t",
                    "region",
                    "person",
                    "category",
                    "score",
                    "tier",
                    "layer",
                    "model",
                    "applied",
                    "validation_error",
                    "choice",
                    "local_choice",
                    "confidence",
                    "acting",
                    "abstained",
                )
            }
            for d in ds[-200:]
        ]
        return {"kind": "recorded", "by_region": by, "recent": recent, "status": self.status()}

    def conversations(self, limit: int = 30, before: int | None = None) -> dict[str, Any]:
        """External exchanges, newest first: what was asked (situation, tier, model, prompt size) and the reply.

        The runner stores each reply the moment it arrives, so this view is live even in the middle of a step (the
        120 founding educations of day 0). The parsed outcome (applied or not) is recorded at the end of the step.
        Prompts are not stored, only their SHA-256; the situation wording shown is the engine's fixed text.
        Reply text is the model's own output: untrusted, shown as text."""
        lim = max(1, min(100, limit))
        q = "SELECT rowid, data FROM decisions WHERE kind = 'reply'" + (" AND rowid < ?" if before else "")
        args: tuple[Any, ...] = (before, lim) if before else (lim,)
        with self._lock:
            db = self.archive.db
            rows = db.execute(q + " ORDER BY rowid DESC LIMIT ?", args).fetchall()
            total = int(db.execute("SELECT COUNT(*) FROM decisions WHERE kind = 'reply'").fetchone()[0])
            replies = [(int(rid), json.loads(d)) for rid, d in rows]
            sids = sorted({str(r.get("sid", "")) for _, r in replies})
            situ: dict[str, dict[str, Any]] = {}
            names: dict[str, str] = {}
            if sids:
                marks = ",".join("?" * len(sids))
                for (d,) in db.execute(f"SELECT data FROM decisions WHERE id IN ({marks})", sids):
                    x = json.loads(d)
                    situ[str(x.get("id"))] = x
                for pid in sorted({s.split(":")[0] for s in sids}):
                    row = db.execute(
                        "SELECT payload FROM events WHERE type IN ('person.founder', 'person.born') AND actors LIKE ? "
                        "ORDER BY seq LIMIT 1",
                        (f'%"{pid}"%',),
                    ).fetchone()
                    if row:
                        names[pid] = str(json.loads(row[0]).get("name") or "")
        tiers = self.manifest().get("tiers") or {}
        out = []
        for rid, r in replies:
            sid = str(r.get("sid", ""))
            pid, _, rest = sid.partition(":")
            category = rest.split(":")[0] if rest else ""
            s = situ.get(sid, {})
            text = r.get("text")
            parsed: Any = None
            if isinstance(text, str):
                try:
                    parsed = json.loads(text)
                except json.JSONDecodeError:
                    parsed = None
            tokens = r.get("tokens") or [None, None]
            out.append(
                {
                    "seq": rid,
                    "sid": sid,
                    "t": r.get("t"),
                    "region": r.get("region"),
                    "person": pid,
                    "name": names.get(pid),
                    "category": category,
                    "asked": {
                        "situation": SITUATION_TEXT.get(category)
                        or (
                            "Founding education: the founder reads the passages of their society's curriculum and "
                            "the policy guide, reflects, forms beliefs and writes a personal policy."
                            if category == "education"
                            else None
                        ),
                        "features": s.get("features"),
                        "score": s.get("score"),
                        "tier": r.get("tier"),
                        "model": r.get("model"),
                        "reasoning_effort": (tiers.get(r.get("tier")) or {}).get("reasoning_effort"),
                        "prompt_tokens": tokens[0] if len(tokens) > 0 else None,
                        "prompt_sha256": r.get("prompt_hash"),
                    },
                    "reply": {
                        "error": r.get("error"),
                        "latency_ms": r.get("latency_ms"),
                        "output_tokens": tokens[1] if len(tokens) > 1 else None,
                        "reasoning_tokens": (r.get("extra") or {}).get("tokens_reasoning"),
                        "text": text,
                        "parsed": parsed if isinstance(parsed, dict) else None,
                    },
                    "outcome": {
                        "recorded": bool(s),
                        "applied": s.get("applied"),
                        "validation_error": s.get("validation_error"),
                        "fallback": s.get("fallback"),
                    },
                }
            )
        with self._lock:
            sent = int(self.archive.get_meta("requests_sent", 0) or 0)  # updated as each request is sent
        return {
            "kind": "recorded",
            "total": total,
            "requests_sent": sent,
            "conversations": out,
            "status": self.status(),
        }


class V3App:
    def __init__(self, runs_root: Path, *, replay_only: bool = False) -> None:
        self.runs_root = Path(runs_root)
        self.replay_only = replay_only
        self._views: dict[str, V3RunView] = {}
        self._lock = threading.Lock()

    def view(self, name: str) -> V3RunView:
        d = (self.runs_root / name).resolve()
        if d.parent != self.runs_root.resolve() or not (d / "archive.sqlite").exists():
            raise KeyError(name)
        with self._lock:
            if name not in self._views:
                self._views[name] = V3RunView(d)
            return self._views[name]

    def get(self, parts: list[str], q: dict[str, str]) -> Any:
        if parts == ["runs"]:
            return {"runs": list_v3_runs(self.runs_root), "replay_only": self.replay_only}
        if len(parts) < 3 or parts[0] != "run":
            raise KeyError("/".join(parts))
        v = self.view(parts[1])
        what = parts[2]
        t = int(q["t"]) if q.get("t") not in (None, "") else 10**9
        region = int(q["region"]) if q.get("region") not in (None, "") else None
        if what == "overview":
            return v.overview()
        if what == "atlas":
            return v.atlas()
        if what == "frame":
            return v.frame(t)
        if what == "events":
            return v.events(q)
        if what == "person" and len(parts) == 4:
            return v.person(parts[3], t)
        if what == "family" and len(parts) == 4:
            return v.family(parts[3], t)
        if what == "beliefs":
            return v.beliefs(t, region)
        if what == "techs":
            return v.techs(t)
        if what == "institutions":
            return v.institutions(t)
        if what == "demography":
            return v.demography(t)
        if what == "trade":
            return v.trade(t)
        if what == "diplomacy":
            return v.diplomacy(t)
        if what == "cognition":
            return v.cognition(t)
        if what == "conversations":
            before = int(q["before"]) if q.get("before") not in (None, "") else None
            return v.conversations(int(q.get("limit") or 30), before)
        raise KeyError(what)

    def control(self, name: str, command: str) -> dict[str, Any]:
        if self.replay_only:
            raise PermissionError("replay mode: controls are disabled")
        v = self.view(name)
        if command in ("pause", "stop"):
            from ethosutra.experiments.runner import write_control  # noqa: PLC0415

            write_control(v.run_dir, command, "from Ethosutra Live (DRISHTI)")
            return {
                "ok": True,
                "command": command,
                "note": "takes effect at the next month boundary (with a checkpoint)",
            }
        if command == "resume":
            from ethosutra.experiments.runner import RunLock  # noqa: PLC0415

            if RunLock(v.run_dir).holder():
                return {"ok": False, "error": "run is active"}
            if v.status().get("state") in ("completed", "extinct"):
                return {"ok": False, "error": "run is finished"}
            flags = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0) | getattr(subprocess, "DETACHED_PROCESS", 0)
            proc = subprocess.Popen(
                [sys.executable, "-m", "ethosutra.cli.main", "chronicles", "resume", str(v.run_dir)],
                cwd=os.getcwd(),
                creationflags=flags,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            return {"ok": True, "command": "resume", "pid": proc.pid}
        raise ValueError(f"unknown command {command!r}")
