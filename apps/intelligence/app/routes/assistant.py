"""Ask MoodFood (global). The API owns identity: it sends the user id, their food limits and their Swiggy token."""

from __future__ import annotations

from typing import Literal, Optional

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field

from app.security import require_sync_key
from app.services import assistant_chat
from app.services.swiggy_discovery import SwiggyDiscoveryService
from app.services.swiggy_mcp import SwiggyAddressRequiredError, SwiggyAuthError, SwiggyMCPError

router = APIRouter()


class Turn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=1000)


class Screen(BaseModel):
    """Where they asked from, as context only (names; nothing is looked up from it)."""
    restaurant_name: Optional[str] = Field(default=None, max_length=120)
    dish_name: Optional[str] = Field(default=None, max_length=120)
    query: Optional[str] = Field(default=None, max_length=120)


class AssistantRequest(BaseModel):
    user_id: str = Field(min_length=1)
    messages: list[Turn] = Field(min_length=1, max_length=16)
    address_id: Optional[str] = Field(default=None, max_length=255)
    preferences: Optional[dict] = None
    screen: Optional[Screen] = None


@router.post("/api/assistant", dependencies=[Depends(require_sync_key)])
async def assistant(body: AssistantRequest, request: Request) -> dict:
    service = SwiggyDiscoveryService(token=request.headers.get("x-swiggy-user-token"))
    try:
        return await assistant_chat.chat(body.user_id, [t.model_dump() for t in body.messages], body.address_id, service,
                                         preferences=body.preferences, screen=body.screen.model_dump() if body.screen else None)
    except SwiggyAddressRequiredError:
        return {"success": True, "reply": "Choose a delivery address first, then I can find food near you.", "dishes": [],
                "restaurants": [], "method": "no_address", "searched": [], "address_required": True}
    except SwiggyAuthError as exc:
        return {"success": False, "error": f"token rejected: {exc}", "token_rejected": True}
    except SwiggyMCPError as exc:
        return {"success": False, "error": str(exc)}
