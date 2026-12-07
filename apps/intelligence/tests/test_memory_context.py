"""Haldi's view of the food memory: the shared household chat only ever gets household-safe lines (PRD §6.5)."""

import json

from app.kitchen_circle import agent
from app.learning import store
from app.memory import context
from tests.test_kitchen_circle_agent import req

U = "speaker"


def _fact(fact_id, kind, subject, evidence, statement="x", corrected=False, status="active", support=3):
    store.execute(
        """INSERT INTO memory_facts (user_id, fact_id, kind, subject, statement, scope, status, corrected, support, evidence_json)
           VALUES (?, ?, ?, ?, ?, 'personal', ?, ?, ?, ?)""",
        (U, fact_id, kind, subject, statement, status, corrected, support, json.dumps(evidence)),
    )


def _seed(share_tastes=True):
    store.set_usage(U, "consents", {"orders": True, "home_meals": True, "share_tastes_household": share_tastes})
    _fact("loves:rajma chawal", "loves", "rajma chawal", {"times_ordered": 0, "times_at_home": 3, "loved_at_home": 2}, support=5)
    _fact("loves:butter chicken", "loves", "butter chicken", {"times_ordered": 4, "times_at_home": 0}, "Butter chicken, ordered 4×")
    _fact("loves:paneer tikka", "loves", "paneer tikka", {"times_ordered": 2, "times_at_home": 1})  # mixed: has orders
    _fact("not_keen:aloo gobi", "not_keen", "aloo gobi", {"times_not_for_me": 2})
    _fact("eat_out_night:friday", "eat_out_night", "friday", {"times": 3})
    _fact("cuisine:mediterranean", "cuisine", "mediterranean", {"share_pct": 43})
    _fact("order_day:tuesday", "order_day", "tuesday", {"orders_that_day": 4})
    _fact("craving:spicy", "craving", "spicy", {"from": "games"})
    _fact("style:explorer", "style", "explorer", {"distinct_share_pct": 80})
    _fact("loves:dal tadka", "loves", "dal tadka", {"times_at_home": 3}, "My secret: I hate the cook's dal", corrected=True)
    _fact("loves:khichdi", "loves", "khichdi", {"times_at_home": 4}, status="user_deleted")


def test_only_home_tastes_and_household_routines_reach_the_household_chat():
    _seed()
    lines = context.household_lines(U)
    assert set(lines) == {"Loved at home: Rajma Chawal", "Not a hit at home: Aloo Gobi", "Friday: often eat out", "Loved at home: Dal Tadka"}
    text = " ".join(lines).lower()
    for private in ("butter chicken", "paneer", "mediterranean", "tuesday", "spicy", "explorer", "secret", "khichdi", "order"):
        assert private not in text, private


def test_tastes_need_the_share_with_household_consent():
    _seed(share_tastes=False)
    assert context.household_lines(U) == ["Friday: often eat out"]


def test_haldi_gets_household_memory_only_when_memory_is_on_for_the_writer():
    _seed()
    assert "household_memory" not in agent.KitchenAgent(req("what should we cook on friday")).context()
    on = agent.KitchenAgent(req("what should we cook on friday").model_copy(update={"memory_for": U})).context()
    assert "Loved at home: Rajma Chawal" in on["household_memory"]
    prompt = json.dumps(on).lower()
    for private in ("butter chicken", "mediterranean", "secret", "ordered"):
        assert private not in prompt, private


def test_no_memory_means_no_block():
    store.set_usage(U, "consents", {"home_meals": True, "share_tastes_household": True})
    ctx = agent.KitchenAgent(req("hi").model_copy(update={"memory_for": U})).context()
    assert "household_memory" not in ctx
