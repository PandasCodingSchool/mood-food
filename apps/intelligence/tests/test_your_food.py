"""Your Food cards, the monthly recap and the Mood & Food journal (PRD §5.1–5.2)."""

from datetime import date

import pytest

from app.learning import learner, store
from app.your_food import journal, summary
from tests.test_memory import KC, ORDERS, U, _order, _seed

TODAY = date(2026, 12, 10)


def _checkin(i, day, energy=5, stress=3, hunger=5, social=3):
    store.execute("INSERT INTO mood_checkins (user_id, signal_id, energy, stress, hunger, social, day) VALUES (?, ?, ?, ?, ?, ?, ?)",
                  (U, i, energy, stress, hunger, social, day))


def test_month_cards_count_orders_and_confirmed_home_meals_only():
    _seed(ORDERS, KC, consents={})                      # Your Food is the person's own view: not gated on memory consents
    out = summary.summary(U, "2026-12", TODAY)
    h = out["cards"]["home_vs_ordered"]
    assert (h["home"], h["ordered"]) == (2, 2)          # rajma ×2 loved; 12-03 skipped; 12-08 planned and 12-09 not confirmed
    assert h["planned_unconfirmed"] == 2
    assert sum(w["home"] + w["ordered"] for w in h["weeks"]) == 4
    v = out["cards"]["variety"]
    assert v["dishes"] == 3 and set(v["new_dishes"]) == {"Rajma Chawal", "Chole Bhature"}   # paneer was ordered in November
    assert v["last_month"]["dishes"] == 3                # paneer ×2, dal makhani, veg biryani
    assert out["cards"]["favourites"]["loved_at_home"] == ["Rajma Chawal"]
    assert out["label"] == "December 2026" and out["has_data"] and "2026-11" in out["months"]


def test_routines_need_three_dates_and_recap_has_no_prices_or_places():
    _seed(ORDERS, KC)
    out = summary.summary(U, "2026-12", TODAY)
    assert "You order most on Fridays" in out["cards"]["routines"]            # 11-20, 11-27, 12-04
    assert "Friday is often eat-out night" in out["cards"]["routines"]
    recap = out["recap"]
    assert recap["title"] == "Your Food, December" and recap["lines"]
    text = " ".join(recap["lines"])
    assert "₹" not in text and "300" not in text and " R " not in f" {text} "


def test_with_no_month_it_opens_on_the_latest_month_with_meals():
    _seed(ORDERS, KC)
    assert summary.summary(U, None, date(2027, 1, 1))["month"] == "2026-12"     # nothing in January yet
    assert summary.summary(U, None, TODAY)["month"] == "2026-12"


def test_order_quantities_are_not_part_of_the_dish():
    _seed([_order("q1", "2026-12-02", "Veg Biryani x2"), _order("q2", "2026-12-05", "Veg Biryani")])
    out = summary.summary(U, "2026-12", TODAY)
    assert out["cards"]["variety"]["dishes"] == 1
    assert out["cards"]["favourites"]["reordered"] == [{"name": "Veg Biryani", "times": 2}]


def test_an_empty_month_says_so():
    _seed()
    out = summary.summary(U, "2026-10", TODAY)
    assert out["has_data"] is False and out["recap"]["lines"] == []


def test_journal_shows_check_ins_beside_meals_whatever_the_consents():
    _seed(ORDERS, KC, consents={})
    _checkin(1, "2026-12-01", energy=2)
    _checkin(2, "2026-12-01", energy=8, social=8)        # the latest check-in of the day wins
    out = journal.journal(U, "2026-12", TODAY)
    day = next(d for d in out["days"] if d["day"] == "2026-12-01")
    assert day["checkin"]["mood"] == "adventurous" and day["meals"][0]["name"] == "Rajma Chawal"
    planned = next(d for d in out["days"] if d["day"] == "2026-12-08")
    assert planned["checkin"] is None and planned["meals"][0]["status"] == "planned"
    assert out["patterns"] == [] and out["mood_consent"] is None


def _pattern_history():
    """12 days: high-energy days bring a new dish, other days repeat an order."""
    orders, i = [], 100
    for n, day in enumerate(["2026-11-20", "2026-11-22", "2026-11-24", "2026-11-26", "2026-11-28", "2026-11-30"]):
        orders.append(_order(f"new{n}", day, f"New Dish {n}", cuisine="japanese"))
        _checkin(i := i + 1, day, energy=8)
    for n, day in enumerate(["2026-11-21", "2026-11-23", "2026-11-25", "2026-11-27", "2026-11-29", "2026-12-01"]):
        orders.append(_order(f"same{n}", day, "Dal Makhani"))
        _checkin(i := i + 1, day, energy=5)
    return orders


@pytest.mark.parametrize("consent", [None, False])
def test_patterns_need_the_mood_consent(consent):
    _seed(_pattern_history(), consents={"mood": consent} if consent is not None else {})
    assert journal.journal(U, "2026-12", TODAY)["patterns"] == []


def test_patterns_with_consent_are_neutral_food_choice_lines():
    _seed(_pattern_history(), consents={"mood": True})
    out = journal.journal(U, "2026-12", TODAY)
    ids = {p["id"] for p in out["patterns"]}
    assert {"new_high_energy", "cuisine_high_energy"} <= ids
    for p in out["patterns"]:
        assert "stress" not in p["text"].lower() and "feel" not in p["text"].lower()
        assert p["evidence"]


def test_patterns_need_eight_check_ins_in_thirty_days():
    _seed(_pattern_history(), consents={"mood": True})
    assert journal.journal(U, "2026-12", date(2027, 1, 20))["patterns"] == []       # all check-ins older than 30 days


def test_mood_delete_signals_remove_a_day_or_everything():
    _seed()
    _checkin(1, "2026-12-01")
    _checkin(2, "2026-12-02")
    learner.apply_signal(U, {"id": 50, "type": "mood_delete", "payload": {"day": "2026-12-01"}, "context": {}})
    assert set(journal.checkins(U)) == {"2026-12-02"}
    learner.apply_signal(U, {"id": 51, "type": "mood_delete", "payload": {"all": True}, "context": {}})
    assert journal.checkins(U) == {}


def test_routes(client):
    _seed(ORDERS, KC)
    assert client.get(f"/api/your-food/{U}?month=2026-12").json()["month"] == "2026-12"
    assert client.get(f"/api/your-food/{U}/journal").status_code == 200
    assert client.get(f"/api/your-food/{U}?month=2026-13").status_code == 422


def test_spend_is_only_there_when_asked_and_never_in_the_recap():
    _seed(ORDERS, KC)
    store.set_usage(U, "grocery_orders", {"g1": {"order_id": "g1", "ordered_at": "2026-12-03T10:00:00+05:30", "total": 640}})
    assert "spend" not in summary.summary(U, "2026-12", TODAY)["cards"]
    out = summary.summary(U, "2026-12", TODAY, spend=True)
    assert out["cards"]["spend"] == {"food_orders": 600, "food_order_count": 2, "groceries": 640, "grocery_order_count": 1}
    assert "₹" not in " ".join(out["recap"]["lines"]) and "600" not in " ".join(out["recap"]["lines"])


async def test_haldi_search_finds_named_and_described_dishes_within_hard_limits():
    from app.haldi import search

    light = await search.search(U, cuisines=["middle eastern"], feel=["light"])
    assert light["query"]["cuisines"] == ["mediterranean"] and all(r["dish"]["cuisine"] == "mediterranean" for r in light["recommendations"])
    hummus = await search.search(U, dish="hummus")
    assert hummus["recommendations"][0]["dish"]["name"] == "Hummus Platter"
    veg = await search.search(U, dish="shawarma", veg_only=True)
    assert veg["recommendations"] and all("Chicken" not in r["dish"]["name"] for r in veg["recommendations"])
    nut_free = await search.search(U, dish="hummus", preferences={"allergies": ["nuts"]})
    assert all(r["dish"]["name"] != "Hummus Platter" for r in nut_free["recommendations"])   # catalog tags hummus with nuts


def test_feel_words_and_fattoush():
    from app.brain.insights import BANNED
    from app.haldi import search

    assert search.normalise_feel(["warm", "Healthy", "crispy", "nonsense"]) == ["comfort", "light", "crispy"]
    assert not BANNED.search("Lebanese Fattoush") and BANNED.search("too much fat")
