"""Household Haldi's plan_from_memory (PRD §5.4): favourites + a few new dishes, safe for everyone, never auto-applied."""

from app.kitchen_circle import agent
from app.learning import store
from tests.test_kitchen_circle_agent import RECIPES, req
from tests.test_memory_context import U, _fact

EXTRA = [
    {"recipe_id": "dal", "version_id": "dal-v1", "title": "Dal Tadka", "dietary_tags": ["vegetarian"], "allergens": [], "ingredients": ["dal"], "source": "catalog", "cuisine": "north_indian"},
    {"recipe_id": "idli", "version_id": "idli-v1", "title": "Idli Sambar", "dietary_tags": ["vegetarian"], "allergens": [], "ingredients": ["rice"], "source": "catalog", "cuisine": "south_indian"},
    {"recipe_id": "gobi", "version_id": "gobi-v1", "title": "Aloo Gobi", "dietary_tags": ["vegetarian"], "allergens": [], "ingredients": ["gobi"], "source": "catalog", "cuisine": "north_indian"},
]


def _agent(memory=True):
    store.set_usage(U, "consents", {"orders": True, "home_meals": True, "share_tastes_household": True})
    _fact("loves:rajma chawal", "loves", "rajma chawal", {"times_at_home": 3, "loved_at_home": 2})
    _fact("loves:lemon rice", "loves", "lemon rice", {"times_at_home": 2})          # loved, but someone can't eat peanuts
    _fact("not_keen:aloo gobi", "not_keen", "aloo gobi", {"times_not_for_me": 2})
    _fact("loves:butter chicken", "loves", "butter chicken", {"times_ordered": 4})  # order-based: never household
    r = req("plan the week with our favourites and two new ones", recipes=RECIPES + EXTRA)
    return agent.KitchenAgent(r.model_copy(update={"memory_for": U if memory else None}))


def test_plans_favourites_then_new_dishes_and_waits_for_a_tap():
    a = _agent()
    out = a.run_tool("plan_from_memory", {"new_dishes": 2})
    assert out["ok"] is True and a.actions == []                              # nothing planned yet
    plan = out["plan"]
    assert plan[0]["meal"] == "Rajma Chawal" and plan[0]["why"] == "favourite"
    meals = [p["meal"] for p in plan]
    assert "Lemon Rice" not in meals and "Aloo Gobi" not in meals             # unsafe for someone / not a hit
    assert sum(p["why"] == "new" for p in plan) == 2
    assert "2026-11-05" not in {p["date"] for p in plan}                       # already has Egg Curry
    labels = [o.label for o in a.clarification.options]
    assert labels == ["Plan these", "Only the favourites"]
    assert [x.type for x in a.clarification.options[0].actions] == ["SET_MEAL"] * len(plan)
    assert len(a.clarification.options[1].actions) == 1


def test_without_memory_it_says_so():
    out = _agent(memory=False).run_tool("plan_from_memory", {"new_dishes": 2})
    assert out["ok"] is False and "suggest_meals" in out["error"]


def test_the_question_never_names_order_based_tastes():
    a = _agent()
    a.run_tool("plan_from_memory", {"new_dishes": 0})
    text = a.clarification.question + " ".join(x.summary for o in a.clarification.options for x in o.actions)
    assert "butter chicken" not in text.lower()


async def test_the_agent_turn_ends_with_the_plan_as_a_question():
    from tests.test_kitchen_circle_agent import call, keyed, scripted, turn

    a = _agent()
    _create, client_patch = scripted(turn(call("plan_from_memory", new_dishes=1)))
    with keyed(), client_patch:
        res = await a.run()
    assert res.clarification is not None and res.actions == []
    assert res.clarification.options[0].label == "Plan these"
    assert res.steps[0]["tool"] == "plan_from_memory"
