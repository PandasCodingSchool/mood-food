"""Nudges (PRD §5.4, D6): at most one gentle, useful message a day, decided here in code from templates.

The API's scheduler asks once in a while for each person with the ``nudges`` flag and delivers what comes back (and
keeps the one-a-day limit). Nothing is sent while the person has muted nudges or paused their memory, none after
9:30 pm, and no nudge ever talks about mood ("Feeling tired?" is banned; "Something quick tonight?" is fine), even
when a check-in is the reason for it.
"""

from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Optional

from app.brain.insights import BANNED
from app.history.normalise import IST
from app.learning import store
from app.memory.curator import FRAMES

MUTED_KEY = "nudges_muted"
EVENING = (17, 21, 30)          # 5 pm … 9:30 pm IST
SLOW_MINUTES = 60               # X6: a weeknight dish this slow…
LOW_ENERGY = 4                  # …on a check-in at or below this energy
MOOD_WORDS = re.compile(r"\b(feel\w*|mood|tired|exhausted|energy|low|stress\w*|sad|down|upset|anxious)\b", re.I)


def muted(user_id: str) -> bool:
    return store.get_usage(user_id, MUTED_KEY, False) is True


def set_muted(user_id: str, value: bool) -> None:
    store.set_usage(user_id, MUTED_KEY, bool(value))


def safe(n: dict) -> bool:
    text = f"{n['title']} {n['body']}"
    return not (BANNED.search(text) or FRAMES.search(text) or MOOD_WORDS.search(text))


def _in_evening(now: datetime) -> bool:
    start, end_h, end_m = EVENING
    return start <= now.hour and (now.hour, now.minute) < (end_h, end_m)


def _energy_today(user_id: str, now: datetime) -> Optional[int]:
    # Check-in days are keyed by the UTC date of the API's server_ts (learner).
    day = now.astimezone(timezone.utc).date().isoformat()
    row = store.fetchone("SELECT energy FROM mood_checkins WHERE user_id = ? AND day = ? ORDER BY signal_id DESC LIMIT 1", (user_id, day))
    return row["energy"] if row else None


def decide(user_id: str, now: Optional[datetime] = None, tonight_slot: Optional[dict] = None, cross_mode: bool = False) -> Optional[dict]:
    """The one nudge worth sending now, or None. ``tonight_slot`` (from the API): tonight's KitchenCircle meal for this
    person, ``{"title", "minutes", "weekday"}``."""
    from app.memory import cross_mode as cm
    from app.memory import curator

    now = (now or datetime.now(IST)).astimezone(IST)
    if muted(user_id) or curator.paused(user_id):
        return None
    candidates: list[dict] = []
    tonight = cm.tonight(user_id, now.date())
    if _in_evening(now):
        slot = tonight_slot or {}
        energy = _energy_today(user_id, now)
        if (tonight["state"] == "cooking" and slot.get("minutes") and slot["minutes"] >= SLOW_MINUTES and now.weekday() < 5
                and energy is not None and energy <= LOW_ENERGY):
            # X6: a quick swap; the reason (their check-in) is never said.
            candidates.append({"kind": "quick_swap", "title": "Something quick tonight?",
                               "body": f"Tonight's {slot.get('title') or tonight['meal']} takes about {slot['minutes']} min. "
                                       "Haldi can swap in a 25-minute dish.", "route": "/kitchen-circle/chat"})
        if tonight["state"] == "cooking" and now.hour < 19:
            candidates.append({"kind": "tonight_plan", "title": f"Tonight's plan is {tonight['meal']}",
                               "body": "Still on? Tap to see the day or change it.", "route": "/kitchen-circle"})
        if cross_mode and tonight["state"] == "skipped":
            # X2: not eating the planned meal at home tonight.
            candidates.append({"kind": "tonight_out", "title": "Picks for tonight",
                               "body": f"Not having {tonight['meal']} at home tonight? Haldi has a few picks ready.", "route": "/home"})
    if now.weekday() == 5 and 10 <= now.hour < 13:
        loved = cm.household_loved(user_id, now.date())
        if loved:
            candidates.append({"kind": "weekend_loved", "title": f"{loved[0]} again?",
                               "body": f"Your household loved {loved[0]} at home. Add it to next week's plan?", "route": "/kitchen-circle"})
    return next((n for n in candidates if safe(n)), None)


# Meal-time picks (push only, sent by the API's scheduler at the time the person chose): the top "Suggested for you"
# dish for that meal, with its grounded reason when it keeps the content rules.
MEAL_SLOTS = {"morning": ("breakfast", "Breakfast idea: {dish}", "Picked for your morning. Tap to see where to order it nearby."),
              "evening": ("dinner", "Dinner tonight: {dish}?", "Picked for tonight. Tap to see where to order it nearby.")}


async def meal_pick(user_id: str, which: str, preferences: Optional[dict] = None) -> Optional[dict]:
    """The pick to push for ``which`` (morning | evening), or None. Never mentions mood or health."""
    from urllib.parse import quote

    from app.brain import suggest as sos
    from app.memory import curator

    if which not in MEAL_SLOTS or curator.paused(user_id):
        return None
    slot, title_tpl, fallback_body = MEAL_SLOTS[which]
    out = await sos.suggest(user_id, slot=slot, count=3, preferences=preferences)
    recs = out.get("recommendations") or []
    if not recs:
        return None
    dish = recs[0].get("dish") or {}
    name, dish_id = dish.get("name"), dish.get("id") or ""
    if not name:
        return None
    reason = ((out.get("reasons") or {}).get(dish_id) or {}).get("text")
    n = {"kind": f"meal_{which}", "title": title_tpl.format(dish=name), "body": reason or fallback_body,
         "route": f"/order/choose?dishName={quote(name)}&dishId={quote(dish_id)}", "dish_id": dish_id or None}
    if not safe(n):
        n["body"] = fallback_body
    return n if safe(n) else None
