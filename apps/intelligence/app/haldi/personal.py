"""Personal Haldi: one person's own food agent in MoodFood (PRD §5.4). Private surface.

Code builds everything the agent may use: the person's food memory, tonight's ranked picks (``brain.suggest``,
cached) and the fixed list of games. The agent replies and chooses picks / a game from those lists only; a
validator enforces that, and a template reply stands in when the model is off or out of bounds. v1 reads and
recommends; it does not change plans or memory (those need confirmation flows). When the person says how they
feel, the agent may propose one of the app's check-in moods; the app shows it as a button and only a tap saves it.
"""

from __future__ import annotations

import json
import logging
import re
from typing import Any, Optional

from app.brain.insights import BANNED
from app.config import settings
from app.lab import trace
from app.memory import curator
from app.memory.curator import FRAMES

logger = logging.getLogger("haldi")

MAX_PICKS = 3
MAX_REPLY_WORDS = 45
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

_SYSTEM = """You are Haldi, this person's own food agent in the MoodFood app. You take the daily "what should I eat?" decision
off their plate and bring a little variety. Use ONLY what you are given:
- `memory`: what you know about how they eat (their own memory, private to them).
- `tonight`: ranked dish picks for now, each with an id and a reason. Recommend only from these, by id.
- `games`: quick decision games you can offer when they can't decide or want something new.
- `moods`: today's check-in options. Only when the person plainly says how they feel, set `mood` to the closest one; the
  app asks them to confirm it. Otherwise `mood` is null. Never guess a mood from what they want to eat.
Reply in at most two short, warm sentences, as yourself. Pick 1–3 dishes from `tonight` when they want food ideas; offer
at most one game when it would help. Never invent dishes, places, prices or facts. Never mention mood, stress, health,
diets, weight or calories. No exclamation marks, lists or emoji.
Reply as JSON: {"reply": str, "pick_ids": [str], "game": str | null, "mood": str | null}"""


def validate(out: dict, pick_ids: set[str]) -> Optional[str]:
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
    return None


def _fallback(recs: list[dict]) -> dict:
    names = [r["dish"]["name"] for r in recs[:MAX_PICKS]]
    if not names:
        return {"reply": "I don't have picks for right now yet. A quick game will help me learn what you like.", "pick_ids": [], "game": "wheel"}
    listed = names[0] if len(names) == 1 else f"{', '.join(names[:-1])} or {names[-1]}"
    return {"reply": f"For now I'd go with {listed}.", "pick_ids": [r["dish"]["id"] for r in recs[:MAX_PICKS]], "game": None}


async def chat(user_id: str, message: str, recent: list[dict], slot: Optional[str] = None) -> dict[str, Any]:
    from app.brain import suggest as sos

    memory = curator.for_agent(user_id)
    tonight = await sos.suggest(user_id, slot=slot, count=MAX_PICKS)
    recs = tonight.get("recommendations") or []
    reasons = tonight.get("reasons") or {}
    by_id = {r["dish"]["id"]: r for r in recs}
    answer, method, rejected = _fallback(recs), "template", None
    if settings.openai_api_key and message.strip():
        from app.llm import JsonChat

        prompt = {
            "memory": [{"line": f["statement"], "why": f["why"]} for f in memory],
            "tonight": [{"id": r["dish"]["id"], "dish": r["dish"]["name"], "cuisine": r["dish"].get("cuisine"),
                         "reason": (reasons.get(r["dish"]["id"]) or {}).get("text")} for r in recs],
            "slot": tonight.get("slot"),
            "games": [{"id": g, "name": name} for g, (name, _) in GAMES.items()],
            "moods": list(MOODS),
        }
        turns = [{"role": "user" if t.get("role") == "user" else "assistant", "content": str(t.get("text", ""))[:500]} for t in recent[-6:]]
        try:
            llm = JsonChat(model=settings.openai_mini_model, kind="haldi_personal", temperature=0.5, max_tokens=300, timeout_s=10.0)
            res = await llm.ainvoke([{"role": "system", "content": _SYSTEM}, {"role": "system", "content": json.dumps(prompt)},
                                     *turns, {"role": "user", "content": message[:1000]}])
            out = json.loads(res.content)
            rejected = validate(out, set(by_id))
            if not rejected:
                answer, method = {"reply": re.sub(r"\s+", " ", out["reply"]).strip(), "pick_ids": out.get("pick_ids") or [],
                                  "game": out.get("game"), "mood": out.get("mood")}, "agent"
        except Exception as exc:  # noqa: BLE001 — the template answer always stands
            logger.warning("personal Haldi failed: %s", type(exc).__name__)
    trace.emit("haldi.personal", method=method, rejected=rejected, picks=answer["pick_ids"], game=answer["game"],
               mood=answer.get("mood"))
    game = answer["game"]
    return {
        "reply": answer["reply"],
        "recommendations": [by_id[i] for i in answer["pick_ids"] if i in by_id],
        "reasons": {i: reasons[i] for i in answer["pick_ids"] if i in reasons},
        "game": {"id": game, "title": GAMES[game][0], "route": GAMES[game][1]} if game in GAMES else None,
        "mood": answer.get("mood"),
        "slot": tonight.get("slot"),
        "method": method,
    }
