"""Nudges (PRD §5.4, D6): at most one a day (API), only in the evening window, muteable, never mood-worded."""

from datetime import datetime

import pytest

from app import nudges
from app.history.normalise import IST
from app.learning import learner, store
from tests.test_cross_mode import _consent, _kc

U = "nudge-user"
WED_6PM = datetime(2026, 12, 9, 18, 0, tzinfo=IST)
SLOW = {"title": "Kosha Mangsho", "minutes": 90, "weekday": 2}


def _checkin(energy, day="2026-12-09"):
    store.execute("INSERT INTO mood_checkins (user_id, signal_id, energy, stress, hunger, social, day) VALUES (?, ?, ?, 4, 6, 4, ?)",
                  (U, 1, energy, day))


def test_x6_low_energy_and_a_slow_weeknight_dish_gets_a_quick_swap_never_naming_the_mood():
    _kc(U, "2026-12-09", "Kosha Mangsho")
    _checkin(2)
    n = nudges.decide(U, WED_6PM, SLOW)
    assert n["kind"] == "quick_swap" and n["title"] == "Something quick tonight?"
    assert nudges.MOOD_WORDS.search(f"{n['title']} {n['body']}") is None


def test_without_a_low_check_in_it_is_the_plan_reminder():
    _kc(U, "2026-12-09", "Kosha Mangsho")
    _checkin(8)
    assert nudges.decide(U, WED_6PM, SLOW)["kind"] == "tonight_plan"


def test_x2_only_with_cross_mode():
    _kc(U, "2026-12-09", "Dal Tadka", attendance={"status": "absent"})
    assert nudges.decide(U, WED_6PM) is None
    assert nudges.decide(U, WED_6PM, cross_mode=True)["kind"] == "tonight_out"


def test_saturday_morning_suggests_a_household_favourite():
    _consent(U, home_meals=True)
    _kc(U, "2026-12-08", "Rajma Chawal", feedback={"outcome": "loved"})
    n = nudges.decide(U, datetime(2026, 12, 12, 11, 0, tzinfo=IST))
    assert n["kind"] == "weekend_loved" and "Rajma Chawal" in n["body"]


@pytest.mark.parametrize("when", [datetime(2026, 12, 9, 21, 45, tzinfo=IST), datetime(2026, 12, 9, 12, 0, tzinfo=IST)])
def test_nothing_outside_the_window(when):
    _kc(U, "2026-12-09", "Kosha Mangsho")
    assert nudges.decide(U, when, SLOW) is None


def test_muted_or_paused_means_nothing():
    _kc(U, "2026-12-09", "Kosha Mangsho")
    learner.apply_signal(U, {"id": 80, "type": "nudge_settings", "payload": {"muted": True}, "context": {}})
    assert nudges.muted(U) and nudges.decide(U, WED_6PM, SLOW) is None
    learner.apply_signal(U, {"id": 81, "type": "nudge_settings", "payload": {"muted": False}, "context": {}})
    store.set_usage(U, "memory_paused", True)
    assert nudges.decide(U, WED_6PM, SLOW) is None


def test_a_mood_worded_template_would_be_dropped():
    assert nudges.safe({"title": "Feeling tired?", "body": "x"}) is False
    assert nudges.safe({"title": "Something quick tonight?", "body": "A 25-minute dish."}) is True


def test_routes(client):
    _kc(U, "2026-12-09", "Kosha Mangsho")
    res = client.post(f"/api/nudges/{U}", json={"now": WED_6PM.isoformat(), "tonight": SLOW}).json()
    assert res["nudge"]["kind"] == "tonight_plan"
    assert client.get(f"/api/nudges/{U}/settings").json() == {"muted": False}
