"""Call results. No signature is documented, so the secret is in the path: never log this path."""
import hmac
import logging
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.calling import results
from app.db import get_db
from app.errors import ApiError
from app.models import Call
from app.settings import get_settings

router = APIRouter(prefix="/api/webhooks")
log = logging.getLogger("app.webhook")


class Turn(BaseModel):
    role: Literal["agent", "user"]
    en_text: str


class Payload(BaseModel):
    attempt_id: str = Field(min_length=1, max_length=100)
    status: Literal["connected", "no_answer", "busy", "failed"]
    duration: float | None = None
    failure_reason: str | None = None
    final_agent_variables: dict | None = None
    webhook_config: dict | None = None
    interaction_transcript: list[Turn] | None = None


def find_call(db: Session, payload: Payload) -> Call | None:
    """By attempt id; else by our call id while that call has no attempt id yet (result arrived first)."""
    call = db.scalar(select(Call).where(Call.attempt_id == payload.attempt_id).with_for_update())
    if call:
        return call
    metadata = (payload.webhook_config or {}).get("metadata") or {}
    try:
        call_id = uuid.UUID(str(metadata.get("call_id")))
    except (ValueError, AttributeError):
        return None
    call = db.get(Call, call_id, with_for_update=True, populate_existing=True)
    if call is None or call.attempt_id not in (None, payload.attempt_id):
        return None
    call.attempt_id = payload.attempt_id
    return call


def receive(db: Session, raw: bytes) -> str:
    try:
        payload = Payload.model_validate_json(raw)
    except ValidationError:
        raise ApiError("invalid") from None
    call = find_call(db, payload)
    if call is None:
        raise ApiError("not_found")
    if call.result_at is not None:
        return "duplicate"
    results.apply(
        db, call, payload.status, payload.final_agent_variables,
        [t.model_dump() for t in payload.interaction_transcript or []],
        payload.duration, payload.failure_reason,
    )
    db.commit()
    return "ok"


@router.post("/calls/{secret}")
async def call_result(secret: str, request: Request, db: Session = Depends(get_db)):
    if not hmac.compare_digest(secret.encode(), get_settings().webhook_secret.encode()):
        return JSONResponse(
            {"error": {"code": "not_signed_in", "message": "Refused.", "fields": {}}}, status_code=401
        )
    return {"status": await run_in_threadpool(receive, db, await request.body())}
