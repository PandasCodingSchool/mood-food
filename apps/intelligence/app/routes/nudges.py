"""Nudges (PRD §5.4): the API scheduler asks; this decides. Muting arrives as a `nudge_settings` signal."""

from __future__ import annotations

from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app import nudges
from app.learning import replay
from app.memory import cross_mode
from app.security import require_sync_key

router = APIRouter()


class TonightSlot(BaseModel):
    title: Optional[str] = None
    minutes: Optional[int] = Field(default=None, ge=0, le=1000)
    weekday: Optional[int] = Field(default=None, ge=0, le=6)


class NudgeRequest(BaseModel):
    tonight: Optional[TonightSlot] = None
    now: Optional[datetime] = None   # tests and the lab; the scheduler leaves it out


@router.post("/api/nudges/{user_id}", dependencies=[Depends(require_sync_key)])
async def nudge(user_id: str, body: NudgeRequest) -> dict:
    await replay.ensure_user(user_id)
    n = nudges.decide(user_id, body.now, body.tonight.model_dump() if body.tonight else None, cross_mode=cross_mode.enabled())
    return {"nudge": n}


class MealRequest(BaseModel):
    which: str = Field(pattern="^(morning|evening)$")
    # Their saved limits (API user_preferences): the pick never shows what they can't eat.
    preferences: Optional[dict] = None


@router.post("/api/nudges/{user_id}/meal", dependencies=[Depends(require_sync_key)])
async def meal(user_id: str, body: MealRequest) -> dict:
    """The meal-time pick to push now (the API decides when and keeps the limits), or null."""
    await replay.ensure_user(user_id)
    return {"nudge": await nudges.meal_pick(user_id, body.which, preferences=body.preferences)}


@router.get("/api/nudges/{user_id}/settings", dependencies=[Depends(require_sync_key)])
async def settings(user_id: str) -> dict:
    await replay.ensure_user(user_id)
    return {"muted": nudges.muted(user_id)}
