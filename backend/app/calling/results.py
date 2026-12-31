"""What a call result does to the candidate."""
import math
import re
from datetime import datetime

from sqlalchemy.orm import Session

from app import clock
from app.candidates import dnc, history
from app.candidates.reconcile import reconcile, set_state
from app.models import Call, Candidate

OUTCOMES = (
    "completed", "call_later", "wrong_number", "not_interested", "do_not_call", "wants_person", "incomplete"
)
NEEDS_PERSON = {
    "wrong_number": "wrong_number", "wants_person": "wants_person", "incomplete": "incomplete_call"
}
YES, NO = {"yes", "true", "हाँ", "हां"}, {"no", "false", "नहीं"}


def coerce(kind: str, value):
    """The agent's answer as the question's kind, or None when it cannot be read."""
    if kind == "yes_no":
        if isinstance(value, bool):
            return value
        word = str(value).strip().strip(".।").lower()
        return True if word in YES else False if word in NO else None
    if kind == "number":
        if isinstance(value, bool):
            return None
        if isinstance(value, int | float):
            return value if math.isfinite(value) else None
        text = str(value).replace(",", "").strip()
        if not re.fullmatch(r"-?\d+(\.\d+)?", text):
            return None
        return float(text) if "." in text else int(text)
    text = "" if value is None else str(value).strip()
    return text[:500] or None


def accepted(question: dict, value) -> bool | None:
    """None when the question only collects."""
    rule = question.get("accept")
    if not rule:
        return None
    if value is None:
        return False
    if question["kind"] == "yes_no":
        return value == rule["equals"]
    return rule.get("min", -math.inf) <= value <= rule.get("max", math.inf)


def all_pass(questions: list[dict], answers: dict) -> bool:
    """Every question answered, and every rule met."""
    return all(
        answers.get(q["id"]) is not None and accepted(q, answers[q["id"]]) is not False for q in questions
    )


def next_step(
    status: str,
    outcome: str | None,
    attempts: int,
    failure_reason: str | None,
    passed: bool,
    callback_at: datetime | None,
    now: datetime,
    rules,
) -> tuple[str, str | None, datetime | None]:
    """(state, reason, next call time) for a candidate still on this call."""
    again = attempts < rules.max_attempts

    def later(at: datetime | None = None):
        wanted = at if at and at > now else now + clock.retry_gap(rules)
        return "queued", None, clock.next_open(rules, wanted)

    if status in ("no_answer", "busy"):
        return later() if again else ("unreachable", None, None)
    if status == "failed":
        if again and "NDNC" not in (failure_reason or "").upper():
            return later()
        return "needs_attention", "call_failed", None
    if outcome == "completed":
        return ("shortlisted", None, None) if passed else ("check", "answers_miss", None)
    if outcome == "call_later":
        return later(callback_at) if again else ("needs_attention", "callback_limit", None)
    if outcome == "not_interested":
        return "not_interested", None, None
    if outcome == "do_not_call":
        return "do_not_call", None, None
    return "needs_attention", NEEDS_PERSON.get(outcome, "incomplete_call"), None


HISTORY = {
    "shortlisted": "Call answered. Shortlisted.",
    "check": "Call answered. An answer needs checking.",
    "unreachable": "No answer after the last try.",
    "not_interested": "Said they are not interested.",
    "do_not_call": "Asked not to be called again.",
    "queued": "Call did not finish. Queued to try again.",
    "needs_attention": "Call ended. Needs your attention.",
}


def apply(
    db: Session,
    call: Call,
    status: str,
    variables: dict | None,
    transcript: list[dict] | None,
    duration: float | None,
    failure_reason: str | None,
) -> None:
    """`call` is row-locked and has no result yet."""
    at = clock.now(db)
    connected = status == "connected"
    variables = variables or {}
    outcome = callback_at = None
    answers: dict = {}
    if connected:
        given = variables.get("call_outcome")
        outcome = given if given in OUTCOMES else "incomplete"
        for question in call.questions:
            raw = variables.get(f"answer_{question['id']}")
            if raw is not None and (value := coerce(question["kind"], raw)) is not None:
                answers[question["id"]] = value
        if moment := variables.get("callback_at"):
            try:
                callback_at = datetime.fromisoformat(str(moment).replace("Z", "+00:00"))
                if callback_at.tzinfo is None:
                    callback_at = callback_at.replace(tzinfo=clock.IST)
            except ValueError:
                callback_at = None
        call.summary = str(variables.get("summary") or "")[:2000] or None
        call.transcript = [
            {"role": turn["role"], "en_text": turn["en_text"][:2000]} for turn in (transcript or [])[:200]
        ]
    call.status, call.outcome, call.answers = status, outcome, answers
    call.duration, call.failure_reason = duration, (failure_reason or "")[:300] or None
    call.ended_at = call.result_at = at
    call.sim_due_at = None

    candidate = db.get(Candidate, call.candidate_id, with_for_update=True, populate_existing=True)
    on_call = candidate.current_call_id == call.id
    if outcome == "do_not_call":  # honoured always, late or not
        dnc.list_number(db, call.phone, "call")
    if not on_call:
        history.add(
            db, candidate.opening_id,
            "A call result arrived after this was changed by hand. It is saved with the call.", candidate.id,
        )
        return
    rules = clock.app_settings(db)
    state, reason, next_at = next_step(
        status, outcome, candidate.attempts, failure_reason,
        all_pass(call.questions, answers), callback_at, at, rules,
    )
    candidate.current_call_id = None
    candidate.next_call_at = next_at
    history.add(db, candidate.opening_id, HISTORY[state], candidate.id)
    set_state(candidate, state, reason, at)
    db.flush()
    reconcile(db, candidate)
