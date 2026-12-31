"""What a recruiter may do with a candidate. The server decides; the screen shows only these."""
from sqlalchemy.orm import Session

from app import clock
from app.candidates import dnc, history
from app.candidates.reconcile import reconcile, set_state, unusable_numbers
from app.errors import ApiError
from app.models import Candidate, User
from app.settings import get_settings

CALL_AGAIN_FROM = ("shortlisted", "unreachable", "needs_attention", "check", "not_interested")
LABELS = {"matched": "Matched", "check": "Check", "not_matched": "Not matched", "shortlisted": "Shortlisted"}


def allowed_actions(candidate: Candidate, listed: bool, has_answers: bool, redial: bool = True) -> list[str]:
    if candidate.state == "calling":  # an opt-out never waits for the call to end
        return ["do_not_call"] if candidate.phone and not listed else []
    if candidate.state == "do_not_call":
        return (["lift_do_not_call"] if listed else []) + ["delete"]
    actions = ["move", "edit_contact"]
    if redial and candidate.state in CALL_AGAIN_FROM and candidate.phone and not listed:
        actions.append("call_again")
    if candidate.contact_confirmed_by is None:
        actions.append("confirm_contact")
    if candidate.reason == "simulation_queued":
        actions.append("confirm_real_call")
    if has_answers:
        actions.append("edit_answers")
    if candidate.phone:
        actions.append("lift_do_not_call" if listed else "do_not_call")
    return [*actions, "delete"]


def apply(
    db: Session,
    candidate: Candidate,
    user: User,
    action: str,
    to: str | None = None,
    note: str | None = None,
    reason: str | None = None,
) -> None:
    """`candidate` is row-locked and its version already checked."""
    if candidate.state == "calling" and action != "do_not_call":
        raise ApiError("call_in_progress")
    listed = dnc.is_listed(db, candidate.phone)
    if listed and (action == "call_again" or (action == "move" and to == "matched")):
        raise ApiError("do_not_call")
    if action == "call_again" and unusable_numbers(db, [candidate.phone]):
        raise ApiError("not_allowed", "This number cannot be called again. Change the number first.")
    if action not in allowed_actions(candidate, listed, False) or action in ("edit_contact", "delete"):
        raise ApiError("not_allowed")
    at = clock.now(db)

    def note_history(text: str) -> None:
        history.add(db, candidate.opening_id, text, candidate.id, user)

    if action == "move":
        if to not in LABELS:
            raise ApiError("invalid", fields={"to": "Choose where to move."})
        _move(db, candidate, to, at)
        note_history(f"Moved to {LABELS[to]}." + (f" Note: {note.strip()}" if note and note.strip() else ""))
    elif action == "call_again":
        candidate.attempts, candidate.next_call_at = 0, None
        _move(db, candidate, "matched", at)
        note_history("Asked to call again.")
    elif action == "confirm_contact":
        candidate.contact_confirmed_by = user.id
        note_history("Confirmed that this person agreed to be contacted.")
        reconcile(db, candidate)
    elif action == "confirm_real_call":
        candidate.queued_provider = get_settings().call_provider
        note_history("Confirmed for a real call.")
        reconcile(db, candidate)
    elif action == "do_not_call":
        dnc.list_number(db, candidate.phone, "recruiter", also=candidate.id)
        candidate.decided_by = "recruiter"
        note_history("Added to Do not call.")
    elif action == "lift_do_not_call":
        text = (reason or "").strip()
        if not 5 <= len(text) <= 500:
            raise ApiError("invalid", fields={"reason": "Say why, in 5 to 500 characters."})
        for other in dnc.lift(db, candidate.phone, user, text):
            history.add(db, other.opening_id, f"Removed from Do not call. Reason: {text}", other.id, user)


def _move(db: Session, candidate: Candidate, to: str, at) -> None:
    candidate.decided_by = "recruiter"
    candidate.current_call_id = None
    if to == "matched":
        if candidate.attempts >= clock.app_settings(db).max_attempts:
            candidate.attempts = 0
        candidate.group = "matched"
    else:
        candidate.next_call_at = None
        if to != "shortlisted":
            candidate.group = to
        elif candidate.group is None:
            candidate.group = "matched"
    set_state(candidate, to, None, at)
    reconcile(db, candidate)
