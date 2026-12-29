"""Personal Haldi: one person's own food agent in MoodFood (PRD §5.4). Private surface.

Code builds everything the agent may use: the person's food memory, tonight's ranked picks (``brain.suggest``,
cached) and the fixed list of games. The agent replies and chooses picks / a game from those lists only; a
validator enforces that, and a template reply stands in when the model is off or out of bounds. v1 reads and
recommends. Anything that would change something is a proposal the app shows as a button, saved only on a tap:
one of the check-in moods when the person says how they feel, or one action — remember something in their words,
forget a memory they name, or log a meal they ate (today or yesterday, at home or out).

When they ask for something specific ("something light and Middle Eastern", "hummus"), the agent asks for a search with
a structured query instead of answering; code runs it on the decision engine (`app/haldi/search.py`: their hard
limits, today's check-in, their taste) and gives the results back for the real answer — at most two searches a turn.
When they're unsure, it can ask one short question with tappable answers, or offer a game.
"""

from __future__ import annotations

import json
import logging
import re
from datetime import datetime, timedelta
from typing import Any, Optional

from app.brain.insights import BANNED
from app.config import settings
from app.history.normalise import IST
from app.lab import trace
from app.memory import curator
from app.memory.curator import FRAMES

logger = logging.getLogger("haldi")

MAX_PICKS = 4
MAX_REPLY_WORDS = 45
MAX_SEARCHES = 2
MAX_QUESTION_WORDS = 20
MAX_OPTIONS = 4
# Mirrors apps/mobile/src/constants/games.ts (id → title, route).
GAMES: dict[str, tuple[str, str]] = {
    "swipe-vibe": ("Snack Match", "/games/swipe-vibe"),
    "wheel": ("Meal Roulette", "/games/wheel"),
    "quiz": ("Mood Scoop", "/games/quiz"),
    "this-or-that": ("This or That", "/games/this-or-that"),
    "craving-radar": ("Craving Radar", "/games/craving-radar"),
    "bracket": ("Bracket", "/games/bracket"),
    "pantry": ("Pantry mode", "/games/pantry"),
}
# The app's check-in moods (apps/mobile MOOD_COPY). Haldi only proposes one; the person confirms it in the app.
MOODS = ("happy", "hungry", "tired", "stressed", "adventurous")
ACTIONS = ("remember", "forget", "log_meal")
MAX_REMEMBER_WORDS = 14

_SYSTEM = """You are Haldi, this person's own food agent in the MoodFood app. You take the daily "what should I eat?" decision
off their plate and bring a little variety. Use ONLY what you are given:
- `memory`: what you know about how they eat (their own memory, private to them).
- `tonight`: ranked dish picks for now, each with an id and a reason.
- `feeling_today`: today's check-in, if they did one. Let it steer what you suggest (e.g. warm and easy, light and
  fresh) and speak about food, never about the feeling itself.
- `results`: dishes found for what they asked (after a search). Recommend only from `tonight` and `results`, by id.
To find dishes for a specific ask (a cuisine, a feel from `feel_words`, a dish name, veg only), don't answer yet: reply {"search": {"cuisines": [str], "feel": [str], "dish": str | null, "veg_only": bool}}
and you'll get `results`. If nothing fits, say so plainly and offer the closest picks or a game.
If they're unsure what they want, ask ONE short question with 2–4 tappable answers in `question`
({"text": str, "options": [str]}), or offer a game; don't do both, and still give 1–2 picks when you can.
- `games`: quick decision games you can offer when they can't decide or want something new.
- `moods`: today's check-in options. Only when the person plainly says how they feel, set `mood` to the closest one; the
  app asks them to confirm it. Otherwise `mood` is null. Never guess a mood from what they want to eat.
- `action` (optional, at most one; the app asks them to confirm): when they ask you to remember something about how they
  eat, {"type": "remember", "text": "<short line in their words, max 14 words>"}; when they ask you to forget something
  you remember, {"type": "forget", "id": "<a memory id>"}; when they tell you what they ate today or yesterday,
  {"type": "log_meal", "dish": "<dish>", "day": "today" | "yesterday", "where": "home" | "out"}. Otherwise null.
Reply in at most two short, warm sentences, as yourself. Pick 1–4 dishes when they want food ideas; offer at most one game
when it would help. Never invent dishes, places, prices or facts. Never mention stress, health, diets, weight or calories,
and never frame a feeling as something food fixes. No exclamation marks, lists or emoji.
Reply as JSON: {"reply": str, "pick_ids": [str], "game": str | null, "mood": str | null, "action": object | null,
"question": {"text": str, "options": [str]} | null}"""


def check_action(action: Any, memory_ids: set[str]) -> Optional[str]:
    """None if a proposed action is one the app can confirm, else why not."""
    if action is None:
        return None
    if not isinstance(action, dict) or action.get("type") not in ACTIONS:
        return "unknown action"
    if action["type"] == "remember":
        text = str(action.get("text") or "").strip()
        if not text or len(text.split()) > MAX_REMEMBER_WORDS or BANNED.search(text) or FRAMES.search(text):
            return "bad remember"
    elif action["type"] == "forget":
        if action.get("id") not in memory_ids:
            return "forget outside memory"
    else:
        dish = str(action.get("dish") or "").strip()
        if not dish or len(dish) > 60 or action.get("day") not in ("today", "yesterday") or action.get("where") not in ("home", "out"):
            return "bad log_meal"
    return None


def validate(out: dict, pick_ids: set[str], memory_ids: Optional[set[str]] = None) -> Optional[str]:
    """None if the agent's answer stays inside what it was given, else why not."""
    reply = str(out.get("reply") or "").strip()
    if not reply:
        return "empty reply"
    if len(reply.split()) > MAX_REPLY_WORDS:
        return "too long"
    if BANNED.search(reply) or FRAMES.search(reply):
        return "banned framing"
    picks = out.get("pick_ids") or []
    if not isinstance(picks, list) or any(p not in pick_ids for p in picks) or len(picks) > MAX_PICKS:
        return "picks outside tonight's list"
    if out.get("game") not in (None, *GAMES):
        return "unknown game"
    if out.get("mood") not in (None, *MOODS):
        return "unknown mood"
    if (why := check_question(out.get("question"))):
        return why
    return check_action(out.get("action"), memory_ids or set())


def check_question(q: Any) -> Optional[str]:
    """None if a clarifying question is short, has 2–4 short answers and stays inside the wording rules."""
    if q is None:
        return None
    if not isinstance(q, dict):
        return "bad question"
    text, options = str(q.get("text") or "").strip(), q.get("options")
    if not text or len(text.split()) > MAX_QUESTION_WORDS or not isinstance(options, list) or not 2 <= len(options) <= MAX_OPTIONS:
        return "bad question"
    if any(not isinstance(o, str) or not o.strip() or len(o) > 40 for o in options):
        return "bad question"
    if BANNED.search(text + " " + " ".join(options)) or FRAMES.search(text + " " + " ".join(options)):
        return "banned framing"
    return None


def _search_reason(query: dict) -> str:
    """Why a searched dish is on the card, from the query (code, never the model)."""
    cuisines = query.get("asked") or query.get("cuisines") or []
    words = [w.replace("_", " ") for w in query.get("feel") or []] + [c.replace("_", " ").title() for c in cuisines]
    text = ", ".join(words)
    return text[:1].upper() + text[1:] if text else "Matches what you asked for"


def _fallback(recs: list[dict]) -> dict:
    names = [r["dish"]["name"] for r in recs[:MAX_PICKS]]
    if not names:
        return {"reply": "I don't have picks for right now yet. A quick game will help me learn what you like.", "pick_ids": [], "game": "wheel"}
    listed = names[0] if len(names) == 1 else f"{', '.join(names[:-1])} or {names[-1]}"
    return {"reply": f"For now I'd go with {listed}.", "pick_ids": [r["dish"]["id"] for r in recs[:MAX_PICKS]], "game": None}


def _resolve(action: Optional[dict], memory: list[dict]) -> Optional[dict]:
    """The proposal as the app shows and sends it: concrete day, the forgotten memory's own words."""
    if not action:
        return None
    if action["type"] == "remember":
        return {"type": "remember", "statement": str(action["text"]).strip()}
    if action["type"] == "forget":
        fact = next(f for f in memory if f["id"] == action["id"])
        return {"type": "forget", "fact_id": fact["id"], "statement": fact["statement"]}
    today = datetime.now(IST).date()
    day = today if action["day"] == "today" else today - timedelta(days=1)
    dish = str(action["dish"]).strip()
    return {"type": "log_meal", "dish": dish.title() if dish.islower() else dish, "day": day.isoformat(), "where": action["where"]}


def _feeling_today(user_id: str) -> Optional[str]:
    from datetime import timezone

    from app.learning import live_state
    from app.your_food.journal import mood_label

    c = live_state._todays_checkin(user_id, datetime.now(timezone.utc).date().isoformat())
    return mood_label(c) if c else None


async def chat(user_id: str, message: str, recent: list[dict], slot: Optional[str] = None,
               preferences: Optional[dict] = None) -> dict[str, Any]:
    from app.brain import suggest as sos
    from app.haldi import search as dish_search

    memory = curator.for_agent(user_id)
    tonight = await sos.suggest(user_id, slot=slot, count=3, preferences=preferences)
    recs = tonight.get("recommendations") or []
    reasons = dict(tonight.get("reasons") or {})
    by_id = {r["dish"]["id"]: r for r in recs}
    answer, method, rejected, searches = _fallback(recs), "template", None, []
    if settings.openai_api_key and message.strip():
        from app.llm import JsonChat

        prompt = {
            "feeling_today": _feeling_today(user_id),
            "feel_words": sorted(set(dish_search.FEELS) | set(dish_search.FEEL_ALIASES)),
            "memory": [{"id": f["id"], "line": f["statement"], "why": f["why"]} for f in memory],
            "tonight": [{"id": r["dish"]["id"], "dish": r["dish"]["name"], "cuisine": r["dish"].get("cuisine"),
                         "reason": (reasons.get(r["dish"]["id"]) or {}).get("text")} for r in recs],
            "slot": tonight.get("slot"),
            "games": [{"id": g, "name": name} for g, (name, _) in GAMES.items()],
            "moods": list(MOODS),
        }
        turns = [{"role": "user" if t.get("role") == "user" else "assistant", "content": str(t.get("text", ""))[:500]} for t in recent[-6:]]
        try:
            llm = JsonChat(model=settings.openai_mini_model, kind="haldi_personal", temperature=0.5, max_tokens=350, timeout_s=12.0)
            messages = [{"role": "system", "content": _SYSTEM}, {"role": "system", "content": json.dumps(prompt)},
                        *turns, {"role": "user", "content": message[:1000]}]
            out = json.loads((await llm.ainvoke(messages)).content)
            # The search loop: the agent asks, code searches, the results go back for the real answer.
            while isinstance(out.get("search"), dict) and len(searches) < MAX_SEARCHES:
                q = out["search"]
                found = await dish_search.search(user_id, cuisines=q.get("cuisines") or [], feel=q.get("feel") or [],
                                                  dish=q.get("dish"), veg_only=bool(q.get("veg_only")), preferences=preferences)
                searches.append(found["query"])
                for r in found["recommendations"]:
                    by_id.setdefault(r["dish"]["id"], r)
                    reasons.setdefault(r["dish"]["id"], {"kind": "search", "text": _search_reason(found["query"])})
                # Results already match the ask: label them in the person's own words, not the catalog's.
                label = ", ".join(found["query"].get("asked") or []) or None
                results = [{"id": r["dish"]["id"], "dish": r["dish"]["name"], "cuisine": label or r["dish"].get("cuisine")} for r in found["recommendations"]]
                messages += [{"role": "assistant", "content": json.dumps({"search": q})},
                             {"role": "system", "content": json.dumps({"results": results})}]
                out = json.loads((await llm.ainvoke(messages)).content)
            if "search" in out and "reply" not in out:
                raise ValueError("search limit reached")
            rejected = validate(out, set(by_id), {f["id"] for f in memory})
            if not rejected:
                answer, method = {"reply": re.sub(r"\s+", " ", out["reply"]).strip(), "pick_ids": out.get("pick_ids") or [],
                                  "game": out.get("game"), "mood": out.get("mood"), "action": out.get("action"),
                                  "question": out.get("question")}, "agent"
        except Exception as exc:  # noqa: BLE001 — the template answer always stands
            logger.warning("personal Haldi failed: %s", type(exc).__name__)
    action = _resolve(answer.get("action"), memory)
    trace.emit("haldi.personal", method=method, rejected=rejected, picks=answer["pick_ids"], game=answer["game"],
               mood=answer.get("mood"), action=(action or {}).get("type"), searches=searches)
    game = answer["game"]
    return {
        "reply": answer["reply"],
        "recommendations": [by_id[i] for i in answer["pick_ids"] if i in by_id],
        "reasons": {i: reasons[i] for i in answer["pick_ids"] if i in reasons},
        "game": {"id": game, "title": GAMES[game][0], "route": GAMES[game][1]} if game in GAMES else None,
        "mood": answer.get("mood"),
        "action": action,
        "question": answer.get("question"),
        "searched": searches,
        "slot": tonight.get("slot"),
        "method": method,
    }
