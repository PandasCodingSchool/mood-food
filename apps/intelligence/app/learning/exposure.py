"""Variety: what the person has already been shown, and a daily tie-break.

Two named shortlist parts (only for a known user; anonymous requests and evals rank as before):

- ``exposure`` (≤ 0): a dish that was picked for them on several different days in the last week, and that they
  neither ordered nor liked since, slides down (each extra day costs more, capped). A dish they ordered or liked after
  it was shown is never penalised: showing their favourite again is the point.
- ``variety`` (0 … VARIETY_MAX): a small per-person, per-day, per-meal shuffle of near ties. Shortlist totals are often
  exactly equal (same mood, energy and meal-time parts), and ties fell back to catalog order, so the same dishes
  won every day. Smaller than any real score gap, so it only reorders ties; stable within a day (and the caches).

Vetoed dishes: ``veto_penalties`` (≤ 0): "not feeling it" or "had it recently" keeps that dish down for a while.
"""

from __future__ import annotations

import hashlib
import json
import logging
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Iterable, Optional

from app.learning import store

logger = logging.getLogger("exposure")

WINDOW_DAYS = 7
MIN_DAYS = 2               # shown on 2+ different days before it counts
PER_DAY = 2.0              # penalty for each day beyond the first
MAX_PENALTY = 6.0
VARIETY_MAX = 0.3          # real score gaps are ≥ 0.5 (meal-time / tier parts); ties are 0
VETO_DAYS = 14
VETO_PENALTY = 8.0
RUN_ROWS = 300             # newest runs read per person (several surfaces log a run per view)
VETO_KEY = "veto_penalties"


def _ts(value: Any) -> datetime:
    t = value if isinstance(value, datetime) else datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    return t if t.tzinfo else t.replace(tzinfo=timezone.utc)   # SQLite CURRENT_TIMESTAMP is UTC


def shown_days(user_id: str, now: Optional[datetime] = None) -> dict[str, list[datetime]]:
    """dish id -> the first time it was picked for them on each different day of the window."""
    now = now or datetime.now(timezone.utc)
    since = now - timedelta(days=WINDOW_DAYS)
    rows = store.fetchall(
        "SELECT created_at, selected_json FROM recommendation_runs WHERE user_id = ? ORDER BY created_at DESC "
        f"LIMIT {RUN_ROWS}", (user_id,))
    days: dict[str, dict[str, datetime]] = defaultdict(dict)
    for r in rows:
        try:
            at = _ts(r["created_at"])
            if at < since:
                continue
            for dish_id in json.loads(r["selected_json"] or "[]"):
                day = at.date().isoformat()
                if day not in days[dish_id] or at < days[dish_id][day]:
                    days[dish_id][day] = at
        except (ValueError, TypeError):
            continue
    return {d: sorted(v.values()) for d, v in days.items()}


def _engaged_since(user_id: str, since: datetime) -> dict[str, datetime]:
    """dish id -> their latest order or like (from the learner's recent_picks)."""
    rows = store.fetchall(
        "SELECT dish_id, created_at FROM recent_picks WHERE user_id = ? AND kind IN ('order', 'like') AND dish_id IS NOT NULL "
        "ORDER BY created_at DESC LIMIT 500", (user_id,))
    out: dict[str, datetime] = {}
    for r in rows:
        try:
            at = _ts(r["created_at"])
        except (ValueError, TypeError):
            continue
        if at >= since and (r["dish_id"] not in out or at > out[r["dish_id"]]):
            out[r["dish_id"]] = at
    return out


def exposure_penalties(user_id: Optional[str], now: Optional[datetime] = None) -> dict[str, float]:
    """dish id -> penalty (negative) for picks shown again and again without being chosen."""
    if not user_id:
        return {}
    now = now or datetime.now(timezone.utc)
    try:
        shown = shown_days(user_id, now)
        if not shown:
            return {}
        engaged = _engaged_since(user_id, now - timedelta(days=WINDOW_DAYS))
        out: dict[str, float] = {}
        for dish_id, firsts in shown.items():
            if len(firsts) < MIN_DAYS:
                continue
            # Ordered or liked after it was first shown: they want it, keep showing it.
            if dish_id in engaged and engaged[dish_id] >= firsts[0]:
                continue
            out[dish_id] = -min(MAX_PENALTY, PER_DAY * (len(firsts) - 1))
        return out
    except Exception:  # noqa: BLE001 - variety is a nicety; it must never break recommendations
        logger.warning("exposure penalties failed for %s", user_id, exc_info=True)
        return {}


def record_veto(user_id: str, dish_id: Optional[str], day: str) -> None:
    if not dish_id or not day:
        return
    vetoes = store.get_usage(user_id, VETO_KEY, {}) or {}
    vetoes[str(dish_id)] = day
    cutoff = (datetime.fromisoformat(day) - timedelta(days=VETO_DAYS)).date().isoformat() if len(day) == 10 else ""
    store.set_usage(user_id, VETO_KEY, {k: v for k, v in vetoes.items() if v >= cutoff})


def veto_penalties(user_id: Optional[str], today: Optional[str] = None) -> dict[str, float]:
    if not user_id:
        return {}
    today = today or datetime.now(timezone.utc).date().isoformat()
    cutoff = (datetime.fromisoformat(today) - timedelta(days=VETO_DAYS)).date().isoformat()
    vetoes = store.get_usage(user_id, VETO_KEY, {}) or {}
    return {d: -VETO_PENALTY for d, day in vetoes.items() if day and day >= cutoff}


def variety(user_id: Optional[str], dish_ids: Iterable[str], slot: Optional[str], day: Optional[str] = None) -> dict[str, float]:
    """A stable-for-the-day shuffle of near ties: dish id -> 0 … VARIETY_MAX."""
    if not user_id:
        return {}
    day = day or datetime.now(timezone.utc).date().isoformat()
    out = {}
    for dish_id in dish_ids:
        h = hashlib.sha1(f"{user_id}|{day}|{slot or ''}|{dish_id}".encode()).digest()
        out[dish_id] = round(VARIETY_MAX * int.from_bytes(h[:4], "big") / 0xFFFFFFFF, 3)
    return out


def fingerprint(user_id: Optional[str]) -> list:
    """What changes these parts, for result caches keyed by evidence: the day and the vetoes."""
    if not user_id:
        return []
    return [datetime.now(timezone.utc).date().isoformat(), sorted((store.get_usage(user_id, VETO_KEY, {}) or {}).items())]
