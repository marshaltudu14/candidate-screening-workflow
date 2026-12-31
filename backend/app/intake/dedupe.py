"""One person once per opening: the same file, or the same phone or email."""
import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Candidate, ResumeFile


def same_file(db: Session, opening_id: uuid.UUID, sha256: str) -> ResumeFile | None:
    return db.scalar(
        select(ResumeFile).where(
            ResumeFile.opening_id == opening_id,
            ResumeFile.sha256 == sha256,
            ResumeFile.status.notin_(("duplicate", "rejected")),
        )
    )


def same_person(db: Session, opening_id: uuid.UUID, phone: str | None, email: str | None) -> Candidate | None:
    for column, value in ((Candidate.phone, phone), (Candidate.email, email)):
        if value:
            found = db.scalar(
                select(Candidate).where(Candidate.opening_id == opening_id, column == value).with_for_update()
            )
            if found:
                return found
    return None
