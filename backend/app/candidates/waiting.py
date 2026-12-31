"""List facts worked out for a whole page at once: call made, who opted out, why a queued one waits."""
from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import clock
from app.models import Call, Candidate, DoNotCall, Opening

OPTED_OUT_BY = {"call": "candidate", "recruiter": "recruiter"}
UNUSABLE = "This number cannot be called again. Change the number first."


def _when(at) -> str:
    local = at.astimezone(clock.IST)
    return f"{local:%a} {local.day} {local:%b}, {local:%H:%M}"


def facts(db: Session, candidates: list[Candidate]) -> dict:
    """{id: {has_call, last_call_status, opted_out_by, waiting_reason}} with a fixed number of queries."""
    ids = [c.id for c in candidates]
    phones = [c.phone for c in candidates if c.phone]
    # Oldest first, so that the newest call's status is the one kept.
    called = dict(db.execute(
        select(Call.candidate_id, Call.status).where(Call.candidate_id.in_(ids)).order_by(Call.started_at)
    ).all())
    listed = dict(db.execute(
        select(DoNotCall.phone, DoNotCall.source)
        .where(DoNotCall.phone.in_(phones), DoNotCall.lifted_at.is_(None))
    ).all())
    reasons = _reasons(db, [c for c in candidates if c.state == "queued"])
    return {
        c.id: {
            "has_call": c.id in called,
            "last_call_status": called.get(c.id),
            "opted_out_by": OPTED_OUT_BY.get(listed.get(c.phone)),
            "waiting_reason": UNUSABLE if c.reason == "number_unusable" else reasons.get(c.id),
        }
        for c in candidates
    }


def _reasons(db: Session, queued: list[Candidate]) -> dict:
    """The same order of checks as the dialer. None means next in line."""
    if not queued:
        return {}
    rules, at = clock.app_settings(db), clock.now(db)
    calling_on = dict(db.execute(
        select(Opening.id, Opening.calling_on).where(Opening.id.in_({c.opening_id for c in queued}))
    ).all())
    today: dict[str, set] = {}
    for phone, opening_id in db.execute(
        select(Call.phone, Candidate.opening_id).join(Candidate, Candidate.id == Call.candidate_id).where(
            Call.phone.in_([c.phone for c in queued]), Call.automatic, Call.started_at >= clock.day_start(at)
        )
    ):
        today.setdefault(phone, set()).add(opening_id)
    live = db.scalar(select(func.count()).select_from(Call).where(Call.status == "in_progress"))

    def why(c: Candidate) -> str | None:
        due = c.next_call_at if c.next_call_at and c.next_call_at > at else at
        if rules.paused:
            return "Calling is paused."
        if not calling_on[c.opening_id]:
            return "Calling is off for this opening."
        if not clock.in_window(rules, at):
            return f"Outside calling hours. Next calls {_when(clock.next_open(rules, due))}."
        if today.get(c.phone, set()) - {c.opening_id}:
            tomorrow = clock.day_start(at) + timedelta(days=1)
            following = clock.next_open(rules, max(tomorrow, due))
            return f"This number was already called today. Next calls {_when(following)}."
        if due > at:
            return f"Next try {_when(due)}."
        if live >= rules.max_parallel:
            return "Waiting for a free line."
        return None

    return {c.id: why(c) for c in queued}
