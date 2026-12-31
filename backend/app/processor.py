"""Reads and scores uploaded files. Runs on a network with no route out."""
import logging
import signal
import time
import uuid
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app import retention
from app.db import session_factory
from app.intake import place, storage
from app.models import ResumeFile
from app.screening import get_screener
from app.screening.text import LocalExtractor
from app.screening.types import Unreadable

log = logging.getLogger("app.processor")
TRIES = 3
FILE_SECONDS = 120
STALE = timedelta(minutes=5)
PURGE_EVERY = 3600


def claim(db: Session) -> uuid.UUID | None:
    """The oldest waiting file, or one left "reading" by a stopped run."""
    now = datetime.now(UTC)
    file = db.scalar(
        select(ResumeFile).where(or_(
            ResumeFile.status == "waiting",
            (ResumeFile.status == "reading") & (ResumeFile.claimed_at < now - STALE),
        ))
        .order_by(ResumeFile.created_at, ResumeFile.id).limit(1).with_for_update(skip_locked=True)
    )
    if file is None:
        return None
    file.status, file.claimed_at, file.tries = "reading", now, file.tries + 1
    db.commit()
    return file.id


@contextmanager
def time_limit(seconds: int):
    if not hasattr(signal, "SIGALRM"):  # not on Windows; the image is Linux
        yield
        return

    def stop(*_):
        raise Unreadable("took too long")

    signal.signal(signal.SIGALRM, stop)
    signal.alarm(seconds)
    try:
        yield
    finally:
        signal.alarm(0)


def process(db: Session, file_id: uuid.UUID, extractor=None) -> None:
    file = db.get(ResumeFile, file_id)
    if file is None or file.status != "reading":
        return
    try:
        if file.tries > TRIES or not file.storage_key:
            raise Unreadable("gave up")
        with time_limit(FILE_SECONDS):
            text = (extractor or LocalExtractor()).extract(
                storage.path(file.storage_key).read_bytes(), file.mime
            )
            analysis = get_screener().analyse(text)
    except (Unreadable, FileNotFoundError):
        place.unreadable(db, file)
    else:
        place.place(db, file, text, analysis)
    db.commit()


def tick(db: Session) -> bool:
    file_id = claim(db)
    if file_id is None:
        return False
    try:
        process(db, file_id)
    except Exception as error:  # stays "reading" and is retried; type only, never the text
        db.rollback()
        log.error("file %s failed: %s", file_id, type(error).__name__)
    return True


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s %(message)s")
    purge_due = 0.0
    while True:
        try:
            with session_factory()() as db:
                if time.monotonic() >= purge_due:  # here because this process holds the files
                    purge_due = time.monotonic() + PURGE_EVERY
                    while retention.purge(db):
                        db.commit()
                    db.commit()
                busy = tick(db)
        except Exception as error:
            log.error("processor: %s", type(error).__name__)
            busy = False
        if not busy:
            time.sleep(2)


if __name__ == "__main__":
    main()
