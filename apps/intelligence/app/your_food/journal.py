"""Mood & Food journal (PRD §5.1): each day's check-in next to what was eaten, and food-choice patterns.

The journal is the person's own log, so it shows their check-ins whatever the consents say. Patterns are memory
drawn from mood, so they need the `mood` consent (unanswered = no) and enough evidence: 8+ check-ins in the last
30 days. Patterns are written by code from fixed templates, about energy, hunger and company only: never stress,
never "you eat X when you feel Y" as a problem. Each still goes through the memory wording checks.
"""

from __future__ import annotations

from collections import Counter
from datetime import date, datetime, timedelta
from typing import Any, Optional

from app.brain.insights import BANNED
from app.history.normalise import IST
from app.learning import store
from app.memory import episodes as episodes_mod
from app.memory.curator import FRAMES
from app.your_food import summary as summary_mod

MIN_CHECKINS_30D = 8
PATTERN_DAYS = 90
MIN_BUCKET_DAYS = 3
MIN_GAP = 0.25
HIGH_ENERGY, LOW_ENERGY, COMPANY = 7, 4, 6


def mood_label(c: dict) -> str:
    """Mirror of mobile ``moodFromCheckin`` (no occasion on the server)."""
    energy, stress, hunger, social = (c.get(k) or 5 for k in ("energy", "stress", "hunger", "social"))
    if stress >= 7:
        return "stressed"
    if hunger >= 8:
        return "hungry"
    if energy <= 4:
        return "tired"
    if energy >= 7 and social >= 7:
        return "adventurous"
    return "happy"


def checkins(user_id: str) -> dict[str, dict]:
    """The latest check-in per day: day → levels."""
    rows = store.fetchall("SELECT energy, stress, hunger, social, day FROM mood_checkins WHERE user_id = ? ORDER BY signal_id",
                          (user_id,))
    return {r["day"]: {k: r[k] for k in ("energy", "stress", "hunger", "social")} for r in rows if r["day"]}


def delete(user_id: str, day: Optional[str]) -> None:
    """Forget one day's check-ins, or all of them (``day=None``). The API removes the signals too."""
    if day:
        store.execute("DELETE FROM mood_checkins WHERE user_id = ? AND day = ?", (user_id, day))
    else:
        store.execute("DELETE FROM mood_checkins WHERE user_id = ?", (user_id,))


def _share(days: list[dict], test) -> Optional[float]:
    return sum(1 for d in days if test(d)) / len(days) if days else None


def _contrast(pattern_id: str, text: str, inside: list[dict], outside: list[dict], test, what: str) -> Optional[dict]:
    """A pattern when ``test`` holds clearly more often on the ``inside`` days than on the others."""
    if len(inside) < MIN_BUCKET_DAYS or len(outside) < MIN_BUCKET_DAYS:
        return None
    a, b = _share(inside, test), _share(outside, test)
    if a is None or b is None or a - b < MIN_GAP:
        return None
    hits = sum(1 for d in inside if test(d))
    return {"id": pattern_id, "text": text, "evidence": f"{what} on {hits} of {len(inside)} days"}


def patterns(by_day: dict[str, dict], eps: list[dict], today: date) -> list[dict]:
    """Food-choice patterns over the last 90 days of check-in days that have a meal."""
    since = (today - timedelta(days=PATTERN_DAYS)).isoformat()
    seen: set[str] = set()
    meals_by_day: dict[str, list[dict]] = {}
    new_by_day: dict[str, bool] = {}
    for e in sorted(eps, key=lambda x: x["day"]):
        keys = {summary_mod._key(d["name"]) for d in e["dishes"]}
        new_by_day[e["day"]] = new_by_day.get(e["day"], False) or bool(keys - seen)
        seen |= keys
        meals_by_day.setdefault(e["day"], []).append(e)
    days = [{"day": day, "checkin": c, "meals": meals_by_day[day], "new": new_by_day[day]}
            for day, c in by_day.items() if day >= since and day in meals_by_day]
    energy = lambda d: d["checkin"].get("energy") or 5  # noqa: E731
    high = [d for d in days if energy(d) >= HIGH_ENERGY]
    low = [d for d in days if energy(d) <= LOW_ENERGY]
    company = [d for d in days if (d["checkin"].get("social") or 0) >= COMPANY]
    others = lambda group: [d for d in days if d not in group]  # noqa: E731
    ordered = lambda d: any(m["source"] == "order" for m in d["meals"])  # noqa: E731
    home = lambda d: any(m["source"] == "home" for m in d["meals"])  # noqa: E731
    found = [
        _contrast("new_high_energy", "On high-energy days you try new dishes more often", high, others(high),
                  lambda d: d["new"], "Something new"),
        _contrast("order_low_energy", "On low-energy days you tend to order in", low, others(low), ordered, "Ordered in"),
        _contrast("home_low_energy", "On low-energy days you tend to eat at home", low, others(low), home, "Ate at home"),
        _contrast("order_company", "With company, you tend to order in", company, others(company), ordered, "Ordered in"),
        _contrast("home_company", "With company, you tend to cook at home", company, others(company), home, "Ate at home"),
    ]
    if len(high) >= MIN_BUCKET_DAYS:
        cuisines = Counter(d2["cuisine"] for d in high for m in d["meals"] for d2 in m["dishes"] if d2.get("cuisine"))
        overall = Counter(d2["cuisine"] for d in days for m in d["meals"] for d2 in m["dishes"] if d2.get("cuisine"))
        if cuisines:
            cuisine, n = cuisines.most_common(1)[0]
            share_high, share_all = n / sum(cuisines.values()), overall[cuisine] / sum(overall.values())
            if share_high >= 0.5 and share_high - share_all >= MIN_GAP / 2:
                found.append({"id": "cuisine_high_energy", "text": f"On high-energy days you lean to {summary_mod._title(cuisine)}",
                              "evidence": f"{n} of {sum(cuisines.values())} dishes on those days"})
    return [p for p in found if p and not (BANNED.search(p["text"]) or FRAMES.search(p["text"]))]


def journal(user_id: str, month: Optional[str] = None, today: Optional[date] = None) -> dict[str, Any]:
    today = today or datetime.now(IST).date()
    month = month or summary_mod.month_of(today)
    first, last = summary_mod.bounds(month)
    by_day = checkins(user_id)
    built = episodes_mod.build(user_id, today)
    eps = [e for e in built["episodes"] if e["status"] in ("confirmed", "planned")]
    in_month = lambda d: first.isoformat() <= d <= last.isoformat()  # noqa: E731
    days: dict[str, dict] = {}
    for day, c in by_day.items():
        if in_month(day):
            days[day] = {"day": day, "checkin": {**c, "mood": mood_label(c)}, "meals": []}
    for e in eps:
        if in_month(e["day"]):
            row = days.setdefault(e["day"], {"day": e["day"], "checkin": None, "meals": []})
            row["meals"] += [{"name": summary_mod.clean(d["name"]), "source": e["source"], "status": e["status"]} for d in e["dishes"]]
    consent = (store.get_usage(user_id, "consents", {}) or {}).get("mood")
    recent = sum(1 for d in by_day if d >= (today - timedelta(days=30)).isoformat())
    found = patterns(by_day, summary_mod.eaten(eps), today) if consent is True and recent >= MIN_CHECKINS_30D else []
    return {"month": month, "label": summary_mod.label(month), "days": sorted(days.values(), key=lambda d: d["day"], reverse=True),
            "patterns": found, "mood_consent": consent, "checkins_30d": recent, "patterns_need": MIN_CHECKINS_30D}
