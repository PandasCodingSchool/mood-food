"""Cross-mode moments (PRD §5.5): MoodFood and KitchenCircle reading each other's memory, behind the
``cross_mode_memory`` flag (forwarded by the API as X-Flags). Everything here is computed in code.

Personal → household moments (X1, X4) only ever shift the household planner's scores; they add no reason that could
reveal one member's orders or cravings. Household → personal moments (X2, X5) only reach that person's own picks.
Each member's own consents and memory pause are respected.
"""

from __future__ import annotations

import re
from datetime import date, datetime, timedelta
from typing import Optional

from app.history.normalise import IST
from app.learning import store
from app.observability import flag_on

FLAG = "cross_mode_memory"
REPEAT_ORDERS = 2          # X1: the same dish ordered this often in the last 7 days
CRAVING_DAYS = 14          # X4: game cravings this recent
PANTRY_DAYS = 3            # X3: pantry game answers this recent


def enabled() -> bool:
    return flag_on(FLAG)


def dish_key(name: str) -> str:
    from app.memory.episodes import clean_name

    return re.sub(r"\s+", " ", re.sub(r"\(.*?\)", "", clean_name(name).lower())).strip()


def _usable(user_id: str, consent: str) -> bool:
    from app.memory import curator

    return (store.get_usage(user_id, "consents", {}) or {}).get(consent) is True and not curator.paused(user_id)


def member_signals(user_ids: list[str], week_start: date) -> dict[str, dict]:
    """X1 + X4 inputs per member: dishes they ordered 2+ times in the 7 days before the week (needs their `orders`
    consent), and cuisines their recent game cravings point at (needs `share_tastes_household`)."""
    from app.brain import orders as brain_orders
    from app.memory import episodes

    out: dict[str, dict] = {}
    since = (week_start - timedelta(days=7)).isoformat()
    for uid in user_ids:
        signal = {"ordered_repeats": [], "craving_cuisines": []}
        if _usable(uid, "orders"):
            counts: dict[str, int] = {}
            for e in episodes._from_orders(brain_orders.load(uid)):
                if since <= e["day"] < week_start.isoformat():
                    for d in e["dishes"]:
                        counts[dish_key(d["name"])] = counts.get(dish_key(d["name"]), 0) + 1
            signal["ordered_repeats"] = sorted(k for k, n in counts.items() if n >= REPEAT_ORDERS)
        if _usable(uid, "share_tastes_household"):
            day = store.get_usage(uid, "last_craving_day")
            if day and str(day) >= (week_start - timedelta(days=CRAVING_DAYS)).isoformat():
                tags = store.get_usage(uid, "last_craving_tags", []) or []
                signal["craving_cuisines"] = sorted({t.lower().replace(" ", "_") for t in tags if isinstance(t, str) and t.strip()})
        if signal["ordered_repeats"] or signal["craving_cuisines"]:
            out[uid] = signal
    return out


def tonight(user_id: str, today: Optional[date] = None) -> dict:
    """X2 / X5 input: tonight's home meal for this person — ``cooking`` (a meal they'll eat at home), ``skipped``
    (planned, but they're out or it was skipped), or ``none`` (nothing cooked tonight)."""
    from app.memory import episodes

    today = today or datetime.now(IST).date()
    events = store.get_usage(user_id, "kc_events", []) or []
    meals, eat_out = episodes._from_kitchen_circle(events, today)
    home = next((m for m in meals if m["day"] == today.isoformat()), None)
    if any(o["day"] == today.isoformat() for o in eat_out):
        return {"state": "none", "meal": None, "cuisine": None}
    if not home:
        return {"state": "none", "meal": None, "cuisine": None}
    dish = home["dishes"][0]
    return {"state": "skipped" if home["status"] == "skipped" else "cooking", "meal": dish["name"], "cuisine": dish.get("cuisine")}


def household_loved(user_id: str, today: Optional[date] = None) -> list[str]:
    """X5 input: home meals this person's household loved (their own KitchenCircle feedback; needs `home_meals`)."""
    from app.memory import episodes

    if not _usable(user_id, "home_meals"):
        return []
    built = episodes.build(user_id, today)
    loved = [e["dishes"][0]["name"] for e in built["episodes"] if e["source"] == "home" and e.get("outcome") == "loved"]
    return list(dict.fromkeys(reversed(loved)))[:5]   # most recent first


def recent_pantry(user_id: str, now: Optional[datetime] = None) -> list[str]:
    """X3 input: what the person said they have in the Pantry mode game in the last few days."""
    entry = store.get_usage(user_id, "pantry_items", {}) or {}
    at = entry.get("at")
    now = now or datetime.now(IST)
    if not at or (now - datetime.fromisoformat(at)).days >= PANTRY_DAYS:
        return []
    return [str(i) for i in entry.get("items") or []][:30]
