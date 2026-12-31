import uuid
from typing import Literal

from fastapi import APIRouter, Depends, Query
from fastapi.responses import FileResponse
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified

from app import clock
from app.auth.sessions import current_user
from app.candidates import actions, history, schemas
from app.candidates import answers as answer_sheet
from app.candidates.reconcile import reconcile, set_state
from app.db import get_db
from app.errors import ApiError
from app.intake import storage
from app.models import Call, Candidate, Event, Opening, ResumeFile, User
from app.paging import Page, paged
from app.screening.profile import find_email, normalise_phone
from app.settings import get_settings

router = APIRouter(prefix="/api/candidates")


def locked(db: Session, candidate_id: uuid.UUID, version: int, on_call: bool = False) -> Candidate:
    """The row, held for this change, only if nobody changed it since the screen loaded it."""
    candidate = db.get(Candidate, candidate_id, with_for_update=True, populate_existing=True)
    if candidate is None:
        raise ApiError("not_found")
    if candidate.state == "calling" and not on_call:
        raise ApiError("call_in_progress")
    if candidate.version != version:
        raise ApiError("stale_version")
    return candidate


@router.get("")
def list_candidates(
    opening_id: uuid.UUID | None = None,
    state: list[str] | None = Query(None),
    q: str | None = Query(None, max_length=100),
    sort: Literal["score", "waiting", "recent"] = "recent",
    page: Page = Depends(),
    db: Session = Depends(get_db),
    _: User = Depends(current_user),
):
    query = select(Candidate, Opening.title).join(Opening, Opening.id == Candidate.opening_id)
    if opening_id:
        query = query.where(Candidate.opening_id == opening_id)
    if state:
        query = query.where(Candidate.state.in_(state))
    if q and q.strip():
        needle = q.strip().lower().replace("\\", "\\\\").replace("%", r"\%").replace("_", r"\_")
        columns = (Candidate.name, Candidate.phone, Candidate.email)
        query = query.where(or_(*(func.lower(c).like(f"%{needle}%", escape="\\") for c in columns)))
    order = {
        "score": Candidate.score.desc().nulls_last(),
        "waiting": Candidate.state_since.asc(),
        "recent": Candidate.state_since.desc(),
    }[sort]
    result = paged(db, query.order_by(order, Candidate.id), page, tuple)
    result["items"] = schemas.summaries(db, result["items"])
    db.commit()
    return result


@router.get("/{candidate_id}")
def get_candidate(candidate_id: uuid.UUID, db: Session = Depends(get_db), _: User = Depends(current_user)):
    candidate = db.get(Candidate, candidate_id)
    if candidate is None:
        raise ApiError("not_found")
    return schemas.detail(db, candidate)


@router.patch("/{candidate_id}")
def edit_contact(
    candidate_id: uuid.UUID,
    body: schemas.ContactInput,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    candidate = locked(db, candidate_id, body.version)
    if candidate.state == "do_not_call":
        raise ApiError("do_not_call")

    def taken(column, value) -> bool:
        return db.scalar(select(Candidate.id).where(
            Candidate.opening_id == candidate.opening_id, column == value, Candidate.id != candidate.id
        )) is not None

    if body.name is not None:
        candidate.name = body.name.strip()
    if body.email is not None:
        email = body.email.strip().lower()
        if email and find_email(email) != email:
            raise ApiError("invalid", fields={"email": "Enter an email address."})
        if email and taken(Candidate.email, email):
            raise ApiError("invalid", fields={"email": "Another candidate in this opening has this email."})
        candidate.email = email or None
    if body.phone is not None:
        unread = candidate.reason == "could_not_read"
        phone = normalise_phone(body.phone, get_settings().simulated)
        if phone is None:
            raise ApiError("invalid", fields={"phone": "Enter a 10 digit mobile number."})
        if phone != candidate.phone:
            if taken(Candidate.phone, phone):
                raise ApiError(
                    "invalid", fields={"phone": "Another candidate in this opening has this number."}
                )
            candidate.phone, candidate.attempts, candidate.next_call_at = phone, 0, None
        if unread:  # there is now a way to reach them: a person looks
            candidate.group = "check"
            set_state(candidate, "check", None, clock.now(db))
    history.add(db, candidate.opening_id, "Changed contact details.", candidate.id, user)
    reconcile(db, candidate)
    db.commit()
    return schemas.detail(db, candidate)


@router.post("/{candidate_id}/actions")
def act(
    candidate_id: uuid.UUID,
    body: schemas.ActionInput,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    candidate = locked(db, candidate_id, body.version, on_call=body.action == "do_not_call")
    actions.apply(db, candidate, user, body.action, body.to, body.note, body.reason)
    db.commit()
    return schemas.detail(db, candidate)


def _checked(question: dict, value):
    if value is None:
        return None
    kind = question["kind"]
    if kind == "yes_no" and isinstance(value, bool):
        return value
    if kind == "number" and isinstance(value, int | float) and not isinstance(value, bool):
        return value
    if kind == "text" and isinstance(value, str) and len(value) <= 500:
        return value.strip()
    raise ApiError("invalid", fields={f"answers.{question['id']}": "Check this answer."})


@router.put("/{candidate_id}/answers")
def correct_answers(
    candidate_id: uuid.UUID,
    body: schemas.AnswersInput,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    candidate = locked(db, candidate_id, body.version)
    call = schemas.answered_call(db, candidate.id)
    opening = db.get(Opening, candidate.opening_id)
    has_call = db.scalar(select(Call.id).where(Call.candidate_id == candidate.id).limit(1)) is not None
    sheet = answer_sheet.editable(candidate, call, opening, has_call)
    if sheet is None or not sheet.questions or candidate.state == "do_not_call":
        raise ApiError("not_allowed")
    questions = {q["id"]: q for q in sheet.questions}
    corrected = dict(sheet.corrected)
    for answer in body.answers:
        if answer.question_id not in questions:
            raise ApiError("invalid", fields={f"answers.{answer.question_id}": "This was not asked."})
        corrected[answer.question_id] = _checked(questions[answer.question_id], answer.value)
    if call is None:
        candidate.typed_answers = {"questions": sheet.questions, "answers": corrected}
    else:
        call.corrected = corrected
    flag_modified(candidate, "state")  # bumps the version, so a second window is told it changed
    history.add(db, candidate.opening_id, "Corrected call answers.", candidate.id, user)
    db.commit()
    return schemas.detail(db, candidate)


@router.delete("/{candidate_id}")
def delete(
    candidate_id: uuid.UUID,
    version: int,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    candidate = locked(db, candidate_id, version)
    keys = []
    own = select(ResumeFile.sha256).where(
        ResumeFile.candidate_id == candidate.id, ResumeFile.sha256.is_not(None)
    )
    rows = select(ResumeFile).where(or_(
        ResumeFile.candidate_id == candidate.id,
        # a repeat skipped before the candidate existed carries the same name
        (ResumeFile.opening_id == candidate.opening_id) & ResumeFile.sha256.in_(list(db.scalars(own))),
    ))
    for file in db.scalars(rows):
        keys.append(file.storage_key)
        file.filename, file.sha256, file.storage_key, file.message = "", None, None, None
        file.candidate_id = None
    for event in db.scalars(select(Event).where(Event.candidate_id == candidate.id)):
        db.delete(event)
    opening_id = candidate.opening_id
    db.flush()
    db.delete(candidate)
    history.add(db, opening_id, "Deleted a candidate.", user=user)
    db.commit()
    for key in keys:
        storage.remove(key)
    return {}


@router.get("/{candidate_id}/resume")
def resume(candidate_id: uuid.UUID, db: Session = Depends(get_db), _: User = Depends(current_user)):
    candidate = db.get(Candidate, candidate_id)
    file = db.get(ResumeFile, candidate.resume_file_id) if candidate and candidate.resume_file_id else None
    if file is None or not file.storage_key or not storage.path(file.storage_key).is_file():
        raise ApiError("not_found")
    return FileResponse(
        storage.path(file.storage_key),
        media_type=file.mime or "application/octet-stream",
        filename=file.filename,
        content_disposition_type="attachment",
        headers={"X-Content-Type-Options": "nosniff"},
    )
