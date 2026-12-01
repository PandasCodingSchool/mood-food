"""What Haldi may know from someone's food memory, per surface (PRD §6.5). Built in code, never by a model.

The household chat is read by everyone in the household, so its context holds only what is already household
knowledge: home-cooked favourites and dislikes (from KitchenCircle feedback, never orders, games or style), and
eat-out nights. Personal tastes need the ``share_tastes_household`` consent. Lines are written from templates,
not from the curator's or the user's wording, which may say things meant only for them.
"""

from __future__ import annotations

import asyncio
import json
import logging

from app.learning import store

logger = logging.getLogger("memory")

MAX_LINES = 8
# Personal tastes that came only from home meals (household-visible evidence).
_HOME_TASTES = {"loves": "Loved at home: {s}", "not_keen": "Not a hit at home: {s}"}
_HOUSEHOLD = {"eat_out_night": "{s}: often eat out"}


def _title(text: str) -> str:
    return text.replace("_", " ").strip().title()


def household_lines(user_id: str) -> list[str]:
    """The speaker's memory, cut down to what may be said in the shared household chat."""
    lines = []
    for kind, subject in _household_items(user_id):
        template = _HOUSEHOLD.get(kind) or _HOME_TASTES[kind]
        lines.append(template.format(s=_title(subject)))
    return lines[:MAX_LINES]


def household_tastes(user_id: str) -> dict[str, list[str]]:
    """The same household-safe memory as dishes, for planning: loved at home / not a hit at home."""
    items = _household_items(user_id)
    return {"loves": [s for k, s in items if k == "loves"], "not_keen": [s for k, s in items if k == "not_keen"]}


def _household_items(user_id: str) -> list[tuple[str, str]]:
    """(kind, subject) the household chat may use: home-only tastes (with share_tastes_household) and eat-out nights;
    nothing while memory is paused or that the person kept out of the household."""
    from app.memory import curator

    if curator.paused(user_id):
        return []
    private = curator.private_ids(user_id)
    consents = store.get_usage(user_id, "consents", {}) or {}
    share_tastes = consents.get("share_tastes_household") is True
    rows = store.fetchall(
        "SELECT fact_id, kind, subject, evidence_json FROM memory_facts WHERE user_id = ? AND status = 'active' ORDER BY support DESC, fact_id",
        (user_id,),
    )
    items = []
    for r in rows:
        if r["fact_id"] in private:
            continue
        evidence = json.loads(r["evidence_json"]) if r["evidence_json"] else {}
        if r["kind"] in _HOUSEHOLD or (r["kind"] in _HOME_TASTES and share_tastes and not evidence.get("times_ordered")):
            items.append((r["kind"], r["subject"]))
    return items


def refresh_soon(user_id: str) -> None:
    """Bring the memory up to date in the background (free when nothing changed: the curator is cached)."""
    from app.memory import curator

    async def run() -> None:
        try:
            await curator.curate(user_id)
        except Exception as exc:  # noqa: BLE001 — a background refresh never affects the chat
            logger.warning("background memory refresh failed: %s", type(exc).__name__)

    try:
        asyncio.get_running_loop().create_task(run())
    except RuntimeError:
        pass  # no loop (sync caller): the next memory view refreshes it
