"""Your Food cards and the monthly recap (PRD §5.2). All numbers and lines come from code, from the person's own
episodes; nothing here is used for decisions, so it is not gated on the memory consents.

Counted as eaten: orders, and home meals someone confirmed (feedback or attendance). A planned home meal nobody
confirmed is not shown as eaten (D4); it is counted apart so the screen can say so. No calories, prices or
restaurant names, and no judgement either way about cooking or ordering.
"""

from __future__ import annotations

import re
from collections import Counter
from datetime import date, datetime, timedelta
from typing import Any, Optional

from app.history.normalise import IST
from app.learning import store
from app.memory import episodes as episodes_mod

MONTH = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
MONTH_NAMES = ("January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
               "November", "December")
MIN_ROUTINE_DATES = 3
TOP = 5


def month_of(day: date) -> str:
    return day.strftime("%Y-%m")


def bounds(month: str) -> tuple[date, date]:
    first = date.fromisoformat(f"{month}-01")
    nxt = (first.replace(day=28) + timedelta(days=4)).replace(day=1)
    return first, nxt - timedelta(days=1)


def previous(month: str) -> str:
    return month_of(bounds(month)[0] - timedelta(days=1))


def label(month: str) -> str:
    first = bounds(month)[0]
    return f"{MONTH_NAMES[first.month - 1]} {first.year}"


clean = episodes_mod.clean_name


def _key(name: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"\(.*?\)", "", clean(name).lower())).strip()


def _title(text: str) -> str:
    return text.replace("_", " ").strip().title()


def eaten(eps: list[dict]) -> list[dict]:
    """Orders and confirmed home meals: what Your Food shows as eaten."""
    return [e for e in eps if e["status"] == "confirmed"]


def _in(eps: list[dict], month: str) -> list[dict]:
    first, last = bounds(month)
    return [e for e in eps if first.isoformat() <= e["day"] <= last.isoformat()]


def _dishes(eps: list[dict]) -> dict[str, str]:
    """key → display name."""
    out: dict[str, str] = {}
    for e in eps:
        for d in e["dishes"]:
            out.setdefault(_key(d["name"]), clean(d["name"]))
    return out


def _cuisines(eps: list[dict]) -> Counter:
    return Counter(d["cuisine"] for e in eps for d in e["dishes"] if d.get("cuisine"))


def _variety(month_eps: list[dict], before: list[dict], last_month_eps: list[dict]) -> dict:
    dishes, seen = _dishes(month_eps), set(_dishes(before))
    new = [name for k, name in dishes.items() if k not in seen]
    return {"dishes": len(dishes), "cuisines": len(_cuisines(month_eps)), "new_dishes": new[:TOP], "new_count": len(new),
            "last_month": {"dishes": len(_dishes(last_month_eps)), "cuisines": len(_cuisines(last_month_eps))}}


def _at_home(e: dict) -> bool:
    return e["source"] == "home" or (e["source"] == "logged" and e.get("where") == "home")


def _home_vs_ordered(month_eps: list[dict], planned_home: int, month: str) -> dict:
    first, last = bounds(month)
    weeks = []
    start = first - timedelta(days=first.weekday())
    while start <= last:
        end = start + timedelta(days=6)
        week = [e for e in month_eps if max(start, first).isoformat() <= e["day"] <= min(end, last).isoformat()]
        weeks.append({"week_start": max(start, first).isoformat(), "home": sum(_at_home(e) for e in week),
                      "ordered": sum(e["source"] == "order" for e in week)})
        start = end + timedelta(days=1)
    return {"home": sum(_at_home(e) for e in month_eps), "ordered": sum(e["source"] == "order" for e in month_eps),
            "eaten_out": sum(e["source"] == "logged" and e.get("where") == "out" for e in month_eps),
            "planned_unconfirmed": planned_home, "weeks": weeks}


def _cuisine_map(month_eps: list[dict], before: list[dict]) -> dict:
    cuisines = _cuisines(month_eps)
    proteins = Counter(d["protein"] for e in month_eps for d in e["dishes"] if d.get("protein"))
    seen = set(_cuisines(before))
    return {"top": [{"cuisine": _title(c), "count": n} for c, n in cuisines.most_common(TOP)],
            "proteins": [{"protein": _title(p), "count": n} for p, n in proteins.most_common(3)],
            "first_time": [_title(c) for c in cuisines if c not in seen][:3]}


def _routines(upto: list[dict], eat_out: list[dict], month: str) -> list[str]:
    """Habits up to the end of this month, each on 3+ different dates."""
    lines: list[str] = []
    orders = [e for e in upto if e["source"] == "order"]
    days_by_weekday: dict[str, set] = {}
    for o in orders:
        days_by_weekday.setdefault(o["weekday"], set()).add(o["day"])
    if days_by_weekday:
        weekday, dates = max(days_by_weekday.items(), key=lambda kv: len(kv[1]))
        if len(dates) >= MIN_ROUTINE_DATES:
            lines.append(f"You order most on {weekday.title()}s")
    slots = Counter(o["slot"] for o in orders if o.get("slot"))
    if slots and sum(slots.values()) >= MIN_ROUTINE_DATES:
        slot, n = slots.most_common(1)[0]
        if n / sum(slots.values()) >= 0.5:
            lines.append(f"Most of your orders are for {slot.replace('_', ' ')}")
    last = bounds(month)[1]
    outs = Counter(o["weekday"] for o in eat_out if o["day"] <= last.isoformat())
    if outs:
        weekday, n = outs.most_common(1)[0]
        if n >= 2:
            lines.append(f"{weekday.title()} is often eat-out night")
    homes = Counter(e["weekday"] for e in upto if e["source"] == "home")
    if homes:
        weekday, n = homes.most_common(1)[0]
        if n >= MIN_ROUTINE_DATES:
            lines.append(f"{weekday.title()} is a home-cooking night")
    return lines


def _favourites(month_eps: list[dict]) -> dict:
    loved = _dishes([e for e in month_eps if e["source"] == "home" and e.get("outcome") == "loved"])
    counts = Counter(_key(d["name"]) for e in month_eps if e["source"] == "order" for d in e["dishes"])
    names = _dishes([e for e in month_eps if e["source"] == "order"])
    return {"loved_at_home": list(loved.values())[:TOP],
            "reordered": [{"name": names[k], "times": n} for k, n in counts.most_common(TOP) if n >= 2]}


def _spend(user_id: str, month: str) -> dict:
    """Opt-in (PRD §5.2): food orders and grocery orders this month, in rupees. Personal only; never in the recap."""
    from app.brain import orders as brain_orders

    first, last = bounds(month)
    within = lambda o: first.isoformat() <= str(o.get("ordered_at") or "")[:10] <= last.isoformat()  # noqa: E731
    amount = lambda rows: round(sum(float(o.get("total") or 0) for o in rows if within(o)))  # noqa: E731
    food = brain_orders.load(user_id)
    groceries = list((store.get_usage(user_id, "grocery_orders", {}) or {}).values())
    return {"food_orders": amount(food), "food_order_count": sum(1 for o in food if within(o)),
            "groceries": amount(groceries), "grocery_order_count": sum(1 for o in groceries if within(o))}


def _recap(month: str, cards: dict) -> dict:
    v, h, c, f = cards["variety"], cards["home_vs_ordered"], cards["cuisines"], cards["favourites"]
    lines = []
    if v["dishes"]:
        lines.append(f"{v['dishes']} different dishes across {v['cuisines']} cuisines")
    if v["new_count"]:
        lines.append(f"{v['new_count']} new {'dish' if v['new_count'] == 1 else 'dishes'} tried")
    if c["first_time"]:
        lines.append(f"First taste of {c['first_time'][0]}")
    if h["home"] or h["ordered"]:
        lines.append(f"{h['home']} home-cooked, {h['ordered']} ordered in")
    if f["loved_at_home"]:
        lines.append(f"Loved at home: {f['loved_at_home'][0]}")
    elif f["reordered"]:
        lines.append(f"Back again: {f['reordered'][0]['name']}")
    return {"title": f"Your Food, {MONTH_NAMES[bounds(month)[0].month - 1]}", "lines": lines[:5]}


def summary(user_id: str, month: Optional[str] = None, today: Optional[date] = None, spend: bool = False) -> dict[str, Any]:
    today = today or datetime.now(IST).date()
    built = episodes_mod.build(user_id, today)
    all_eps, eat_out = built["episodes"], built["eat_out"]
    done = eaten(all_eps)
    # No month asked for: this month, or the latest month with meals when this one has none yet (e.g. the 1st).
    with_meals = sorted({e["day"][:7] for e in done}, reverse=True)
    month = month or (month_of(today) if not with_meals or with_meals[0] == month_of(today) else with_meals[0])
    first, last = bounds(month)
    month_eps = _in(done, month)
    before = [e for e in done if e["day"] < first.isoformat()]
    upto = [e for e in done if e["day"] <= last.isoformat()]
    planned_home = sum(e["source"] == "home" and e["status"] == "planned" for e in _in(all_eps, month))
    cards = {
        "variety": _variety(month_eps, before, _in(done, previous(month))),
        "home_vs_ordered": _home_vs_ordered(month_eps, planned_home, month),
        "cuisines": _cuisine_map(month_eps, before),
        "routines": _routines(upto, eat_out, month),
        "favourites": _favourites(month_eps),
    }
    if spend:
        cards["spend"] = _spend(user_id, month)
    months = sorted(set(with_meals) | {month_of(today)}, reverse=True)[:12]
    return {"month": month, "label": label(month), "has_data": bool(month_eps), "cards": cards,
            "recap": _recap(month, cards), "months": months}
