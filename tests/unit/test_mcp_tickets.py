"""Ethosutra MCP integrity: agent-scoped answers, schema validation, no global state, stale handling."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Any

import pytest

from ethosutra.cognition.parsing import parse_decision
from ethosutra.mcp_server.tickets import (
    TicketError,
    TicketSession,
    collect_submission,
    issue_ticket,
    record_outcome,
    revoke,
)
from ethosutra.simulation.engine import SocietySimulation
from ethosutra.simulation.state import Memory
from tests.conftest import make_sim, run_mock

GOOD = {"thought": "I am thirsty.", "goal": "drink", "continue_current": False, "plan": [{"type": "drink"}]}


@pytest.fixture
def sims() -> tuple[SocietySimulation, SocietySimulation]:
    a, _ = make_sim(n=3, society="society-1")
    b, _ = make_sim(n=3, society="society-2", slot=1)
    run_mock(a, 5)
    run_mock(b, 5)
    # private memories that must never cross individuals or societies
    ag = sorted(a.state.agents)
    a.state.agents[ag[1]].memories.append(Memory("m-secret-a", 4, "event", "SECRET-OTHER-AGENT", 9, []))
    b.state.agents[sorted(b.state.agents)[0]].memories.append(
        Memory("m-secret-b", 4, "event", "SECRET-OTHER-SOCIETY", 9, [])
    )
    return a, b


def _ticket(tmp_path: Path, sim: SocietySimulation, **kw: Any) -> tuple[Path, str]:
    aid = sorted(sim.state.agents)[0]
    p = tmp_path / "mcp" / "d1.json"
    issue_ticket(p, sim.state, aid, sim.rules, run_id="r", universe="T", decision_id="d1", sseq=42, **kw)
    return p, aid


def test_ticket_is_scoped_to_one_individual(tmp_path: Path, sims: tuple[SocietySimulation, SocietySimulation]) -> None:
    a, _ = sims
    p, aid = _ticket(tmp_path, a)
    raw = p.read_text(encoding="utf-8")
    assert "SECRET-OTHER-AGENT" not in raw and "SECRET-OTHER-SOCIETY" not in raw
    for t in ("stoic", "dharmic", "buddhist", "confucian", "machiavellian", "treatment"):
        assert t not in raw.lower()
    s = TicketSession(p)
    assert s.get_self()["self"]["id"] == aid
    assert all("SECRET" not in m["text"] for m in s.recall("secret", 20)["memories"])
    assert s.observe()["state_version"] == f"{a.state.tick}:42"


def test_tools_take_no_identity_and_reject_other_decisions(
    tmp_path: Path, sims: tuple[SocietySimulation, SocietySimulation]
) -> None:
    p, _ = _ticket(tmp_path, sims[0])
    s = TicketSession(p)
    v = s.t.state_version
    with pytest.raises(TicketError, match="unknown decision"):
        s.submit_plan("d2", v, GOOD)
    with pytest.raises(TicketError, match="stale"):
        s.submit_plan("d1", "0:0", GOOD)
    with pytest.raises(TicketError, match="unknown decision"):
        s.get_action_outcome("d-other")


def test_submission_is_validated_like_a_direct_reply(
    tmp_path: Path, sims: tuple[SocietySimulation, SocietySimulation]
) -> None:
    p, _ = _ticket(tmp_path, sims[0])
    s = TicketSession(p)
    v = s.t.state_version
    bad = s.submit_plan("d1", v, {"thought": "x", "goal": "y", "continue_current": False, "plan": [{"type": "fly"}]})
    assert bad["accepted"] is False and bad["errors"]
    assert collect_submission(p) is None
    ok = s.submit_plan("d1", v, GOOD)
    assert ok == {"accepted": True, "steps": ["drink"], "warnings": []}
    text = collect_submission(p)
    assert text is not None
    assert parse_decision(text).plan == parse_decision(json.dumps(GOOD)).plan  # same path as direct replies
    with pytest.raises(TicketError, match="already submitted"):
        s.submit_plan("d1", v, GOOD)
    assert s.get_action_outcome("d1")["status"] == "pending"
    record_outcome(p, {"started": "drink"})
    assert s.get_action_outcome("d1") == {"decision_id": "d1", "status": "applied", "started": "drink"}


def test_revoked_and_expired_tickets_refuse(tmp_path: Path, sims: tuple[SocietySimulation, SocietySimulation]) -> None:
    p, _ = _ticket(tmp_path, sims[0], now=1000.0, ttl_s=60.0)
    late = TicketSession(p, clock=lambda: 1061.0)
    with pytest.raises(TicketError, match="expired"):
        late.submit_plan("d1", late.t.state_version, GOOD)
    s = TicketSession(p, clock=lambda: 1001.0)
    revoke(p, "tick advanced")
    with pytest.raises(TicketError, match="closed"):
        s.submit_plan("d1", s.t.state_version, GOOD)


def test_available_actions_expose_vocabulary_not_state(
    tmp_path: Path, sims: tuple[SocietySimulation, SocietySimulation]
) -> None:
    p, _ = _ticket(tmp_path, sims[0])
    acts = TicketSession(p).get_available_actions()
    assert "drink" in acts["actions"] and acts["reply_schema"]["type"] == "object"
    assert acts["max_plan_steps"] == 4


def test_mcp_server_lists_only_scoped_tools(tmp_path: Path, sims: tuple[SocietySimulation, SocietySimulation]) -> None:
    pytest.importorskip("mcp.server.mcpserver")
    from mcp.server.mcpserver.exceptions import ToolError

    from ethosutra.mcp_server.server import build_server

    p, _ = _ticket(tmp_path, sims[0])
    app = build_server(p)
    tools = {t.name: t for t in asyncio.run(app.list_tools())}
    assert set(tools) == {
        "observe",
        "get_self",
        "recall",
        "get_available_actions",
        "get_relationships",
        "get_commitments",
        "submit_plan",
        "get_action_outcome",
    }
    for t in tools.values():  # identity is never a tool argument
        props = set((t.input_schema or {}).get("properties", {}))
        assert not props & {"agent", "agent_id", "society", "society_id", "run_id"}
    with pytest.raises(ToolError, match="stale"):
        asyncio.run(app.call_tool("submit_plan", {"decision_id": "d1", "state_version": "0:0", "reply": GOOD}))
    v = TicketSession(p).t.state_version
    out = asyncio.run(app.call_tool("submit_plan", {"decision_id": "d1", "state_version": v, "reply": GOOD}))
    assert not out.is_error and "accepted" in json.dumps(out.model_dump(mode="json"), default=str)
    assert collect_submission(p) is not None
