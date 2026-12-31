import uuid

from fastapi import APIRouter, Depends
from sqlalchemy import case, func, literal_column, select
from sqlalchemy.orm import Session

from app import clock
from app.auth.sessions import current_user
from app.candidates.schemas import summaries
from app.db import get_db
from app.models import STATES, Call, Candidate, Opening, ResumeFile, User
from app.openings import consent
from app.settings import get_settings

router = APIRouter(prefix="/api")
OUTCOME_KEYS = (
    "completed", "no_answer", "busy", "failed", "call_later", "wrong_number", "not_interested",
    "do_not_call", "wants_person",
)


@router.get("/overview")
def overview(
    opening_id: uuid.UUID | None = None,
    db: Session = Depends(get_db),
    _: User = Depends(current_user),
):
    scope = [Candidate.opening_id == opening_id] if opening_id else []

    def listing(*where, limit: int):
        query = (
            select(Candidate, Opening.title).join(Opening, Opening.id == Candidate.opening_id)
            .where(*where, *scope).order_by(Candidate.state_since, Candidate.id).limit(limit)
        )
        return summaries(db, [tuple(row) for row in db.execute(query)])

    needs = (Candidate.state.in_(("check", "needs_attention")), Opening.status == "open")
    needs_total = db.scalar(
        select(func.count()).select_from(Candidate).join(Opening, Opening.id == Candidate.opening_id)
        .where(*needs, *scope)
    )
    unconfirmed = (
        select(Opening.id, Opening.title, func.count(Candidate.id))
        .join(Candidate, Candidate.opening_id == Opening.id)
        .where(Opening.status == "open", *consent.UNCONFIRMED, *scope)
        .group_by(Opening.id, Opening.title).order_by(Opening.title)
    )
    # One pass over the candidates gives the states and the funnel.
    states = dict.fromkeys(STATES, 0)
    unread = matched = 0
    for state, people, could_not_read, in_match in db.execute(
        select(
            Candidate.state, func.count(),
            func.count().filter(Candidate.reason == "could_not_read"),
            func.count().filter(Candidate.group == "matched"),
        ).where(*scope).group_by(Candidate.state)
    ):
        states[state] = people
        unread += could_not_read
        matched += in_match
    called = select(func.count(Call.candidate_id.distinct()))
    if opening_id:
        called = called.join(Candidate, Candidate.id == Call.candidate_id).where(*scope)
    pending = db.scalar(
        select(func.count()).select_from(ResumeFile).where(
            ResumeFile.status.in_(("waiting", "reading")),
            *([ResumeFile.opening_id == opening_id] if opening_id else []),
        )
    )
    # Written into the SQL, not bound: Postgres must see the same expression in SELECT and GROUP BY.
    key = case((Call.status == literal_column("'connected'"), Call.outcome), else_=Call.status)
    outcomes = dict(db.execute(
        select(key, func.count()).select_from(Call).join(Candidate, Candidate.id == Call.candidate_id)
        .where(*scope).group_by(key)
    ).all())
    total = sum(states.values())
    waiting = (
        select(Opening.id, Opening.title, func.count(Candidate.id))
        .join(Candidate, Candidate.opening_id == Opening.id)
        .where(Opening.status == "open", Opening.calling_on.is_(False), Candidate.reason == "calling_off",
               *scope)
        .group_by(Opening.id, Opening.title).order_by(Opening.title)
    )
    rules = clock.app_settings(db)
    at = clock.now(db)
    out = {
        "needs_me": listing(*needs, limit=20),
        "needs_me_total": needs_total,
        "consent_waiting": [
            {"opening_id": i, "title": title, "waiting": n} for i, title, n in db.execute(unconfirmed)
        ],
        "live_calls": listing(Candidate.state == "calling", limit=20),
        "funnel": {
            "uploaded": total + pending,
            "read": total - unread,
            "matched": matched,
            "called": db.scalar(called),
            "shortlisted": states["shortlisted"],
        },
        "call_outcomes": [{"key": k, "count": outcomes.get(k, 0)} for k in OUTCOME_KEYS],
        "states": states,
        "pending_files": pending,
        "paused": rules.paused,
        "calling_off": [
            {"opening_id": i, "title": title, "waiting": n} for i, title, n in db.execute(waiting)
        ],
        "calls_simulated": get_settings().simulated,
        "now": at,
        "calling_window_open": clock.in_window(rules, at),
    }
    db.commit()
    return out
