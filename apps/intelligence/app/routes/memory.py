"""Food memory (PRD §13A): what the memory curator keeps about a user. The API gates it
(flag ``memory_facts``, consents) and owns edits, which arrive as ``memory_edit`` signals."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query

from app.learning import replay
from app.memory import curator
from app.security import require_sync_key

router = APIRouter()


@router.get("/api/memory/{user_id}", dependencies=[Depends(require_sync_key)])
async def memory(user_id: str, refresh: bool = Query(False)) -> dict:
    """The user's memory, brought up to date with their evidence first (cached: no model call when nothing changed)."""
    await replay.ensure_user(user_id)
    return await curator.curate(user_id, refresh=refresh)


@router.get("/api/memory/{user_id}/export", dependencies=[Depends(require_sync_key)])
async def export(user_id: str) -> dict:
    """Everything the food memory holds about the user (PRD §9 export): episodes, every memory row (deleted ones
    included, so they can see what was forgotten), check-ins, consents and their memory settings."""
    import json

    from app.learning import store
    from app.memory import episodes
    from app.your_food import journal

    await replay.ensure_user(user_id)
    built = episodes.build(user_id)
    rows = store.fetchall("SELECT * FROM memory_facts WHERE user_id = ? ORDER BY fact_id", (user_id,))
    memories = [{"id": r["fact_id"], "kind": r["kind"], "statement": r["statement"], "status": r["status"],
                 "corrected": bool(r["corrected"]), "evidence": json.loads(r["evidence_json"]) if r["evidence_json"] else {},
                 "first_seen": r["first_seen"], "last_seen": r["last_seen"]} for r in rows]
    return {"episodes": built["episodes"], "eat_out_days": built["eat_out"], "memories": memories,
            "checkins": [{"day": d, **c} for d, c in sorted(journal.checkins(user_id).items())],
            "consents": store.get_usage(user_id, "consents", {}) or {},
            "memory_paused": curator.paused(user_id), "kept_out_of_household": sorted(curator.private_ids(user_id))}


@router.get("/api/cross-mode/{user_id}/pantry", dependencies=[Depends(require_sync_key)])
async def pantry_from_games(user_id: str) -> dict:
    """X3 (PRD §5.5): what the person said they have in MoodFood's Pantry mode game lately, for KitchenCircle's grocery
    list to offer as "already in the pantry". Empty unless cross_mode_memory is on (X-Flags)."""
    from app.memory import cross_mode

    return {"items": cross_mode.recent_pantry(user_id) if cross_mode.enabled() else []}
