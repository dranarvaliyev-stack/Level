"""Gateway between the browser and Claude.

The browser runs the tools itself, on data that is already on the device, and sends the results
back. This service adds the key, the fixed instructions and the limits. It stores nothing: no
question, no answer, no place.
"""
from __future__ import annotations

import json
import logging
from datetime import date
from functools import lru_cache
from typing import Any, Literal

import anthropic
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from ..config import settings
from ..guard import limiter

router = APIRouter(tags=["assistant"])
log = logging.getLogger("safesteps.assistant")
_day: tuple[date, int] = (date.min, 0)


@lru_cache
def spec() -> dict:
    return json.loads((settings().shared_dir / "guardian.json").read_text(encoding="utf-8"))


@lru_cache
def client() -> anthropic.AsyncAnthropic:
    return anthropic.AsyncAnthropic(api_key=settings().anthropic_api_key, timeout=90, max_retries=2)


class Turn(BaseModel):
    role: Literal["user", "assistant"]
    content: str | list[dict[str, Any]]


class Ask(BaseModel):
    messages: list[Turn] = Field(min_length=1, max_length=60)


@router.get("/assistant")
async def available() -> dict:
    return {"available": bool(settings().anthropic_api_key)}


def _check(messages: list[Turn]) -> None:
    if messages[-1].role != "user":
        raise HTTPException(422, "The last message must come from the person asking.")
    if sum(len(m.content) if isinstance(m.content, str) else len(json.dumps(m.content)) for m in messages) > 160_000:
        raise HTTPException(413, "This conversation has become too long. Please start a new one.")
    for m in messages:
        if isinstance(m.content, list) and m.role == "user" and any(b.get("type") not in {"text", "tool_result"} for b in m.content):
            raise HTTPException(422, "Only text and tool results are accepted.")
        if isinstance(m.content, str) and m.role == "user" and len(m.content) > 2000:
            raise HTTPException(413, "Please keep a question under 2,000 characters.")


@router.post("/assistant")
async def ask(body: Ask, request: Request) -> dict:
    """One model turn. Send the reply's content back unchanged, followed by the tool results."""
    global _day
    if not settings().anthropic_api_key:
        raise HTTPException(503, "The language model is not set up on this server.")
    limiter.check(request, "assistant", 60, 3600)
    _check(body.messages)
    _day = (date.today(), 1 if _day[0] != date.today() else _day[1] + 1)
    if _day[1] > settings().assistant_daily_limit:
        raise HTTPException(429, "The assistant has reached its limit for today.")
    s = spec()
    try:
        r = await client().beta.messages.create(
            model=s["model"], max_tokens=s["max_tokens"], output_config={"effort": s["effort"]},
            system=s["system"], tools=s["tools"],
            cache_control={"type": "ephemeral"},
            # if a safety check declines a harmless question by mistake, another model answers it in the same call
            betas=["server-side-fallback-2026-07-01"], fallbacks="default",
            messages=[m.model_dump() for m in body.messages],
        )
    except anthropic.BadRequestError as e:
        log.warning("assistant: bad request: %s", e.message)
        raise HTTPException(400, "The assistant could not read this conversation. Please start a new one.") from e
    except (anthropic.AuthenticationError, anthropic.PermissionDeniedError) as e:
        log.error("assistant: the key was refused")
        raise HTTPException(503, "The language model is not set up correctly on this server.") from e
    except anthropic.RateLimitError as e:
        raise HTTPException(429, "The assistant is busy. Please try again in a minute.") from e
    except anthropic.APIStatusError as e:
        log.error("assistant: status %s", e.status_code)
        raise HTTPException(502, "The assistant is not reachable right now.") from e
    except anthropic.APIConnectionError as e:
        raise HTTPException(502, "The assistant is not reachable right now.") from e
    return {"stop_reason": r.stop_reason, "content": r.model_dump(mode="json", exclude_unset=True)["content"]}
