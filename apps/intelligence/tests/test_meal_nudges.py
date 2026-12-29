"""Meal-time push picks: the top suggestion for that meal, its reason only when it keeps the rules, their limits passed on."""

from unittest.mock import AsyncMock

import pytest

from app import nudges

PICKS = {"recommendations": [{"dish": {"id": "in_010", "name": "Masala Dosa"}}],
         "reasons": {"in_010": {"kind": "favourite", "text": "Your weekday breakfast go-to"}}}


@pytest.fixture
def suggest(monkeypatch):
    from app.brain import suggest as sos

    mock = AsyncMock(return_value=PICKS)
    monkeypatch.setattr(sos, "suggest", mock)
    return mock


async def test_morning_pick_uses_the_breakfast_suggestion_and_its_reason(suggest):
    n = await nudges.meal_pick("u1", "morning", preferences={"dietary_restrictions": ["vegetarian"]})
    assert n == {"kind": "meal_morning", "title": "Breakfast idea: Masala Dosa", "body": "Your weekday breakfast go-to",
                 "route": "/order/choose?dishName=Masala%20Dosa&dishId=in_010", "dish_id": "in_010"}
    assert suggest.await_args.kwargs == {"slot": "breakfast", "count": 3, "preferences": {"dietary_restrictions": ["vegetarian"]}}


async def test_evening_pick_and_a_rule_breaking_reason_is_replaced(suggest):
    suggest.return_value = {**PICKS, "reasons": {"in_010": {"text": "A lighter, healthier dinner"}}}
    n = await nudges.meal_pick("u1", "evening")
    assert n["title"] == "Dinner tonight: Masala Dosa?" and "healthier" not in n["body"]
    assert suggest.await_args.kwargs["slot"] == "dinner"


async def test_nothing_to_suggest_or_unknown_slot_or_paused_memory_sends_nothing(suggest, monkeypatch):
    assert await nudges.meal_pick("u1", "midnight") is None
    suggest.return_value = {"recommendations": []}
    assert await nudges.meal_pick("u1", "morning") is None
    from app.memory import curator

    monkeypatch.setattr(curator, "paused", lambda u: True)
    suggest.return_value = PICKS
    assert await nudges.meal_pick("u1", "morning") is None
