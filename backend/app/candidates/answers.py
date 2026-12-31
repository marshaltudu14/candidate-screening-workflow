"""Where a candidate's answers live: the latest connected call, else what a recruiter typed."""
from types import SimpleNamespace

from app.models import Call, Candidate, Opening

# States in which a recruiter resolves someone by hand, call or no call.
BY_HAND = ("check", "needs_attention", "shortlisted", "unreachable")


def source(candidate: Candidate, call: Call | None):
    """Something with `questions`, `answers` and `corrected`, or None."""
    if call is not None:
        return call
    typed = candidate.typed_answers
    if not typed:
        return None
    return SimpleNamespace(questions=typed["questions"], answers={}, corrected=typed["answers"])


def editable(candidate: Candidate, call: Call | None, opening: Opening, has_call: bool):
    """Like `source`, but also the blank sheet a recruiter may fill in when no call connected."""
    if call is not None or candidate.state in ("calling", "do_not_call"):
        return source(candidate, call)
    typed = candidate.typed_answers
    if not (typed or has_call or candidate.state in BY_HAND):
        return None
    values = typed["answers"] if typed else {}
    return SimpleNamespace(questions=opening.questions, answers={}, corrected=values)
