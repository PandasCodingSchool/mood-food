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
