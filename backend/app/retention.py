"""Old resume files, resume text and call transcripts are removed. Results and history stay."""
from datetime import timedelta

from sqlalchemy import Text, cast, func, literal_column, select, union_all
from sqlalchemy.orm import Session

from app import clock
from app.candidates import history
from app.intake import storage
from app.models import Call, Candidate, ResumeFile

BATCH = 200


def purge(db: Session) -> int:
    """Up to one batch of candidates unchanged for longer than the setting. Returns how many."""
    days = clock.app_settings(db).retention_days
    if not days:
        return 0
    cutoff = clock.now(db) - timedelta(days=days)
    old = func.coalesce(Candidate.updated_at, Candidate.state_since) < cutoff
    # Two indexed lists rather than one OR, so a purge with nothing to do reads next to nothing.
    holds_resume = select(Candidate.id).where(
        old, Candidate.resume_text.is_not(None) | Candidate.resume_file_id.is_not(None)
    )
    holds_transcript = select(Call.candidate_id).where(
        # the 2 is written into the SQL so that Postgres can match the partial index
        func.length(cast(Call.transcript, Text)) > literal_column("2")
    )
    query = (
        select(Candidate)
        .where(
            Candidate.id.in_(union_all(holds_resume, holds_transcript)),
            old,
            Candidate.state.notin_(("queued", "calling")),
        )
        # No ORDER BY: it makes Postgres walk every candidate by id. Locked rows are skipped, not waited for.
        .limit(BATCH)
        .with_for_update(skip_locked=True)
    )
    candidates = list(db.scalars(query))
    ids = [c.id for c in candidates]
    for file in db.scalars(select(ResumeFile).where(ResumeFile.candidate_id.in_(ids))):
        storage.remove_after_commit(db, file.storage_key)
        file.storage_key, file.sha256 = None, None  # the same file may be uploaded again
    for call in db.scalars(select(Call).where(Call.candidate_id.in_(ids))):
        call.transcript = []
    for candidate in candidates:
        candidate.resume_text, candidate.chunks, candidate.vectors = None, [], None
        candidate.resume_file_id = None
        candidate.results = [{**row, "evidence": None} for row in candidate.results]
        history.add(
            db, candidate.opening_id, f"Resume and call transcript removed after {days} days.", candidate.id
        )
    db.flush()
    return len(candidates)
