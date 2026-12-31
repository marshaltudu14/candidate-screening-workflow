from fastapi import APIRouter, Cookie, Depends, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth import limits, passwords, sessions
from app.db import get_db
from app.errors import ApiError
from app.models import User
from app.settings import get_settings

router = APIRouter(prefix="/api/auth")


class Login(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=200)


def public(user: User) -> dict:
    return {"id": user.id, "email": user.email, "name": user.name}


def address(request: Request) -> str:
    return request.client.host if request.client else ""


@router.post("/login")
def login(body: Login, request: Request, response: Response, db: Session = Depends(get_db)):
    email, source = body.email.strip().lower(), address(request)
    limits.check(source, email)
    user = db.scalar(select(User).where(func.lower(User.email) == email, User.deleted_at.is_(None)))
    if not passwords.verify(user.password_hash if user else None, body.password):
        raise ApiError("too_many_attempts" if limits.failed(source, email) else "wrong_login")
    limits.passed(source, email)
    token = sessions.start(db, user)
    db.commit()
    response.set_cookie(
        sessions.COOKIE, token, max_age=int(sessions.LIFETIME.total_seconds()), httponly=True,
        samesite="lax", secure=get_settings().cookie_secure, path="/",
    )
    return public(user)


@router.post("/logout")
def logout(
    response: Response,
    session: str | None = Cookie(None),
    db: Session = Depends(get_db),
    _: User = Depends(sessions.current_user),
):
    sessions.end(db, session)
    db.commit()
    response.delete_cookie(sessions.COOKIE, path="/")
    return {}


@router.get("/me")
def me(user: User = Depends(sessions.current_user)):
    return public(user)
