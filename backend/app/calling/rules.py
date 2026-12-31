"""Calling rules set by the recruiter, and the overall pause and demo clock."""
import re
from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import clock
from app.auth.sessions import current_user
from app.db import get_db
from app.errors import ApiError
from app.models import AppSettings, Candidate, User
from app.settings import get_settings

router = APIRouter(prefix="/api")
EARLIEST, LATEST = "08:00", "21:00"
FIELDS = (
    "window_start", "window_end", "days", "max_attempts", "retry_gap_minutes", "max_parallel",
    "retention_days",
)


class CallingRules(BaseModel):
    window_start: str
    window_end: str
    days: list[Annotated[int, Field(ge=1, le=7)]] = Field(min_length=1, max_length=7)
    max_attempts: int = Field(ge=1, le=5)
    retry_gap_minutes: int = Field(ge=15, le=1440)
    max_parallel: int = Field(ge=1, le=20)
    retention_days: int = Field(ge=0, le=3650)
    version: int

    @field_validator("window_start", "window_end")
    @classmethod
    def clock_time(cls, value: str) -> str:
        if not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", value):
            raise ValueError("Enter a time such as 10:00.")
        if not EARLIEST <= value <= LATEST:
            raise ValueError(f"Calls can be made between {EARLIEST} and {LATEST}.")
        return value

    @field_validator("days")
    @classmethod
    def once_each(cls, value: list[int]) -> list[int]:
        return sorted(set(value))

    @model_validator(mode="after")
    def ends_after_start(self):
        if self.window_end <= self.window_start:
            raise ValueError("The end time must be after the start time.")
        return self


class PauseInput(BaseModel):
    paused: bool


class AdvanceInput(BaseModel):
    minutes: int = Field(ge=1, le=10080)


def serialise(row: AppSettings) -> dict:
    return {**{name: getattr(row, name) for name in FIELDS}, "version": row.version}


@router.get("/settings")
def read(db: Session = Depends(get_db), _: User = Depends(current_user)):
    out = serialise(clock.app_settings(db))
    db.commit()
    return out


@router.put("/settings")
def update(body: CallingRules, db: Session = Depends(get_db), _: User = Depends(current_user)):
    row = clock.app_settings(db, lock=True)
    if row.version != body.version:
        raise ApiError("stale_version")
    for name in FIELDS:
        setattr(row, name, getattr(body, name))
    row.version += 1
    at = clock.now(db)
    queued = select(Candidate).where(Candidate.state == "queued").order_by(Candidate.id).with_for_update()
    for candidate in db.scalars(queued):
        wanted = at
        if candidate.attempts and candidate.next_call_at and candidate.next_call_at > at:
            wanted = candidate.next_call_at
        candidate.next_call_at = clock.next_open(row, wanted)
    db.commit()
    return serialise(row)


@router.post("/pause")
def pause(body: PauseInput, db: Session = Depends(get_db), _: User = Depends(current_user)):
    clock.app_settings(db, lock=True).paused = body.paused
    db.commit()
    return {"paused": body.paused}


@router.post("/simulation/advance")
def advance(body: AdvanceInput, db: Session = Depends(get_db), _: User = Depends(current_user)):
    if not get_settings().simulated:
        raise ApiError("not_found")
    clock.app_settings(db, lock=True).clock_offset_seconds += body.minutes * 60
    db.flush()
    now = clock.now(db)
    db.commit()
    return {"now": now}
