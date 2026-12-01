"""Memory controls (PRD §5.3): keep out of the household, pause, forget everything, export; clean dish names."""

from app.learning import learner
from app.memory import context, curator, episodes
from tests.test_memory import KC, ORDERS, TODAY, U, _order, _seed


def _edit(i, payload):
    learner.apply_signal(U, {"id": i, "type": "memory_edit", "payload": payload, "context": {}})


async def _memory():
    _seed(ORDERS, KC, consents={"orders": True, "home_meals": True, "share_tastes_household": True})
    await curator.curate(U, today=TODAY)


async def test_a_memory_kept_out_of_the_household_never_reaches_household_haldi():
    await _memory()
    assert "Loved at home: Rajma Chawal" in context.household_lines(U)
    _edit(900, {"fact_id": "loves:rajma chawal", "action": "household_off"})
    assert "Loved at home: Rajma Chawal" not in context.household_lines(U)
    assert next(f for f in curator.facts(U) if f["id"] == "loves:rajma chawal")["household_ok"] is False
    _edit(901, {"fact_id": "loves:rajma chawal", "action": "household_on"})
    assert "Loved at home: Rajma Chawal" in context.household_lines(U)


async def test_paused_memory_is_shown_but_not_used_or_updated():
    await _memory()
    before = curator.facts(U)
    _edit(910, {"action": "pause"})
    assert curator.for_agent(U) == [] and context.household_lines(U) == []
    out = await curator.curate(U, refresh=True, today=TODAY)
    assert out["paused"] is True and out["facts"] == before          # still visible to the person
    _edit(911, {"action": "resume"})
    assert curator.for_agent(U) == before


async def test_forget_all_forgets_everything_for_good():
    await _memory()
    _edit(920, {"fact_id": "loves:rajma chawal", "action": "household_off"})
    _edit(921, {"action": "forget_all"})
    assert curator.facts(U) == []
    assert (await curator.curate(U, refresh=True, today=TODAY))["facts"] == []   # same evidence never brings them back
    assert curator.private_ids(U) == set()


def test_order_quantities_are_cleaned_where_episodes_are_built():
    _seed([_order("q1", "2026-12-02", "Veg Biryani x2"), _order("q2", "2026-12-05", "Veg Biryani X 3")])
    names = {d["name"] for e in episodes.build(U, TODAY)["episodes"] for d in e["dishes"]}
    assert names == {"Veg Biryani"}


async def test_export_holds_episodes_memories_checkins_and_settings(client):
    await _memory()
    _edit(930, {"fact_id": "loves:paneer butter masala", "action": "delete"})
    out = client.get(f"/api/memory/{U}/export").json()
    assert out["episodes"] and out["consents"]["orders"] is True and out["memory_paused"] is False
    statuses = {m["id"]: m["status"] for m in out["memories"]}
    assert statuses["loves:paneer butter masala"] == "user_deleted"
    assert "checkins" in out and out["kept_out_of_household"] == []


async def test_remember_keeps_their_words_and_survives_curation():
    await _memory()
    _edit(940, {"action": "remember", "statement": "Vegetarian on Tuesdays"})
    await curator.curate(U, refresh=True, today=TODAY)
    told = next(f for f in curator.facts(U) if f["id"] == "told:vegetarian on tuesdays")
    assert told["statement"] == "Vegetarian on Tuesdays" and told["why"] == "you told us"


def test_a_logged_meal_is_an_episode_and_counts_in_your_food():
    from app.your_food import summary

    _seed([], [], consents={"orders": True})
    learner.apply_signal(U, {"id": 950, "type": "meal_logged", "payload": {"dish": "Pav Bhaji x2", "day": "2026-12-05", "where": "out"}, "context": {}})
    learner.apply_signal(U, {"id": 951, "type": "meal_logged", "payload": {"dish": "Khichdi", "day": "2026-12-06", "where": "home"}, "context": {}})
    eps = episodes.build(U, TODAY)["episodes"]
    assert [(e["source"], e["where"], e["dishes"][0]["name"]) for e in eps] == [("logged", "out", "Pav Bhaji"), ("logged", "home", "Khichdi")]
    h = summary.summary(U, "2026-12", TODAY)["cards"]["home_vs_ordered"]
    assert (h["home"], h["ordered"], h["eaten_out"]) == (1, 0, 1)
