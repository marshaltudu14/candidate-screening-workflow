"""Who did what, in words a recruiter reads."""
import uuid

from sqlalchemy.orm import Session

from app.models import Event, User


def add(
    db: Session,
    opening_id: uuid.UUID,
    text: str,
    candidate_id: uuid.UUID | None = None,
    user: User | None = None,
) -> None:
    db.add(Event(opening_id=opening_id, candidate_id=candidate_id, user_id=user.id if user else None,
                 text=text[:700]))
