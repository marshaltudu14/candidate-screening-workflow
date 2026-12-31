"""Which queued candidates are dialled now, and what happens to calls that never report back."""
import uuid
from datetime import timedelta

from sqlalchemy import exists, func, select
from sqlalchemy.orm import Session, aliased

from app import clock
from app.candidates import history
from app.candidates.reconcile import reconcile_everyone, set_state
from app.models import Call, Candidate, DoNotCall, Opening
from app.settings import get_settings

REAL_RESULT_LIMIT = timedelta(minutes=30)


def claim(db: Session) -> list[uuid.UUID]:
    """Marks up to the free slots as Calling and records the calls. Commit before dialling."""
    rules = clock.app_settings(db, lock=True)
    at = clock.now(db)
    if rules.paused or not clock.in_window(rules, at):
        return []
    live = db.scalar(select(func.count()).select_from(Call).where(Call.status == "in_progress"))
    slots = rules.max_parallel - live
    if slots <= 0:
        return []
    provider = get_settings().call_provider
    other = aliased(Candidate)
    called_elsewhere_today = exists(
        select(Call.id).join(other, other.id == Call.candidate_id).where(
            Call.phone == Candidate.phone,
            Call.automatic,
            Call.started_at >= clock.day_start(at),
            other.opening_id != Candidate.opening_id,
        )
    )
    query = (
        select(Candidate, Opening)
        .join(Opening, Opening.id == Candidate.opening_id)
        .where(
            Candidate.state == "queued",
            Candidate.next_call_at <= at,
            Candidate.queued_provider == provider,
            Opening.status == "open",
            Opening.calling_on,
            ~exists(select(DoNotCall.id).where(
                DoNotCall.phone == Candidate.phone, DoNotCall.lifted_at.is_(None)
            )),
            ~exists(select(Call.id).where(Call.phone == Candidate.phone, Call.status == "in_progress")),
            ~called_elsewhere_today,
        )
        .order_by(Candidate.next_call_at, Candidate.created_at, Candidate.id)
        .limit(slots * 3)
        .with_for_update(of=Candidate, skip_locked=True)
    )
    claimed: list[uuid.UUID] = []
    numbers: set[str] = set()
    for candidate, opening in db.execute(query).all():
        if len(claimed) == slots:
            break
        if candidate.phone in numbers:
            continue
        if candidate.attempts >= rules.max_attempts:  # the limit was lowered while waiting
            set_state(candidate, "unreachable", None, at)
            continue
        call = Call(
            id=uuid.uuid4(), candidate_id=candidate.id, phone=candidate.phone, provider=provider,
            questions=opening.questions, started_at=at,
        )
        db.add(call)
        set_state(candidate, "calling", None, at)
        candidate.attempts += 1
        candidate.current_call_id = call.id
        candidate.next_call_at = None
        history.add(db, candidate.opening_id, "Call started.", candidate.id)
        claimed.append(call.id)
        numbers.add(candidate.phone)
    db.flush()
    return claimed


def expire(db: Session) -> int:
    """No result in time: a person looks. Never redialled on doubt."""
    s = get_settings()
    limit = timedelta(seconds=s.sim_no_result_seconds) if s.simulated else REAL_RESULT_LIMIT
    at = clock.now(db)
    calls = list(db.scalars(
        select(Call).where(Call.status == "in_progress", Call.started_at <= at - limit)
        .with_for_update(skip_locked=True)
    ))
    for call in calls:
        call.status, call.ended_at, call.sim_due_at = "no_result", at, None
        candidate = db.get(Candidate, call.candidate_id, with_for_update=True, populate_existing=True)
        if candidate.current_call_id == call.id:
            set_state(candidate, "needs_attention", "no_result", at)
            history.add(db, candidate.opening_id, "No result came back from the call.", candidate.id)
    db.flush()
    return len(calls)


def reconcile_all(db: Session) -> None:
    """On dialer start: a changed provider or rule shows on everyone who is waiting."""
    reconcile_everyone(db)
    db.flush()
