"""People who matched and wait because nobody has confirmed they agreed to be contacted."""
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.candidates import history
from app.candidates.reconcile import blocked_numbers, reconcile
from app.models import Candidate, Opening, User

# The one meaning of "unconfirmed": counted on the opening and the overview, and confirmed together.
UNCONFIRMED = (Candidate.state == "matched", Candidate.contact_confirmed_by.is_(None))


def confirm(db: Session, opening: Opening, user: User) -> int:
    candidates = list(db.scalars(
        select(Candidate).where(Candidate.opening_id == opening.id, *UNCONFIRMED)
        .order_by(Candidate.id).with_for_update()
    ))
    blocked = blocked_numbers(db, candidates)
    for candidate in candidates:
        candidate.contact_confirmed_by = user.id
        history.add(
            db, opening.id, "Confirmed that this person agreed to be contacted.", candidate.id, user
        )
        reconcile(db, candidate, opening, blocked)
    return len(candidates)
