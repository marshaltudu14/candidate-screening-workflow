"""Request bodies and the response shapes of a candidate."""
import uuid

from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.calling.results import accepted
from app.candidates import actions, answers, dnc, waiting
from app.candidates.reconcile import unusable_numbers
from app.models import Call, Candidate, Event, Opening, ResumeFile, User

ANSWERED = "connected"


class ContactInput(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=120)
    phone: str | None = Field(None, max_length=30)
    email: str | None = Field(None, max_length=254)
    version: int


class ActionInput(BaseModel):
    action: str = Field(max_length=30)
    version: int
    to: str | None = None
    note: str | None = Field(None, max_length=500)
    reason: str | None = Field(None, max_length=500)


class AnswerInput(BaseModel):
    question_id: str = Field(max_length=20)
    value: bool | int | float | str | None


class AnswersInput(BaseModel):
    version: int
    answers: list[AnswerInput] = Field(min_length=1, max_length=8)


def summaries(db: Session, rows: list[tuple[Candidate, str]]) -> list[dict]:
    """(candidate, opening title) pairs as list items, without a query per row."""
    extra = waiting.facts(db, [candidate for candidate, _ in rows])
    return [{**_fields(candidate, title), **extra[candidate.id]} for candidate, title in rows]


def _fields(candidate: Candidate, opening_title: str) -> dict:
    return {
        "id": candidate.id, "opening_id": candidate.opening_id, "opening_title": opening_title,
        "name": candidate.name, "phone": candidate.phone, "state": candidate.state,
        "reason": candidate.reason, "group": candidate.group, "score": candidate.score,
        "decided_by": candidate.decided_by, "attempts": candidate.attempts,
        "next_call_at": candidate.next_call_at if candidate.state == "queued" else None,
        "waiting_since": candidate.state_since, "version": candidate.version,
    }


def answered_call(db: Session, candidate_id: uuid.UUID) -> Call | None:
    """The latest call somebody picked up; its questions are the ones that were asked."""
    return db.scalar(
        select(Call).where(Call.candidate_id == candidate_id, Call.status == ANSWERED)
        .order_by(Call.started_at.desc()).limit(1)
    )


def answers_of(call: Call | None) -> list[dict]:
    if call is None:
        return []
    out = []
    for question in call.questions:
        key = question["id"]
        corrected = key in call.corrected
        value = call.corrected[key] if corrected else call.answers.get(key)
        out.append({
            "question_id": key, "question": question["text"], "kind": question["kind"], "value": value,
            "original_value": call.answers.get(key) if corrected else None,
            "accepted": accepted(question, value),
        })
    return out


def _failure(reason: str | None) -> str | None:
    """Plain words for the screen; the provider's own text stays in the database."""
    if not reason:
        return None
    if "NDNC" in reason.upper():
        return "This number is registered as do not disturb."
    return "The call could not be placed."


def _call(call: Call) -> dict:
    return {
        "id": call.id, "started_at": call.started_at, "ended_at": call.ended_at, "status": call.status,
        "outcome": call.outcome, "duration_seconds": call.duration,
        "failure_reason": _failure(call.failure_reason), "summary": call.summary,
        "transcript": call.transcript, "simulated": call.provider == "simulator",
    }


def detail(db: Session, candidate: Candidate) -> dict:
    opening = db.get(Opening, candidate.opening_id)
    calls = list(db.scalars(
        select(Call).where(Call.candidate_id == candidate.id).order_by(Call.started_at)
    ))
    latest = next((c for c in reversed(calls) if c.status == ANSWERED), None)
    events = db.execute(
        select(Event, User.name).outerjoin(User, User.id == Event.user_id)
        .where(Event.candidate_id == candidate.id).order_by(Event.created_at)
    ).all()
    resume = db.get(ResumeFile, candidate.resume_file_id) if candidate.resume_file_id else None
    listed = dnc.is_listed(db, candidate.phone)
    sheet = answers.editable(candidate, latest, opening, bool(calls))
    return {
        **summaries(db, [(candidate, opening.title)])[0],
        "email": candidate.email,
        "experience_years": (candidate.profile or {}).get("years"),
        "has_resume": bool(resume and resume.storage_key),
        "resume_filename": resume.filename if resume and resume.storage_key else None,
        "criteria": candidate.results,
        "answers": answers_of(sheet),
        "calls": [_call(c) for c in calls],
        "history": [{"at": e.created_at, "actor": name or "System", "text": e.text} for e, name in events],
        "allowed_actions": actions.allowed_actions(
            candidate, listed, bool(sheet and sheet.questions),
            redial=not unusable_numbers(db, [candidate.phone]),
        ),
    }
