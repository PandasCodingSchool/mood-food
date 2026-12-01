"""Your Food and the Mood & Food journal (PRD §5.1–5.2). The API gates them (flags your_food, mood_journal) and owns
identity; deleting check-ins arrives as a `mood_delete` signal."""

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query

from app.learning import replay
from app.security import require_sync_key
from app.your_food import journal, summary

router = APIRouter()


def _month(month: Optional[str]) -> Optional[str]:
    if month is not None and not summary.MONTH.match(month):
        raise HTTPException(status_code=422, detail="month must be YYYY-MM")
    return month


@router.get("/api/your-food/{user_id}", dependencies=[Depends(require_sync_key)])
async def your_food(user_id: str, month: Optional[str] = Query(None), spend: bool = Query(False)) -> dict:
    await replay.ensure_user(user_id)
    return summary.summary(user_id, _month(month), spend=spend)


@router.get("/api/your-food/{user_id}/journal", dependencies=[Depends(require_sync_key)])
async def mood_journal(user_id: str, month: Optional[str] = Query(None)) -> dict:
    await replay.ensure_user(user_id)
    return journal.journal(user_id, _month(month))
