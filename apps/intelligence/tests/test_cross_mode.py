"""Cross-mode moments (PRD §5.5) behind cross_mode_memory: X1/X4 shift the household planner without revealing
anyone; X2/X5 reach only the person's own picks; X3 remembers the pantry game for the grocery list."""

from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from app.brain import suggest as sos
from app.kitchen_circle.planner import autofill
from app.kitchen_circle.schemas import AutofillRequest
from app.learning import learner, store
from app.memory import cross_mode
from app.observability import flags_var
from tests.test_memory import _order

WEEK = ["2026-12-07", "2026-12-08", "2026-12-09"]
A, B = "member-a", "member-b"


@pytest.fixture
def flag_on():
    token = flags_var.set(frozenset({"cross_mode_memory"}))
    yield
    flags_var.reset(token)


def _consent(uid, **c):
    store.set_usage(uid, "consents", c)


def _request(signals=None):
    recipes = [{"recipe_id": r, "version_id": f"{r}-v1", "title": t, "source": "catalog", "default_servings": 4, "dietary_tags": ["vegetarian"],
                "allergens": [], "ingredients": [i], "cuisine": c}
               for r, t, i, c in [("pbm", "Paneer Butter Masala", "paneer", "north_indian"), ("dal", "Dal Tadka", "dal", "north_indian"),
                                  ("hakka", "Veg Hakka Noodles", "noodles", "indo_chinese")]]
    return AutofillRequest.model_validate({
        "members": [{"user_id": A, "role": "owner"}, {"user_id": B, "role": "member"}],
        "slots": [{"slot_id": f"s{i}", "planned_for": d, "weekday": i, "state": "blank", "servings": 4} for i, d in enumerate(WEEK)],
        "recipes": recipes, "member_signals": signals or {}, "alternatives": 2})


def test_x1_repeat_orders_need_the_orders_consent_and_never_add_a_reason(flag_on):
    store.set_usage(A, "food_orders", {o["order_id"]: o for o in [_order("a1", "2026-12-02", "Paneer Butter Masala"), _order("a2", "2026-12-04", "Paneer Butter Masala x2")]})
    _consent(A)
    assert cross_mode.member_signals([A], date(2026, 12, 7)) == {}
    _consent(A, orders=True)
    signals = cross_mode.member_signals([A], date(2026, 12, 7))
    assert signals[A]["ordered_repeats"] == ["paneer butter masala"]
    plain, crossed = autofill(_request()), autofill(_request(signals))
    score = lambda res: next(p.score for s in res.proposals for p in [s.pick, *s.alternatives] if p.recipe_id == "pbm")  # noqa: E731
    assert score(crossed) < score(plain)
    text = " ".join(r for s in crossed.proposals for p in [s.pick, *s.alternatives] for r in p.reasons).lower()
    assert "order" not in text and "paneer butter masala" not in text


def test_x4_cravings_need_share_tastes_and_nudge_that_cuisine(flag_on):
    store.set_usage(B, "last_craving_day", "2026-12-05")
    store.set_usage(B, "last_craving_tags", ["Chinese"])
    _consent(B, share_tastes_household=True)
    signals = cross_mode.member_signals([B], date(2026, 12, 7))
    assert signals[B]["craving_cuisines"] == ["chinese"]
    hakka = lambda res: next(p for s in res.proposals for p in [s.pick, *s.alternatives] if p.recipe_id == "hakka")  # noqa: E731
    assert hakka(autofill(_request(signals))).breakdown.cross_mode > 0
    _consent(B, share_tastes_household=False)
    assert cross_mode.member_signals([B], date(2026, 12, 7)) == {}


def test_paused_memory_shares_nothing(flag_on):
    store.set_usage(B, "last_craving_day", "2026-12-05")
    store.set_usage(B, "last_craving_tags", ["chinese"])
    _consent(B, share_tastes_household=True)
    store.set_usage(B, "memory_paused", True)
    assert cross_mode.member_signals([B], date(2026, 12, 7)) == {}


def test_the_route_ignores_signals_sent_by_a_caller_and_needs_the_flag(client):
    body = _request({A: {"ordered_repeats": ["dal tadka"], "craving_cuisines": []}}).model_dump(mode="json")
    res = client.post("/api/kitchen-circle/autofill", json=body).json()
    assert all(p["pick"]["breakdown"]["cross_mode"] == 0 for p in res["proposals"])


def _kc(uid, day, title, **extra):
    events = store.get_usage(uid, "kc_events", []) or []
    events.append({"signal_id": len(events) + 1, "kind": "plan", "household_id": "h", "slot_date": day, "meal_title": title, "state": "planned"})
    for kind, payload in extra.items():
        events.append({"signal_id": len(events) + 1, "kind": kind, "household_id": "h", "slot_date": day, **payload})
    store.set_usage(uid, "kc_events", events)


def test_tonight_and_household_loved():
    today = date(2026, 12, 10)
    _consent(A, home_meals=True)
    _kc(A, "2026-12-08", "Rajma Chawal", feedback={"outcome": "loved"})
    _kc(A, "2026-12-10", "Dal Tadka", attendance={"status": "absent"})
    assert cross_mode.tonight(A, today) == {"state": "skipped", "meal": "Dal Tadka", "cuisine": "north_indian"}
    assert cross_mode.household_loved(A, today) == ["Rajma Chawal"]
    assert cross_mode.tonight(B, today)["state"] == "none"


def _scored(name, cuisine, dish_id):
    return SimpleNamespace(dish=SimpleNamespace(name=name, cuisine=cuisine, id=dish_id))


def test_x2_and_x5_move_picks_only_when_nobody_cooks_for_them():
    ranked = [_scored("Veg Burger", "american", "b"), _scored("Chole Bhature", "indian", "c"), _scored("Rajma Chawal", "indian", "r")]
    out, reasons = sos._apply_cross_mode(ranked, {"tonight": {"state": "skipped", "meal": "Dal Tadka", "cuisine": "north_indian"}, "loved": ["Rajma Chawal"]})
    assert [s.dish.id for s in out] == ["r", "c", "b"]
    assert reasons["r"]["kind"] == "household_loved" and reasons["c"]["text"] == "Something like tonight's Dal Tadka at home"
    same, none = sos._apply_cross_mode(ranked, {"tonight": {"state": "cooking", "meal": "Dal Tadka", "cuisine": "north_indian"}, "loved": []})
    assert same == ranked and none == {}
    assert sos._apply_cross_mode(ranked, None) == (ranked, {})


def test_cross_mode_inputs_need_the_flag_and_dinner(flag_on):
    now = datetime(2026, 12, 10, 20, 0, tzinfo=sos.IST)
    assert sos._cross_mode_inputs(A, "dinner", now) is not None
    assert sos._cross_mode_inputs(A, "lunch", now) is None
    token = flags_var.set(frozenset())
    assert sos._cross_mode_inputs(A, "dinner", now) is None
    flags_var.reset(token)


def test_x3_pantry_game_items_are_remembered_for_three_days():
    now = datetime(2026, 12, 10, 12, 0, tzinfo=timezone.utc)
    learner.apply_signal(A, {"id": 70, "type": "pantry", "payload": {"items": ["Onion", "tomatoes"], "chose": "cook"},
                             "context": {"server_ts": now.isoformat()}})
    assert cross_mode.recent_pantry(A, now + timedelta(days=1)) == ["onion", "tomatoes"]
    assert cross_mode.recent_pantry(A, now + timedelta(days=4)) == []


def test_x3_route_needs_the_forwarded_flag(client):
    learner.apply_signal(A, {"id": 71, "type": "pantry", "payload": {"items": ["onion"], "chose": "cook"},
                             "context": {"server_ts": datetime.now(timezone.utc).isoformat()}})
    assert client.get(f"/api/cross-mode/{A}/pantry").json() == {"items": []}
    assert client.get(f"/api/cross-mode/{A}/pantry", headers={"X-Flags": "cross_mode_memory"}).json() == {"items": ["onion"]}


def test_suggest_route_hears_the_flag_through_the_middleware(client, monkeypatch):
    seen = {}

    async def fake(user_id, **kw):
        seen["on"] = cross_mode.enabled()
        return {"recommendations": []}

    monkeypatch.setattr(sos, "suggest", fake)
    client.post(f"/api/brain/{A}/suggest", json={}, headers={"X-Flags": "cross_mode_memory,other"})
    assert seen.get("on") is True


def test_autofill_route_applies_x1_with_the_flag_even_in_its_thread(client):
    store.set_usage(A, "food_orders", {o["order_id"]: o for o in [_order("a1", "2026-12-02", "Dal Tadka"), _order("a2", "2026-12-04", "Dal Tadka")]})
    _consent(A, orders=True)
    body = _request().model_dump(mode="json")
    res = client.post("/api/kitchen-circle/autofill", json=body, headers={"X-Flags": "cross_mode_memory"}).json()
    dal = [p for s in res["proposals"] for p in [s["pick"], *s["alternatives"]] if p["recipe_id"] == "dal"]
    assert dal and all(p["breakdown"]["cross_mode"] < 0 for p in dal)


def test_houses_count_confirmed_home_meals_only_with_cross_mode_and_consent(flag_on):
    from app.brain import houses

    _kc(A, "2026-11-20", "Rajma Chawal", feedback={"outcome": "loved"})
    _kc(A, "2026-11-21", "Dal Tadka")                                    # planned, unconfirmed: not evidence
    _consent(A)
    assert houses.home_meals_as_orders(A) == []
    _consent(A, home_meals=True)
    meals = houses.home_meals_as_orders(A)
    assert [m["items"][0]["name"] for m in meals] == ["Rajma Chawal"] and meals[0]["total"] is None
    token = flags_var.set(frozenset())
    assert houses.home_meals_as_orders(A) == []
    flags_var.reset(token)
