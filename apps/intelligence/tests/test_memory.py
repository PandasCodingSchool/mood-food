"""Food memory: episodes, candidate memories, the curator agent, user edits (PRD §13A)."""

import json
from datetime import date
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest

from app.config import settings
from app.learning import learner, store
from app.memory import candidates, curator, episodes

TODAY = date(2026, 12, 10)
U = "mem-user"


def _order(oid, day, name, cuisine="north_indian", protein="veg", slot="dinner"):
    return {"order_id": oid, "source": "swiggy", "ordered_at": f"{day}T20:00:00+05:30", "meal_slot": slot, "weekday": None,
            "restaurant": "R", "total": 300, "items": [{"name": name, "profile": {"cuisine": cuisine, "protein": protein}}]}


def _seed(orders=(), kc=(), consents=None):
    store.set_usage(U, "food_orders", {o["order_id"]: o for o in orders})
    store.set_usage(U, "kc_events", list(kc))
    store.set_usage(U, "consents", consents if consents is not None else {"orders": True, "home_meals": True})


def _plan(i, day, title, state="planned", household="h1"):
    return {"signal_id": i, "kind": "plan", "household_id": household, "slot_date": day, "meal_title": title, "state": state}


# 2026-12-07 is a Monday; Fridays: 2026-11-27, 2026-12-04.
ORDERS = [_order(f"o{i}", d, n) for i, (d, n) in enumerate([
    ("2026-11-20", "Paneer Butter Masala"), ("2026-11-27", "Paneer Butter Masala"), ("2026-12-04", "Paneer Butter Masala"),
    ("2026-11-21", "Dal Makhani"), ("2026-11-28", "Veg Biryani"), ("2026-12-05", "Chole Bhature"),
])]
KC = [
    _plan(1, "2026-12-01", "Rajma Chawal"), {"signal_id": 2, "kind": "feedback", "household_id": "h1", "slot_date": "2026-12-01", "outcome": "loved"},
    _plan(3, "2026-12-02", "Rajma Chawal"), {"signal_id": 4, "kind": "feedback", "household_id": "h1", "slot_date": "2026-12-02", "outcome": "loved"},
    _plan(5, "2026-12-03", "Aloo Gobi"), {"signal_id": 6, "kind": "attendance", "household_id": "h1", "slot_date": "2026-12-03", "status": "absent"},
    _plan(7, "2026-12-08", "Kosha Mangsho"),                       # past, unconfirmed → planned
    _plan(8, "2026-12-12", "Dal Tadka"),                           # future → not counted
    _plan(9, "2026-11-27", None, state="household_out"), _plan(10, "2026-12-04", None, state="household_out"),
    _plan(11, "2026-12-09", "Aloo Gobi"), {"signal_id": 12, "kind": "reaction", "household_id": "h1", "slot_date": "2026-12-09", "reaction": "not_for_me"},
]


def test_episodes_confirm_skip_and_skip_the_future():
    _seed(ORDERS, KC)
    built = episodes.build(U, TODAY)
    home = {e["day"]: e for e in built["episodes"] if e["source"] == "home"}
    assert home["2026-12-01"]["status"] == "confirmed" and home["2026-12-01"]["outcome"] == "loved"
    assert home["2026-12-03"]["status"] == "skipped"
    assert (home["2026-12-08"]["status"], home["2026-12-08"]["confidence"]) == ("planned", episodes.PLANNED_CONFIDENCE)
    assert "2026-12-12" not in home
    assert [o["weekday"] for o in built["eat_out"]] == ["friday", "friday"]
    assert home["2026-12-01"]["dishes"][0]["name"] == "Rajma Chawal"
    assert sum(e["source"] == "order" for e in built["episodes"]) == 6


def test_no_consent_means_no_order_or_home_memories():
    _seed(ORDERS, KC, consents={})
    built = episodes.build(U, TODAY)
    assert candidates.build(U, built["episodes"], built["eat_out"], TODAY) == []
    _seed(ORDERS, KC, consents={"orders": True, "home_meals": False})
    ids = {c["id"] for c in candidates.build(U, built["episodes"], built["eat_out"], TODAY)}
    assert "loves:paneer butter masala" in ids
    assert not any(i.startswith(("eat_out_night", "rhythm")) or "rajma" in i for i in ids)


def test_candidates_cover_loves_not_keen_cuisine_routines_and_rhythm():
    _seed(ORDERS, KC)
    built = episodes.build(U, TODAY)
    by_id = {c["id"]: c for c in candidates.build(U, built["episodes"], built["eat_out"], TODAY)}
    assert by_id["loves:paneer butter masala"]["evidence"]["times_ordered"] == 3
    assert by_id["loves:rajma chawal"]["evidence"]["loved_at_home"] == 2
    assert "not_keen:aloo gobi" not in by_id  # one "not for me" is not a pattern
    assert by_id["eat_out_night:friday"]["scope"] == "household"
    assert by_id["order_day:friday"]["evidence"]["orders_that_day"] == 3
    assert "rhythm:home_vs_order" in by_id
    assert any(i.startswith("cuisine:") for i in by_id)


def test_not_keen_needs_two_pushbacks_and_never_contradicts_loves():
    second = [_plan(20, "2026-12-06", "Aloo Gobi"), {"signal_id": 21, "kind": "feedback", "household_id": "h1", "slot_date": "2026-12-06", "outcome": "change"}]
    _seed(ORDERS, KC + second)
    built = episodes.build(U, TODAY)
    by_id = {c["id"]: c for c in candidates.build(U, built["episodes"], built["eat_out"], TODAY)}
    assert by_id["not_keen:aloo gobi"]["evidence"]["times_not_for_me"] == 2


def test_validator_keeps_the_agent_grounded():
    cand = {"id": "loves:rajma chawal", "kind": "loves", "subject": "rajma chawal", "statement": "Loves Rajma Chawal",
            "evidence": {"times_at_home": 2, "loved_at_home": 2}}
    cuisine = {"id": "cuisine:north_indian", "kind": "cuisine", "subject": "north_indian", "statement": "Leans North Indian (55% of meals)",
               "evidence": {"share_pct": 55}}
    by_id = {c["id"]: c for c in (cand, cuisine)}
    ok = lambda m: curator.validate(m, by_id)  # noqa: E731
    assert ok({"id": "loves:rajma chawal", "statement": "Rajma chawal night is a family favourite"}) is None
    assert ok({"id": "loves:made up", "statement": "Loves pizza"}) == "unknown candidate"
    assert ok({"id": "loves:rajma chawal", "statement": "Rajma chawal, loved 5 times"}).startswith("unsupported numbers")
    assert ok({"id": "loves:rajma chawal", "statement": "Rajma chawal when feeling stressed"}) == "banned framing"
    assert ok({"id": "loves:rajma chawal", "statement": "A healthy rajma chawal habit"}) == "banned framing"
    assert ok({"id": "loves:rajma chawal", "statement": "Loves pizza nights"}) == "does not name its subject"
    assert ok({"id": "cuisine:north_indian", "statement": "North Indian food leads, 55% of meals"}) is None
    assert ok({"id": "cuisine:north_indian", "statement": " ".join(["word"] * 20)}) == "too long"


async def test_curate_without_a_key_uses_templates_and_caches():
    _seed(ORDERS, KC)
    first = await curator.curate(U, today=TODAY)
    assert first["method"] == "templates" and not first["cached"]
    assert {f["id"] for f in first["facts"]} >= {"loves:paneer butter masala", "loves:rajma chawal"}
    loves = next(f for f in first["facts"] if f["id"] == "loves:paneer butter masala")
    assert loves["why"] == "ordered 3×"
    again = await curator.curate(U, today=TODAY)
    assert again["cached"] and again["facts"] == first["facts"]


async def test_agent_picks_and_phrases_invalid_lines_are_rejected_and_repeat_views_make_no_call(monkeypatch):
    _seed(ORDERS, KC)
    monkeypatch.setattr(settings, "openai_api_key", "k")
    reply = {"memories": [
        {"id": "loves:rajma chawal", "statement": "Rajma chawal is the household's happy place"},
        {"id": "loves:paneer butter masala", "statement": "Paneer butter masala, ordered 9 times"},  # wrong number
        {"id": "eat_out_night:friday", "statement": "Fridays are for eating out"},
    ]}
    fake = AsyncMock(return_value=SimpleNamespace(content=json.dumps(reply)))
    with patch("app.llm.JsonChat.ainvoke", new=fake):
        out = await curator.curate(U, today=TODAY)
        assert out["method"] == "llm"
        assert [f["statement"] for f in out["facts"] if f["id"] == "loves:rajma chawal"] == ["Rajma chawal is the household's happy place"]
        assert out["rejected"][0]["id"] == "loves:paneer butter masala"
        assert "loves:paneer butter masala" not in {f["id"] for f in out["facts"]}  # not picked → dormant
        again = await curator.curate(U, today=TODAY)
    assert again["cached"] and fake.await_count == 1


async def test_user_edits_win_over_the_curator():
    _seed(ORDERS, KC)
    await curator.curate(U, today=TODAY)
    learner.apply_signal(U, {"id": 900, "type": "memory_edit", "payload": {"fact_id": "loves:paneer butter masala", "action": "delete"}})
    learner.apply_signal(U, {"id": 901, "type": "memory_edit",
                             "payload": {"fact_id": "loves:rajma chawal", "action": "correct", "statement": "Rajma on Sundays only"}})
    out = await curator.curate(U, today=TODAY, refresh=True)
    ids = {f["id"]: f for f in out["facts"]}
    assert "loves:paneer butter masala" not in ids  # never comes back
    assert ids["loves:rajma chawal"]["statement"] == "Rajma on Sundays only" and ids["loves:rajma chawal"]["corrected"]
    out = await curator.curate(U, today=TODAY, refresh=True)
    assert ids["loves:rajma chawal"]["statement"] == next(f["statement"] for f in out["facts"] if f["id"] == "loves:rajma chawal")


def test_edits_are_ignored_when_malformed():
    curator.apply_edit(U, {"fact_id": "nocolon", "action": "delete"})
    curator.apply_edit(U, {"fact_id": "loves:x", "action": "correct", "statement": "   "})
    curator.apply_edit(U, {"fact_id": "loves:x", "action": "explode"})
    assert store.fetchall("SELECT * FROM memory_facts WHERE user_id = ?", (U,)) == []


async def test_facts_the_evidence_no_longer_supports_go_dormant():
    _seed(ORDERS, KC)
    await curator.curate(U, today=TODAY)
    _seed(ORDERS[:1], [])
    out = await curator.curate(U, today=TODAY)
    assert "loves:rajma chawal" not in {f["id"] for f in out["facts"]}


def test_memory_route(client):
    _seed(ORDERS, KC)
    resp = client.get(f"/api/memory/{U}")
    assert resp.status_code == 200
    assert any(f["id"] == "loves:paneer butter masala" for f in resp.json()["facts"])


def test_an_order_replaces_an_unconfirmed_home_dinner_but_not_a_confirmed_one():
    orders = [_order("x1", "2026-12-08", "Butter Chicken"),            # dinner on the planned, unconfirmed day
              _order("x2", "2026-12-01", "Pizza"),                     # dinner on a day they loved the home meal
              _order("x3", "2026-12-09", "Thali", slot="lunch")]       # lunch leaves the home meal alone
    _seed(orders, KC)
    home = {e["day"]: e for e in episodes.build(U, TODAY)["episodes"] if e["source"] == "home"}
    assert (home["2026-12-08"]["status"], home["2026-12-08"]["confidence"]) == ("replaced", 0.0)
    assert home["2026-12-01"]["status"] == "confirmed"
    assert home["2026-12-09"]["status"] == "planned"


def test_replaced_meals_do_not_count_as_eaten():
    # Kosha Mangsho planned on three days, each replaced by a dinner order: never "loves", and not in the home share.
    days = ["2026-11-24", "2026-12-01", "2026-12-08"]
    _seed([_order(f"x{i}", d, "Butter Chicken") for i, d in enumerate(days)], [_plan(i, d, "Kosha Mangsho") for i, d in enumerate(days)])
    built = episodes.build(U, TODAY)
    assert [e["status"] for e in built["episodes"] if e["source"] == "home"] == ["replaced"] * 3
    ids = {c["id"] for c in candidates.build(U, built["episodes"], built["eat_out"], TODAY)}
    assert "loves:kosha mangsho" not in ids and "loves:butter chicken" in ids


def test_one_busy_evening_is_not_a_favourite_ordering_day():
    burst = [_order(f"b{i}", "2026-12-08", n) for i, n in enumerate(["A", "B", "C", "D", "E", "F"])]  # all one Tuesday
    _seed(burst, [])
    built = episodes.build(U, TODAY)
    assert not any(c["kind"] == "order_day" for c in candidates.build(U, built["episodes"], built["eat_out"], TODAY))
