"""Personal Haldi: recommends only tonight's ranked picks, offers only real games, stays inside the content rules."""

import json
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest

from app.config import settings
from app.haldi import personal

RECS = [{"dish": {"id": f"d{i}", "name": n, "cuisine": "north_indian"}} for i, n in enumerate(["Rajma Chawal", "Paneer Tikka", "Veg Biryani"])]
TONIGHT = {"recommendations": RECS, "reasons": {"d0": {"kind": "favourite", "text": "Your go-to on weekdays"}}, "slot": "dinner"}


@pytest.fixture(autouse=True)
def tonight(monkeypatch):
    from app.brain import suggest

    monkeypatch.setattr(suggest, "suggest", AsyncMock(return_value=TONIGHT))


def _agent(reply: dict):
    return patch("app.llm.JsonChat.ainvoke", new=AsyncMock(return_value=SimpleNamespace(content=json.dumps(reply))))


async def test_without_a_model_it_answers_with_tonights_top_picks():
    out = await personal.chat("u1", "what should I eat?", [])
    assert out["method"] == "template"
    assert [r["dish"]["name"] for r in out["recommendations"]] == ["Rajma Chawal", "Paneer Tikka", "Veg Biryani"]
    assert "Rajma Chawal" in out["reply"] and out["game"] is None


async def test_the_agent_picks_from_tonight_and_can_offer_a_game(monkeypatch):
    monkeypatch.setattr(settings, "openai_api_key", "k")
    with _agent({"reply": "Rajma chawal is your weekday go-to; or spin for something new.", "pick_ids": ["d0"], "game": "wheel"}):
        out = await personal.chat("u1", "can't decide", [{"role": "user", "text": "hi"}])
    assert out["method"] == "agent"
    assert [r["dish"]["id"] for r in out["recommendations"]] == ["d0"]
    assert out["reasons"] == {"d0": TONIGHT["reasons"]["d0"]}
    assert out["game"] == {"id": "wheel", "title": "Meal Roulette", "route": "/games/wheel"}
    assert out["mood"] is None


async def test_the_agent_may_propose_a_check_in_mood_for_the_app_to_confirm(monkeypatch):
    monkeypatch.setattr(settings, "openai_api_key", "k")
    with _agent({"reply": "Something warm and easy then: rajma chawal.", "pick_ids": ["d0"], "game": None, "mood": "tired"}):
        out = await personal.chat("u1", "long day, I'm exhausted", [])
    assert out["method"] == "agent" and out["mood"] == "tired"


async def test_the_template_never_proposes_a_mood():
    assert (await personal.chat("u1", "I'm exhausted", []))["mood"] is None


@pytest.mark.parametrize("bad", [
    {"reply": "Try the Butter Chicken from Paradise.", "pick_ids": ["made-up"], "game": None},       # invented dish
    {"reply": "Feeling stressed? Comfort food helps.", "pick_ids": ["d0"], "game": None},            # mood framing
    {"reply": "A healthier pick tonight.", "pick_ids": ["d1"], "game": None},                        # health framing
    {"reply": "Play this.", "pick_ids": [], "game": "poker"},                                         # unknown game
    {"reply": " ".join(["word"] * 60), "pick_ids": [], "game": None},                                 # too long
    {"reply": "Rajma chawal tonight.", "pick_ids": ["d0"], "game": None, "mood": "melancholy"},        # not a check-in mood
])
async def test_anything_out_of_bounds_falls_back_to_the_template(monkeypatch, bad):
    monkeypatch.setattr(settings, "openai_api_key", "k")
    with _agent(bad):
        out = await personal.chat("u1", "dinner?", [])
    assert out["method"] == "template" and out["mood"] is None
    assert all(r["dish"]["id"] in {"d0", "d1", "d2"} for r in out["recommendations"])


def test_route_needs_the_sync_key_and_works(client, monkeypatch):
    resp = client.post("/api/haldi/personal", json={"user_id": "u1", "message": "dinner ideas?"})
    assert resp.status_code == 200 and resp.json()["recommendations"]
    monkeypatch.setattr(settings, "sync_key", "secret")
    assert client.post("/api/haldi/personal", json={"user_id": "u1", "message": "x"}).status_code == 403


MEMORY = [{"id": "loves:paneer tikka", "statement": "Loves Paneer Tikka", "why": "ordered 3×"}]


@pytest.fixture
def remembered(monkeypatch):
    from app.memory import curator

    monkeypatch.setattr(curator, "for_agent", lambda _u: MEMORY)


@pytest.mark.parametrize("action,expected", [
    ({"type": "remember", "text": "Vegetarian on Tuesdays"}, {"type": "remember", "statement": "Vegetarian on Tuesdays"}),
    ({"type": "forget", "id": "loves:paneer tikka"}, {"type": "forget", "fact_id": "loves:paneer tikka", "statement": "Loves Paneer Tikka"}),
])
async def test_the_agent_may_propose_remember_or_forget(monkeypatch, remembered, action, expected):
    monkeypatch.setattr(settings, "openai_api_key", "k")
    with _agent({"reply": "Sure, noted.", "pick_ids": [], "game": None, "mood": None, "action": action}):
        out = await personal.chat("u1", "remember this", [])
    assert out["method"] == "agent" and out["action"] == expected


async def test_a_logged_meal_gets_a_real_date(monkeypatch, remembered):
    from datetime import datetime, timedelta

    monkeypatch.setattr(settings, "openai_api_key", "k")
    action = {"type": "log_meal", "dish": "Pav Bhaji", "day": "yesterday", "where": "out"}
    with _agent({"reply": "Logged it for you to confirm.", "pick_ids": [], "game": None, "action": action}):
        out = await personal.chat("u1", "had pav bhaji at a friend's yesterday", [])
    yesterday = (datetime.now(personal.IST).date() - timedelta(days=1)).isoformat()
    assert out["action"] == {"type": "log_meal", "dish": "Pav Bhaji", "day": yesterday, "where": "out"}


@pytest.mark.parametrize("action", [
    {"type": "forget", "id": "loves:made up"},                                   # not in their memory
    {"type": "remember", "text": "Trying to lose weight this month"},           # health framing
    {"type": "remember", "text": " ".join(["word"] * 20)},                      # too long
    {"type": "log_meal", "dish": "Dosa", "day": "last week", "where": "home"},   # only today or yesterday
    {"type": "order", "dish": "Dosa"},                                            # not an action Haldi has
])
async def test_bad_actions_fall_back_to_the_template(monkeypatch, remembered, action):
    monkeypatch.setattr(settings, "openai_api_key", "k")
    with _agent({"reply": "Okay.", "pick_ids": ["d0"], "game": None, "action": action}):
        out = await personal.chat("u1", "do it", [])
    assert out["method"] == "template" and out["action"] is None
