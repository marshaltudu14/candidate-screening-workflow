"""The only place that chooses between Matched (waiting, with why) and Queued."""
from dataclasses import dataclass
from datetime import datetime
from typing import NamedTuple

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app import clock
from app.models import Call, Candidate, DoNotCall, Opening
from app.settings import get_settings


@dataclass
class Facts:
    opening_open: bool
    calling_on: bool
    has_phone: bool
    listed: bool
    confirmed: bool
    simulation_hold: bool
    unusable: bool = False


def decide(facts: Facts) -> tuple[str, str | None]:
    """For a candidate that is matched by group or by the recruiter."""
    if not facts.has_phone:
        return "needs_attention", "no_phone"
    if facts.listed:
        return "do_not_call", None
    if facts.unusable:
        return "matched", "number_unusable"
    if not facts.opening_open:
        return "matched", "opening_closed"
    if not facts.calling_on:
        return "matched", "calling_off"
    if not facts.confirmed:
        return "matched", "no_contact_confirmation"
    if facts.simulation_hold:
        return "matched", "simulation_queued"
    return "queued", None


def set_state(candidate: Candidate, state: str, reason: str | None, at: datetime) -> None:
    if (candidate.state, candidate.reason) != (state, reason):
        candidate.state, candidate.reason, candidate.state_since = state, reason, at


def applies(candidate: Candidate) -> bool:
    if candidate.state in ("matched", "queued"):
        return True
    return (candidate.state, candidate.reason, candidate.group) == ("needs_attention", "no_phone", "matched")


class Blocked(NamedTuple):
    listed: set[str]  # on Do not call
    unusable: set[str]  # a call showed it is wrong, or that it refuses promotional calls


def unusable_numbers(db: Session, phones: list[str]) -> set[str]:
    failed = or_(Call.outcome == "wrong_number", func.upper(Call.failure_reason).like("%NDNC%"))
    return set(db.scalars(select(Call.phone).where(Call.phone.in_(phones), failed)))


def blocked_numbers(db: Session, candidates: list[Candidate]) -> Blocked:
    """Which of these candidates' numbers may not be rung, in two reads."""
    phones = [c.phone for c in candidates if c.phone]
    if not phones:
        return Blocked(set(), set())
    query = select(DoNotCall.phone).where(DoNotCall.phone.in_(phones), DoNotCall.lifted_at.is_(None))
    return Blocked(set(db.scalars(query)), unusable_numbers(db, phones))


def reconcile(
    db: Session, candidate: Candidate, opening: Opening | None = None, blocked: Blocked | None = None
) -> None:
    """`blocked` is `blocked_numbers` of a batch that holds this candidate; without it the number is read."""
    if not applies(candidate):
        return
    opening = opening or db.get(Opening, candidate.opening_id)
    provider = get_settings().call_provider
    if blocked is None:
        blocked = blocked_numbers(db, [candidate])
    state, reason = decide(Facts(
        opening_open=opening.status == "open",
        calling_on=opening.calling_on,
        has_phone=candidate.phone is not None,
        listed=candidate.phone in blocked.listed,
        unusable=candidate.phone in blocked.unusable,
        confirmed=candidate.contact_confirmed_by is not None,
        simulation_hold=provider == "sarvam" and candidate.queued_provider == "simulator",
    ))
    at = clock.now(db)
    if state == "queued":
        rules = clock.app_settings(db)
        due = candidate.next_call_at
        candidate.next_call_at = clock.next_open(rules, due if due and due > at else at)
        candidate.queued_provider = provider
    set_state(candidate, state, reason, at)


def reconcile_opening(db: Session, opening: Opening) -> None:
    """After calling is switched, or the opening closed or reopened."""
    _reconcile_waiting(db, Candidate.opening_id == opening.id)


def reconcile_everyone(db: Session) -> None:
    """Every Matched and Queued candidate of every opening."""
    _reconcile_waiting(db)


def _reconcile_waiting(db: Session, *where) -> None:
    query = (
        select(Candidate)
        .where(*where, Candidate.state.in_(("matched", "queued")))
        .order_by(Candidate.id)
        .with_for_update()
    )
    candidates = list(db.scalars(query))
    held = select(Opening).where(Opening.id.in_({c.opening_id for c in candidates}))
    openings = {opening.id: opening for opening in db.scalars(held)}
    blocked = blocked_numbers(db, candidates)
    rules = clock.app_settings(db)  # noqa: F841  held, so the clock is not read again for every row
    for candidate in candidates:
        reconcile(db, candidate, openings[candidate.opening_id], blocked)
