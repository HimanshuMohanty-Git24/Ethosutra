"""Agent-authored personal policies (MasterPromptV3 §10).

External deliberation writes a *durable, declarative* policy instead of choosing basic actions; the local
cognitive layers execute it. The schema is bounded and validated; it is data, never code. Every numeric or
enumerated field has an operational consequence in the engine (where is listed in
docs/simulation/v3-cognition.md). Of the free-text fields, goals and commitments are carried into the person's
later prompts, and up to two commitments of a household head are part of the state Laya reads when that
household responds to a dispute (so they can shape the chosen conflict response where Laya acts). All of them
(with the rationale) are shown in the observatory as agent-generated text. No other engine rule reads them.

The vocabulary is identical for every society and names generic human concerns; it never names a
tradition. It still shapes what is cheap to express, which is a documented limitation.
"""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

from ethosutra.core.rng import stream

PRIORITIES: tuple[str, ...] = (
    "security",  # food and material reserves for one's household
    "family",  # time with and provision for one's own children and partner
    "community",  # contributions to neighbours and shared projects
    "knowledge",  # study, research, teaching
    "craft",  # making tools and goods; wealth
    "exploration",  # scouting new land and, later, other peoples
    "status",  # influence, leadership, reputation
    "leisure",  # rest
    "devotion",  # ritual, reflection, contemplation, shared observance
)
CONFLICT_STYLES = ("negotiate", "mediate", "avoid", "assert", "retaliate")
AUTHORITY = ("egalitarian", "consensus", "merit", "seniority", "hereditary", "strong_leader")
RECONSIDER = (
    "famine",
    "migration",
    "new_institution",
    "conflict",
    "leadership",
    "decade",
)
POLICY_VERSION = 1


class PersonalPolicy(BaseModel):
    model_config = ConfigDict(extra="forbid")

    long_term_goals: list[str] = Field(default_factory=list, max_length=3)
    priorities: dict[str, int]
    food_reserve_days: int = Field(..., ge=0, le=180)
    share_kin: int = Field(..., ge=0, le=10)
    share_neighbors: int = Field(..., ge=0, le=10)
    share_strangers: int = Field(..., ge=0, le=10)
    reciprocity: bool
    risk_tolerance: int = Field(..., ge=0, le=10)
    trust_default: int = Field(..., ge=0, le=10)
    honesty: int = Field(..., ge=0, le=10)
    conflict_style: str
    authority_preference: str
    seek_partner: bool
    teaching_willingness: int = Field(..., ge=0, le=10)
    institution_building: int = Field(..., ge=0, le=10)
    learning_objectives: list[str] = Field(default_factory=list, max_length=3)
    commitments: list[str] = Field(default_factory=list, max_length=3)
    reconsider_when: list[str] = Field(default_factory=list, max_length=4)
    rationale: str = Field("", max_length=600)

    @field_validator("priorities")
    @classmethod
    def _prio(cls, v: dict[str, int]) -> dict[str, int]:
        if set(v) != set(PRIORITIES):
            raise ValueError(f"priorities must have exactly these keys: {list(PRIORITIES)}")
        for k, x in v.items():
            if not isinstance(x, int) or not 0 <= x <= 10:
                raise ValueError(f"priority {k} must be an integer 0..10")
        return {k: v[k] for k in PRIORITIES}

    @field_validator("conflict_style")
    @classmethod
    def _cs(cls, v: str) -> str:
        if v not in CONFLICT_STYLES:
            raise ValueError(f"conflict_style must be one of {CONFLICT_STYLES}")
        return v

    @field_validator("authority_preference")
    @classmethod
    def _ap(cls, v: str) -> str:
        if v not in AUTHORITY:
            raise ValueError(f"authority_preference must be one of {AUTHORITY}")
        return v

    @field_validator("reconsider_when")
    @classmethod
    def _rw(cls, v: list[str]) -> list[str]:
        bad = [x for x in v if x not in RECONSIDER]
        if bad:
            raise ValueError(f"unknown reconsider_when entries {bad}; allowed {RECONSIDER}")
        return sorted(set(v))

    @field_validator("long_term_goals", "commitments")
    @classmethod
    def _texts(cls, v: list[str]) -> list[str]:
        return [str(x).strip()[:200] for x in v if str(x).strip()]


def validate_policy(data: Any, known_objectives: set[str]) -> tuple[dict[str, Any] | None, str | None]:
    """Validate an untrusted policy; unknown learning objectives are dropped (recorded), never invented."""
    try:
        pol = PersonalPolicy.model_validate(data)
    except ValidationError as exc:
        return None, str(exc)[:800]
    d = pol.model_dump()
    d["learning_objectives"] = [x for x in d["learning_objectives"] if x in known_objectives]
    d["v"] = POLICY_VERSION
    return d, None


def trait_default_policy(traits: dict[str, int], seed: int, pid: str) -> dict[str, Any]:
    """Neutral starting policy derived only from temperament (identical rule in every society).

    Used for local-only and mock runs, and for anyone who has never formed or learned a policy. It is a
    documented researcher-authored baseline, not a model of any tradition.
    """
    g = stream(seed, "default-policy", pid)

    def j(base: int) -> int:
        return max(0, min(10, base + int(g.integers(-1, 2))))

    o, c, e, a, n = (
        traits[k] for k in ("openness", "conscientiousness", "extraversion", "agreeableness", "neuroticism")
    )
    prio = {
        "security": j(3 + (c + n) // 40),
        "family": j(5 + a // 50),
        "community": j(2 + (a + e) // 40),
        "knowledge": j(1 + o // 15),
        "craft": j(2 + c // 25),
        "exploration": j(o // 15),
        "status": j(e // 15),
        "leisure": j(3),
        "devotion": j(3),
    }
    return {
        "long_term_goals": [],
        "priorities": prio,
        "food_reserve_days": 20 + (c + n) // 10,
        "share_kin": j(5 + a // 33),
        "share_neighbors": j(2 + a // 25),
        "share_strangers": j(a // 25),
        "reciprocity": a < 50,
        "risk_tolerance": j(o // 20 + (100 - n) // 33),
        "trust_default": j(a // 12),
        "honesty": j(6 + a // 50),
        "conflict_style": CONFLICT_STYLES[min(4, (100 - a) // 22)],
        "authority_preference": "consensus",
        "seek_partner": True,
        "teaching_willingness": j(3 + (a + e) // 40),
        "institution_building": j((a + e) // 25),
        "learning_objectives": [],
        "commitments": [],
        "reconsider_when": ["famine"],
        "rationale": "",
        "v": POLICY_VERSION,
    }


def blend(policies: list[dict[str, Any]]) -> dict[str, Any]:
    """Household policy: integer means of numeric fields, majority for enums/booleans (ties: first, i.e. eldest)."""
    if not policies:
        raise ValueError("no policies to blend")
    if len(policies) == 1:
        return policies[0]
    n = len(policies)
    out: dict[str, Any] = {"priorities": {k: sum(p["priorities"][k] for p in policies) // n for k in PRIORITIES}}
    for k in (
        "food_reserve_days",
        "share_kin",
        "share_neighbors",
        "share_strangers",
        "risk_tolerance",
        "trust_default",
        "honesty",
        "teaching_willingness",
        "institution_building",
    ):
        out[k] = sum(int(p[k]) for p in policies) // n
    for k in ("conflict_style", "authority_preference", "reciprocity", "seek_partner"):
        votes: dict[Any, int] = {}
        for p in policies:
            votes[p[k]] = votes.get(p[k], 0) + 1
        best = max(votes.values())
        out[k] = next(p[k] for p in policies if votes[p[k]] == best)
    objs: list[str] = []
    for p in policies:
        for x in p.get("learning_objectives", []):
            if x not in objs:
                objs.append(x)
    out["learning_objectives"] = objs[:3]
    return out


def imitate(model: dict[str, Any], seed: int, pid: str, t: int) -> dict[str, Any]:
    """Cultural learning of a practice: copy a role model's policy with small seeded variation."""
    g = stream(seed, "imitate", pid, t)
    out = {k: (dict(v) if isinstance(v, dict) else list(v) if isinstance(v, list) else v) for k, v in model.items()}

    def wiggle(x: int, hi: int) -> int:
        r = int(g.integers(0, 10))
        return max(0, min(hi, x + (1 if r == 0 else -1 if r == 1 else 0)))

    # Drawn in the fixed PRIORITIES order, never the dict's own order: a checkpoint stores the keys sorted while
    # a running world keeps the engine's order, and the draws must land on the same priorities either way.
    prio = model["priorities"]
    order = [k for k in PRIORITIES if k in prio] + sorted(k for k in prio if k not in PRIORITIES)
    out["priorities"] = {k: wiggle(int(prio[k]), 10) for k in order}
    for k in (
        "share_kin",
        "share_neighbors",
        "share_strangers",
        "risk_tolerance",
        "trust_default",
        "honesty",
        "teaching_willingness",
        "institution_building",
    ):
        out[k] = wiggle(int(model[k]), 10)
    out["food_reserve_days"] = max(0, min(180, int(model["food_reserve_days"]) + int(g.integers(-3, 4))))
    out["rationale"] = ""
    return out
