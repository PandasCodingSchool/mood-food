"""Candidate memories, computed in code from episodes (PRD §13A). The curator agent only picks
and phrases these; every number it may use is here, in ``evidence``.

Consent: order-based evidence needs the ``orders`` consent, home meals need ``home_meals``
(no answer = not asked = not used). Cravings come from games the user played to say what they
want, so they need neither. Mood is not used until the ``mood`` consent screen exists.
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta
from typing import Any, Optional

from app.history.normalise import IST
from app.learning import store

MIN_LOVES = 3            # times eaten (orders + confirmed home meals) before "loves"
MIN_LOVED_AT_HOME = 2    # or this many "loved it" at home
MIN_FOR_CUISINE = 5
CUISINE_SHARE = 0.3
MIN_FOR_STYLE = 8
STYLE_WINDOW_DAYS = 60
RHYTHM_WINDOW_DAYS = 30
CRAVING_DAYS = 14
MIN_ORDER_DAY_DATES = 3   # "orders most on Fridays" needs Fridays in at least this many different weeks


def _key(name: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"\(.*?\)", "", name.lower())).strip()


def _title(text: str) -> str:
    return text.replace("_", " ").strip().title()


def allowed_sources(consents: dict) -> set[str]:
    """Meals the person logged themselves count whenever memory has any source on."""
    sources = {src for src, scope in (("order", "orders"), ("home", "home_meals")) if consents.get(scope) is True}
    return sources | {"logged"} if sources else sources


def build(user_id: str, episodes: list[dict], eat_out: list[dict], today: Optional[date] = None) -> list[dict[str, Any]]:
    today = today or datetime.now(IST).date()
    consents = store.get_usage(user_id, "consents", {}) or {}
    sources = allowed_sources(consents)
    eps = [e for e in episodes if e["source"] in sources]
    eaten = [e for e in eps if e["status"] in ("confirmed", "planned")]
    out: list[dict[str, Any]] = []

    def add(kind: str, subject: str, statement: str, evidence: dict, scope: str = "personal") -> None:
        out.append({"id": f"{kind}:{subject}", "kind": kind, "subject": subject, "statement": statement,
                    "support": evidence.get("support", 0), "evidence": evidence, "scope": scope})

    # Loves: eaten often, or loved at home.
    dishes: dict[str, dict] = defaultdict(lambda: {"name": None, "ordered": 0, "home": 0, "loved": 0})
    for e in eaten:
        for d in e["dishes"]:
            row = dishes[_key(d["name"])]
            row["name"] = row["name"] or d["name"]
            row["ordered" if e["source"] == "order" else "home"] += 1
            row["loved"] += e.get("outcome") == "loved"
    for k, d in sorted(dishes.items(), key=lambda kv: -(kv[1]["ordered"] + kv[1]["home"] + kv[1]["loved"])):
        times = d["ordered"] + d["home"]
        if times >= MIN_LOVES or d["loved"] >= MIN_LOVED_AT_HOME:
            add("loves", k, f"Loves {d['name']}", {"support": times, "times_ordered": d["ordered"], "times_at_home": d["home"], "loved_at_home": d["loved"]})

    # Not keen: said "not for me" or asked for a change more than once.
    pushback: dict[str, dict] = defaultdict(lambda: {"name": None, "n": 0})
    for e in eps:
        if e["source"] == "home" and (e.get("reaction") == "not_for_me" or e.get("outcome") == "change"):
            row = pushback[_key(e["dishes"][0]["name"])]
            row["name"] = row["name"] or e["dishes"][0]["name"]
            row["n"] += 1
    for k, d in pushback.items():
        if d["n"] >= 2 and not any(c["id"] == f"loves:{k}" for c in out):
            add("not_keen", k, f"Not keen on {d['name']}", {"support": d["n"], "times_not_for_me": d["n"]})

    # Cuisines across home and orders (planned home meals count at their confidence).
    weights: Counter = Counter()
    for e in eaten:
        for d in e["dishes"]:
            if d.get("cuisine"):
                weights[d["cuisine"]] += e["confidence"] / len(e["dishes"])
    total = sum(weights.values())
    if len(eaten) >= MIN_FOR_CUISINE and total:
        for cuisine, w in weights.most_common(2):
            share = w / total
            if share >= CUISINE_SHARE:
                add("cuisine", cuisine, f"Leans {_title(cuisine)} ({round(share * 100)}% of meals)",
                    {"support": len(eaten), "share_pct": round(share * 100)})

    # Routines: eat-out nights at home; the day most orders land on.
    if "home" in sources:
        nights = Counter(o["weekday"] for o in eat_out)
        for weekday, n in nights.items():
            if n >= 2:
                add("eat_out_night", weekday, f"{_title(weekday)} is often eat-out night", {"support": n, "times": n}, scope="household")
    orders = [e for e in eaten if e["source"] == "order"]
    if len(orders) >= 5:
        weekday, n = Counter(e["weekday"] for e in orders).most_common(1)[0]
        # A habit, not one busy evening: that weekday on at least MIN_ORDER_DAY_DATES different dates.
        dates = {e["day"] for e in orders if e["weekday"] == weekday}
        if n >= 3 and len(dates) >= MIN_ORDER_DAY_DATES and n / len(orders) >= 0.35:
            add("order_day", weekday, f"Orders in most on {_title(weekday)}s", {"support": n, "orders_that_day": n, "share_pct": round(n / len(orders) * 100)})

    # Rhythm: home vs ordered, last 30 days, only with both consents.
    if {"order", "home"} <= sources:
        since = (today - timedelta(days=RHYTHM_WINDOW_DAYS)).isoformat()
        recent = [e for e in eaten if e["day"] >= since]
        home = sum(e["source"] == "home" for e in recent)
        if home >= 3 and len(recent) - home >= 3:
            pct = round(home / len(recent) * 100)
            add("rhythm", "home_vs_order", f"Home-cooked {pct}% of meals this month", {"support": len(recent), "home_pct": pct})

    # Style: how often the last two months' meals are new to them.
    since = (today - timedelta(days=STYLE_WINDOW_DAYS)).isoformat()
    window = [_key(d["name"]) for e in eaten if e["day"] >= since for d in e["dishes"]]
    if len(window) >= MIN_FOR_STYLE:
        variety = len(set(window)) / len(window)
        if variety >= 0.7:
            add("style", "explorer", "Loves trying new dishes", {"support": len(window), "distinct_share_pct": round(variety * 100)})
        elif variety <= 0.35:
            add("style", "loyalist", "Sticks to trusted favourites", {"support": len(window), "distinct_share_pct": round(variety * 100)})

    # Cravings from games in the last two weeks.
    day = store.get_usage(user_id, "last_craving_day")
    if day and str(day) >= (today - timedelta(days=CRAVING_DAYS)).isoformat():
        for tag in (store.get_usage(user_id, "last_craving_tags", []) or [])[:3]:
            if isinstance(tag, str) and tag.strip():
                add("craving", _key(tag), f"Craving {tag.replace('_', ' ')} lately", {"support": 1, "from": "games"})
    return out
