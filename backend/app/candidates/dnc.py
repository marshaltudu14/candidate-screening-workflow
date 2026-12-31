"""The Do not call list. It outlives candidates and openings."""
import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import clock
from app.candidates.reconcile import set_state
from app.models import Candidate, DoNotCall, User


def is_listed(db: Session, phone: str | None) -> bool:
    if not phone:
        return False
    query = select(DoNotCall.id).where(DoNotCall.phone == phone, DoNotCall.lifted_at.is_(None))
    return db.scalar(query) is not None


def _on_number(db: Session, phone: str) -> list[Candidate]:
    query = select(Candidate).where(Candidate.phone == phone).order_by(Candidate.id).with_for_update()
    return list(db.scalars(query))


def list_number(db: Session, phone: str, source: str, also: uuid.UUID | None = None) -> None:
    """Lists the number; everyone who would be called on it (and `also`) shows Do not call."""
    if not is_listed(db, phone):
        db.add(DoNotCall(phone=phone, source=source))
        db.flush()
    at = clock.now(db)
    for candidate in _on_number(db, phone):
        if candidate.id == also or candidate.state in ("matched", "queued"):
            set_state(candidate, "do_not_call", None, at)
            candidate.current_call_id = None
            candidate.next_call_at = None


def lift(db: Session, phone: str, user: User, reason: str) -> list[Candidate]:
    """Unlists the number. Everyone on it waits in Check, never straight back in the queue."""
    at = clock.now(db)
    active = select(DoNotCall).where(DoNotCall.phone == phone, DoNotCall.lifted_at.is_(None))
    for entry in db.scalars(active):
        entry.lifted_at, entry.lifted_by, entry.lift_reason = at, user.id, reason
    changed = [c for c in _on_number(db, phone) if c.state != "calling"]
    for candidate in changed:
        set_state(candidate, "check", None, at)
        candidate.group, candidate.decided_by = "check", "recruiter"
        candidate.current_call_id = None
        candidate.next_call_at = None
    return changed
