"""Bounded institutional grammar.

Groups are governed by a small declarative vocabulary instead of generated
code. Only the rules below have *operational* consequences enforced by the
engine; free-text norms (``norm:<label>``) are recorded and shown to members
but are deliberately **not** enforced, separating proposed/authorized rules
from actual behaviour and from valid enforcement (MasterPrompt §22).

Operational rules
-----------------
admission        open | invitation | vote
decision_rule    majority | supermajority | unanimity | leader
leader_role      role title whose holder decides when decision_rule = leader
store_access     any_member | by_proposal | role:<title>
proposal_hours   24 | 48 | 72   (how long proposals stay open)

Limitations (documented in docs/simulation/institutions.md): no taxation,
no automatic sanctions, no courts, no inter-group treaties; enforcement is
limited to membership (admit/expel), store access and allocations.
"""

from __future__ import annotations

import re
from typing import Any

from ethosutra.simulation.state import Group, Proposal, SocietyState

OPERATIONAL_RULES: dict[str, tuple[str, ...] | None] = {
    "admission": ("open", "invitation", "vote"),
    "decision_rule": ("majority", "supermajority", "unanimity", "leader"),
    "leader_role": None,  # free short title
    "store_access": None,  # validated by pattern
    "proposal_hours": ("24", "48", "72"),
}
DEFAULT_RULES: dict[str, str] = {
    "admission": "open",
    "decision_rule": "majority",
    "leader_role": "leader",
    "store_access": "any_member",
    "proposal_hours": "48",
}
NORM_PREFIX = "norm:"
_TITLE = re.compile(r"^[A-Za-z][A-Za-z \-']{0,39}$")
_NORM_LABEL = re.compile(r"^[a-z0-9_\-]{1,30}$")
MAX_NORMS = 12


def validate_rule(rule: str, value: str) -> str | None:
    """Return an error message, or None if ``rule=value`` is expressible."""
    if rule.startswith(NORM_PREFIX):
        label = rule[len(NORM_PREFIX) :]
        if not _NORM_LABEL.match(label):
            return "norm labels must be short lowercase words (e.g. norm:sharing)"
        if not value or len(value) > 200:
            return "a norm needs a description of at most 200 characters"
        return None
    if rule not in OPERATIONAL_RULES:
        allowed = ", ".join([*OPERATIONAL_RULES, "norm:<label>"])
        return f"unknown rule {rule!r}; expressible rules are: {allowed}"
    options = OPERATIONAL_RULES[rule]
    if options is not None and value not in options:
        return f"{rule} must be one of: {', '.join(options)}"
    if rule == "leader_role" and not _TITLE.match(value):
        return "role titles must be short words"
    if rule == "store_access" and not (
        value in ("any_member", "by_proposal") or (value.startswith("role:") and _TITLE.match(value[5:]))
    ):
        return "store_access must be any_member, by_proposal or role:<title>"
    return None


def validate_proposal(state: SocietyState, group: Group, p: dict[str, Any]) -> str | None:
    kind = p["kind"]
    if kind == "set_rule":
        if not p.get("rule") or p.get("value") is None:
            return "a rule proposal needs 'rule' and 'value'"
        problem = validate_rule(p["rule"], p["value"])
        if problem:
            return problem
        norms = [r for r in group.rules if r.startswith(NORM_PREFIX)]
        if p["rule"].startswith(NORM_PREFIX) and p["rule"] not in group.rules and len(norms) >= MAX_NORMS:
            return "the group already has many norms; amend an existing one"
        return None
    if kind == "assign_role":
        if not p.get("agent"):
            return "a role proposal needs 'agent'"
        if p["agent"] not in group.members:
            return "roles can only be given to members"
        role = p.get("role") or ""
        if role and not _TITLE.match(role):
            return "role titles must be short words"
        return None
    if kind in ("admit", "expel"):
        target = state.agents.get(p.get("agent") or "")
        if target is None or not target.alive:
            return "that person does not exist or has died"
        if kind == "admit" and target.id in group.members:
            return "already a member"
        if kind == "expel" and target.id not in group.members:
            return "not a member"
        return None
    if kind == "allocate":
        s = state.structures.get(p.get("structure") or "")
        if s is None or s.owner_group != group.id:
            return "allocations must come from a storehouse owned by the group"
        if not p.get("item") or not p.get("amount"):
            return "an allocation needs 'item' and 'amount'"
        target = state.agents.get(p.get("agent") or "")
        if target is None or not target.alive:
            return "an allocation needs a living recipient ('agent')"
        return None
    if kind == "dissolve":
        return None
    if kind == "custom":
        if not p.get("text"):
            return "a proposal needs text"
        return None
    return f"unknown proposal kind {kind!r}"


def proposal_payload(p: dict[str, Any]) -> dict[str, Any]:
    keys = {
        "set_rule": ("rule", "value"),
        "assign_role": ("agent", "role"),
        "admit": ("agent",),
        "expel": ("agent",),
        "allocate": ("structure", "item", "amount", "agent"),
        "dissolve": (),
        "custom": (),
    }[p["kind"]]
    out = {k: p.get(k) for k in keys}
    if p["kind"] == "assign_role":
        out["role"] = out.get("role") or ""
    return out


def tally(state: SocietyState, group: Group, prop: Proposal) -> str | None:
    """Return 'adopted' / 'rejected' once decided under the group's rule, else None."""
    members = [m for m in group.members if m in state.agents and state.agents[m].alive]
    n = len(members)
    if n == 0:
        return "rejected"
    yes = sum(1 for m in members if prop.votes.get(m) == "yes")
    no = sum(1 for m in members if prop.votes.get(m) == "no")
    rule = group.rules.get("decision_rule", "majority")
    if rule == "leader":
        title = group.rules.get("leader_role", "leader").lower()
        leaders = [m for m in members if group.roles.get(m, "").lower() == title]
        if leaders:
            leader = sorted(leaders)[0]
            v = prop.votes.get(leader)
            return None if v is None else ("adopted" if v == "yes" else "rejected")
        rule = "majority"  # documented fallback when no leader holds the role
    if rule == "majority":
        if yes * 2 > n:
            return "adopted"
        if no * 2 >= n:
            return "rejected"
        return None
    if rule == "supermajority":
        if yes * 3 >= n * 2:
            return "adopted"
        if no * 3 > n:
            return "rejected"
        return None
    if rule == "unanimity":
        if no > 0:
            return "rejected"
        if yes == n:
            return "adopted"
        return None
    return None


def describe_rules(group: Group) -> list[str]:
    lines = []
    for k in sorted(group.rules):
        lines.append(f"{k} = {group.rules[k]}")
    return lines
