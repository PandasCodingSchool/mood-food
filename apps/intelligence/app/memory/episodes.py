"""Episodes: one row per eating occasion, ordered or home-cooked (PRD §6.2).

Built on read from what the learner already folds (``food_orders`` and ``kc_events``), so a
replay rebuilds them. Orders are confirmed by definition. A KitchenCircle day becomes a home
meal from its latest plan; the member's own feedback or attendance confirms or skips it.
A past planned meal nobody confirmed counts at lower confidence; future meals don't count.
"""

from __future__ import annotations

import re
from datetime import date, datetime
from functools import lru_cache
from typing import Any, Optional

from app.brain import orders as brain_orders
from app.history.normalise import IST
from app.learning import store

PLANNED_CONFIDENCE = 0.6
# Swiggy appends the quantity to item names ("Veg Biryani x2"); it is not part of the dish.
QTY = re.compile(r"\s*[x×]\s*\d+\s*$", re.I)
COOKED_STATES = {"planned", "locked"}
WEEKDAYS = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")


@lru_cache(maxsize=1)
def _catalogue_by_name() -> dict[str, Any]:
    from app.data.dishes import DISHES
    from app.food_graph.mapping import normalise

    return {normalise(d.name): d for d in DISHES}


def dish_profile(name: str, dish_id: Optional[str] = None) -> dict[str, Optional[str]]:
    """Cuisine and protein for a dish: the catalogue by id, then by name, then word rules."""
    from dataclasses import asdict

    from app.food_graph.mapping import normalise
    from app.history.profile import _from_catalog_or_rules

    d = _catalogue_by_name().get(normalise(name))
    profile = asdict(_from_catalog_or_rules(name, None, dish_id or (d.id if d else None)))
    return {"cuisine": profile.get("cuisine") if profile.get("cuisine") not in (None, "other") else None,
            "protein": profile.get("protein") if profile.get("protein") not in (None, "none") else None}


def clean_name(name: str) -> str:
    return QTY.sub("", name).strip()


def _from_orders(orders: list[dict]) -> list[dict]:
    out = []
    for o in orders:
        when = o.get("ordered_at")
        if not when:
            continue
        day = datetime.fromisoformat(when).astimezone(IST).date()
        dishes = []
        for it in o.get("items") or []:
            p = it.get("profile") or {}
            cuisine, protein = p.get("cuisine"), p.get("protein")
            dishes.append({"name": clean_name(it["name"]), "dish_id": it.get("dish_id"),
                           "cuisine": cuisine if cuisine not in (None, "other") else None,
                           "protein": protein if protein not in (None, "none") else None})
        if dishes:
            out.append({"id": f"order:{o['order_id']}", "source": "order", "day": day.isoformat(), "weekday": WEEKDAYS[day.weekday()],
                        "slot": o.get("meal_slot"), "dishes": dishes, "status": "confirmed", "confidence": 1.0, "outcome": None,
                        "household_id": None, "occasion": o.get("occasion")})
    return out


def _from_kitchen_circle(events: list[dict], today: date) -> tuple[list[dict], list[dict]]:
    """Home-meal episodes, plus eat-out days (household_out) for routines."""
    days: dict[tuple[str, str], dict] = {}
    for e in sorted(events, key=lambda x: x.get("signal_id") or 0):
        if not e.get("slot_date") or not e.get("household_id"):
            continue
        d = days.setdefault((e["household_id"], e["slot_date"]), {"plan": None, "feedback": None, "attendance": None, "reaction": None})
        if e["kind"] in d:
            d[e["kind"]] = e
    meals, eat_out = [], []
    for (household_id, slot_date), d in sorted(days.items(), key=lambda kv: kv[0][1]):
        day = date.fromisoformat(slot_date)
        plan = d["plan"]
        if day > today or not plan:
            continue
        base = {"day": slot_date, "weekday": WEEKDAYS[day.weekday()], "household_id": household_id}
        state = plan.get("state")
        if state == "household_out":
            eat_out.append({**base, "id": f"out:{household_id}:{slot_date}"})
            continue
        if state not in COOKED_STATES or not plan.get("meal_title"):
            continue
        outcome = (d["feedback"] or {}).get("outcome")
        absent = (d["attendance"] or {}).get("status") == "absent"
        status, confidence = (("skipped", 1.0) if outcome == "skipped" or absent
                              else ("confirmed", 1.0) if outcome in ("loved", "change") else ("planned", PLANNED_CONFIDENCE))
        if outcome == "moved":
            continue
        name = plan["meal_title"]
        meals.append({**base, "id": f"home:{household_id}:{slot_date}", "source": "home", "slot": None,
                      "dishes": [{"name": name, "dish_id": None, **dish_profile(name)}], "status": status, "confidence": confidence,
                      "outcome": outcome, "reaction": (d["reaction"] or {}).get("reaction"), "occasion": None})
    return meals, eat_out


def _from_logged(logged: dict) -> list[dict]:
    """Meals the person told us about (Haldi "log a meal"): eaten at home or out, on a given day."""
    out = []
    for key, m in sorted(logged.items()):
        try:
            day = date.fromisoformat(str(m.get("day")))
        except ValueError:
            continue
        name = clean_name(str(m.get("dish") or ""))
        if not name:
            continue
        out.append({"id": f"logged:{key}", "source": "logged", "where": m.get("where") if m.get("where") in ("home", "out") else "home",
                    "day": day.isoformat(), "weekday": WEEKDAYS[day.weekday()], "slot": None,
                    "dishes": [{"name": name, "dish_id": None, **dish_profile(name)}], "status": "confirmed", "confidence": 1.0,
                    "outcome": None, "household_id": None, "occasion": None})
    return out


def _replace_planned_by_orders(meals: list[dict], orders: list[dict]) -> None:
    """X7 (PRD §5.5): a dinner or late-night order on a day whose home meal nobody confirmed means this person
    didn't eat that meal. KitchenCircle plans one untimed meal a day, so lunch orders leave it alone; a confirmed
    home meal (feedback, attendance) always stands."""
    order_days = {o["day"] for o in orders if o.get("slot") in ("dinner", "late_night", None)}
    for meal in meals:
        if meal["status"] == "planned" and meal["day"] in order_days:
            meal.update(status="replaced", confidence=0.0)


def build(user_id: str, today: Optional[date] = None) -> dict[str, list[dict]]:
    """``{"episodes": [...], "eat_out": [...]}``, oldest first. Skipped and replaced home meals are kept (they are
    evidence too) but only confirmed and planned ones count as eaten."""
    today = today or datetime.now(IST).date()
    meals, eat_out = _from_kitchen_circle(store.get_usage(user_id, "kc_events", []) or [], today)
    orders = _from_orders(brain_orders.load(user_id))
    _replace_planned_by_orders(meals, orders)
    logged = _from_logged(store.get_usage(user_id, "logged_meals", {}) or {})
    episodes = sorted(orders + meals + logged, key=lambda e: e["day"])
    return {"episodes": episodes, "eat_out": eat_out}
