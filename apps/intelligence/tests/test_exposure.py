"""Variety: picks shown day after day without being chosen slide down, vetoed dishes stay down, near ties shuffle per
day; anonymous requests rank as before; "Suggested for you" keeps their diet."""

import json
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import pytest

from app.brain import suggest as sos
from app.data.dishes import DISHES_BY_ID
from app.decisions import jev
from app.learning import exposure, learner, store
from app.schemas.request import RecommendationConfig, UserContext
from app.services.shortlist import build_scored_shortlist
from tests.test_brain import _history
from tests.test_engine import FakeJev
from tests.test_houses import _feed

NOW = datetime(2026, 12, 29, 12, 0, tzinfo=timezone.utc)


def _run(user: str, at: datetime, selected: list[str], rid: str) -> None:
    store.execute(
        "INSERT INTO recommendation_runs (request_id, user_id, created_at, mode, selected_json) VALUES (?, ?, ?, ?, ?)",
        (rid, user, at.strftime("%Y-%m-%d %H:%M:%S"), "sos_home", json.dumps(selected)))


def _pick(user: str, dish: str, kind: str, at: datetime, signal_id: int) -> None:
    store.execute("INSERT INTO recent_picks (user_id, signal_id, dish_id, kind, created_at) VALUES (?, ?, ?, ?, ?)",
                  (user, signal_id, dish, kind, at.strftime("%Y-%m-%d %H:%M:%S")))


def _ctx() -> UserContext:
    return UserContext.model_validate({"mood": {"primary": "happy"}, "situational": {"time_of_day": "dinner", "day_of_week": "wednesday"}})


def test_shown_on_several_days_without_an_order_costs_more_each_day():
    for d in range(3):                                   # 3 days, two views on the first (counted once)
        _run("u1", NOW - timedelta(days=d, hours=1), ["a", "b"], f"r{d}")
    _run("u1", NOW - timedelta(hours=2), ["a"], "r0b")
    _run("u1", NOW - timedelta(days=10), ["c"], "old1")  # outside the window
    _run("u1", NOW - timedelta(days=11), ["c"], "old2")
    _run("u1", NOW - timedelta(hours=3), ["once"], "r-once")
    pen = exposure.exposure_penalties("u1", NOW)
    assert pen["a"] == pen["b"] == -2 * exposure.PER_DAY
    assert "c" not in pen and "once" not in pen
    assert exposure.exposure_penalties(None, NOW) == {}


def test_ordered_or_liked_after_being_shown_is_never_penalised():
    for d in range(4):
        _run("u2", NOW - timedelta(days=d, hours=1), ["fav", "meh"], f"s{d}")
    _pick("u2", "fav", "order", NOW - timedelta(days=1), 1)
    _pick("u2", "meh", "post_meal", NOW - timedelta(days=1), 2)     # not an order or like
    pen = exposure.exposure_penalties("u2", NOW)
    assert "fav" not in pen and pen["meh"] == -min(exposure.MAX_PENALTY, 3 * exposure.PER_DAY)


def test_a_not_feeling_it_veto_keeps_the_dish_down_for_two_weeks():
    learner.apply_signal("u3", {"id": 1, "type": "veto", "payload": {"dish_id": "in_004", "reason": "not_feeling_it"}, "context": {"server_ts": "2026-12-20T10:00:00Z"}})
    assert exposure.veto_penalties("u3", "2026-12-29") == {"in_004": -exposure.VETO_PENALTY}
    assert exposure.veto_penalties("u3", "2027-01-05") == {}                        # 16 days later
    learner.apply_signal("u3", {"id": 2, "type": "veto", "payload": {"dish_id": "in_002", "reason": "too_pricey"}, "context": {"server_ts": "2026-12-28T10:00:00Z"}})
    assert "in_002" not in exposure.veto_penalties("u3", "2026-12-29")             # price, not the dish


def test_variety_is_stable_within_a_day_changes_across_days_and_stays_below_real_gaps():
    ids = [f"d{i}" for i in range(40)]
    today = exposure.variety("u4", ids, "dinner", "2026-12-29")
    assert today == exposure.variety("u4", ids, "dinner", "2026-12-29")
    assert today != exposure.variety("u4", ids, "dinner", "2026-12-30")
    assert today != exposure.variety("u4", ids, "lunch", "2026-12-29")
    assert all(0 <= v <= exposure.VARIETY_MAX for v in today.values())
    assert exposure.variety(None, ids, "dinner") == {}


def test_shortlist_ties_rotate_by_day_for_a_user_and_anonymous_ranking_is_unchanged():
    anon = build_scored_shortlist(_ctx(), RecommendationConfig(count=3))
    assert not any({"variety", "exposure", "vetoed"} & set(s.parts) for s in anon)
    tops = set()
    for day in ("2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29"):
        with patch.object(exposure, "datetime", wraps=datetime) as dt:
            dt.now.return_value = datetime.fromisoformat(day + "T12:00:00+00:00")
            ranked = build_scored_shortlist(_ctx(), RecommendationConfig(count=3), user_id="u5")
        tops.add(ranked[0].dish.id)
        # Only ties move: the shuffle never beats a real score difference.
        base = {s.dish.id: s.total - s.parts.get("variety", 0) for s in ranked}
        assert max(base.values()) - base[ranked[0].dish.id] < 0.5
    assert len(tops) > 1


def test_a_dish_shown_all_week_without_an_order_leaves_the_top_of_the_shortlist():
    first = build_scored_shortlist(_ctx(), RecommendationConfig(count=3), user_id="u6")[0].dish.id
    for d in range(4):
        _run("u6", datetime.now(timezone.utc) - timedelta(days=d, hours=1), [first], f"w{d}")
    again = build_scored_shortlist(_ctx(), RecommendationConfig(count=3), user_id="u6")
    assert again[0].dish.id != first
    hit = next((s for s in again if s.dish.id == first), None)
    assert hit is None or hit.parts["exposure"] < 0


@pytest.fixture
def eater():
    _feed("s9", _history())
    return "s9"


async def test_suggested_for_you_keeps_their_diet_and_caches_per_preferences(eater):
    from app.services import shortlist

    seen = []
    real = shortlist.build_scored_shortlist

    def spy(ctx, *a, **kw):
        seen.append(ctx.preferences)
        return real(ctx, *a, **kw)

    fake = FakeJev(fit=lambda n: 0.8)
    with patch.object(jev, "get_client", return_value=fake), patch.object(shortlist, "build_scored_shortlist", side_effect=spy):
        await sos.suggest(eater, slot="dinner", daytype="weekday")
        veg = await sos.suggest(eater, slot="dinner", daytype="weekday",
                                preferences={"dietary_restrictions": ["vegetarian"], "allergies": ["dairy"], "cuisine_types": ["south_indian"]})
    assert veg["cached"] is False                          # other limits, other answer
    assert seen[-1].dietary_restrictions == ["vegetarian"] and seen[-1].allergies == ["dairy"] and seen[-1].cuisine_types == ["south_indian"]
    for r in veg["recommendations"]:
        d = DISHES_BY_ID[r["dish"]["id"]]
        assert "non_veg" not in d.dietary_tags and "dairy" not in d.allergens
