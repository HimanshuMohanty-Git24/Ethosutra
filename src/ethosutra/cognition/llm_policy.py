"""LLM-driven cognition: decisions, reflection and founder education.

Every society is treated identically (MasterPrompt §26): the same prompt
templates, token limits, retrieval budgets, retry policy and fallback. All
requests of a tick — from every society — go to the provider in one batch.

Model output is untrusted. It is parsed into typed proposals; anything that
fails parsing is retried at most ``max_retries`` times with the parse error as
feedback, then replaced by a neutral fallback (continue the current activity,
or wait one hour). World validity is checked later by the engine.

State changes happen only through engine events (``memory_recorded``,
``belief_formed``, ``belief_revised``, ``decision_made``), so a run can be
replayed exactly from its event log without the model. Every generation is
returned by :meth:`drain_logs` for the inference log (prompt, raw output,
parse result, tokens, latency), enabling reproduction from recorded outputs.
"""

from __future__ import annotations

import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, Protocol

from ethosutra.cognition import prompts as P
from ethosutra.cognition.parsing import ParsedDecision, parse_decision, parse_object
from ethosutra.cognition.perception import perceive
from ethosutra.core.rng import derive_int
from ethosutra.experiments.config import CognitionConfig
from ethosutra.inference.base import GenerationRequest, GenerationResult, InferenceProvider, ProviderPaused
from ethosutra.inference.cache import ResponseCache
from ethosutra.memory.retrieval import memories_since
from ethosutra.simulation.engine import Decision, DecisionRequest, SocietySimulation
from ethosutra.simulation.state import Agent

EDUCATION_LABEL = "a teaching passed down among your people"
STANCE_STATUS = {"accept": "accepted", "qualify": "qualified", "reject": "accepted"}
BELIEF_STATUSES = ("accepted", "qualified", "rejected", "abandoned")
MAX_BELIEF_CHARS = 300
MAX_INSIGHT_CHARS = 300
REFLECTION_MEMORY_LIMIT = 20


class CurriculumSource(Protocol):
    """What education needs from a treatment's heritage (see philosophy.corpus.TreatmentHeritage)."""

    def curriculum(self, agent_ids: list[str]) -> dict[str, list[Any]]: ...

    def text(self, passage: Any) -> str: ...


@dataclass
class _Job:
    key: str
    society: str
    agent: str
    tick: int
    purpose: str
    messages: list[dict[str, str]]
    parse: Callable[[str], tuple[bool, Any, str | None]]
    meta: dict[str, Any] = field(default_factory=dict)
    ok: bool = False
    result: Any = None
    attempts: int = 0
    errors: list[str] = field(default_factory=list)
    last_request_id: str | None = None


def _clip(text: Any, limit: int) -> str:
    s = " ".join(str(text or "").split())
    return s[:limit]


def _clamp_int(value: Any, lo: int, hi: int, default: int) -> int:
    try:
        v = int(value)
    except (TypeError, ValueError):
        return default
    return max(lo, min(hi, v))


class LLMCognition:
    def __init__(
        self,
        provider: InferenceProvider,
        cfg: CognitionConfig,
        *,
        seed: int,
        max_plan_steps: int = 4,
        cache: ResponseCache | None = None,
    ) -> None:
        if cfg.prompt_version != P.PROMPT_VERSION:
            raise ValueError(
                f"config prompt_version {cfg.prompt_version!r} != templates {P.PROMPT_VERSION!r}; "
                "a run must use the prompt version it was configured with"
            )
        self.provider = provider
        self.cfg = cfg
        self.seed = seed
        self.max_plan_steps = max_plan_steps
        self.routines = cfg.routines.enabled
        self.cache = cache
        if cache is not None and hasattr(provider, "on_result"):
            provider.on_result = cache.put  # replies are durable as they arrive, not only per batch
        self.name = f"llm:{provider.model_name}"
        self._logs: list[dict[str, Any]] = []
        self._usage: dict[str, Any] = {
            "policy": self.name,
            "calls": 0,
            "cache_hits": 0,
            "tokens_in": 0,
            "tokens_out": 0,
            "gen_seconds": 0.0,
            "decisions": 0,
            "fallbacks": 0,
            "retries": 0,
            "truncated": 0,
            "by_purpose": {},
            "by_society": {},
        }

    # ------------------------------------------------------------------ generation core
    def _seed_for(self, job: _Job, attempt: int, slot: int) -> int:
        return derive_int(self.seed, "llm", job.purpose, slot, job.agent, job.tick, job.key, attempt) % (2**31)

    def _run(self, jobs: list[_Job], sims: dict[str, SocietySimulation]) -> None:
        m = self.cfg.model
        pending = list(jobs)
        for attempt in range(self.cfg.max_retries + 1):
            if not pending:
                break
            reqs = [
                GenerationRequest(
                    request_id=f"{j.key}:a{attempt}",
                    messages=tuple(dict(x) for x in j.messages),
                    max_new_tokens=m.max_new_tokens,
                    temperature=m.temperature,
                    top_p=m.top_p,
                    seed=self._seed_for(j, attempt, sims[j.society].slot),
                    metadata={"purpose": j.purpose, "society": j.society, "agent": j.agent, "tick": j.tick},
                )
                for j in pending
            ]
            t0 = time.time()
            results = self._generate(reqs)
            self._usage["gen_seconds"] += time.time() - t0
            retry: list[_Job] = []
            for j, req, res in zip(pending, reqs, results, strict=True):
                j.attempts = attempt + 1
                j.last_request_id = req.request_id
                err: str | None
                if res.finish_reason == "error":
                    ok, parsed, err = False, None, f"inference error: {res.error}"
                else:
                    ok, parsed, err = j.parse(res.text)
                self._account(j, res)
                self._log(j, attempt, req=req, res=res, ok=ok, parsed=parsed, err=err)
                if ok:
                    j.ok, j.result = True, parsed
                    continue
                j.errors.append(err or "unusable reply")
                if attempt < self.cfg.max_retries:
                    self._usage["retries"] += 1
                    j.messages = [
                        *j.messages,
                        {"role": "assistant", "content": res.text[:1500]},
                        {
                            "role": "user",
                            "content": f"That reply could not be used: {err}. Reply again with ONE "
                            "valid JSON object only, exactly in the requested format.",
                        },
                    ]
                    retry.append(j)
            pending = retry

    def _generate(self, reqs: list[GenerationRequest]) -> list[GenerationResult]:
        """Serve recorded replies first (resumed ticks), request the rest, record what arrives."""
        if self.cache is None:
            return self.provider.generate(reqs)
        got: dict[str, GenerationResult] = {}
        for r in reqs:
            hit = self.cache.get(r)
            if hit is not None:
                got[r.request_id] = hit
                self._usage["cache_hits"] += 1
        todo = [r for r in reqs if r.request_id not in got]
        if todo:
            try:
                fresh = self.provider.generate(todo)
            except ProviderPaused as exc:
                self.cache.put_many(exc.partial)
                raise
            self.cache.put_many(list(zip(todo, fresh, strict=True)))
            got.update({res.request_id: res for res in fresh})
        return [got[r.request_id] for r in reqs]

    def _account(self, j: _Job, res: GenerationResult) -> None:
        u = self._usage
        u["calls"] += 1
        u["tokens_in"] += res.prompt_tokens
        u["tokens_out"] += res.completion_tokens
        if res.finish_reason == "length":
            u["truncated"] += 1
        bp = u["by_purpose"].setdefault(j.purpose, {"calls": 0, "tokens_in": 0, "tokens_out": 0, "failed": 0})
        bp["calls"] += 1
        bp["tokens_in"] += res.prompt_tokens
        bp["tokens_out"] += res.completion_tokens
        bs = u["by_society"].setdefault(j.society, {"calls": 0, "tokens_in": 0, "tokens_out": 0, "fallbacks": 0})
        bs["calls"] += 1
        bs["tokens_in"] += res.prompt_tokens
        bs["tokens_out"] += res.completion_tokens

    def _log(
        self,
        j: _Job,
        attempt: int,
        *,
        req: GenerationRequest,
        res: GenerationResult,
        ok: bool,
        parsed: Any,
        err: str | None,
    ) -> None:
        prompt = "\n\n".join(f"[{x['role']}]\n{x['content']}" for x in req.messages)
        if isinstance(parsed, ParsedDecision):
            parsed_view: Any = {
                "plan": parsed.plan,
                "goal": parsed.goal,
                "continue_current": parsed.continue_current,
                "routine": parsed.routine,
                "end_routine": parsed.end_routine,
                "dropped_steps": parsed.dropped_steps,
                "errors": parsed.errors,
            }
        else:
            parsed_view = parsed
        self._logs.append(
            {
                "id": req.request_id,
                "society": j.society,
                "agent": j.agent,
                "tick": j.tick,
                "purpose": j.purpose,
                "attempt": attempt,
                "model": res.model,
                "prompt_version": P.PROMPT_VERSION,
                "prompt_hash": P.prompt_hash(*(x["content"] for x in req.messages)),
                "prompt": prompt,
                "raw_output": res.text,
                "parsed": parsed_view,
                "valid": ok,
                "error": err,
                "tokens_in": res.prompt_tokens,
                "tokens_out": res.completion_tokens,
                "latency_ms": round(res.latency_ms, 1),
                "finish_reason": res.finish_reason,
                "seed": req.seed,
                "provider_extra": res.extra or None,
            }
        )

    # ------------------------------------------------------------------ decisions
    def decide(self, sims: dict[str, SocietySimulation], requests: list[DecisionRequest]) -> list[Decision]:
        system = {sid: P.system_prompt(sim.rules, routines=self.routines) for sid, sim in sims.items()}
        jobs: list[_Job] = []
        for r in requests:
            sim = sims[r.society]
            agent = sim.state.agents[r.agent_id]
            obs = perceive(sim.state, agent, sim.rules).data
            busy = obs["self"]["current_action"] is not None
            user, mem_ids, belief_ids = P.decision_prompt(
                obs,
                agent,
                sim.rules,
                memories_k=self.cfg.memories_in_prompt,
                beliefs_k=self.cfg.beliefs_in_prompt,
                tick=r.tick,
            )
            steps = self.max_plan_steps

            def parse(text: str, _busy: bool = busy, _steps: int = steps) -> tuple[bool, Any, str | None]:
                pd = parse_decision(text, max_steps=_steps, busy=_busy, routines=self.routines)
                return pd.ok, pd, "; ".join(pd.errors) if pd.errors else None

            jobs.append(
                _Job(
                    key=f"{r.society}:{r.agent_id}:t{r.tick}:r{r.round}:decision",
                    society=r.society,
                    agent=r.agent_id,
                    tick=r.tick,
                    purpose="decision",
                    messages=[{"role": "system", "content": system[r.society]}, {"role": "user", "content": user}],
                    parse=parse,
                    meta={"busy": busy, "memory_ids": mem_ids, "belief_ids": belief_ids, "triggers": list(r.triggers)},
                )
            )
        self._run(jobs, sims)
        out: list[Decision] = []
        for j in jobs:
            self._usage["decisions"] += 1
            if j.ok:
                pd: ParsedDecision = j.result
                out.append(
                    Decision(
                        society=j.society,
                        agent_id=j.agent,
                        plan=tuple(pd.plan),
                        goal=pd.goal or None,
                        continue_current=pd.continue_current,
                        policy=self.name,
                        reasoning=pd.thought,
                        inference_ref=j.last_request_id,
                        extra={
                            "attempts": j.attempts,
                            "dropped_steps": pd.dropped_steps,
                            "memory_ids": j.meta["memory_ids"],
                            "belief_ids": j.meta["belief_ids"],
                        },
                        routine=pd.routine,
                        end_routine=pd.end_routine,
                    )
                )
            else:
                self._usage["fallbacks"] += 1
                self._usage["by_society"][j.society]["fallbacks"] += 1
                self._usage["by_purpose"]["decision"]["failed"] += 1
                busy = bool(j.meta["busy"])
                out.append(
                    Decision(
                        society=j.society,
                        agent_id=j.agent,
                        plan=() if busy else ({"type": "wait", "hours": 1},),
                        goal=None,
                        continue_current=busy,
                        policy=f"{self.name}:fallback",
                        reasoning="",
                        inference_ref=j.last_request_id,
                        extra={"fallback": True, "attempts": j.attempts, "errors": [e[:200] for e in j.errors[-2:]]},
                    )
                )
        return out

    # ------------------------------------------------------------------ reflection
    def reflect(self, sims: dict[str, SocietySimulation], targets: list[tuple[str, str]]) -> None:
        jobs: list[_Job] = []
        for sid, aid in targets:
            sim = sims[sid]
            agent = sim.state.agents[aid]
            tick = sim.state.tick
            last = max((m.tick for m in agent.memories if m.kind == "reflection"), default=-1)
            mems = memories_since(agent, last + 1, REFLECTION_MEMORY_LIMIT)
            if not mems:
                continue
            user = P.reflection_prompt(agent, sim.rules, tick, mems)
            mem_ids = {m.id for m in agent.memories}
            belief_ids = {b.id for b in agent.beliefs.values() if b.status != "abandoned"}

            def parse(text: str, _m: set[str] = mem_ids, _b: set[str] = belief_ids) -> tuple[bool, Any, str | None]:
                return _parse_reflection(text, _m, _b)

            jobs.append(
                _Job(
                    key=f"{sid}:{aid}:t{tick}:reflection",
                    society=sid,
                    agent=aid,
                    tick=tick,
                    purpose="reflection",
                    messages=[{"role": "system", "content": P.REFLECTION_SYSTEM}, {"role": "user", "content": user}],
                    parse=parse,
                )
            )
        self._run(jobs, sims)
        for j in sorted(jobs, key=lambda x: (x.society, x.agent)):
            if not j.ok:
                self._usage["by_purpose"]["reflection"]["failed"] += 1
                continue
            sim = sims[j.society]
            agent = sim.state.agents[j.agent]
            if not agent.alive:
                continue
            _apply_reflection(sim, agent, j.result, j.last_request_id)

    # ------------------------------------------------------------------ education
    def educate(self, sims: dict[str, SocietySimulation], curricula: dict[str, CurriculumSource | None]) -> None:
        jobs: list[_Job] = []
        for sid in sorted(sims):
            cur = curricula.get(sid)
            if cur is None:
                continue
            sim = sims[sid]
            assignment = cur.curriculum([a.id for a in sim.state.living_agents()])
            for aid in sorted(assignment):
                agent = sim.state.agents[aid]
                passages = assignment[aid]
                for i, p in enumerate(passages, start=1):
                    user = P.education_prompt(agent, cur.text(p), EDUCATION_LABEL, i, len(passages))
                    jobs.append(
                        _Job(
                            key=f"{sid}:{aid}:education:{i}",
                            society=sid,
                            agent=aid,
                            tick=sim.state.tick,
                            purpose="education",
                            messages=[
                                {"role": "system", "content": P.EDUCATION_SYSTEM},
                                {"role": "user", "content": user},
                            ],
                            parse=_parse_education,
                            meta={"passage": p.id, "index": i, "excerpt": cur.text(p)},
                        )
                    )
        self._run(jobs, sims)
        for j in sorted(jobs, key=lambda x: (x.society, x.agent, x.meta["index"])):
            if not j.ok:
                self._usage["by_purpose"]["education"]["failed"] += 1
                continue
            _apply_education(
                sims[j.society], sims[j.society].state.agents[j.agent], j.result, j.meta, j.last_request_id
            )
        if not self.cfg.education.synthesis:
            return
        synth: list[_Job] = []
        for sid in sorted(sims):
            if curricula.get(sid) is None:
                continue
            sim = sims[sid]
            for agent in sim.state.living_agents():
                beliefs = [b for b in agent.beliefs.values() if b.origin == "education"]
                if not beliefs:
                    continue
                listing = [(b.id, b.status, b.statement) for b in sorted(beliefs, key=lambda b: b.id)]
                known = {b.id for b in beliefs}

                def parse(text: str, _k: set[str] = known) -> tuple[bool, Any, str | None]:
                    return _parse_synthesis(text, _k)

                synth.append(
                    _Job(
                        key=f"{sid}:{agent.id}:synthesis",
                        society=sid,
                        agent=agent.id,
                        tick=sim.state.tick,
                        purpose="synthesis",
                        messages=[
                            {"role": "system", "content": P.EDUCATION_SYSTEM},
                            {"role": "user", "content": P.synthesis_prompt(agent, listing)},
                        ],
                        parse=parse,
                    )
                )
        self._run(synth, sims)
        for j in sorted(synth, key=lambda x: (x.society, x.agent)):
            if not j.ok:
                self._usage["by_purpose"]["synthesis"]["failed"] += 1
                continue
            _apply_synthesis(sims[j.society], sims[j.society].state.agents[j.agent], j.result, j.last_request_id)

    # ------------------------------------------------------------------ bookkeeping
    def usage(self) -> dict[str, Any]:
        u = dict(self._usage)
        u["gen_seconds"] = round(u["gen_seconds"], 2)
        return u

    def drain_logs(self) -> list[dict[str, Any]]:
        logs, self._logs = self._logs, []
        return logs


# ---------------------------------------------------------------------------- parsing helpers
def _parse_education(text: str) -> tuple[bool, Any, str | None]:
    r = parse_object(text, ("interpretation", "stance", "belief"))
    if not r.ok:
        return False, r.data or None, r.error
    stance = str(r.data.get("stance", "")).strip().lower()
    if stance not in STANCE_STATUS:
        return False, r.data, "stance must be accept, qualify or reject"
    belief = _clip(r.data.get("belief"), MAX_BELIEF_CHARS)
    if len(belief) < 3:
        return False, r.data, "belief must be a non-empty statement"
    return (
        True,
        {
            "interpretation": _clip(r.data.get("interpretation"), 400),
            "stance": stance,
            "belief": belief,
            "conviction": _clamp_int(r.data.get("conviction"), 1, 5, 3),
        },
        None,
    )


def _parse_synthesis(text: str, known: set[str]) -> tuple[bool, Any, str | None]:
    r = parse_object(text, ("outlook",))
    if not r.ok:
        return False, r.data or None, r.error
    outlook = _clip(r.data.get("outlook"), MAX_BELIEF_CHARS)
    if len(outlook) < 3:
        return False, r.data, "outlook must be a non-empty statement"
    based = r.data.get("based_on") or []
    based_ids = sorted({str(b) for b in based if str(b) in known}) if isinstance(based, list) else []
    return True, {"outlook": outlook, "based_on": based_ids}, None


def _parse_reflection(text: str, memory_ids: set[str], belief_ids: set[str]) -> tuple[bool, Any, str | None]:
    r = parse_object(text, ("insights",))
    if not r.ok:
        return False, r.data or None, r.error
    d = r.data

    def evid(x: Any) -> list[str]:
        return sorted({str(e) for e in x if str(e) in memory_ids}) if isinstance(x, list) else []

    insights = []
    for it in (d.get("insights") or [])[:3] if isinstance(d.get("insights"), list) else []:
        if isinstance(it, dict):
            t = _clip(it.get("text"), MAX_INSIGHT_CHARS)
            if len(t) >= 3:
                insights.append(
                    {
                        "text": t,
                        "importance": _clamp_int(it.get("importance"), 1, 10, 5),
                        "evidence": evid(it.get("evidence")),
                    }
                )
        elif isinstance(it, str) and len(it.strip()) >= 3:
            insights.append({"text": _clip(it, MAX_INSIGHT_CHARS), "importance": 5, "evidence": []})
    if not insights:
        return False, d, "give at least one insight with a 'text' field"
    updates = []
    seen: set[str] = set()
    for u in (d.get("belief_updates") or [])[:3] if isinstance(d.get("belief_updates"), list) else []:
        if not isinstance(u, dict):
            continue
        bid = str(u.get("belief_id", ""))
        status = str(u.get("status", "")).strip().lower()
        if bid not in belief_ids or bid in seen or status not in BELIEF_STATUSES:
            continue
        seen.add(bid)
        updates.append(
            {
                "belief_id": bid,
                "status": status,
                "statement": _clip(u.get("statement"), MAX_BELIEF_CHARS),
                "reason": _clip(u.get("reason"), 300),
                "evidence": evid(u.get("evidence")),
            }
        )
    new = []
    for nb in (d.get("new_beliefs") or [])[:2] if isinstance(d.get("new_beliefs"), list) else []:
        if isinstance(nb, dict):
            s = _clip(nb.get("statement"), MAX_BELIEF_CHARS)
            if len(s) >= 3:
                new.append({"statement": s, "evidence": evid(nb.get("evidence"))})
    return True, {"insights": insights, "belief_updates": updates, "new_beliefs": new}, None


# ---------------------------------------------------------------------------- state effects (events only)
def _apply_education(
    sim: SocietySimulation, agent: Agent, res: dict[str, Any], meta: dict[str, Any], ref: str | None
) -> None:
    pid = meta["passage"]
    excerpt = _clip(meta["excerpt"], 180)
    verb = {"accept": "I accept it", "qualify": "I accept it only in part", "reject": "I do not accept it"}[
        res["stance"]
    ]
    sim.remember(
        agent.id,
        "education",
        f'Before we set out I reflected on a teaching handed down to me: "{excerpt}…" '
        f"I took it to mean: {res['interpretation']} {verb}.",
        7,
        [f"passage:{pid}"],
    )
    belief = {
        "id": agent.next_id("b"),
        "statement": res["belief"],
        "status": STANCE_STATUS[res["stance"]],
        "origin": "education",
        "created_tick": sim.state.tick,
        "sources": [pid],
        "supporting": [],
        "contradicting": [],
        "conviction": res["conviction"],
        "revisions": [],
    }
    sim.emit(
        "belief_formed",
        {"belief": belief, "stance": res["stance"], "passage": pid, "inference_ref": ref},
        actor=agent.id,
    )


def _apply_synthesis(sim: SocietySimulation, agent: Agent, res: dict[str, Any], ref: str | None) -> None:
    sources = sorted({s for bid in res["based_on"] for s in agent.beliefs[bid].sources})
    sim.remember(
        agent.id,
        "education",
        f"As we set out, what matters most to me: {res['outlook']}",
        8,
        [f"belief:{b}" for b in res["based_on"]],
    )
    belief = {
        "id": agent.next_id("b"),
        "statement": res["outlook"],
        "status": "accepted",
        "origin": "education",
        "created_tick": sim.state.tick,
        "sources": sources,
        "supporting": [],
        "contradicting": [],
        "conviction": None,
        "revisions": [],
    }
    sim.emit("belief_formed", {"belief": belief, "synthesis_of": res["based_on"], "inference_ref": ref}, actor=agent.id)


def _apply_reflection(sim: SocietySimulation, agent: Agent, res: dict[str, Any], ref: str | None) -> None:
    for ins in res["insights"]:
        sim.remember(agent.id, "reflection", ins["text"], ins["importance"], [f"memory:{e}" for e in ins["evidence"]])
    for u in res["belief_updates"]:
        b = agent.beliefs.get(u["belief_id"])
        if b is None or b.status == "abandoned":
            continue
        changed = u["status"] != b.status or (u["statement"] and u["statement"] != b.statement)
        if not changed and not u["evidence"]:
            continue
        against = u["status"] in ("rejected", "abandoned")
        sim.emit(
            "belief_revised",
            {
                "belief_id": b.id,
                "status": u["status"],
                "statement": u["statement"] or None,
                "reason": u["reason"],
                "supporting": [] if against else u["evidence"],
                "contradicting": u["evidence"] if against else [],
                "inference_ref": ref,
            },
            actor=agent.id,
        )
    for nb in res["new_beliefs"]:
        belief = {
            "id": agent.next_id("b"),
            "statement": nb["statement"],
            "status": "accepted",
            "origin": "reflection",
            "created_tick": sim.state.tick,
            "sources": [],
            "supporting": nb["evidence"],
            "contradicting": [],
            "conviction": None,
            "revisions": [],
        }
        sim.emit("belief_formed", {"belief": belief, "inference_ref": ref}, actor=agent.id)
