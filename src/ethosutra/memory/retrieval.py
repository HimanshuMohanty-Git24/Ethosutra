"""Bounded, agent-scoped memory and belief retrieval.

Agents never receive their full life history in a prompt. Retrieval combines
(Generative Agents-style) recency, importance and relevance, using integer
arithmetic so prompt construction is identical on every platform:

    score = recency + 100 * importance + relevance
    recency   = 1000 * H / (H + hours_since)          (hyperbolic decay, H = 24 h)
    relevance = min(1000, 250 * |query tokens ∩ memory tokens|)

A few most-recent memories are always included for continuity. Retrieval only
reads the requesting agent's own memories (scope isolation, MasterPrompt §20);
the same limits apply to every agent in every society.
"""

from __future__ import annotations

import re
from collections.abc import Iterable

from ethosutra.simulation.state import Agent, Belief, Memory

_TOKEN = re.compile(r"[a-z][a-z']+")
STOPWORDS = frozenset(
    [
        "the",
        "a",
        "an",
        "and",
        "or",
        "but",
        "of",
        "to",
        "in",
        "on",
        "at",
        "for",
        "with",
        "by",
        "from",
        "as",
        "is",
        "are",
        "was",
        "were",
        "be",
        "been",
        "it",
        "its",
        "this",
        "that",
        "these",
        "those",
        "i",
        "me",
        "my",
        "we",
        "our",
        "you",
        "your",
        "he",
        "she",
        "they",
        "them",
        "their",
        "his",
        "her",
        "him",
        "not",
        "no",
        "so",
        "if",
        "then",
        "than",
        "there",
        "here",
        "what",
        "which",
        "who",
        "whom",
        "when",
        "where",
        "why",
        "how",
        "all",
        "any",
        "some",
        "can",
        "could",
        "would",
        "should",
        "will",
        "just",
        "also",
        "into",
        "over",
        "about",
        "have",
        "has",
        "had",
        "do",
        "does",
        "did",
        "very",
        "more",
        "most",
        "much",
        "many",
        "one",
        "two",
        "said",
    ]
)
RECENCY_HALF = 24


def tokens(text: str) -> set[str]:
    return {t for t in _TOKEN.findall(text.lower()) if t not in STOPWORDS and len(t) > 2}


def _score(m: Memory, now: int, query: set[str]) -> int:
    hours = max(0, now - m.tick)
    recency = 1000 * RECENCY_HALF // (RECENCY_HALF + hours)
    relevance = min(1000, 250 * len(query & tokens(m.text))) if query else 0
    return recency + 100 * m.importance + relevance


def retrieve_memories(
    agent: Agent, now: int, query_text: str, k: int, *, always_recent: int = 4, exclude_kinds: Iterable[str] = ()
) -> list[Memory]:
    if k <= 0:
        return []
    excluded = set(exclude_kinds)
    pool = [m for m in agent.memories if m.kind not in excluded]
    if not pool:
        return []
    recent = pool[-always_recent:] if always_recent else []
    recent_ids = {m.id for m in recent}
    query = tokens(query_text)
    rest = [m for m in pool if m.id not in recent_ids]
    rest.sort(key=lambda m: (-_score(m, now, query), -m.tick, m.id))
    chosen = rest[: max(0, k - len(recent))] + recent
    chosen.sort(key=lambda m: (m.tick, m.id))
    return chosen


def retrieve_beliefs(agent: Agent, query_text: str, k: int) -> list[Belief]:
    """Select ``k`` beliefs (fixed budget for every agent) by relevance, then recency of revision."""
    if k <= 0:
        return []
    pool = [b for b in agent.beliefs.values() if b.status != "abandoned"]
    query = tokens(query_text)

    def key(b: Belief) -> tuple[int, int, str]:
        rel = len(query & tokens(b.statement))
        last = b.revisions[-1]["tick"] if b.revisions else b.created_tick
        return (-rel, -last, b.id)

    pool.sort(key=key)
    return pool[:k]


def memories_since(agent: Agent, since_tick: int, limit: int) -> list[Memory]:
    """Memories since ``since_tick`` (for reflection), keeping the most important when over budget."""
    recent = [m for m in agent.memories if m.tick >= since_tick and m.kind != "reflection"]
    if len(recent) <= limit:
        return recent
    top = sorted(recent, key=lambda m: (-m.importance, -m.tick, m.id))[:limit]
    return sorted(top, key=lambda m: (m.tick, m.id))
