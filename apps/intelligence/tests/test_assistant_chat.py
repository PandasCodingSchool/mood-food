"""Ask MoodFood (global): answers only with live results it searched for, never shows what they can't eat, and falls
back to a plain search when there's no model or the model breaks the rules."""

import json
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest

from app.config import settings
from app.schemas.swiggy import SwiggyMenuItem, SwiggyRestaurant
from app.services import assistant_chat

ITEMS = [
    SwiggyMenuItem(id="i1", name="Chicken Biryani", price=320, is_veg=False, restaurant_id="r1", restaurant_name="Meghana"),
    SwiggyMenuItem(id="i2", name="Veg Biryani", price=240, is_veg=True, restaurant_id="r2", restaurant_name="Paradise"),
    SwiggyMenuItem(id="i3", name="Paneer Biryani", price=280, is_veg=True, restaurant_id="r3", restaurant_name="Behrouz"),
    SwiggyMenuItem(id="i4", name="Kaju Paneer Biryani", price=300, is_veg=True, restaurant_id="r4", restaurant_name="Nawab"),
    SwiggyMenuItem(id="i5", name="Veg Dum Biryani", price=260, is_veg=True, restaurant_id="r2", restaurant_name="Paradise"),
]
PLACES = [SwiggyRestaurant(id="p1", name="Truffles", rating=4.5, cuisines=["burgers"])]


class FakeSwiggy:
    def __init__(self):
        self.calls: list[tuple[str, str]] = []

    async def search_menu(self, query, address_id=None):
        self.calls.append(("dishes", query))
        return address_id, ITEMS

    async def search_restaurants(self, query, address_id=None):
        self.calls.append(("restaurants", query))
        return address_id, PLACES


@pytest.fixture(autouse=True)
def no_habits(monkeypatch):
    from app.brain import notes as notes_mod

    monkeypatch.setattr(notes_mod, "notes", lambda user_id: ["Orders biryani most weekends"])


def _model(*replies: dict):
    return patch("app.llm.JsonChat.ainvoke", new=AsyncMock(side_effect=[SimpleNamespace(content=json.dumps(r)) for r in replies]))


def _ask(text: str):
    return [{"role": "user", "content": text}]


async def test_without_a_model_it_searches_their_words_one_dish_per_restaurant():
    swiggy = FakeSwiggy()
    out = await assistant_chat.chat("u1", _ask("biryani"), "a1", swiggy)
    assert out["method"] == "template" and swiggy.calls == [("dishes", "biryani")]
    assert [d["id"] for d in out["dishes"]] == ["i1", "i2", "i3", "i4"]  # i5 is a second Paradise dish
    assert "biryani" in out["reply"]


async def test_the_agent_searches_then_picks_from_the_results(monkeypatch):
    monkeypatch.setattr(settings, "openai_api_key", "k")
    swiggy = FakeSwiggy()
    with _model({"search": {"kind": "dishes", "query": "paneer biryani"}},
                {"reply": "Behrouz does a good paneer biryani.", "dish_ids": ["i3"], "restaurant_ids": []}):
        out = await assistant_chat.chat("u1", _ask("something with paneer, rice"), "a1", swiggy,
                                        screen={"restaurant_name": None, "dish_name": "Rajma"})
    assert out["method"] == "agent" and swiggy.calls == [("dishes", "paneer biryani")]
    assert [d["id"] for d in out["dishes"]] == ["i3"] and out["dishes"][0]["restaurant_id"] == "r3"


async def test_food_limits_are_applied_in_code_before_the_model_sees_results(monkeypatch):
    monkeypatch.setattr(settings, "openai_api_key", "k")
    prefs = {"dietary_restrictions": ["vegetarian"], "allergies": ["nuts"]}
    # The model asks for a dish the person can't have: it never reaches the answer.
    with _model({"search": {"kind": "dishes", "query": "biryani"}},
                {"reply": "Try the chicken one.", "dish_ids": ["i1"], "restaurant_ids": []}):
        out = await assistant_chat.chat("u1", _ask("biryani"), "a1", FakeSwiggy(), preferences=prefs)
    assert out["method"] == "template"  # i1 was filtered out, so it is an unknown id
    assert [d["id"] for d in out["dishes"]] == ["i2", "i3"]  # no chicken, no kaju


@pytest.mark.parametrize("bad", [
    {"reply": "Try this one.", "dish_ids": ["made-up"], "restaurant_ids": []},           # not from the results
    {"reply": "A healthier pick for tonight.", "dish_ids": ["i2"], "restaurant_ids": []},  # health framing
    {"reply": "Feeling stressed? Biryani helps.", "dish_ids": ["i2"], "restaurant_ids": []},  # mood framing
    {"reply": "Truffles!", "dish_ids": ["p1"], "restaurant_ids": []},                     # a restaurant id as a dish
])
async def test_rule_breaking_answers_fall_back_to_the_plain_search(monkeypatch, bad):
    monkeypatch.setattr(settings, "openai_api_key", "k")
    with _model({"search": {"kind": "dishes", "query": "biryani"}}, bad):
        out = await assistant_chat.chat("u1", _ask("biryani"), "a1", FakeSwiggy())
    assert out["method"] == "template" and out["dishes"]


async def test_restaurant_search_and_small_talk(monkeypatch):
    monkeypatch.setattr(settings, "openai_api_key", "k")
    with _model({"search": {"kind": "restaurants", "query": "burgers"}},
                {"reply": "Truffles is close and well rated.", "dish_ids": [], "restaurant_ids": ["p1"]}):
        out = await assistant_chat.chat("u1", _ask("burger places?"), "a1", FakeSwiggy())
    assert [r["id"] for r in out["restaurants"]] == ["p1"] and out["dishes"] == []
    swiggy = FakeSwiggy()
    with _model({"reply": "Biryani is rice layered with spiced meat or veg.", "dish_ids": [], "restaurant_ids": []}):
        out = await assistant_chat.chat("u1", _ask("what is biryani?"), "a1", swiggy)
    assert out["method"] == "agent" and swiggy.calls == [] and out["dishes"] == []


async def test_a_model_error_still_answers(monkeypatch):
    monkeypatch.setattr(settings, "openai_api_key", "k")
    with patch("app.llm.JsonChat.ainvoke", new=AsyncMock(side_effect=TimeoutError())):
        out = await assistant_chat.chat("u1", _ask("biryani"), "a1", FakeSwiggy())
    assert out["success"] and out["method"] == "template" and out["dishes"]


async def test_without_an_address_it_asks_for_one():
    swiggy = FakeSwiggy()
    out = await assistant_chat.chat("u1", _ask("biryani"), None, swiggy)
    assert out["address_required"] and swiggy.calls == []


async def test_search_loop_is_capped(monkeypatch):
    monkeypatch.setattr(settings, "openai_api_key", "k")
    swiggy = FakeSwiggy()
    looping = {"search": {"kind": "dishes", "query": "biryani"}}
    with _model(looping, looping, looping):
        out = await assistant_chat.chat("u1", _ask("biryani"), "a1", swiggy)
    assert len(swiggy.calls) == assistant_chat.MAX_SEARCHES and out["method"] == "template" and out["dishes"]
