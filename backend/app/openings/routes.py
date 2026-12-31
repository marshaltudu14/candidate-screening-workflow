import uuid
from types import SimpleNamespace

from fastapi import APIRouter, Depends
from fastapi.responses import Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth.sessions import current_user
from app.candidates import history
from app.candidates.reconcile import reconcile_opening
from app.db import get_db
from app.errors import ApiError
from app.models import STATES, Candidate, Event, Opening, ResumeFile, User
from app.openings import consent, question_ids, rescore, schemas
from app.openings.export import shortlist_csv
from app.openings.script import script_lines
from app.paging import Page, paged

router = APIRouter(prefix="/api")

FIELDS = tuple(schemas.OpeningInput.model_fields)


def serialise(db: Session, openings: list[Opening]) -> list[dict]:
    """Counts for a whole page in two queries, not two per row."""
    ids = [o.id for o in openings]
    counts = {i: dict.fromkeys(STATES, 0) for i in ids}
    for opening_id, state, total in db.execute(
        select(Candidate.opening_id, Candidate.state, func.count())
        .where(Candidate.opening_id.in_(ids)).group_by(Candidate.opening_id, Candidate.state)
    ):
        counts[opening_id][state] = total
    pending = dict(db.execute(
        select(ResumeFile.opening_id, func.count())
        .where(ResumeFile.opening_id.in_(ids), ResumeFile.status.in_(("waiting", "reading")))
        .group_by(ResumeFile.opening_id)
    ).all())
    unconfirmed = dict(db.execute(
        select(Candidate.opening_id, func.count())
        .where(Candidate.opening_id.in_(ids), *consent.UNCONFIRMED).group_by(Candidate.opening_id)
    ).all())
    return [
        {
            **{name: getattr(o, name) for name in FIELDS},
            "id": o.id, "status": o.status, "calling_on": o.calling_on, "version": o.version,
            "created_at": o.created_at, "counts": counts[o.id], "pending_files": pending.get(o.id, 0),
            "unconfirmed_count": unconfirmed.get(o.id, 0),
        }
        for o in openings
    ]


def one(db: Session, opening: Opening) -> dict:
    return serialise(db, [opening])[0]


def get_opening(db: Session, opening_id: uuid.UUID, lock: bool = False) -> Opening:
    # key_share: rows that point at the opening can still be added while it is held.
    held = {"key_share": True} if lock else None
    opening = db.get(Opening, opening_id, with_for_update=held, populate_existing=lock)
    if opening is None:
        raise ApiError("not_found")
    return opening


def locked(db: Session, opening_id: uuid.UUID, version: int) -> Opening:
    opening = get_opening(db, opening_id, lock=True)
    if opening.version != version:
        raise ApiError("stale_version")
    return opening


@router.get("/openings")
def list_openings(
    status: str | None = None,
    page: Page = Depends(),
    db: Session = Depends(get_db),
    _: User = Depends(current_user),
):
    query = select(Opening)
    if status:
        query = query.where(Opening.status == status)
    result = paged(db, query.order_by(Opening.created_at.desc(), Opening.id), page, lambda row: row[0])
    result["items"] = serialise(db, result["items"])
    return result


@router.post("/openings", status_code=201)
def create(body: schemas.OpeningInput, db: Session = Depends(get_db), user: User = Depends(current_user)):
    opening = Opening(**body.model_dump())
    db.add(opening)
    db.flush()
    history.add(db, opening.id, "Created the opening.", user=user)
    db.commit()
    return one(db, opening)


@router.post("/script-preview")
def script_preview(body: schemas.OpeningInput, _: User = Depends(current_user)):
    return {"lines": script_lines(SimpleNamespace(**body.model_dump()))}


@router.get("/openings/{opening_id}")
def read(opening_id: uuid.UUID, db: Session = Depends(get_db), _: User = Depends(current_user)):
    return one(db, get_opening(db, opening_id))


@router.put("/openings/{opening_id}")
def update(
    opening_id: uuid.UUID,
    body: schemas.OpeningUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    opening = locked(db, opening_id, body.version)
    before = rescore.criteria_dict(opening)
    values = body.model_dump(exclude={"version"})
    values["questions"] = question_ids.keep_unique(db, opening, values["questions"])
    for name, value in values.items():
        setattr(opening, name, value)
    history.add(db, opening.id, "Changed the opening.", user=user)
    db.flush()
    if rescore.criteria_dict(opening) != before:
        rescore.rescore(db, opening)
    db.commit()
    return one(db, opening)


@router.post("/openings/{opening_id}/preview")
def preview(
    opening_id: uuid.UUID,
    body: schemas.OpeningInput,
    db: Session = Depends(get_db),
    _: User = Depends(current_user),
):
    return rescore.preview(db, get_opening(db, opening_id), body.model_dump())


@router.post("/openings/{opening_id}/calling")
def calling(
    opening_id: uuid.UUID,
    body: schemas.CallingInput,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    opening = locked(db, opening_id, body.version)
    if body.on and opening.status == "closed":
        raise ApiError("opening_closed")
    opening.calling_on = body.on
    history.add(db, opening.id, "Switched calling on." if body.on else "Switched calling off.", user=user)
    db.flush()
    reconcile_opening(db, opening)
    db.commit()
    return one(db, opening)


@router.post("/openings/{opening_id}/confirm-contact")
def confirm_contact(
    opening_id: uuid.UUID, db: Session = Depends(get_db), user: User = Depends(current_user)
):
    confirmed = consent.confirm(db, get_opening(db, opening_id, lock=True), user)
    db.commit()
    return {"confirmed": confirmed}


@router.post("/openings/{opening_id}/status")
def status(
    opening_id: uuid.UUID,
    body: schemas.StatusInput,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    opening = locked(db, opening_id, body.version)
    opening.status = body.status
    if body.status == "closed":
        opening.calling_on = False  # reopening does not call anyone until switched on again
    text = "Closed the opening." if body.status == "closed" else "Reopened the opening."
    history.add(db, opening.id, text, user=user)
    db.flush()
    reconcile_opening(db, opening)
    db.commit()
    return one(db, opening)


@router.get("/openings/{opening_id}/activity")
def activity(
    opening_id: uuid.UUID,
    page: Page = Depends(),
    db: Session = Depends(get_db),
    _: User = Depends(current_user),
):
    get_opening(db, opening_id)
    query = (
        select(Event, User.name, Candidate.name).outerjoin(User, User.id == Event.user_id)
        .outerjoin(Candidate, Candidate.id == Event.candidate_id)
        .where(Event.opening_id == opening_id).order_by(Event.created_at.desc(), Event.id)
    )
    return paged(db, query, page, lambda row: {
        "at": row[0].created_at, "actor": row[1] or "System", "text": row[0].text,
        "candidate_id": row[0].candidate_id, "candidate_name": row[2],
    })


@router.get("/openings/{opening_id}/shortlist.csv")
def export(opening_id: uuid.UUID, db: Session = Depends(get_db), _: User = Depends(current_user)):
    return Response(
        shortlist_csv(db, get_opening(db, opening_id)),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="shortlist.csv"',
                 "X-Content-Type-Options": "nosniff"},
    )
