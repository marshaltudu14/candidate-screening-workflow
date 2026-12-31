"""Recruiter accounts. One role: anyone signed in can add or remove another."""
import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Cookie, Depends, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.auth import limits, passwords
from app.auth.routes import address
from app.auth.sessions import current_user, digest
from app.db import get_db
from app.errors import ApiError
from app.models import LoginSession, User
from app.screening.profile import find_email

router = APIRouter(prefix="/api/users")


class NewUser(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=120)
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=10, max_length=200)


class PasswordChange(BaseModel):
    current: str = Field(max_length=200)
    new: str = Field(min_length=10, max_length=200)


def serialise(user: User) -> dict:
    return {"id": user.id, "name": user.name, "email": user.email, "created_at": user.created_at}


@router.get("")
def list_users(db: Session = Depends(get_db), _: User = Depends(current_user)):
    query = select(User).where(User.deleted_at.is_(None)).order_by(User.created_at, User.id)
    return {"items": [serialise(u) for u in db.scalars(query)]}


@router.post("", status_code=201)
def add(body: NewUser, db: Session = Depends(get_db), _: User = Depends(current_user)):
    email = body.email.lower()
    if find_email(email) != email:
        raise ApiError("invalid", fields={"email": "Enter an email address."})
    user = db.scalar(select(User).where(func.lower(User.email) == email).with_for_update())
    if user and user.deleted_at is None:
        raise ApiError("invalid", fields={"email": "This email already has an account."})
    if user is None:
        user = User(email=email, name=body.name, password_hash="")
        db.add(user)
    user.name, user.password_hash = body.name, passwords.hash_password(body.password)
    user.deleted_at = None
    db.commit()
    return serialise(user)


@router.post("/me/password")
def change_password(
    body: PasswordChange,
    request: Request,
    session: str | None = Cookie(None),
    db: Session = Depends(get_db),
    me: User = Depends(current_user),
):
    source, email = address(request), me.email.lower()
    limits.check(source, email)
    if not passwords.verify(me.password_hash, body.current):
        if limits.failed(source, email):
            raise ApiError("too_many_attempts")
        raise ApiError("invalid", fields={"current": "This is not your password."})
    limits.passed(source, email)
    me.password_hash = passwords.hash_password(body.new)
    db.execute(delete(LoginSession).where(
        LoginSession.user_id == me.id, LoginSession.token_hash != digest(session)
    ))
    db.commit()
    return {}


@router.delete("/{user_id}")
def remove(user_id: uuid.UUID, db: Session = Depends(get_db), me: User = Depends(current_user)):
    # Every account row is held, so two people removing each other cannot leave nobody.
    active = list(db.scalars(
        select(User).where(User.deleted_at.is_(None)).order_by(User.id).with_for_update()
    ))
    user = next((u for u in active if u.id == user_id), None)
    if user is None:
        raise ApiError("not_found")
    if user.id == me.id:
        raise ApiError("not_allowed", "You cannot remove your own account.")
    if len(active) == 1 or me.id not in {u.id for u in active}:
        raise ApiError("not_allowed", "At least one account must stay.")
    user.deleted_at = datetime.now(UTC)
    db.execute(delete(LoginSession).where(LoginSession.user_id == user.id))
    db.commit()
    return {}
