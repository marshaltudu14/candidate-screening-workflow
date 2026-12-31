import hashlib
import secrets
from datetime import UTC, datetime, timedelta

from fastapi import Cookie, Depends
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.db import get_db
from app.errors import ApiError
from app.models import LoginSession, User

COOKIE = "session"
LIFETIME = timedelta(hours=12)


def digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def start(db: Session, user: User) -> str:
    now = datetime.now(UTC)
    db.execute(delete(LoginSession).where(LoginSession.expires_at < now))
    token = secrets.token_urlsafe(32)
    db.add(LoginSession(user_id=user.id, token_hash=digest(token), expires_at=now + LIFETIME))
    return token


def end(db: Session, token: str) -> None:
    db.execute(delete(LoginSession).where(LoginSession.token_hash == digest(token)))


def current_user(session: str | None = Cookie(None), db: Session = Depends(get_db)) -> User:
    if session:
        user = db.scalar(
            select(User).join(LoginSession, LoginSession.user_id == User.id).where(
                LoginSession.token_hash == digest(session), LoginSession.expires_at > datetime.now(UTC),
                User.deleted_at.is_(None),
            )
        )
        if user:
            return user
    raise ApiError("not_signed_in")
