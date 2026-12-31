"""Resume files under random names."""
import re
import secrets
from pathlib import Path

from sqlalchemy import event
from sqlalchemy.orm import Session

from app.settings import get_settings

DROPPED = "dropped_files"


def path(key: str) -> Path:
    if not re.fullmatch(r"[0-9a-f]{32}", key):
        raise ValueError("bad storage key")
    return Path(get_settings().files_dir) / key


def save(data: bytes) -> str:
    key = secrets.token_hex(16)
    target = path(key)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)
    return key


def remove_after_commit(db: Session, key: str | None) -> None:
    """The file goes only once the change that drops it is saved."""
    if key:
        db.info.setdefault(DROPPED, []).append(key)


@event.listens_for(Session, "after_commit")
def _remove_dropped(db: Session) -> None:
    for key in db.info.pop(DROPPED, []):
        remove(key)


@event.listens_for(Session, "after_rollback")
def _keep_dropped(db: Session) -> None:
    db.info.pop(DROPPED, None)


def remove(key: str | None) -> None:
    if key:
        path(key).unlink(missing_ok=True)
