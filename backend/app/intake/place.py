"""A read file becomes a candidate, updates one, or becomes a named problem."""
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import clock
from app.candidates import history
from app.candidates.reconcile import reconcile
from app.intake import dedupe, storage
from app.models import Call, Candidate, Opening, ResumeFile, Upload
from app.openings import rescore
from app.screening import get_screener, pack
from app.screening.types import Analysis

UNREADABLE = "We could not read this file. Upload a clearer copy, PDF or DOCX."


def _candidate_for(db: Session, file: ResumeFile, **values) -> Candidate:
    candidate = Candidate(opening_id=file.opening_id, resume_file_id=file.id, **values)
    upload = db.get(Upload, file.upload_id)
    if upload.contact_confirmed:
        candidate.contact_confirmed_by = upload.user_id
    return candidate


def unreadable(db: Session, file: ResumeFile) -> None:
    candidate = _candidate_for(
        db, file, state="needs_attention", reason="could_not_read", state_since=clock.now(db)
    )
    db.add(candidate)
    db.flush()
    file.status, file.message, file.candidate_id = "unreadable", UNREADABLE, candidate.id
    history.add(db, file.opening_id, "The resume could not be read.", candidate.id)


def place(db: Session, file: ResumeFile, text: str, analysis: Analysis) -> None:
    """Holds the opening row so that two files of one person cannot both create a candidate."""
    opening = db.get(Opening, file.opening_id, with_for_update={"key_share": True}, populate_existing=True)
    screener = get_screener()
    profile = analysis.profile
    candidate = dedupe.same_person(db, opening.id, profile.phone, profile.email)
    updated = candidate is not None
    if candidate is None:
        candidate = _candidate_for(
            db, file, name=profile.name, phone=profile.phone, email=profile.email,
            state="check", state_since=clock.now(db),
        )
        db.add(candidate)
    else:
        _replace_resume(db, candidate, file)
    frozen = updated and (
        candidate.decided_by == "recruiter" or candidate.state == "do_not_call"
        or db.scalar(select(Call.id).where(Call.candidate_id == candidate.id).limit(1)) is not None
    )
    candidate.resume_text, candidate.chunks = text, analysis.chunks
    candidate.vectors, candidate.screener_version = pack(analysis.vectors), screener.version
    candidate.profile = {
        "years": profile.years, "location": profile.location, "education": profile.education
    }
    if not frozen:
        candidate.name = profile.name or candidate.name
        _fill_contact(db, candidate, profile.phone, profile.email)
        verdict = screener.score(analysis, rescore.criteria_of(rescore.criteria_dict(opening)))
        db.flush()
        rescore.apply_verdict(db, candidate, opening, verdict)
    else:
        db.flush()
        reconcile(db, candidate, opening)
    file.status, file.candidate_id = ("updated" if updated else "added"), candidate.id
    history.add(
        db, opening.id, "A newer resume was added." if updated else "Added from a resume.", candidate.id
    )


def _fill_contact(db: Session, candidate: Candidate, phone: str | None, email: str | None) -> None:
    """Take the newer phone and email unless another candidate of the opening holds them."""
    for name, value in (("phone", phone), ("email", email)):
        if value and value != getattr(candidate, name):
            other = dedupe.same_person(
                db, candidate.opening_id, value if name == "phone" else None,
                value if name == "email" else None,
            )
            if other is None or other.id == candidate.id:
                setattr(candidate, name, value)


def _replace_resume(db: Session, candidate: Candidate, file: ResumeFile) -> None:
    old = db.get(ResumeFile, candidate.resume_file_id) if candidate.resume_file_id else None
    if old and old.id != file.id:
        storage.remove_after_commit(db, old.storage_key)
        old.storage_key = None
    candidate.resume_file_id = file.id
    upload = db.get(Upload, file.upload_id)
    if upload.contact_confirmed and candidate.contact_confirmed_by is None:
        candidate.contact_confirmed_by = upload.user_id
