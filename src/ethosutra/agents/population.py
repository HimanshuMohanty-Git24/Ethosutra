"""Matched founding populations.

``generate_founders`` depends only on (population seed, size, rules, spawn), so
the same founders — identical names, ages, sexes, personalities, skills,
health and possessions — are cloned into every society. Treatment never
influences any founder attribute (MasterPrompt §6, §13).

Names are invented from neutral syllables to avoid cueing any real culture
(and therefore any treatment); identical names appear in every society.
"""

from __future__ import annotations

from typing import Any

from ethosutra.core.rng import stream
from ethosutra.simulation.rules import Rules
from ethosutra.simulation.state import ITEMS, PERSONALITY_TRAITS, SKILLS

_ONSETS = ("b", "d", "f", "k", "l", "m", "n", "p", "r", "s", "t", "v", "z", "h", "")
_VOWELS = ("a", "e", "i", "o", "u")
_CODAS = ("", "", "", "n", "r", "l", "s")


def _name(gen: Any, taken: set[str]) -> str:
    for _ in range(1000):
        syllables = int(gen.integers(2, 4))
        parts = []
        for i in range(syllables):
            onset = _ONSETS[int(gen.integers(0, len(_ONSETS)))]
            if i == 0 and not onset:
                onset = "t"
            parts.append(onset + _VOWELS[int(gen.integers(0, len(_VOWELS)))])
        name = "".join(parts) + _CODAS[int(gen.integers(0, len(_CODAS)))]
        name = name.capitalize()
        if 3 <= len(name) <= 9 and name not in taken:
            taken.add(name)
            return name
    raise RuntimeError("could not generate a unique name")


def _trait(gen: Any) -> int:
    # Sum of four uniform draws: bell-shaped on 0..100, mean 50.
    return int(sum(int(gen.integers(0, 26)) for _ in range(4)))


def generate_founders(
    *,
    count: int,
    population_seed: int,
    rules: Rules,
    spawn: tuple[int, int],
    age_range: tuple[int, int] = (18, 45),
    starting_food: int = 4,
) -> list[dict[str, Any]]:
    gen = stream(population_seed, "population", count)
    taken: set[str] = set()
    sexes = ["female" if i % 2 == 0 else "male" for i in range(count)]
    perm = gen.permutation(count)
    sexes = [sexes[int(i)] for i in perm]
    founders = []
    for i in range(count):
        age = int(gen.integers(age_range[0], age_range[1] + 1))
        day_offset = int(gen.integers(0, rules.days_per_year))
        birth_tick = -((age * rules.days_per_year + day_offset) * rules.ticks_per_day)
        personality = {t: _trait(gen) for t in PERSONALITY_TRAITS}
        skills = {s: int(gen.integers(10, 61)) for s in SKILLS}
        inventory = {item: 0 for item in ITEMS}
        inventory["food"] = starting_food
        founders.append(
            {
                "id": f"p{i + 1:02d}",
                "name": _name(gen, taken),
                "sex": sexes[i],
                "birth_tick": birth_tick,
                "generation": 0,
                "x": spawn[0],
                "y": spawn[1],
                "personality": personality,
                "skills": skills,
                "health": 1000,
                "hunger": 200,
                "thirst": 200,
                "energy": 800,
                "alive": True,
                "inventory": inventory,
            }
        )
    return founders


def describe_personality(p: dict[str, int]) -> str:
    """Natural-language personality sketch (identical mapping for every society).

    This describes temperament only; it never prescribes moral or political
    choices (MasterPrompt §13).
    """

    def level(v: int, low: str, high: str) -> str | None:
        if v >= 65:
            return high
        if v <= 35:
            return low
        return None

    parts = [
        level(p["openness"], "prefer the familiar", "are curious and imaginative"),
        level(p["conscientiousness"], "are easygoing and spontaneous", "are organized and diligent"),
        level(p["extraversion"], "are reserved and quiet", "are outgoing and talkative"),
        level(p["agreeableness"], "are blunt and skeptical", "are warm and trusting"),
        level(p["neuroticism"], "are calm and steady", "are anxious and easily worried"),
    ]
    chosen = [x for x in parts if x]
    if not chosen:
        return "You have a balanced temperament."
    if len(chosen) == 1:
        return f"You {chosen[0]}."
    return "You " + ", ".join(chosen[:-1]) + f" and {chosen[-1]}."
