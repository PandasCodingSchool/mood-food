"""Personal Haldi (MoodFood). The API gates it (flag haldi_personal) and owns identity."""

from __future__ import annotations

from typing import Literal, Optional

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.haldi import personal
from app.learning import replay
from app.security import require_sync_key

router = APIRouter()


class Turn(BaseModel):
    role: Literal["user", "haldi"]
    text: str = Field(max_length=1000)


class PersonalRequest(BaseModel):
    user_id: str = Field(min_length=1)
    message: str = Field(min_length=1, max_length=1000)
    recent: list[Turn] = Field(default_factory=list, max_length=12)
    slot: Optional[str] = None
    # The person's hard limits from the API (user_preferences): dish search never shows what they can't eat.
    preferences: Optional[dict] = None


@router.post("/api/haldi/personal", dependencies=[Depends(require_sync_key)])
async def haldi_personal(body: PersonalRequest) -> dict:
    await replay.ensure_user(body.user_id)
    return await personal.chat(body.user_id, body.message, [t.model_dump() for t in body.recent], slot=body.slot,
                               preferences=body.preferences)
