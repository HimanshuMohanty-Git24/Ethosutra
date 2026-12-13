"""Decision tickets: the only thing the Ethosutra MCP server can see.

The trusted orchestrator issues one ticket per decision request. A ticket is written before the request
and holds, for exactly one individual of one society at one state version, what that individual may
know: the same system and situation prompts the direct path sends, its own observation, its own
memories and beliefs, its own relationships and commitments, and the action vocabulary. The MCP server
is started with the ticket path and has no access to the event store, other individuals, other
societies or research metrics, so the scoping is structural rather than a filter that could be bypassed.

Identity comes from the ticket, never from the model: no tool takes an agent or society id, and a
submission must quote the ticket's decision id and state version. A submission is parsed with the same
``parse_decision`` as a direct reply; the orchestrator then hands its text to the policy as the reply,
so the engine validates it exactly as any other plan. One submission per ticket; a revoked, expired or
stale ticket refuses submissions.
"""

from __future__ import annotations

import json
import os
import time
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

from ethosutra.actions.schemas import ACTION_TYPES
from ethosutra.cognition import prompts as P
from ethosutra.cognition.parsing import parse_decision
from ethosutra.cognition.perception import perceive
from ethosutra.gateway.schemas import decision_schema
from ethosutra.memory.retrieval import tokens
from ethosutra.simulation.rules import Rules
from ethosutra.simulation.state import SocietyState

TICKET_FORMAT = "ethosutra.decision-ticket/1"
DEFAULT_TTL_S = 900.0


class TicketError(Exception):
    """A request that the ticket does not allow (wrong identity, stale, revoked, already submitted)."""


@dataclass
class DecisionTicket:
    run_id: str
    universe: str | None
    society: str
    agent: str
    decision_id: str
    state_version: str  # "<tick>:<last society sseq>"
    issued_unix: float
    expires_unix: float
    system_prompt: str
    situation: str
    observation: dict[str, Any]
    self_view: dict[str, Any]
    memories: list[dict[str, Any]]
    beliefs: list[dict[str, Any]]
    relationships: dict[str, Any]
    commitments: dict[str, Any]
    busy: bool
    max_steps: int
    routines: bool
    actions: list[str] = field(default_factory=lambda: list(ACTION_TYPES))
    format: str = TICKET_FORMAT

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def issue_ticket(
    path: Path,
    state: SocietyState,
    agent_id: str,
    rules: Rules,
    *,
    run_id: str,
    universe: str | None,
    decision_id: str,
    sseq: int,
    memories_k: int = 10,
    beliefs_k: int = 3,
    max_steps: int = 4,
    routines: bool = True,
    ttl_s: float = DEFAULT_TTL_S,
    now: float | None = None,
) -> DecisionTicket:
    """Build the ticket for one decision from authoritative state and write it atomically to ``path``."""
    agent = state.agents[agent_id]
    obs = perceive(state, agent, rules).data
    user, _, _ = P.decision_prompt(obs, agent, rules, memories_k=memories_k, beliefs_k=beliefs_k, tick=state.tick)
    issued = time.time() if now is None else now
    ticket = DecisionTicket(
        run_id=run_id,
        universe=universe,
        society=state.society_id,
        agent=agent_id,
        decision_id=decision_id,
        state_version=f"{state.tick}:{sseq}",
        issued_unix=issued,
        expires_unix=issued + ttl_s,
        system_prompt=P.system_prompt(rules, routines=routines),
        situation=user,
        observation=obs,
        self_view=obs.get("self", {}),
        memories=[m.to_dict() for m in agent.memories[-60:]],
        beliefs=[b.to_dict() for _, b in sorted(agent.beliefs.items())],
        relationships={k: r.to_dict() for k, r in sorted(agent.relationships.items())},
        commitments={
            "groups": list(agent.groups),
            "plan": [dict(p) for p in agent.plan],
            "routine": dict(agent.routine) if agent.routine else None,
            "inbox": [dict(m) for m in agent.inbox],
        },
        busy=obs["self"].get("current_action") is not None,
        max_steps=max_steps,
        routines=routines,
    )
    _write_json(path, ticket.to_dict())
    return ticket


def _write_json(path: Path, obj: dict[str, Any]) -> None:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.{os.getpid()}.tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, default=str), encoding="utf-8")
    tmp.replace(path)


def submission_path(ticket_path: Path) -> Path:
    return Path(ticket_path).with_suffix(".submission.json")


def outcome_path(ticket_path: Path) -> Path:
    return Path(ticket_path).with_suffix(".outcome.json")


def revoke(ticket_path: Path, reason: str) -> None:
    """Orchestrator: the tick moved on (or the request was answered another way); refuse late submissions."""
    _write_json(Path(ticket_path).with_suffix(".revoked.json"), {"reason": reason, "unix": time.time()})


def collect_submission(ticket_path: Path) -> str | None:
    """Orchestrator: the submitted reply text (to be parsed and validated as a direct reply), if any."""
    p = submission_path(ticket_path)
    if not p.exists():
        return None
    return str(json.loads(p.read_text(encoding="utf-8"))["reply"])


def record_outcome(ticket_path: Path, outcome: dict[str, Any]) -> None:
    """Orchestrator: what the engine did with the submitted plan (for ``get_action_outcome``)."""
    _write_json(outcome_path(ticket_path), outcome)


class TicketSession:
    """The agent-facing operations, all answered from one ticket (used by the MCP server's tools)."""

    def __init__(self, ticket_path: Path, *, clock: Any = time.time) -> None:
        self.path = Path(ticket_path)
        data = json.loads(self.path.read_text(encoding="utf-8"))
        if data.get("format") != TICKET_FORMAT:
            raise TicketError(f"unsupported ticket format {data.get('format')!r}")
        self.t = DecisionTicket(**data)
        self.clock = clock

    # -- reads ---------------------------------------------------------------------------------------------
    def identity(self) -> dict[str, Any]:
        t = self.t
        return {"decision_id": t.decision_id, "state_version": t.state_version, "you": t.self_view.get("name")}

    def observe(self) -> dict[str, Any]:
        return {**self.identity(), "situation": self.t.situation, "observation": self.t.observation}

    def get_self(self) -> dict[str, Any]:
        return {**self.identity(), "self": self.t.self_view, "beliefs": self.t.beliefs}

    def recall(self, query: str, k: int = 8) -> dict[str, Any]:
        """Own memories only, ranked by word overlap with ``query`` and then recency."""
        q = tokens(query or "")
        k = max(1, min(int(k), 20))
        ranked = sorted(
            self.t.memories,
            key=lambda m: (-len(q & tokens(str(m.get("text", "")))), -int(m.get("tick", 0)), str(m.get("id"))),
        )
        return {**self.identity(), "memories": ranked[:k]}

    def get_available_actions(self) -> dict[str, Any]:
        return {
            **self.identity(),
            "actions": self.t.actions,
            "max_plan_steps": self.t.max_steps,
            "routines_allowed": self.t.routines,
            "reply_schema": decision_schema(routines=self.t.routines),
            "rules": self.t.system_prompt,
        }

    def get_relationships(self) -> dict[str, Any]:
        return {**self.identity(), "relationships": self.t.relationships}

    def get_commitments(self) -> dict[str, Any]:
        return {**self.identity(), **self.t.commitments}

    def get_action_outcome(self, decision_id: str) -> dict[str, Any]:
        self._check_identity(decision_id, self.t.state_version)
        p = outcome_path(self.path)
        if not p.exists():
            return {"decision_id": decision_id, "status": "pending"}
        return {"decision_id": decision_id, "status": "applied", **json.loads(p.read_text(encoding="utf-8"))}

    # -- the one write --------------------------------------------------------------------------------------
    def submit_plan(self, decision_id: str, state_version: str, reply: dict[str, Any]) -> dict[str, Any]:
        """Submit this decision's reply (``thought``, ``goal``, ``continue_current``, ``plan``, optional
        ``routine``). Accepted once, if it parses exactly as a direct reply would; the engine still
        validates every step when it starts."""
        self._check_identity(decision_id, state_version)
        if Path(self.path).with_suffix(".revoked.json").exists():
            raise TicketError("this decision is closed (the simulation has moved on)")
        if self.clock() > self.t.expires_unix:
            raise TicketError("this decision has expired")
        if submission_path(self.path).exists():
            raise TicketError("a plan was already submitted for this decision")
        if not isinstance(reply, dict):
            raise TicketError("reply must be a JSON object")
        text = json.dumps(reply, ensure_ascii=False)
        pd = parse_decision(text, max_steps=self.t.max_steps, busy=self.t.busy, routines=self.t.routines)
        if not pd.ok:
            return {"accepted": False, "errors": pd.errors}
        _write_json(submission_path(self.path), {"decision_id": decision_id, "reply": text, "unix": self.clock()})
        return {"accepted": True, "steps": [s.get("type") for s in pd.plan], "warnings": pd.errors}

    def _check_identity(self, decision_id: str, state_version: str) -> None:
        if decision_id != self.t.decision_id:
            raise TicketError("unknown decision id for this session")
        if state_version != self.t.state_version:
            raise TicketError(f"stale state version {state_version!r}; current is {self.t.state_version!r}")
