"""Haldi's dish search: "something light and Middle Eastern" → ranked catalog dishes, as recommendation cards.

The agent only turns words into a structured query (cuisines, feel words, a dish name, veg-only); everything else is
the existing decision engine. The shortlist applies the person's hard limits (diet, allergies) and blends today's
check-in (live_state), their learned taste and history; feel words ride in as cravings (``game_data.craving_tags``,
which the sensory model weighs 1.5×). The cuisine filter and the dish-name match are then applied in code.
"""

from __future__ import annotations

import re
import uuid
from datetime import datetime
from typing import Any, Optional

from app.history.normalise import IST, meal_slot
from app.lab import trace
from app.services.sensory import CRAVING_PULLS

MAX_RESULTS = 6
FEELS = tuple(CRAVING_PULLS)
# Everyday words → the sensory model's craving words ("healthy" is searched as light: no health framing anywhere).
FEEL_ALIASES = {
    "warm": "comfort", "cozy": "comfort", "cosy": "comfort", "hearty": "comfort", "homely": "comfort", "comforting": "comfort",
    "filling": "indulgent", "rich": "indulgent", "heavy": "indulgent", "fried": "crunchy", "saucy": "creamy",
    "soupy": "brothy", "zesty": "tangy", "sour": "tangy", "hot": "spicy", "chilli": "spicy", "refreshing": "fresh",
    "healthy": "light", "clean": "light", "lighter": "light", "dessert": "sweet",
}


def normalise_feel(words: list[str]) -> list[str]:
    out = []
    for w in words or []:
        key = str(w).lower().strip()
        f = FEEL_ALIASES.get(key) or (key if key in FEELS else None)   # aliases win ("healthy" → light)
        if f and f not in out:
            out.append(f)
    return out
CATALOG_CUISINES = ("indian", "american", "chinese", "italian", "mediterranean", "thai", "japanese", "mexican", "korean", "french")
# Words people use → the catalog's cuisines.
CUISINE_ALIASES = {
    "middle eastern": "mediterranean", "middle-eastern": "mediterranean", "lebanese": "mediterranean", "arabic": "mediterranean",
    "arab": "mediterranean", "turkish": "mediterranean", "greek": "mediterranean", "persian": "mediterranean",
    "north indian": "indian", "south indian": "indian", "punjabi": "indian", "mughlai": "indian", "bengali": "indian",
    "gujarati": "indian", "kerala": "indian", "desi": "indian", "indo chinese": "chinese", "indo-chinese": "chinese",
    "asian": "chinese", "pan asian": "chinese", "sushi": "japanese", "ramen": "japanese", "pizza": "italian", "pasta": "italian",
    "burger": "american", "continental": "american", "tex mex": "mexican", "korean bbq": "korean",
}


# Finer asks inside a catalog cuisine, by the catalog's `region` (Middle Eastern ≠ all of "mediterranean").
REGIONS = {
    "middle eastern": {"levant", "turkey", "yemen"}, "middle-eastern": {"levant", "turkey", "yemen"},
    "arabic": {"levant", "yemen"}, "arab": {"levant", "yemen"}, "lebanese": {"levant"}, "levantine": {"levant"},
    "turkish": {"turkey"}, "greek": {"greece"}, "yemeni": {"yemen"},
}


def regions_for(words: list[str]) -> set[str]:
    return {r for w in words or [] for r in REGIONS.get(re.sub(r"\s+", " ", str(w).lower().replace("_", " ")).strip(), set())}


def normalise_cuisines(words: list[str]) -> list[str]:
    out = []
    for w in words or []:
        key = re.sub(r"\s+", " ", str(w).lower().replace("_", " ")).strip()
        c = key if key in CATALOG_CUISINES else CUISINE_ALIASES.get(key)
        if c and c not in out:
            out.append(c)
    return out


def _matches_dish(name: str, dish_words: str) -> bool:
    want = {w for w in re.findall(r"[a-z]+", dish_words.lower()) if len(w) >= 3}
    have = set(re.findall(r"[a-z]+", name.lower()))
    return bool(want) and bool(want & have)


async def search(user_id: str, *, cuisines: list[str] | None = None, feel: list[str] | None = None, dish: Optional[str] = None,
                 veg_only: bool = False, preferences: Optional[dict] = None, count: int = MAX_RESULTS) -> dict[str, Any]:
    """``{"recommendations": [card…], "query": {...}}`` — cards in the same shape as "Suggested for you"."""
    from starlette.concurrency import run_in_threadpool

    from app.learning import live_state
    from app.schemas.request import GameData, Preferences, RecommendationConfig, RecommendationRequest, UserContext
    from app.services import recommender
    from app.services.shortlist import build_scored_shortlist

    wanted = normalise_cuisines(cuisines or [])
    feels = normalise_feel(feel or [])
    prefs = preferences or {}
    restrictions = list(prefs.get("dietary_restrictions") or [])
    if veg_only and "vegetarian" not in restrictions:
        restrictions.append("vegetarian")
    now = datetime.now(IST)
    ctx = UserContext.model_validate({
        "mood": {"primary": "neutral"},
        "preferences": Preferences(cuisine_types=wanted, dietary_restrictions=restrictions, allergies=list(prefs.get("allergies") or [])).model_dump(),
        "situational": {"time_of_day": meal_slot(now.hour), "delivery_preferred": True},
        "game_data": GameData(type="haldi_search", cravings=feels, cuisines=wanted).model_dump(),
    })
    config = RecommendationConfig(count=count, mode="sos", diversity="medium")
    body = RecommendationRequest(user_context=ctx, user_id=user_id, request_id=f"haldi-{uuid.uuid4().hex[:10]}", recommendation_config=config)
    body = await run_in_threadpool(live_state.apply_learned_state, body)   # today's check-in shapes the ranking
    scored = await run_in_threadpool(build_scored_shortlist, body.user_context, config, 60, user_id)
    regions = regions_for(cuisines or [])
    if wanted:
        scored = [s for s in scored if s.dish.cuisine in wanted]
    if regions:
        scored = [s for s in scored if s.dish.cuisine != "mediterranean" or s.dish.region in regions]
    if dish:
        # A dish they named is looked up in the whole catalog (same hard limits), ranked by the shortlist where it can be.
        from app.data.dishes import DISHES
        from app.services import diet
        from app.services.shortlist import ScoredDish

        rules = diet.rules_for(body.user_context)
        by_id = {s.dish.id: s for s in scored}
        named = [by_id.get(d.id) or ScoredDish(dish=d, total=0.0, parts={}) for d in DISHES
                 if diet.allows(d, rules) and (not wanted or d.cuisine in wanted) and (not regions or d.region in regions)
                 and (_matches_dish(d.name, dish) or any(_matches_dish(a, dish) for a in d.swiggy_aliases))]
        scored = sorted(named, key=lambda s: -s.total) or scored
    picks = scored[:count]
    trace.emit("haldi.search", cuisines=wanted, feel=feels, dish=dish, veg_only=veg_only, found=[s.dish.name for s in picks])
    if not picks:
        return {"recommendations": [], "query": {"cuisines": wanted, "feel": feels, "dish": dish, "asked": list(cuisines or [])}}
    cards = await run_in_threadpool(lambda: recommender.recommendations_from_ranking(
        body, picks, confidence={s.dish.id: min(0.95, 0.5 + s.total / 100) for s in picks}, response_time_s=0.0))
    return {"recommendations": [r.model_dump(mode="json") for r in cards.recommendations[:count]],
            "query": {"cuisines": wanted, "feel": feels, "dish": dish, "asked": list(cuisines or [])}}
