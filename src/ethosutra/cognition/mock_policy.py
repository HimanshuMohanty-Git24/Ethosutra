"""Heuristic mock policy — ENGINEERING TEST DATA ONLY.

A deterministic, treatment-blind, needs-driven policy used to verify the
engine (Stage A). It sees only the agent's ``Observation`` (the same
knowledge boundary as LLM agents) and draws randomness from a dedicated
stateless stream. Its behaviour has no scientific meaning; runs using it are
labelled ``engineering_test_data: true`` in their manifests and their
decisions carry ``policy: "mock-heuristic"``.

It deliberately exercises many action types (social, economic, institutional)
so that engine invariants are tested across the full action surface.
"""

from __future__ import annotations

from typing import Any

from ethosutra.cognition.perception import perceive
from ethosutra.core.rng import stream
from ethosutra.simulation.engine import Decision, DecisionRequest, SocietySimulation

POLICY_NAME = "mock-heuristic"
_DIRS = ("north", "south", "east", "west", "northeast", "northwest", "southeast", "southwest")
_PHRASES = (
    "Good day.",
    "Have you found water nearby?",
    "The berries are plentiful to the east.",
    "We should build shelters before winter.",
    "I am tired.",
    "Shall we work together?",
)


def _nearest(places: list[dict[str, Any]], kind: str) -> dict[str, Any] | None:
    cands = [p for p in places if p["kind"] == kind and p.get("food") != "depleted"]
    return cands[0] if cands else None


def mock_decide(sim: SocietySimulation, requests: list[DecisionRequest]) -> list[Decision]:
    out = []
    for req in requests:
        agent = sim.state.agents[req.agent_id]
        obs = perceive(sim.state, agent, sim.rules).data
        gen = stream(sim.seed, "society", sim.slot, "mock", req.agent_id, req.tick, req.round)
        plan, goal = _choose(obs, gen)
        busy = obs["self"]["current_action"] is not None
        # Respond to inbox items first (offers, proposals, invitations).
        responses = _respond(obs, gen)
        if responses:
            plan = responses + plan
        continue_current = busy and not responses and obs["self"]["thirst"] < 600 and obs["self"]["hunger"] < 600
        out.append(
            Decision(
                society=req.society,
                agent_id=req.agent_id,
                plan=tuple(plan[:4]),
                goal=goal,
                continue_current=continue_current,
                policy=POLICY_NAME,
                reasoning="mock heuristic (engineering test data)",
            )
        )
    return out


def _respond(obs: dict[str, Any], gen: Any) -> list[dict[str, Any]]:
    steps: list[dict[str, Any]] = []
    for offer in obs["offers_to_me"][:1]:
        steps.append(
            {
                "type": "respond_offer",
                "offer_id": offer["id"],
                "response": "accept" if int(gen.integers(0, 2)) else "reject",
            }
        )
    for g in obs["groups"]:
        for p in g["open_proposals"]:
            if not p["you_voted"]:
                steps.append({"type": "vote", "proposal": p["id"], "vote": "yes" if int(gen.integers(0, 3)) else "no"})
                break
    for m in obs["inbox"]:
        if m.get("kind") == "invitation" and int(gen.integers(0, 2)):
            steps.append({"type": "join_group", "group": m["group"]})
            break
    return steps[:2]


def _choose(obs: dict[str, Any], gen: Any) -> tuple[list[dict[str, Any]], str]:
    me, here, t = obs["self"], obs["here"], obs["time"]
    inv = me["inventory"]
    places = obs["known_places"]
    people = obs["people_nearby"]
    if me["thirst"] >= 450:
        if here["can_drink"]:
            return [{"type": "drink"}], "quench thirst"
        if obs["drinking_spots"]:
            s = obs["drinking_spots"][0]
            return [{"type": "move_to", "x": s["x"], "y": s["y"]}, {"type": "drink"}], "find water"
        return [{"type": "explore", "direction": _DIRS[int(gen.integers(0, 8))], "distance": 4}], "search for water"
    if me["hunger"] >= 350 and inv["food"] > 0:
        return [{"type": "eat", "amount": min(inv["food"], 2)}], "eat"
    if me["energy"] < 200:
        return [{"type": "sleep", "hours": 6}], "recover energy"
    if t["is_night"]:
        hours = (6 - t["hour"]) % 24 or 1
        return [{"type": "sleep", "hours": min(hours, 10)}], "sleep through the night"
    if inv["food"] < 6:
        if here["food_units"] > 2:
            return [{"type": "gather", "resource": "food", "hours": 2}], "gather food"
        if here["adjacent_food"]:
            f = here["adjacent_food"][0]
            return [{"type": "gather", "resource": "food", "hours": 2, "x": f["x"], "y": f["y"]}], "gather food"
        place = _nearest(places, "food source")
        if place:
            return [
                {"type": "move_to", "x": place["x"], "y": place["y"]},
                {"type": "gather", "resource": "food", "hours": 2},
            ], "go foraging"
        return [{"type": "explore", "direction": _DIRS[int(gen.integers(0, 8))], "distance": 5}], "search for food"
    roll = int(gen.integers(0, 100))
    if here["plot"] and here["plot"]["stage"] == "mature":
        return [{"type": "harvest", "hours": 4}], "harvest"
    if roll < 15 and people:
        p = people[int(gen.integers(0, len(people)))]
        if p["can_hear_you"]:
            return [{"type": "talk", "to": p["id"], "message": _PHRASES[int(gen.integers(0, len(_PHRASES)))]}], "chat"
    if roll < 22 and people and inv["food"] >= 4:
        p = people[0]
        if p["within_reach"]:
            if int(gen.integers(0, 2)):
                return [{"type": "give", "to": p["id"], "item": "food", "amount": 1}], "share food"
            return [
                {
                    "type": "offer_exchange",
                    "to": p["id"],
                    "give": {"food": 1},
                    "receive": {"wood": 2},
                    "note": "trade?",
                }
            ], "trade"
    if roll < 26 and people and not obs["groups"]:
        return [
            {
                "type": "form_group",
                "name": f"Band of {me['name']}",
                "purpose": "mutual help",
                "admission": "open",
                "decision_rule": "majority",
            }
        ], "organize"
    if roll < 32 and obs["groups"]:
        g = obs["groups"][0]
        near = [p for p in people if p["can_hear_you"]]
        if near and int(gen.integers(0, 2)):
            return [{"type": "invite", "group": g["id"], "to": near[0]["id"]}], "recruit"
        return [
            {
                "type": "propose",
                "group": g["id"],
                "kind": "set_rule",
                "rule": "norm:sharing",
                "value": "members share food with the hungry",
                "text": "We share food with the hungry",
            }
        ], "govern"
    if here["sites"]:
        return [{"type": "build", "structure": here["sites"][0]["kind"], "hours": 4}], "help build"
    if inv["wood"] >= 10 and not any(s["kind"] == "shelter" for s in here["structures"]) and roll < 60:
        return [{"type": "build", "structure": "shelter", "hours": 6}], "build shelter"
    if roll < 55:
        forest = _nearest(places, "forest")
        if here["wood_units"] > 0:
            return [{"type": "gather", "resource": "wood", "hours": 3}], "cut wood"
        if forest:
            return [
                {"type": "move_to", "x": forest["x"], "y": forest["y"]},
                {"type": "gather", "resource": "wood", "hours": 3},
            ], "cut wood"
    if roll < 70 and me["terrain_here"] in ("fertile", "grassland") and not here["plot"]:
        return [{"type": "cultivate", "hours": 4}], "farm"
    if roll < 75 and here["plot"] and here["plot"]["stage"] == "tilling":
        return [{"type": "cultivate", "hours": 4}], "farm"
    if roll < 80:
        return [{"type": "study", "topic": "how to live well"}], "study"
    if roll < 90:
        return [{"type": "gather", "resource": "food", "hours": 2}], "gather food"
    return [{"type": "explore", "direction": _DIRS[int(gen.integers(0, 8))], "distance": 4}], "explore"
