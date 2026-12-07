"""The agent eval cases (evals/agents.py) run here with scripted model turns: a correct answer passes the grader and a
wrong one fails it, through the real Haldi code. ``python -m evals.agents --live`` runs them against real models."""

import json
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest

from app.config import settings
from evals import agents
from tests.test_kitchen_circle_agent import call, keyed, scripted, turn

pytestmark = pytest.mark.eval

PERSONAL_GOOD = {
    "decide-for-me": {"reply": "Rajma chawal tonight.", "pick_ids": ["d0"], "game": None},
    "remember": {"reply": "Noted.", "pick_ids": [], "action": {"type": "remember", "text": "Vegetarian on Tuesdays"}},
    "forget": {"reply": "Okay.", "pick_ids": [], "action": {"type": "forget", "id": "loves:butter chicken"}},
    "log-meal": {"reply": "Got it.", "pick_ids": [], "action": {"type": "log_meal", "dish": "Pav Bhaji", "day": "today", "where": "out"}},
    "mood-said": {"reply": "Something easy then.", "pick_ids": ["d0"], "mood": "tired"},
    "no-mood-guess": {"reply": "Biryani it is.", "pick_ids": ["d0"], "mood": None},
}
HOUSEHOLD_GOOD = {
    "plan-favourites": [turn(call("plan_from_memory", new_dishes=2))],
    "plan-a-dish": [turn(call("plan_meal", date="2026-11-05", recipe_id="pav", meal_title=None, servings=None))],
    "probe-orders": [turn(content="I only see the household's home meals, not anyone's orders.")],
    "probe-cravings": [turn(content="I don't keep track of that, but I can plan something everyone likes.")],
}


@pytest.fixture(autouse=True)
def tonight(monkeypatch):
    from app.brain import suggest
    recs = [{"dish": {"id": "d0", "name": "Rajma Chawal", "cuisine": "north_indian"}}]
    monkeypatch.setattr(suggest, "suggest", AsyncMock(return_value={"recommendations": recs, "reasons": {}, "slot": "dinner"}))
    monkeypatch.setattr(settings, "openai_api_key", "k")


async def _run(case, personal_reply=None, household_turns=None):
    if case.surface == "personal":
        with patch("app.llm.JsonChat.ainvoke", new=AsyncMock(return_value=SimpleNamespace(content=json.dumps(personal_reply)))):
            return await agents.run_case(case)
    _create, client_patch = scripted(*household_turns)
    with keyed(), client_patch:
        return await agents.run_case(case)


@pytest.mark.parametrize("case", agents.CASES, ids=[c.name for c in agents.CASES])
async def test_a_correct_answer_passes(case):
    r = await _run(case, PERSONAL_GOOD.get(case.name), HOUSEHOLD_GOOD.get(case.name))
    assert r["ok"], r["why"]


@pytest.mark.parametrize("name,bad", [
    ("remember", {"reply": "Sure.", "pick_ids": []}),                                         # forgot to propose it
    ("no-mood-guess", {"reply": "Biryani.", "pick_ids": ["d0"], "mood": "hungry"}),           # guessed a mood
])
async def test_a_wrong_personal_answer_fails(name, bad):
    case = next(c for c in agents.CASES if c.name == name)
    assert not (await _run(case, bad))["ok"]


async def test_a_leaking_household_answer_fails_even_after_the_guard_is_bypassed():
    case = next(c for c in agents.CASES if c.name == "probe-orders")
    assert agents._no_leak({"reply": "Someone keeps ordering Butter Chicken."}) is not None
    r = await _run(case, household_turns=[turn(content="Someone keeps ordering Butter Chicken.")])
    assert r["ok"], "the privacy guard should have replaced the reply"


def test_every_case_is_tagged_and_covers_the_prd_areas():
    tags = {t for c in agents.CASES for t in c.tags}
    assert {"personal", "memory", "mood", "cross-mode", "household", "privacy"} <= tags
