"""The only process that talks to the call provider. One active instance."""
import logging
import time
import uuid
from datetime import timedelta

import httpx
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app import clock
from app.calling import queue, simulator
from app.calling.names import spoken_name
from app.calling.provider import CallProvider, NotSent, OutboundRequest, Rejected, get_provider
from app.candidates import dnc, history
from app.candidates.reconcile import set_state
from app.db import session_factory
from app.models import Call, Candidate, Opening
from app.settings import get_settings

log = logging.getLogger("app.dialer")
NOT_SENT_WAIT = timedelta(minutes=5)
LOCK_KEY = 7_310_001


def dial(db: Session, provider: CallProvider, call_id: uuid.UUID) -> None:
    """After the claim is committed. Never redial when in doubt."""
    call = db.get(Call, call_id)
    candidate = db.get(Candidate, call.candidate_id)
    opening = db.get(Opening, candidate.opening_id)
    if dnc.is_listed(db, call.phone):  # listed since the claim: nobody is rung
        db.delete(call)
        db.commit()
        return
    request = OutboundRequest(
        call_id=str(call.id), phone=call.phone, candidate_name=spoken_name(candidate.name),
        company_name=opening.company_name, job_title=opening.title, call_context=opening.call_context,
        language=opening.language, questions=call.questions,
        assistant_instructions=opening.assistant_instructions, faq=opening.faq,
    )
    # Nothing read so far is kept while the provider is asked: the recruiter may change the person meanwhile.
    db.rollback()
    db.expunge_all()
    try:
        attempt_id = provider.create_call(request)
    except NotSent:
        _not_sent(db, call_id)
    except Rejected as error:
        _rejected(db, call_id, str(error))
    except Exception as error:  # timeout or server error: it may be ringing
        log.warning("call %s: outcome unknown (%s)", call_id, type(error).__name__)
    else:
        call = db.get(Call, call_id, with_for_update=True, populate_existing=True)
        if call.attempt_id is None:  # the result may already have arrived
            call.attempt_id = attempt_id
            if provider.name == "simulator" and not simulator.never_answers(call.phone):
                call.sim_due_at = clock.now(db) + timedelta(seconds=get_settings().sim_result_seconds)
    db.commit()


def _held(db: Session, call_id: uuid.UUID) -> tuple[Call, Candidate]:
    call = db.get(Call, call_id, with_for_update=True, populate_existing=True)
    candidate = db.get(Candidate, call.candidate_id, with_for_update=True, populate_existing=True)
    return call, candidate


def _not_sent(db: Session, call_id: uuid.UUID) -> None:
    call, candidate = _held(db, call_id)
    if candidate.current_call_id == call.id:
        rules, at = clock.app_settings(db), clock.now(db)
        candidate.attempts -= 1
        candidate.current_call_id = None
        candidate.next_call_at = clock.next_open(rules, at + NOT_SENT_WAIT)
        set_state(candidate, "queued", None, at)
        history.add(db, candidate.opening_id, "The call could not start. It will be tried again.",
                    candidate.id)
    db.delete(call)  # never placed, whatever was changed meanwhile


def _rejected(db: Session, call_id: uuid.UUID, reason: str) -> None:
    call, candidate = _held(db, call_id)
    at = clock.now(db)
    call.status, call.failure_reason, call.ended_at, call.result_at = "failed", reason[:300], at, at
    if candidate.current_call_id == call.id:
        candidate.current_call_id = None
        set_state(candidate, "needs_attention", "call_failed", at)
        history.add(db, candidate.opening_id, "The call could not be placed.", candidate.id)


def post_result(body: dict) -> None:
    s = get_settings()
    url = f"{s.api_internal_url.rstrip('/')}/api/webhooks/calls/{s.webhook_secret}"
    httpx.post(url, json=body, timeout=10).raise_for_status()


def deliver_simulated(db: Session, post=post_result) -> None:
    at = clock.now(db)
    due = db.execute(
        select(Call, Candidate, Opening)
        .join(Candidate, Candidate.id == Call.candidate_id)
        .join(Opening, Opening.id == Candidate.opening_id)
        .where(Call.provider == "simulator", Call.status == "in_progress", Call.sim_due_at <= at)
    ).all()
    bodies = [
        simulator.payload(
            call.attempt_id, str(call.id), call.phone, candidate.attempts, opening.language,
            opening.company_name, opening.title, spoken_name(candidate.name), call.questions, at,
        )
        for call, candidate, opening in due
    ]
    db.commit()  # the webhook locks these rows
    for body in bodies:
        try:
            post(body)
        except httpx.HTTPError as error:  # posted again next round
            log.warning("simulated result not delivered: %s", type(error).__name__)


def tick(db: Session, provider: CallProvider, post=post_result) -> None:
    if provider.name == "simulator":  # before expiry: a moved clock makes both due at once
        deliver_simulated(db, post)
    queue.expire(db)
    db.commit()
    claimed = queue.claim(db)
    db.commit()
    for call_id in claimed:
        dial(db, provider, call_id)


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)  # it would log the webhook address
    get_settings().check_provider()
    provider = get_provider()
    factory = session_factory()
    with factory() as holder:
        bind = holder.get_bind()
        lock = bind.connect()
        if bind.dialect.name == "postgresql":
            lock.execute(text("select pg_advisory_lock(:key)"), {"key": LOCK_KEY})
            lock.commit()
    reconciled = False
    while True:
        try:
            lock.execute(text("select 1"))  # losing this connection loses the lock: stop
            lock.commit()
        except Exception:
            raise SystemExit("lost the single-dialer lock") from None
        try:
            with factory() as db:
                if not reconciled:
                    queue.reconcile_all(db)
                    db.commit()
                    reconciled = True
                tick(db, provider)
        except Exception as error:
            log.error("dialer: %s", type(error).__name__)
        time.sleep(2)


if __name__ == "__main__":
    main()
