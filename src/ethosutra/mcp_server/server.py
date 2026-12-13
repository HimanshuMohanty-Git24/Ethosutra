"""Ethosutra MCP server over stdio, bound to one decision ticket.

Started by the orchestrator, never by the model::

    python -m ethosutra.mcp_server --ticket <run>/mcp/<decision>.json

The server represents the simulated universe as seen by one individual at one moment. It offers the
agent-facing tools below and nothing else: no database queries, files, global metrics, code execution or
world administration. Every answer comes from the ticket (see ``tickets``); the only write is
``submit_plan``, validated exactly as a direct reply. Loopback/stdio only; never exposed publicly.
"""

from __future__ import annotations

import argparse
from collections.abc import Callable
from pathlib import Path
from typing import Any

from ethosutra.mcp_server.tickets import TicketError, TicketSession


def build_server(ticket_path: Path) -> Any:
    """An ``MCPServer`` (official SDK, mcp >= 2) whose tools answer from one decision ticket."""
    from mcp.server.mcpserver import MCPServer  # noqa: PLC0415  (optional dependency)
    from mcp.server.mcpserver.exceptions import ToolError  # noqa: PLC0415

    session = TicketSession(ticket_path)
    app = MCPServer(
        "ethosutra",
        instructions=(
            "You are one individual in a simulated world. Read your situation with observe, then submit one "
            "plan with submit_plan, quoting the decision_id and state_version you were given."
        ),
    )

    def guarded(fn: Callable[..., dict[str, Any]], *args: Any) -> dict[str, Any]:
        try:
            return fn(*args)
        except TicketError as exc:  # an anticipated refusal: the model reads the reason
            raise ToolError(str(exc)) from exc

    @app.tool()
    def observe() -> dict[str, Any]:
        """Your current situation: time, body, surroundings, people nearby, messages, and the decision ids."""
        return guarded(session.observe)

    @app.tool()
    def get_self() -> dict[str, Any]:
        """Your own state and the beliefs you hold."""
        return guarded(session.get_self)

    @app.tool()
    def recall(query: str, k: int = 8) -> dict[str, Any]:
        """Search your own memories (most relevant first)."""
        return guarded(session.recall, query, k)

    @app.tool()
    def get_available_actions() -> dict[str, Any]:
        """The actions you can propose, the reply schema, and the rules of the world."""
        return guarded(session.get_available_actions)

    @app.tool()
    def get_relationships() -> dict[str, Any]:
        """Your history with the people you have met."""
        return guarded(session.get_relationships)

    @app.tool()
    def get_commitments() -> dict[str, Any]:
        """Your groups, current plan, routine and unanswered messages or offers."""
        return guarded(session.get_commitments)

    @app.tool()
    def submit_plan(decision_id: str, state_version: str, reply: dict[str, Any]) -> dict[str, Any]:
        """Submit your decision once: {thought, goal, continue_current, plan[, routine]}."""
        return guarded(session.submit_plan, decision_id, state_version, reply)

    @app.tool()
    def get_action_outcome(decision_id: str) -> dict[str, Any]:
        """What happened to the plan you submitted for this decision."""
        return guarded(session.get_action_outcome, decision_id)

    return app


def main() -> None:
    ap = argparse.ArgumentParser(prog="python -m ethosutra.mcp_server", description=__doc__)
    ap.add_argument("--ticket", required=True, type=Path, help="decision ticket written by the orchestrator")
    args = ap.parse_args()
    build_server(args.ticket).run("stdio")
