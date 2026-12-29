"""Ask MoodFood, global: a food chat that finds real dishes and restaurants near the person's address (live Swiggy).

The API owns identity (it sends the user id, their hard food limits and their Swiggy token); nothing is stored here.
The client resends the last few turns. Loop (as personal Haldi's): the model may ask for one or two searches, code runs
them on live Swiggy and drops what the person can't eat (``services/diet.allows_item``, never only the prompt), and
the model then answers picking only from those results. No model, a model error or an answer that breaks the
rules: the same search on their words, with a plain reply.
"""

from __future__ import annotations

import json
import logging
from datetime import datetime
from typing import Any, Optional

from app.config import settings
from app.history.normalise import IST, meal_slot
from app.lab import trace
from app.services import diet

logger = logging.getLogger("assistant_chat")

MAX_SEARCHES = 2
MAX_DISHES = 6
MAX_RESTAURANTS = 5
MAX_TURNS = 8
_POOL = 12          # results per search the model sees

_SYSTEM = """\
You are MoodFood's food assistant in India, chatting in the MoodFood app. You help the person decide what to eat and \
find it on Swiggy near their delivery address. You can search live Swiggy: dishes (any restaurant) or restaurants.

Context you get as JSON: their habits (from past orders), their food limits, the meal time, and what screen they are on.

Each turn return ONLY JSON:
- To search: {"search": {"kind": "dishes" | "restaurants", "query": "<2-4 plain food words, e.g. 'paneer tikka', \
'south indian breakfast', 'biryani'>"}}
- To answer: {"reply": "<1-3 short friendly sentences>", "dish_ids": ["<id from results>", ...], "restaurant_ids": \
["<id from results>", ...]}

Rules:
- Search before recommending anything to order; only name dishes and restaurants from the search results, by their ids.
- Results already respect their food limits; never suggest anything against them.
- At most 4 dishes and 3 restaurants. If nothing fits, say so and suggest a different search in your reply.
- Small talk or a question about food: answer briefly, no search needed (empty id lists).
- Never comment on weight, health, calories, diets or how they feel; no guilt, no "healthier".
"""


def _rules(preferences: Optional[dict]) -> diet.DietRules:
    p = preferences or {}
    return diet.make_rules(p.get("dietary_restrictions") or [], p.get("allergies") or [])


def _dish_out(i: Any) -> dict:
    return {"id": i.id, "name": i.name, "price": i.price, "image_url": i.image_url, "is_veg": i.is_veg, "rating": i.rating,
            "restaurant_id": i.restaurant_id, "restaurant_name": i.restaurant_name}


def _restaurant_out(r: Any) -> dict:
    return {"id": r.id, "name": r.name, "rating": r.rating, "eta_min": r.eta_min, "cuisines": list(r.cuisines or [])[:3],
            "image_url": r.image_url, "cost_for_two": r.cost_for_two}


async def run_search(service: Any, kind: str, query: str, address_id: str, rules: diet.DietRules) -> list[dict]:
    """One live search, limits applied, one dish per restaurant (Swiggy's order is relevance)."""
    query = " ".join(str(query).split())[:60]
    if not query:
        return []
    if kind == "restaurants":
        _, found = await service.search_restaurants(query, address_id=address_id)
        return [_restaurant_out(r) for r in found][:_POOL]
    _, items = await service.search_menu(query, address_id=address_id)
    seen: set[str] = set()
    out: list[dict] = []
    for i in items:
        if not i.restaurant_id or i.restaurant_id in seen or not diet.allows_item(i.name, i.description, i.is_veg, rules):
            continue
        seen.add(i.restaurant_id)
        out.append(_dish_out(i))
    return out[:_POOL]


def safe_reply(text: str) -> bool:
    from app.brain.insights import BANNED
    from app.memory.curator import FRAMES

    return bool(text.strip()) and not (BANNED.search(text) or FRAMES.search(text))


def _fallback_reply(query: str, dishes: list[dict], restaurants: list[dict]) -> str:
    if dishes:
        return f"Here's what I found for “{query}” near you."
    if restaurants:
        return f"These places near you match “{query}”."
    return f"I couldn't find “{query}” near you right now. Try another dish or cuisine?"


def _context(user_id: str, preferences: Optional[dict], screen: Optional[dict], now: datetime) -> dict:
    from app.brain.notes import notes

    try:
        habits = notes(user_id)[:8]
    except Exception:  # noqa: BLE001 - habits are context, never a reason to fail the chat
        habits = []
    p = preferences or {}
    return {
        "habits": habits,
        "food_limits": {"diet": p.get("dietary_restrictions") or [], "allergies": p.get("allergies") or []},
        "meal_time": meal_slot(now.hour),
        "screen": {k: v for k, v in (screen or {}).items() if v} or None,
    }


async def chat(user_id: str, messages: list[dict], address_id: Optional[str], service: Any,
               preferences: Optional[dict] = None, screen: Optional[dict] = None,
               now: Optional[datetime] = None) -> dict[str, Any]:
    now = (now or datetime.now(IST)).astimezone(IST)
    turns = [m for m in messages if m.get("content")][-MAX_TURNS:]
    last = next((m["content"] for m in reversed(turns) if m.get("role") == "user"), "")
    rules = _rules(preferences)
    if not last.strip():
        return {"success": False, "error": "Ask me something."}
    if not address_id:
        return {"success": True, "reply": "Choose a delivery address first, then I can find food near you.", "dishes": [],
                "restaurants": [], "method": "no_address", "searched": [], "address_required": True}

    results: dict[str, dict] = {}      # id -> dish or restaurant, for validating the answer
    kinds: dict[str, str] = {}
    searched: list[dict] = []

    async def search(kind: str, query: str) -> list[dict]:
        kind = "restaurants" if kind == "restaurants" else "dishes"
        found = await run_search(service, kind, query, address_id, rules)
        searched.append({"kind": kind, "query": query, "results": len(found)})
        for r in found:
            results[r["id"]] = r
            kinds[r["id"]] = kind
        return found

    answer: Optional[dict] = None
    method, rejected = "template", None
    if settings.openai_api_key:
        from app.llm import JsonChat

        llm = JsonChat(model=settings.openai_mini_model, kind="assistant_chat", temperature=0.4, max_tokens=350, timeout_s=12.0)
        convo: list[dict] = [{"role": "system", "content": _SYSTEM},
                             {"role": "system", "content": json.dumps(_context(user_id, preferences, screen, now))},
                             *({"role": "user" if m.get("role") == "user" else "assistant", "content": str(m["content"])[:800]}
                               for m in turns)]
        try:
            out = json.loads((await llm.ainvoke(convo)).content)
            while isinstance(out.get("search"), dict) and len(searched) < MAX_SEARCHES:
                q = out["search"]
                found = await search(str(q.get("kind") or "dishes"), str(q.get("query") or last))
                compact = [{k: r.get(k) for k in ("id", "name", "price", "restaurant_name", "rating", "eta_min", "cuisines")
                            if r.get(k) is not None} for r in found]
                convo += [{"role": "assistant", "content": json.dumps(out)},
                          {"role": "system", "content": json.dumps({"results": compact})}]
                out = json.loads((await llm.ainvoke(convo)).content)
            rejected = _check(out, results, kinds)
            if rejected is None:
                answer, method = out, "agent"
        except Exception as exc:  # noqa: BLE001 - a model hiccup falls back to a plain search, never an error
            logger.warning("assistant_chat: model failed: %s", exc)
            rejected = "model_error"

    if answer is None:
        # Their own words as the search (dishes first, then restaurants).
        q = " ".join(last.split())[:60]
        try:
            dishes = [r for r in results.values() if kinds[r["id"]] == "dishes"] or await search("dishes", q)
            places = [] if dishes else await search("restaurants", q)
        except Exception as exc:  # noqa: BLE001
            logger.warning("assistant_chat: fallback search failed: %s", exc)
            dishes, places = [], []
        answer = {"reply": _fallback_reply(q, dishes, places), "dish_ids": [d["id"] for d in dishes[:MAX_DISHES]],
                  "restaurant_ids": [p["id"] for p in places[:MAX_RESTAURANTS]]}

    dish_ids = [i for i in answer.get("dish_ids") or [] if kinds.get(i) == "dishes"][:MAX_DISHES]
    place_ids = [i for i in answer.get("restaurant_ids") or [] if kinds.get(i) == "restaurants"][:MAX_RESTAURANTS]
    trace.emit("assistant.result", method=method, rejected=rejected, searched=searched, dishes=dish_ids, restaurants=place_ids)
    return {
        "success": True, "reply": str(answer.get("reply") or "").strip(),
        "dishes": [results[i] for i in dish_ids], "restaurants": [results[i] for i in place_ids],
        "method": method, "searched": [{"kind": s["kind"], "results": s["results"]} for s in searched],
    }


def _check(out: dict, results: dict[str, dict], kinds: dict[str, str]) -> Optional[str]:
    """Why an answer can't be shown, or None. Ids must come from this turn's results; the reply must keep the rules."""
    reply = str(out.get("reply") or "")
    if not safe_reply(reply):
        return "reply_rules"
    for key, kind in (("dish_ids", "dishes"), ("restaurant_ids", "restaurants")):
        ids = out.get(key) or []
        if not isinstance(ids, list) or any(kinds.get(str(i)) != kind for i in ids):
            return "unknown_id"
    return None
