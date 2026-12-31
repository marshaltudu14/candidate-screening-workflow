import hashlib
import uuid

from fastapi import APIRouter, Depends, UploadFile
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.sessions import current_user
from app.db import get_db
from app.errors import ApiError
from app.intake import dedupe, storage
from app.models import Opening, ResumeFile, Upload, User
from app.paging import Page, paged
from app.screening.text import sniff

router = APIRouter(prefix="/api")

MAX_BYTES = 10 * 1024 * 1024
MAX_PER_REQUEST = 20


class UploadInput(BaseModel):
    contact_confirmed: bool


def serialise(db: Session, uploads: list[Upload]) -> list[dict]:
    files: dict[uuid.UUID, list] = {u.id: [] for u in uploads}
    for f in db.scalars(
        select(ResumeFile).where(ResumeFile.upload_id.in_(list(files)))
        .order_by(ResumeFile.created_at, ResumeFile.id)
    ):
        files[f.upload_id].append({
            "id": f.id, "filename": f.filename, "status": f.status, "message": f.message,
            "candidate_id": f.candidate_id,
            "deleted": f.filename == "",  # deleting a candidate blanks the name
        })
    return [
        {"id": u.id, "contact_confirmed": u.contact_confirmed, "created_at": u.created_at,
         "files": files[u.id]}
        for u in uploads
    ]


def open_opening(db: Session, opening_id: uuid.UUID) -> Opening:
    opening = db.get(Opening, opening_id, with_for_update={"key_share": True}, populate_existing=True)
    if opening is None:
        raise ApiError("not_found")
    if opening.status == "closed":
        raise ApiError("opening_closed")
    return opening


@router.post("/openings/{opening_id}/uploads", status_code=201)
def start(
    opening_id: uuid.UUID,
    body: UploadInput,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    open_opening(db, opening_id)
    upload = Upload(opening_id=opening_id, user_id=user.id, contact_confirmed=body.contact_confirmed)
    db.add(upload)
    db.commit()
    return serialise(db, [upload])[0]


def take_file(db: Session, upload: Upload, filename: str, data: bytes) -> ResumeFile:
    """One file of an upload: refused, skipped as a repeat, or stored to be read."""
    name = filename.replace("\\", "/").rsplit("/", 1)[-1]
    name = "".join(c for c in name if c.isprintable())[:255] or "resume"
    row = ResumeFile(upload_id=upload.id, opening_id=upload.opening_id, filename=name, size=len(data))
    mime = None if len(data) > MAX_BYTES else sniff(data)
    if len(data) > MAX_BYTES:
        row.status, row.message = "rejected", "This file is over 10 MB."
    elif mime is None:
        row.status, row.message = "rejected", "Only PDF, DOCX and image files can be used."
    else:
        row.mime, row.sha256 = mime, hashlib.sha256(data).hexdigest()
        if earlier := dedupe.same_file(db, upload.opening_id, row.sha256):
            row.status, row.message = "duplicate", "Already uploaded, so it was skipped."
            row.candidate_id = earlier.candidate_id
        else:
            row.status, row.storage_key = "waiting", storage.save(data)
    db.add(row)
    db.flush()
    return row


@router.post("/uploads/{upload_id}/files")
def add_files(
    upload_id: uuid.UUID,
    files: list[UploadFile],
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    upload = db.get(Upload, upload_id)
    if upload is None or upload.user_id != user.id:  # its consent tick is the owner's statement
        raise ApiError("not_found")
    if len(files) > MAX_PER_REQUEST:
        raise ApiError("invalid", fields={"files": "Send 20 files or fewer at a time."})
    open_opening(db, upload.opening_id)
    for file in files:
        take_file(db, upload, file.filename or "resume", file.file.read(MAX_BYTES + 1))
    db.commit()
    return serialise(db, [upload])[0]


@router.get("/openings/{opening_id}/uploads")
def list_uploads(
    opening_id: uuid.UUID,
    page: Page = Depends(),
    db: Session = Depends(get_db),
    _: User = Depends(current_user),
):
    if db.get(Opening, opening_id) is None:
        raise ApiError("not_found")
    query = select(Upload).where(Upload.opening_id == opening_id)
    query = query.order_by(Upload.created_at.desc(), Upload.id)
    result = paged(db, query, page, lambda row: row[0])
    result["items"] = serialise(db, result["items"])
    return result
