"""All scheduling time comes from here. The simulator can move it forward."""
from datetime import UTC, datetime, time, timedelta, timezone

from sqlalchemy.orm import Session

from app.models import AppSettings
from app.settings import get_settings

IST = timezone(timedelta(hours=5, minutes=30))


def app_settings(db: Session, lock: bool = False) -> AppSettings:
    """The one row of calling rules, pause and demo clock."""
    row = db.get(AppSettings, 1, with_for_update=lock or None, populate_existing=lock)
    if row is None:
        row = AppSettings(id=1)
        db.add(row)
        db.flush()
    return row


def now(db: Session) -> datetime:
    real = datetime.now(UTC)
    if not get_settings().simulated:
        return real
    return real + timedelta(seconds=app_settings(db).clock_offset_seconds)


def in_window(rules: AppSettings, at: datetime) -> bool:
    """`rules` carries window_start, window_end ("HH:MM", IST) and days (1 = Monday)."""
    s = get_settings()
    if s.simulated and s.sim_always_open:
        return True
    local = at.astimezone(IST)
    start, end = time.fromisoformat(rules.window_start), time.fromisoformat(rules.window_end)
    return local.isoweekday() in rules.days and start <= local.time() < end


def next_open(rules: AppSettings, at: datetime) -> datetime:
    """`at` itself if calls are allowed then, else the next window opening."""
    if in_window(rules, at):
        return at
    local = at.astimezone(IST)
    start = time.fromisoformat(rules.window_start)
    for ahead in range(8):
        day = local.date() + timedelta(days=ahead)
        opens = datetime.combine(day, start, tzinfo=IST)
        if day.isoweekday() in rules.days and opens > local:
            return opens.astimezone(UTC)
    raise ValueError("no calling day is set")


def retry_gap(rules: AppSettings) -> timedelta:
    s = get_settings()
    if s.simulated:
        return timedelta(seconds=s.sim_retry_seconds)
    return timedelta(minutes=rules.retry_gap_minutes)


def day_start(at: datetime) -> datetime:
    local = at.astimezone(IST)
    return datetime.combine(local.date(), time(0, 0), tzinfo=IST).astimezone(UTC)
