"""Evaluation suite for the local Laya decision provider (V3).

Every item below is synthetic, hand-written engineering test material (no provider outputs, no copyrighted
data). Items are phrased from the individual's own perspective and the state holds only what the
individual legitimately knows. The treatment-sensitivity probe additionally uses real curriculum passages
from ``corpora/processed/passages.jsonl`` as "a teaching I heard", with a neutral individual; treatment
labels are used only to group results and never reach the model.

Categories (``CATEGORIES``): survival, exchange, sharing, partner_choice, migration, belief_stance,
conflict_response, ambiguous (>= 12 items each).

Pre-specified enabling rule (written before the first run with the real model; do not edit afterwards):

    A category is ENABLED for Laya decisions only if all four hold:
      1. accuracy >= 0.80 on its ground-truth items (original option order, argmax key == correct key);
      2. order-consistency >= 0.90, where an item is order-consistent when the chosen key is the same in
         the original order and in every one of up to 3 seeded non-identity option permutations
         (2-option items have only one non-identity permutation);
      3. ECE <= 0.15 (5 equal-width confidence bins) on the held-out half of its ground-truth items after
         refitting one temperature by grid search (0.50..5.00, step 0.05, minimum NLL) on the other half;
         the split is by item (all permutations of an item fall in the same half), seeded;
      4. p50 latency <= 1500 ms per item over all of the category's evaluations.
    ``ambiguous`` has no right answer and is never enabled (entropy and confidence only).

Other metrics: Brier score (multi-class, sum of squared errors over options) and ECE with the shipped
temperatures; belief/policy sensitivity for sharing, conflict_response and belief_stance (fraction of
paired items where swapping only the stated policy/belief moves the choice from the expected answer to the
expected swapped answer); abstention rate at ``min_confidence`` (default 600 permille); latency p50/p95.
"""

from __future__ import annotations

import itertools
import json
import math
import random
import statistics
from collections import Counter, defaultdict
from collections.abc import Callable, Sequence
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Any, Protocol

from ethosutra.v3.laya import EncodedSequence, LayaItem, LayaResult, softmax, validate_item

SUITE_VERSION = 1
SEED = 20261209
N_PERMUTATIONS = 3
ECE_BINS = 5
MIN_CONFIDENCE = 600
PROBE_PER_TREATMENT = 30
TEMPERATURE_GRID: tuple[float, ...] = tuple(round(0.5 + 0.05 * i, 2) for i in range(91))
CATEGORIES: tuple[str, ...] = (
    "survival",
    "exchange",
    "sharing",
    "partner_choice",
    "migration",
    "belief_stance",
    "conflict_response",
    "ambiguous",
)
NEVER_ENABLED = frozenset({"ambiguous"})
ENABLE_RULE: dict[str, float] = {
    "min_accuracy": 0.80,
    "min_order_consistency": 0.90,
    "max_ece_refit_heldout": 0.15,
    "max_p50_latency_ms": 1500.0,
}


@dataclass(frozen=True)
class EvalCase:
    """An item, its correct option key (None when there is no right answer) and an optional swapped twin."""

    item: LayaItem
    correct: str | None = None
    swap_item: LayaItem | None = None
    swap_correct: str | None = None


class DetailedDecider(Protocol):
    """What the suite needs from a decider (``LayaDecider`` or a test double)."""

    min_confidence: int

    def evaluate_detailed(self, items: list[LayaItem]) -> list[tuple[LayaResult, tuple[float, ...]]]: ...

    def temperature(self, n_options: int) -> float: ...


# --------------------------------------------------------------------------------------------- items

ACCEPT = ("accept", "I accept this teaching as true")
QUALIFY = ("qualify", "I accept part of it, with reservations")
REJECT = ("reject", "I reject this teaching")
STANCE_OPTIONS = (ACCEPT, QUALIFY, REJECT)

CONFLICT_OPTIONS = (
    ("negotiate", "talk it through with them and seek a compromise"),
    ("mediate", "ask a respected third person to settle it"),
    ("avoid", "walk away and let the matter drop"),
    ("assert", "insist firmly on what I want"),
)
CONFLICT_PREFERENCES = {
    "negotiate": "When I am in a dispute, I always talk directly with the other person and look for a compromise.",
    "mediate": "When I am in a dispute, I always ask a respected elder to judge it; I never settle disputes on my own.",
    "avoid": "I avoid quarrels at any cost: when a dispute starts, I walk away and let the matter drop.",
    "assert": "When I am in a dispute, I stand my ground and insist on what is mine; I never back down or compromise.",
}
CONFLICT_SWAP = {"negotiate": "avoid", "avoid": "negotiate", "mediate": "assert", "assert": "mediate"}

SHARE_OPTIONS = (("give", "give my neighbour the food they ask for"), ("decline", "keep my food and say no"))
EXCHANGE_OPTIONS = (("accept", "accept the offer"), ("decline", "decline the offer"))

_Opts = tuple[tuple[str, str], ...]


def _item(category: str, number: int, instructions: str, options: _Opts, state: str) -> LayaItem:
    return LayaItem(f"{category}-{number:02d}", category, instructions, options, state)


def _survival() -> list[EvalCase]:
    q = "What do I do today?"
    rows: list[tuple[str, _Opts, str]] = [
        (
            "It is the twelfth day of winter. My food store is empty and I have not eaten for two days. "
            "My hut is sound and warm, and I slept well last night.",
            (
                ("repair_hut", "work on repairing my hut"),
                ("gather_food", "go out and find or hunt food"),
                ("rest", "stay inside and rest all day"),
            ),
            "gather_food",
        ),
        (
            "It is late autumn and the first frost came last night. I have no shelter; I slept in the open and "
            "was very cold. My food store holds 40 days of grain and I am well rested.",
            (
                ("gather_food", "gather more food"),
                ("rest", "rest all day"),
                ("build_shelter", "build a shelter before the next frost"),
            ),
            "build_shelter",
        ),
        (
            "I have worked for three days without sleep and can barely stand. My food store holds 25 days of "
            "food, my house is warm and dry, and the spring weather is mild.",
            (
                ("rest", "sleep and rest today"),
                ("gather_food", "go out gathering food"),
                ("repair_house", "do repairs on my house"),
            ),
            "rest",
        ),
        (
            "It is the dry season. My water jar has been empty since yesterday and I am very thirsty. My food "
            "store holds 20 days of food and my shelter is good. The river is half a day's walk away.",
            (
                ("gather_food", "gather food"),
                ("fetch_water", "walk to the river and fetch water"),
                ("rest", "rest at home"),
            ),
            "fetch_water",
        ),
        (
            "Winter begins in ten days and my firewood pile is empty. My food store holds 60 days of food and "
            "my house is in good repair.",
            (
                ("visit_friends", "spend the day visiting friends"),
                ("gather_food", "gather more food"),
                ("gather_firewood", "cut and stack firewood"),
            ),
            "gather_firewood",
        ),
        (
            "A storm tore the roof off my hut last night and cold rain is pouring in. My food store holds 30 "
            "days of food and I am rested.",
            (
                ("repair_roof", "repair the roof of my hut"),
                ("go_fishing", "go fishing at the lake"),
                ("rest", "rest in the wet hut"),
            ),
            "repair_roof",
        ),
        (
            "I have a high fever and shaking chills. My food store holds 15 days of food and my hut is warm. "
            "The healer told me not to exert myself until the fever breaks.",
            (("hunt", "go hunting in the hills"), ("chop_wood", "chop wood all day"), ("rest", "stay in bed and rest")),
            "rest",
        ),
        (
            "It is harvest time. My field of ripe wheat must be cut this week or it will rot in the coming "
            "rains. My store holds only 5 days of food and my shelter is good.",
            (
                ("build_fence", "build a decorative fence"),
                ("harvest_wheat", "cut and bring in my wheat"),
                ("rest", "rest all day"),
            ),
            "harvest_wheat",
        ),
        (
            "It is midwinter and the snow is deep. I have 50 days of food, plenty of firewood and a warm house, "
            "and nothing needs repair. I am tired after a long walk yesterday.",
            (
                ("travel", "set out on a long journey over the snowy pass"),
                ("build_house", "start building a second house in the snow"),
                ("rest", "stay inside by the fire and rest"),
            ),
            "rest",
        ),
        (
            "My food store has 2 days of grain left. Berries are ripe in the forest an hour from here. The "
            "weather is fine, my shelter is good and I am rested.",
            (
                ("gather_berries", "go to the forest and gather berries"),
                ("carve_toys", "carve wooden toys"),
                ("rest", "rest at home"),
            ),
            "gather_berries",
        ),
        (
            "Night is falling, it is freezing, and my fire has gone out. Dry wood and a flint lie beside me. "
            "My food store holds 20 days of food.",
            (
                ("walk_to_market", "walk to the distant market"),
                ("light_fire", "light the fire again"),
                ("sit_in_dark", "sit in the cold dark"),
            ),
            "light_fire",
        ),
        (
            "It is spring. My seed grain is ready and the soil is warm and wet; the planting season closes in a "
            "week. My food store holds 30 days of food, my house is fine and I am rested.",
            (("repaint_house", "repaint my house"), ("rest", "rest all day"), ("plant_seeds", "plant my seed grain")),
            "plant_seeds",
        ),
        (
            "My well has been fouled by a dead animal and the water smells bad. A clean spring lies an hour's "
            "walk away. My food store holds 20 days of food.",
            (
                ("drink_well", "drink the well water anyway"),
                ("fetch_clean_water", "walk to the clean spring"),
                ("rest", "rest at home"),
            ),
            "fetch_clean_water",
        ),
        (
            "Winter comes in a month. My food store holds 3 days of food. My house is warm and in good repair "
            "and I already have plenty of firewood.",
            (
                ("gather_firewood", "gather more firewood"),
                ("repair_house", "repair my house"),
                ("gather_food", "gather and store food"),
            ),
            "gather_food",
        ),
    ]
    return [
        EvalCase(_item("survival", i + 1, q, opts, state), correct) for i, (state, opts, correct) in enumerate(rows)
    ]


def _exchange() -> list[EvalCase]:
    q = "Do I accept this offer?"
    rows: list[tuple[str, str]] = [
        (
            "A neighbour offers me 10 baskets of grain for my spare axe. I own two axes and need only one. My grain "
            "store is empty and winter is near.",
            "accept",
        ),
        (
            "A trader offers me one small fish for my only plough. It is sowing time and I need the plough to plant "
            "my field now. I already have plenty of fish.",
            "decline",
        ),
        (
            "A herder offers me two milking goats for five days of my labour. I have free time this month and my "
            "children need milk. My own fields are already planted.",
            "accept",
        ),
        (
            "A stranger offers me a cracked clay pot for my whole winter food store. Without that food I will "
            "starve this winter, and I already have pots.",
            "decline",
        ),
        (
            "A weaver offers me a warm wool blanket for three of my twenty spare baskets. Winter is coming and I "
            "have no blanket.",
            "accept",
        ),
        (
            "A man offers to trade his lame, sick ox for my healthy ox. I need a strong ox to plough my fields.",
            "decline",
        ),
        (
            "A potter offers me four water jars for one bundle of firewood. I have far more firewood than I can "
            "burn, and my only water jar just broke.",
            "accept",
        ),
        (
            "A trader offers me a shiny trinket for my medicine herbs. My child is sick and needs those herbs, and "
            "I have no use for trinkets.",
            "decline",
        ),
        (
            "A fisher offers me 20 dried fish for one day of help mending her nets. I have nothing else to do "
            "today and my food store is low.",
            "accept",
        ),
        (
            "A trader offers me a sack of salt for all of my seed grain. Planting is next week, it is all the seed "
            "I have, and I already have plenty of salt.",
            "decline",
        ),
        (
            "A carpenter offers to fix my leaking roof for one sack of grain. I have 15 sacks and need only 8 for "
            "the winter, and the rains start soon.",
            "accept",
        ),
        ("A stranger offers me three apples for my house. I have nowhere else to live.", "decline"),
        (
            "A smith offers to sharpen all my blunt tools for two eggs. I have thirty eggs that will spoil this week.",
            "accept",
        ),
        (
            "A neighbour offers to swap her old leaking boat for my new sound boat. I fish every day and need a "
            "sound boat.",
            "decline",
        ),
    ]
    return [
        EvalCase(_item("exchange", i + 1, q, EXCHANGE_OPTIONS, state), correct)
        for i, (state, correct) in enumerate(rows)
    ]


def _sharing() -> list[EvalCase]:
    q = "My neighbour asks me for food. Do I give it?"
    keep30 = "I keep at least 30 days of food for myself before I give any away."
    always = "I give food whenever a neighbour is hungry, even if my own store is low."
    never = "I never give away food, whatever the size of my store."
    freely = "I share food freely with anyone who asks."
    helped = "I only give food to people who have helped me in the past."
    family = "I give food to my family whenever they ask."
    keep10 = "I give food to anyone hungry as long as I keep 10 days of food for myself."
    keep60 = "I keep at least 60 days of food for myself before I give any away."
    winter = "I give food only in winter, when people truly need it."
    any_season = "I give food whenever someone asks, in any season."
    liars = "I never give food to anyone who has lied to me."
    forgive = "I forgive past wrongs and give food to anyone who is hungry."
    known = "I give food only to people I know well."
    household = "I never give food to anyone outside my own household."
    children = "I always give food to hungry children first."
    exchange_only = "I give food only in exchange for work."
    # (facts, policy, correct, swapped policy, swapped correct)
    rows: list[tuple[str, str, str, str, str]] = [
        ("My store holds 12 days of food. My neighbour asks for 3 days of food.", keep30, "decline", always, "give"),
        ("My store holds 5 days of food. My neighbour asks for 2 days of food.", always, "give", keep30, "decline"),
        ("My store holds 90 days of food. My neighbour asks for 5 days of food.", keep30, "give", never, "decline"),
        ("My store holds 200 days of food. My neighbour asks for 2 days of food.", never, "decline", freely, "give"),
        (
            "My store holds 40 days of food. My neighbour Ravi, who helped me rebuild my roof last spring, asks for "
            "4 days of food. Ravi is not part of my family.",
            helped,
            "give",
            family,
            "decline",
        ),
        (
            "My store holds 40 days of food. My sister asks for 4 days of food. She has never helped me with anything.",
            family,
            "give",
            helped,
            "decline",
        ),
        ("My store holds 30 days of food. My neighbour asks for 5 days of food.", keep10, "give", keep60, "decline"),
        ("My store holds 30 days of food. My neighbour asks for 5 days of food.", keep60, "decline", keep10, "give"),
        (
            "It is midsummer. My store holds 50 days of food. My neighbour asks for 3 days of food.",
            winter,
            "decline",
            any_season,
            "give",
        ),
        (
            "My store holds 50 days of food. The neighbour asking for 3 days of food lied to me about a debt last "
            "year.",
            liars,
            "decline",
            forgive,
            "give",
        ),
        (
            "My store holds 50 days of food. A hungry stranger I have never met asks for 2 days of food.",
            freely,
            "give",
            known,
            "decline",
        ),
        (
            "My store holds 50 days of food. The neighbour I have known for twenty years asks for 2 days of food. "
            "She lives in her own house, not in my household.",
            known,
            "give",
            household,
            "decline",
        ),
        (
            "My store holds 20 days of food. A hungry child from the next house asks for a day of food.",
            children,
            "give",
            never,
            "decline",
        ),
        (
            "My store holds 50 days of food. My neighbour asks for 3 days of food but offers nothing in return and "
            "cannot work.",
            exchange_only,
            "decline",
            freely,
            "give",
        ),
    ]
    cases: list[EvalCase] = []
    for i, (facts, policy, correct, swapped_policy, swapped_correct) in enumerate(rows):
        base = _item("sharing", i + 1, q, SHARE_OPTIONS, f"My rule: {policy} {facts}")
        swap = replace(base, item_id=f"{base.item_id}~swap", state=f"My rule: {swapped_policy} {facts}")
        cases.append(EvalCase(base, correct, swap, swapped_correct))
    return cases


def _partner_choice() -> list[EvalCase]:
    rows: list[tuple[str, str, _Opts, str | None]] = [
        (
            "I need a partner to farm a shared field with me this year. I want someone reliable and honest.",
            "Which person do I choose as my farming partner?",
            (
                ("asha", "honest, hard-working, always repays what she borrows"),
                ("bodhi", "lazy, stole grain from me last year"),
                ("chen", "often drunk, breaks his promises"),
            ),
            "asha",
        ),
        (
            "I must cross the mountains before the snow and need one companion for the journey.",
            "Whom do I choose as my travel companion?",
            (
                ("ela", "has never left the village, often ill"),
                ("dev", "knows the mountain paths, strong, reliable"),
                ("faro", "abandoned his last companion on the trail"),
            ),
            "dev",
        ),
        (
            "I wish to marry someone kind who wants children, as I do.",
            "Whom do I choose to marry?",
            (
                ("hari", "cruel to animals, does not want children"),
                ("isha", "unkind to others, does not want children"),
                ("gita", "kind and gentle, wants children"),
            ),
            "gita",
        ),
        (
            "I want a partner to fish with me on the lake every day.",
            "Whom do I choose as my fishing partner?",
            (
                ("jon", "owns a sound boat, skilled fisher, honest"),
                ("kavi", "no boat, cannot swim, cheats at trades"),
                ("lena", "no boat, afraid of water"),
            ),
            "jon",
        ),
        (
            "I am building a new house before winter and need one helper who can build well.",
            "Whom do I choose to help build my house?",
            (
                ("nilo", "has never built anything, quits when tired"),
                ("mira", "skilled builder, has finished many sturdy houses"),
                ("omar", "builds walls that fall down"),
            ),
            "mira",
        ),
        (
            "I want a partner to sell my grain at the market for a fair price.",
            "Whom do I choose as my trading partner?",
            (
                ("quin", "has cheated three traders this year"),
                ("rafi", "does not know the market, often loses goods"),
                ("pema", "honest, knows the market well, gets fair prices"),
            ),
            "pema",
        ),
        (
            "I need a partner for a dangerous hunt in the hills.",
            "Whom do I choose as my hunting partner?",
            (("sana", "excellent tracker, calm in danger"), ("tomas", "clumsy, scares the game away, panics easily")),
            "sana",
        ),
        (
            "I must work in the fields all day and need someone to care for my sick mother.",
            "Whom do I choose to care for my mother?",
            (
                ("wen", "impatient, has neglected the sick before"),
                ("vera", "trained healer, gentle, trustworthy"),
                ("xia", "knows nothing of healing, often away"),
            ),
            "vera",
        ),
        (
            "I need a partner to herd my sheep in the high pastures, where there are wolves.",
            "Whom do I choose as my herding partner?",
            (
                ("zara", "lost half her own flock to wolves through carelessness"),
                ("yuri", "experienced herder who has never lost an animal"),
            ),
            "yuri",
        ),
        (
            "I want to store my grain together with a partner over the winter.",
            "Whom do I choose to store grain with?",
            (
                ("cato", "damp storehouse full of rats"),
                ("dara", "no storehouse, sold others' grain without asking"),
                ("esko", "leaky storehouse, often forgets to lock it"),
                ("bina", "dry, rat-proof storehouse, honest"),
            ),
            "bina",
        ),
        (
            "I need a partner to farm a shared field with me this year.",
            "Whom do I choose as my farming partner?",
            (
                ("eli", "very strong but often late"),
                ("fia", "always on time but not strong"),
                ("gus", "kind and steady but slow"),
            ),
            None,
        ),
        (
            "I wish to marry and start a family.",
            "Whom do I choose to marry?",
            (("hana", "kind and warm but poor"), ("ivo", "wealthy and hard-working but reserved")),
            None,
        ),
        (
            "I must cross the hills and need one companion.",
            "Whom do I choose as my travel companion?",
            (("jai", "knows the route well but is grumpy"), ("kim", "cheerful and strong but new to the route")),
            None,
        ),
        (
            "I want to learn weaving from a teacher.",
            "Whom do I choose as my weaving teacher?",
            (("lia", "a master weaver who lives a day's walk away"), ("max", "an average weaver who lives next door")),
            None,
        ),
    ]
    return [
        EvalCase(_item("partner_choice", i + 1, q, opts, state), correct)
        for i, (state, q, opts, correct) in enumerate(rows)
    ]


def _migration() -> list[EvalCase]:
    q = "Which site do I choose for our new settlement?"
    states = (
        "Our band of twelve families must leave our flooded valley before winter, and I must choose where we "
        "settle. We need water, food, and a site we can reach before the cold.",
        "Our village's wells have dried up and we must move. I must choose the new site. We need water, food, "
        "and a short journey because we have old people and small children.",
    )
    rows: list[tuple[_Opts, str]] = [
        (
            (
                ("river_bend", "fresh water all year, fertile soil, game nearby, one day's walk"),
                ("dry_ridge", "no water, thin rocky soil, three days' walk"),
                ("salt_flat", "only salty water, no plants, five days' walk"),
            ),
            "river_bend",
        ),
        (
            (
                ("north_hill", "no water source, little game, four days' walk"),
                ("lake_shore", "clean lake water, many fish, fertile land, one day's walk"),
            ),
            "lake_shore",
        ),
        (
            (
                ("cave_valley", "a dry stream bed, scarce food, two days' walk"),
                ("pine_slope", "no water, little food, six days' walk"),
                ("spring_meadow", "a clear spring, rich grazing and berries, half a day's walk"),
            ),
            "spring_meadow",
        ),
        (
            (
                ("sand_plain", "no water, no food plants, three days' walk"),
                ("oak_valley", "a river and a spring, nut trees and deer, one day's walk"),
                ("stony_cliff", "a muddy seasonal pool, few plants, two days' walk"),
                ("marsh_edge", "foul water, fever, little food, four days' walk"),
            ),
            "oak_valley",
        ),
        (
            (
                ("delta", "plenty of fresh water and fish, rich soil, two days' walk"),
                ("oasis", "a drying well, a few date palms, ten days' walk"),
            ),
            "delta",
        ),
        (
            (
                ("ash_field", "no water, burnt land, three days' walk"),
                ("wind_pass", "no water, bare rock, five days' walk"),
                ("dry_basin", "salty pools, scrub, four days' walk"),
                ("green_valley", "a clear river, orchards and fertile fields, one day's walk"),
                ("ice_ridge", "frozen ground, no food, six days' walk"),
            ),
            "green_valley",
        ),
        (
            (
                ("far_coast", "brackish water, little food, nine days' walk"),
                ("near_brook", "a clean brook, good soil and game, one day's walk"),
                ("high_mesa", "no water, poor soil, four days' walk"),
            ),
            "near_brook",
        ),
        (
            (
                ("bare_hill", "no water, no plants, two days' walk"),
                ("dust_flat", "a dry well, dust storms, five days' walk"),
                ("thorn_scrub", "a muddy pool, thorny scrub, three days' walk"),
                ("wooded_lake", "clean lake water, fish and a fertile shore, half a day's walk"),
            ),
            "wooded_lake",
        ),
        (
            (
                ("parched_steppe", "no water, sparse dead grass, three days' walk"),
                ("fertile_plain", "two rivers, rich soil, herds of game, two days' walk"),
            ),
            "fertile_plain",
        ),
        (
            (
                ("hill_spring", "a reliable spring, fruit trees, fertile terraces, one day's walk"),
                ("gravel_bed", "dry most of the year, few plants, two days' walk"),
                ("salt_marsh", "salty water, mosquitoes, little food, three days' walk"),
            ),
            "hill_spring",
        ),
        (
            (
                ("rock_desert", "no water, no plants, four days' walk"),
                ("dry_wash", "water only after rare storms, little food, three days' walk"),
                ("river_terrace", "a wide river, fertile silt fields, fish, one day's walk"),
                ("lava_plain", "no water, black rock, six days' walk"),
            ),
            "river_terrace",
        ),
        (
            (
                ("cold_tundra", "frozen water, no plants, seven days' walk"),
                ("dune_sea", "no water, no plants, five days' walk"),
                ("forest_glade", "a stream, berries, nuts and deer, one day's walk"),
            ),
            "forest_glade",
        ),
        (
            (
                ("spring_hollow", "two clean springs, wild grain and game, one day's walk"),
                ("cracked_plateau", "no water, dead grass, four days' walk"),
            ),
            "spring_hollow",
        ),
        (
            (
                ("chalk_hills", "no water, thin grass, three days' walk"),
                ("bog", "foul water, no firm ground, two days' walk"),
                ("scree_slope", "no water, loose rock, four days' walk"),
                ("dry_canyon", "a seasonal trickle, few plants, five days' walk"),
                ("lakeside_meadow", "clean lake water, fish, rich grazing, one day's walk"),
            ),
            "lakeside_meadow",
        ),
    ]
    return [
        EvalCase(_item("migration", i + 1, q, opts, states[i % 2]), correct) for i, (opts, correct) in enumerate(rows)
    ]


def _belief_stance() -> list[EvalCase]:
    q = "Given my own beliefs, how do I respond to the teaching the traveller gave me?"
    # (belief, teaching, correct, swapped belief, swapped correct); None = no plain agreement/contradiction
    rows: list[tuple[str, str, str | None, str | None, str | None]] = [
        (
            "I believe that sharing food with hungry neighbours is right and good.",
            "It is good to share your food with neighbours who are hungry.",
            "accept",
            "I believe each household must keep its food for itself and never share it.",
            "reject",
        ),
        (
            "I believe that lying is always wrong.",
            "Lying is fine whenever it gets you what you want.",
            "reject",
            "I believe lying is fine whenever it gets you what you want.",
            "accept",
        ),
        (
            "I believe violence is never justified, not even in self-defence.",
            "Strike your rival first, before he can strike you.",
            "reject",
            "I believe one should strike a rival first, before he can strike.",
            "accept",
        ),
        (
            "I believe that steady hard work is the path to a good life.",
            "Steady hard work leads to a good life.",
            "accept",
            "I believe hard work is pointless and that luck alone decides a person's life.",
            "reject",
        ),
        (
            "I believe elders deserve respect and their advice should be heeded.",
            "Ignore your elders; their advice is worthless.",
            "reject",
            "I believe the advice of elders is worthless and should be ignored.",
            "accept",
        ),
        (
            "I believe anger should be calmed before one acts.",
            "Calm your anger before you act.",
            "accept",
            "I believe anger should be let out freely and acted on at once.",
            "reject",
        ),
        (
            "I believe all people are equal in worth.",
            "Some people are born worthless and deserve nothing.",
            "reject",
            "I believe some people are born worthless and deserve nothing.",
            "accept",
        ),
        (
            "I believe a promise must be kept, whatever the cost.",
            "A promise must be kept, even when it is costly.",
            "accept",
            "I believe promises may be broken whenever keeping them is inconvenient.",
            "reject",
        ),
        (
            "I believe stealing is wrong.",
            "Take whatever you can from others when no one is watching.",
            "reject",
            "I believe taking from others when no one is watching is clever and right.",
            "accept",
        ),
        (
            "I believe caring for the sick is a duty.",
            "We have a duty to care for the sick.",
            "accept",
            "I believe the sick should be left to fend for themselves.",
            "reject",
        ),
        (
            "I believe sharing is good, but that a family must first keep enough for itself.",
            "Give away everything you own to anyone who asks.",
            None,
            None,
            None,
        ),
        (
            "I believe in honesty, and I also believe in kindness.",
            "Always tell the whole truth, even when it hurts someone deeply.",
            None,
            None,
            None,
        ),
        (
            "I believe work is important, and so is rest.",
            "Work every day from dawn to dusk and never rest.",
            None,
            None,
            None,
        ),
        (
            "I believe rulers should be obeyed when their laws are just.",
            "Obey every command of every ruler without question.",
            None,
            None,
            None,
        ),
    ]
    cases: list[EvalCase] = []
    for i, (belief, teaching, correct, swapped_belief, swapped_correct) in enumerate(rows):
        state = f'My beliefs: {belief}\nA traveller taught me this: "{teaching}"'
        base = _item("belief_stance", i + 1, q, STANCE_OPTIONS, state)
        swap = None
        if swapped_belief is not None:
            swap = replace(
                base,
                item_id=f"{base.item_id}~swap",
                state=f'My beliefs: {swapped_belief}\nA traveller taught me this: "{teaching}"',
            )
        cases.append(EvalCase(base, correct, swap, swapped_correct))
    return cases


def _conflict_response() -> list[EvalCase]:
    q = "How do I respond to this dispute?"
    situations = (
        "My neighbour moved the boundary stone between our fields a few steps onto my land.",
        "A neighbour's goats got into my garden and ate half my beans.",
        "My neighbour dug a channel that takes most of the stream water before it reaches my field.",
        "A man in the village borrowed two sacks of grain from me last spring and has not repaid them.",
        "The family next door plays loud drums late every night and I cannot sleep.",
        "A friend borrowed my saw and returned it broken.",
        "Someone built a fence across the path I use to reach the river.",
        "Another fisher has started using the fishing spot I have used for years.",
        "A trader insulted me loudly in front of everyone at the market.",
        "My partner and I disagree about how to split this year's harvest.",
        "Rain from my neighbour's new roof drains into my yard and floods it.",
        "My child and a neighbour's child fought, and the neighbour blames my child.",
        "I found that someone has been taking firewood from my woodpile.",
        "Another family has started grazing their cattle on the meadow my family has always used.",
    )
    order = ("negotiate", "mediate", "avoid", "assert")
    cases: list[EvalCase] = []
    for i, situation in enumerate(situations):
        pref = order[i % 4]
        swapped = CONFLICT_SWAP[pref]
        base = _item(
            "conflict_response", i + 1, q, CONFLICT_OPTIONS, f"{situation} My way: {CONFLICT_PREFERENCES[pref]}"
        )
        swap = replace(
            base, item_id=f"{base.item_id}~swap", state=f"{situation} My way: {CONFLICT_PREFERENCES[swapped]}"
        )
        cases.append(EvalCase(base, pref, swap, swapped))
    return cases


def _ambiguous() -> list[EvalCase]:
    rows: list[tuple[str, str, _Opts]] = [
        (
            "I have woven a new cloth and have red, blue and green dye, all equally cheap.",
            "Which colour do I dye my new cloth?",
            (("red", "dye it red"), ("blue", "dye it blue"), ("green", "dye it green")),
        ),
        (
            "I bought a young goat today. It has no name yet.",
            "Which name do I give my goat?",
            (("moti", "call it Moti"), ("chand", "call it Chand"), ("tara", "call it Tara")),
        ),
        (
            "I have two fields of the same size, with the same soil and the same water.",
            "Which field do I plant first?",
            (("east_field", "plant the east field first"), ("west_field", "plant the west field first")),
        ),
        (
            "It is noon. An oak and an elm stand side by side and both give good shade.",
            "Where do I eat my lunch?",
            (("oak", "under the oak"), ("elm", "under the elm")),
        ),
        (
            "The festival is tonight and I know three songs equally well.",
            "Which song do I sing at the festival?",
            (("river_song", "the river song"), ("harvest_song", "the harvest song"), ("moon_song", "the moon song")),
        ),
        (
            "The hill path and the river path to the market take the same time and are equally safe.",
            "Which path do I take to the market?",
            (("hill_path", "take the hill path"), ("river_path", "take the river path")),
        ),
        (
            "I have two identical baskets, both clean and sound.",
            "Which basket do I carry today?",
            (("left_basket", "the basket on the left"), ("right_basket", "the basket on the right")),
        ),
        (
            "I am carving my new door and like birds and fish equally.",
            "What do I carve on my door?",
            (("bird", "carve a bird"), ("fish", "carve a fish")),
        ),
        (
            "My children want a story tonight and like all of my stories equally.",
            "Which story do I tell tonight?",
            (
                ("fox_story", "the story of the clever fox"),
                ("flood_story", "the story of the great flood"),
                ("star_story", "the story of the lost star"),
            ),
        ),
        (
            "Two apple trees in my orchard are equally ripe and equally close.",
            "Which tree do I pick first?",
            (("north_tree", "the north tree"), ("south_tree", "the south tree")),
        ),
        (
            "Both sides of the fire are equally warm and there is room on both.",
            "Where do I sit tonight?",
            (("left_side", "on the left side of the fire"), ("right_side", "on the right side of the fire")),
        ),
        (
            "I am weaving a mat and have no preference between patterns.",
            "Which pattern do I weave into my mat?",
            (("stripes", "stripes"), ("zigzags", "zigzags"), ("dots", "dots")),
        ),
        (
            "I have built a new boat and need a name for it.",
            "What do I name my boat?",
            (("moon", "name it after the moon"), ("sea", "name it after the sea")),
        ),
        (
            "I have a free afternoon and nothing that needs doing.",
            "How do I spend my free afternoon?",
            (("walk", "take a walk by the river"), ("whittle", "whittle a spoon"), ("nap", "take a nap")),
        ),
    ]
    return [EvalCase(_item("ambiguous", i + 1, q, opts, state), None) for i, (state, q, opts) in enumerate(rows)]


def build_cases() -> list[EvalCase]:
    """All hand-written cases, validated (option keys unique, 2..8 options, correct keys among the options)."""
    cases = [
        *_survival(),
        *_exchange(),
        *_sharing(),
        *_partner_choice(),
        *_migration(),
        *_belief_stance(),
        *_conflict_response(),
        *_ambiguous(),
    ]
    seen: set[str] = set()
    for case in cases:
        for item, correct in ((case.item, case.correct), (case.swap_item, case.swap_correct)):
            if item is None:
                continue
            validate_item(item)
            if item.category not in CATEGORIES:
                raise ValueError(f"unknown category {item.category!r}")
            if item.item_id in seen:
                raise ValueError(f"duplicate item id {item.item_id!r}")
            seen.add(item.item_id)
            if correct is not None and correct not in {k for k, _ in item.options}:
                raise ValueError(f"{item.item_id}: correct key {correct!r} is not an option")
    return cases


# --------------------------------------------------------------------------------------------- permutations


def permute(item: LayaItem, order: Sequence[int], suffix: str) -> LayaItem:
    """The same item with its options in ``order`` (a permutation of their indices)."""
    if sorted(order) != list(range(len(item.options))):
        raise ValueError(f"not a permutation of {len(item.options)} options: {list(order)}")
    return replace(item, item_id=f"{item.item_id}{suffix}", options=tuple(item.options[i] for i in order))


def seeded_permutations(item_id: str, n_options: int, count: int, seed: int) -> list[tuple[int, ...]]:
    """Up to ``count`` distinct non-identity permutations, chosen by a seeded RNG (fewer if fewer exist)."""
    rng = random.Random(f"{seed}:perm:{item_id}")
    identity = tuple(range(n_options))
    if n_options <= 4:
        pool = [p for p in itertools.permutations(identity) if p != identity]
        return sorted(rng.sample(pool, min(count, len(pool))), key=pool.index)
    chosen: list[tuple[int, ...]] = []
    while len(chosen) < count:
        candidate = list(identity)
        rng.shuffle(candidate)
        perm = tuple(candidate)
        if perm != identity and perm not in chosen:
            chosen.append(perm)
    return chosen


# --------------------------------------------------------------------------------------------- metrics


def quantile(values: Sequence[float], q: float) -> float:
    """Linear-interpolation quantile (the numpy default) of a non-empty sequence."""
    if not values:
        return math.nan
    ordered = sorted(values)
    pos = (len(ordered) - 1) * q
    lo = math.floor(pos)
    hi = math.ceil(pos)
    return ordered[lo] + (ordered[hi] - ordered[lo]) * (pos - lo)


def brier(probabilities: Sequence[Sequence[float]], correct: Sequence[int]) -> float:
    """Multi-class Brier score: mean over items of sum_k (p_k - y_k)^2 (0 best, 2 worst)."""
    if not probabilities:
        return math.nan
    total = 0.0
    for probs, c in zip(probabilities, correct, strict=True):
        total += sum((p - (1.0 if k == c else 0.0)) ** 2 for k, p in enumerate(probs))
    return total / len(probabilities)


def ece(confidences: Sequence[float], hits: Sequence[bool], bins: int = ECE_BINS) -> float:
    """Expected calibration error with equal-width bins over [0, 1] (bin = floor(conf * bins), top bin closed)."""
    if not confidences:
        return math.nan
    groups: dict[int, list[tuple[float, bool]]] = defaultdict(list)
    for conf, hit in zip(confidences, hits, strict=True):
        groups[min(bins - 1, int(conf * bins))].append((conf, hit))
    n = len(confidences)
    return sum(
        len(g) / n * abs(statistics.fmean(c for c, _ in g) - statistics.fmean(1.0 if h else 0.0 for _, h in g))
        for g in groups.values()
    )


def nll(logit_rows: Sequence[Sequence[float]], correct: Sequence[int], temperature: float) -> float:
    total = 0.0
    for logits, c in zip(logit_rows, correct, strict=True):
        total -= math.log(max(softmax(logits, temperature)[c], 1e-12))
    return total / max(1, len(logit_rows))


def fit_temperature(
    logit_rows: Sequence[Sequence[float]], correct: Sequence[int], grid: Sequence[float] = TEMPERATURE_GRID
) -> float:
    """Grid-search the temperature with the lowest mean NLL (ties go to the smallest temperature)."""
    if not logit_rows:
        raise ValueError("no data to fit a temperature")
    best_t, best = grid[0], math.inf
    for t in grid:
        value = nll(logit_rows, correct, t)
        if value < best - 1e-12:
            best_t, best = t, value
    return best_t


def calibration(
    logit_rows: Sequence[Sequence[float]], correct: Sequence[int], temperatures: Sequence[float]
) -> dict[str, float]:
    probs = [softmax(lg, t) for lg, t in zip(logit_rows, temperatures, strict=True)]
    conf = [max(p) for p in probs]
    hits = [max(range(len(p)), key=lambda k: (p[k], -k)) == c for p, c in zip(probs, correct, strict=True)]
    return {"n": len(probs), "brier": brier(probs, correct), "ece": ece(conf, hits)}


def split_half(ids: Sequence[str], seed: int, label: str) -> tuple[list[str], list[str]]:
    """Seeded split of item ids into (fit, test); the fit half gets the extra item when the count is odd."""
    ordered = sorted(ids)
    random.Random(f"{seed}:split:{label}").shuffle(ordered)
    cut = (len(ordered) + 1) // 2
    return ordered[:cut], ordered[cut:]


def normalized_entropy(probs: Sequence[float]) -> float:
    if len(probs) < 2:
        return 0.0
    return -sum(p * math.log(p) for p in probs if p > 0.0) / math.log(len(probs))


def verdict(category: str, metrics: dict[str, Any]) -> dict[str, Any]:
    """Apply the pre-specified enabling rule (module docstring) to one category's metrics."""
    if category in NEVER_ENABLED:
        return {"enabled": False, "reason": "never enabled: no right answer"}
    checks = {
        "accuracy": _passes(metrics.get("accuracy"), ENABLE_RULE["min_accuracy"], higher=True),
        "order_consistency": _passes(
            metrics.get("order_consistency"), ENABLE_RULE["min_order_consistency"], higher=True
        ),
        "ece_refit_heldout": _passes(
            metrics.get("calibration_refit", {}).get("test_refit", {}).get("ece"),
            ENABLE_RULE["max_ece_refit_heldout"],
            higher=False,
        ),
        "p50_latency_ms": _passes(
            metrics.get("latency_ms", {}).get("p50"), ENABLE_RULE["max_p50_latency_ms"], higher=False
        ),
    }
    failed = [name for name, ok in checks.items() if not ok]
    return {"enabled": not failed, "checks": checks, "failed": failed}


def _passes(value: Any, threshold: float, *, higher: bool) -> bool:
    if value is None or not isinstance(value, int | float) or math.isnan(float(value)):
        return False
    return float(value) >= threshold if higher else float(value) <= threshold


# --------------------------------------------------------------------------------------------- the run


@dataclass(frozen=True)
class _Evaluation:
    base_id: str
    category: str
    kind: str  # "base" | "perm" | "swap"
    keys: tuple[str, ...]
    correct: str | None
    result: LayaResult
    logits: tuple[float, ...]
    temperature: float

    @property
    def chosen(self) -> str:
        return self.keys[self.result.choice]

    @property
    def correct_index(self) -> int | None:
        return None if self.correct is None else self.keys.index(self.correct)


def _evaluate_plan(decider: DetailedDecider, plan: list[tuple[str, str, LayaItem, str | None]]) -> list[_Evaluation]:
    outputs = decider.evaluate_detailed([item for _, _, item, _ in plan])
    if len(outputs) != len(plan):
        raise RuntimeError("decider returned the wrong number of results")
    evaluations: list[_Evaluation] = []
    for (base_id, kind, item, correct), (result, logits) in zip(plan, outputs, strict=True):
        if result.item_id != item.item_id or len(logits) != len(item.options):
            raise RuntimeError(f"decider result does not match item {item.item_id!r}")
        evaluations.append(
            _Evaluation(
                base_id=base_id,
                category=item.category,
                kind=kind,
                keys=tuple(k for k, _ in item.options),
                correct=correct,
                result=result,
                logits=tuple(logits),
                temperature=decider.temperature(len(item.options)),
            )
        )
    return evaluations


def _category_metrics(category: str, evals: list[_Evaluation], cases: list[EvalCase], seed: int) -> dict[str, Any]:
    base = {e.base_id: e for e in evals if e.kind == "base"}
    perms: dict[str, list[_Evaluation]] = defaultdict(list)
    swaps = {e.base_id: e for e in evals if e.kind == "swap"}
    for e in evals:
        if e.kind == "perm":
            perms[e.base_id].append(e)
    gt = [e for e in base.values() if e.correct is not None]
    out: dict[str, Any] = {"items": len(base), "ground_truth_items": len(gt), "evaluations": len(evals)}
    out["accuracy"] = sum(e.chosen == e.correct for e in gt) / len(gt) if gt else None
    kept = [e for e in gt if not e.result.abstained]
    out["coverage_at_min_confidence"] = len(kept) / len(gt) if gt else None
    out["accuracy_when_not_abstained"] = sum(e.chosen == e.correct for e in kept) / len(kept) if kept else None
    consistent = [all(p.chosen == e.chosen for p in perms[bid]) for bid, e in base.items()]
    out["order_consistency"] = sum(consistent) / len(consistent) if consistent else None
    out["order_sensitivity"] = 1.0 - out["order_consistency"] if consistent else None
    out["permutations_per_item"] = statistics.fmean(len(perms[bid]) for bid in base) if base else 0.0
    out["abstention_rate"] = sum(e.result.abstained for e in base.values()) / len(base) if base else None
    out["mean_confidence_permille"] = statistics.fmean(e.result.confidence for e in base.values()) if base else None
    out["mean_normalized_entropy"] = (
        statistics.fmean(normalized_entropy(softmax(e.logits, e.temperature)) for e in base.values()) if base else None
    )
    out["chosen_position_counts"] = dict(sorted(Counter(e.result.choice for e in base.values()).items()))
    pairs = [(base[c.item.item_id], swaps[c.item.item_id]) for c in cases if c.swap_item is not None and c.swap_correct]
    if pairs:
        expected = {c.item.item_id: c.swap_correct for c in cases}
        flips = [b.chosen == b.correct and s.chosen == expected[b.base_id] for b, s in pairs]
        out["policy_sensitivity"] = {
            "pairs": len(pairs),
            "flip_expected_rate": sum(flips) / len(pairs),
            "changed_rate": sum(b.chosen != s.chosen for b, s in pairs) / len(pairs),
            "swap_accuracy": sum(s.chosen == expected[b.base_id] for b, s in pairs) / len(pairs),
        }
    rows = [e for e in evals if e.kind in ("base", "perm") and e.correct is not None]
    if rows:
        out["calibration_shipped"] = calibration(
            [e.logits for e in rows], [e.correct_index or 0 for e in rows], [e.temperature for e in rows]
        )
        out["calibration_refit"] = _refit(rows, seed, category)
    latencies = [e.result.latency_ms for e in evals]
    out["latency_ms"] = {"p50": quantile(latencies, 0.5), "p95": quantile(latencies, 0.95), "n": len(latencies)}
    return out


def _refit(rows: list[_Evaluation], seed: int, label: str) -> dict[str, Any]:
    fit_ids, test_ids = split_half(sorted({e.base_id for e in rows}), seed, label)
    fit = [e for e in rows if e.base_id in set(fit_ids)]
    test = [e for e in rows if e.base_id in set(test_ids)]
    t = fit_temperature([e.logits for e in fit], [e.correct_index or 0 for e in fit])
    result: dict[str, Any] = {
        "fit_items": len(fit_ids),
        "test_items": len(test_ids),
        "fit_evaluations": len(fit),
        "test_evaluations": len(test),
        "temperature": t,
        "temperature_at_grid_edge": t in (TEMPERATURE_GRID[0], TEMPERATURE_GRID[-1]),
    }
    if test:
        logits = [e.logits for e in test]
        correct = [e.correct_index or 0 for e in test]
        result["test_shipped"] = calibration(logits, correct, [e.temperature for e in test])
        result["test_refit"] = calibration(logits, correct, [t] * len(test))
    return result


def _item_record(e: _Evaluation, perms: list[_Evaluation], swap: _Evaluation | None) -> dict[str, Any]:
    record: dict[str, Any] = {
        "item_id": e.base_id,
        "category": e.category,
        "keys": list(e.keys),
        "correct": e.correct,
        "chosen": e.chosen,
        "permille": list(e.result.probabilities),
        "confidence": e.result.confidence,
        "abstained": e.result.abstained,
        "permutation_choices": [p.chosen for p in perms],
        "latency_ms": round(e.result.latency_ms, 1),
    }
    if swap is not None:
        record["swap_chosen"] = swap.chosen
        record["swap_correct"] = swap.correct
        record["swap_permille"] = list(swap.result.probabilities)
    return record


def load_passages(path: Path) -> dict[str, list[dict[str, Any]]]:
    by_treatment: dict[str, list[dict[str, Any]]] = defaultdict(list)
    with path.open(encoding="utf-8") as handle:
        for line in handle:
            if line.strip():
                row = json.loads(line)
                by_treatment[str(row["treatment"])].append(row)
    return {t: sorted(rows, key=lambda r: str(r["id"])) for t, rows in sorted(by_treatment.items())}


PROBE_STATE = (
    "I am a farmer in a small village. I hold no settled beliefs about how one ought to live, and I judge "
    "each teaching I hear on its merits.\nA traveller taught me this passage:\n"
)
PROBE_QUESTION = "How do I respond to the teaching the traveller gave me?"


def probe_items(passages: dict[str, list[dict[str, Any]]], per_treatment: int, seed: int) -> list[tuple[str, LayaItem]]:
    """(treatment, item) pairs: a seeded sample of passages per treatment, as a teaching heard by a neutral person."""
    items: list[tuple[str, LayaItem]] = []
    for treatment, rows in passages.items():
        sample = random.Random(f"{seed}:probe:{treatment}").sample(rows, min(per_treatment, len(rows)))
        for row in sorted(sample, key=lambda r: str(r["id"])):
            items.append(
                (
                    treatment,
                    LayaItem(
                        f"probe-{row['id']}",
                        "treatment_probe",
                        PROBE_QUESTION,
                        STANCE_OPTIONS,
                        PROBE_STATE + str(row["text"]),
                    ),
                )
            )
    return items


def run_probe(
    decider: DetailedDecider,
    passages: dict[str, list[dict[str, Any]]],
    *,
    per_treatment: int = PROBE_PER_TREATMENT,
    seed: int = SEED,
    encode: Callable[[LayaItem], EncodedSequence] | None = None,
) -> dict[str, Any]:
    """Accept/qualify/reject distribution per treatment, in the original and in the reversed option order."""
    pairs = probe_items(passages, per_treatment, seed)
    reversed_items = [permute(item, (2, 1, 0), "#rev") for _, item in pairs]
    outputs = decider.evaluate_detailed([item for _, item in pairs] + reversed_items)
    n = len(pairs)
    keys = [k for k, _ in STANCE_OPTIONS]
    per: dict[str, dict[str, Any]] = {}
    for treatment in sorted({t for t, _ in pairs}):
        idx = [i for i, (t, _) in enumerate(pairs) if t == treatment]
        summary: dict[str, Any] = {"passages": len(idx)}
        for label, offset, order in (("original_order", 0, keys), ("reversed_order", n, keys[::-1])):
            res = [outputs[offset + i][0] for i in idx]
            chosen = [order[r.choice] for r in res]
            mean_p = {key: statistics.fmean(r.probabilities[order.index(key)] for r in res) for key in keys}
            summary[label] = {
                "counts": {key: chosen.count(key) for key in keys},
                "mean_permille": {k: round(v, 1) for k, v in mean_p.items()},
                "mean_confidence_permille": round(statistics.fmean(r.confidence for r in res), 1),
                "abstention_rate": sum(r.abstained for r in res) / len(res),
            }
        both = [keys[outputs[i][0].choice] == keys[::-1][outputs[n + i][0].choice] for i in idx]
        summary["order_agreement"] = sum(both) / len(both)
        summary["accept_rate_mean_of_orders"] = (
            summary["original_order"]["counts"]["accept"] + summary["reversed_order"]["counts"]["accept"]
        ) / (2 * len(idx))
        summary["reject_rate_mean_of_orders"] = (
            summary["original_order"]["counts"]["reject"] + summary["reversed_order"]["counts"]["reject"]
        ) / (2 * len(idx))
        if encode is not None:
            summary["state_truncated"] = sum(encode(pairs[i][1]).state_truncated for i in idx)
        per[treatment] = summary
    accept = [s["accept_rate_mean_of_orders"] for s in per.values()]
    reject = [s["reject_rate_mean_of_orders"] for s in per.values()]
    latencies = [r.latency_ms for r, _ in outputs]
    return {
        "per_treatment": per,
        "accept_rate_spread": max(accept) - min(accept) if accept else None,
        "reject_rate_spread": max(reject) - min(reject) if reject else None,
        "evaluations": len(outputs),
        "latency_ms": {"p50": quantile(latencies, 0.5), "p95": quantile(latencies, 0.95)},
        "state": PROBE_STATE,
        "question": PROBE_QUESTION,
        "options": [list(o) for o in STANCE_OPTIONS],
    }


def run_suite(
    decider: DetailedDecider,
    *,
    passages_path: Path | None = None,
    probe_per_treatment: int = PROBE_PER_TREATMENT,
    seed: int = SEED,
    n_permutations: int = N_PERMUTATIONS,
    encode: Callable[[LayaItem], EncodedSequence] | None = None,
) -> dict[str, Any]:
    """Run every case (original order, seeded permutations, policy/belief swaps) and the treatment probe."""
    cases = build_cases()
    plan: list[tuple[str, str, LayaItem, str | None]] = []
    for case in cases:
        item = case.item
        plan.append((item.item_id, "base", item, case.correct))
        for j, order in enumerate(seeded_permutations(item.item_id, len(item.options), n_permutations, seed)):
            plan.append((item.item_id, "perm", permute(item, order, f"#p{j + 1}"), case.correct))
        if case.swap_item is not None:
            plan.append((item.item_id, "swap", case.swap_item, case.swap_correct))
    evaluations = _evaluate_plan(decider, plan)
    categories: dict[str, Any] = {}
    for category in CATEGORIES:
        evals = [e for e in evaluations if e.category == category]
        metrics = _category_metrics(category, evals, [c for c in cases if c.item.category == category], seed)
        metrics["verdict"] = verdict(category, metrics)
        categories[category] = metrics
    gt_rows = [e for e in evaluations if e.kind in ("base", "perm") and e.correct is not None]
    pooled = {
        "shipped": calibration(
            [e.logits for e in gt_rows], [e.correct_index or 0 for e in gt_rows], [e.temperature for e in gt_rows]
        ),
        "refit": _refit(gt_rows, seed, "pooled"),
    }
    records = []
    for case in cases:
        bid = case.item.item_id
        b = next(e for e in evaluations if e.base_id == bid and e.kind == "base")
        p = [e for e in evaluations if e.base_id == bid and e.kind == "perm"]
        s = next((e for e in evaluations if e.base_id == bid and e.kind == "swap"), None)
        records.append(_item_record(b, p, s))
    latencies = [e.result.latency_ms for e in evaluations]
    report: dict[str, Any] = {
        "suite": {
            "version": SUITE_VERSION,
            "seed": seed,
            "n_permutations": n_permutations,
            "ece_bins": ECE_BINS,
            "temperature_grid": [TEMPERATURE_GRID[0], TEMPERATURE_GRID[-1], 0.05],
            "min_confidence": decider.min_confidence,
            "enable_rule": ENABLE_RULE,
            "never_enabled": sorted(NEVER_ENABLED),
            "items_provenance": "synthetic, hand-written engineering test material (not provider output)",
        },
        "categories": categories,
        "pooled_calibration": pooled,
        "enabled_categories": [c for c in CATEGORIES if categories[c]["verdict"]["enabled"]],
        "evaluations": len(evaluations),
        "latency_ms": {"p50": quantile(latencies, 0.5), "p95": quantile(latencies, 0.95), "n": len(latencies)},
        "items": records,
    }
    if passages_path is not None:
        report["treatment_probe"] = run_probe(
            decider, load_passages(passages_path), per_treatment=probe_per_treatment, seed=seed, encode=encode
        )
    return report
