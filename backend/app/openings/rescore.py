"""Scoring saved candidates again after the filters change, and counting what would change."""
from sqlalchemy import exists, func, or_, select
from sqlalchemy.orm import Session, undefer

from app import clock
from app.candidates import history
from app.candidates.reconcile import Blocked, blocked_numbers, reconcile, set_state
from app.models import Call, Candidate, Opening
from app.screening import get_screener, pack, unpack
from app.screening.types import Analysis, Criteria, Profile, Verdict

BATCH = 200
OPEN_STATES = ("check", "not_matched", "matched", "queued")
CRITERIA_FIELDS = ("must_have", "good_to_have", "min_years", "location", "education", "rules")


def criteria_of(opening: dict) -> Criteria:
    return Criteria(**{name: opening[name] for name in CRITERIA_FIELDS})


def criteria_dict(opening: Opening) -> dict:
    return {name: getattr(opening, name) for name in CRITERIA_FIELDS}


def apply_verdict(
    db: Session, candidate: Candidate, opening: Opening, verdict: Verdict, blocked: Blocked | None = None
) -> None:
    candidate.group, candidate.score, candidate.results = verdict.group, verdict.score, verdict.results
    reason = "doubtful_match" if verdict.group == "check" else None
    if not (verdict.group == "matched" and candidate.state in ("matched", "queued")):
        set_state(candidate, verdict.group, reason, clock.now(db))
    reconcile(db, candidate, opening, blocked)


def _scorable(opening_id):
    return (
        select(Candidate)
        .where(
            Candidate.opening_id == opening_id,
            Candidate.decided_by == "system",
            # Anyone who was ever called: a new score must not ring them again by itself.
            ~exists(select(Call.id).where(Call.candidate_id == Candidate.id)),
            Candidate.resume_text.is_not(None),  # a purged resume cannot be screened again
            or_(
                Candidate.state.in_(OPEN_STATES),
                (Candidate.state == "needs_attention") & (Candidate.reason == "no_phone"),
            ),
        )
        .order_by(Candidate.id)
        .options(undefer(Candidate.chunks), undefer(Candidate.vectors))
    )


def _batches(db: Session, opening_id, lock: bool):
    last = None
    while True:
        query = _scorable(opening_id).limit(BATCH)
        if last is not None:
            query = query.where(Candidate.id > last)
        if lock:
            query = query.with_for_update()
        rows = list(db.scalars(query))
        if not rows:
            return
        last = rows[-1].id
        yield rows


def analysis_of(candidate: Candidate) -> Analysis:
    screener = get_screener()
    chunks = candidate.chunks or []
    if candidate.screener_version == screener.version:
        vectors = unpack(candidate.vectors, len(chunks))
    else:  # the screener was swapped: bring the stored vectors up to date
        vectors = screener.embed(chunks)
        candidate.vectors, candidate.screener_version = pack(vectors), screener.version
    return Analysis(Profile(**(candidate.profile or {})), chunks, vectors)


def preview(db: Session, opening: Opening, new: dict) -> dict:
    """Counts only; the caller does not commit."""
    criteria, screener = criteria_of(new), get_screener()
    out = {"matched": 0, "check": 0, "not_matched": 0, "moving": 0, "leaving_queue": 0}
    if criteria == criteria_of(criteria_dict(opening)):  # nothing to score again: the groups as they are
        held = _scorable(opening.id).subquery()
        out.update(db.execute(select(held.c.group, func.count()).group_by(held.c.group)).all())
        return out
    for rows in _batches(db, opening.id, lock=False):
        for candidate in rows:
            group = screener.score(analysis_of(candidate), criteria).group
            out[group] += 1
            out["moving"] += group != candidate.group
            out["leaving_queue"] += candidate.state == "queued" and group != "matched"
    db.rollback()
    return out


def rescore(db: Session, opening: Opening) -> None:
    criteria, screener = criteria_of(criteria_dict(opening)), get_screener()
    rules = clock.app_settings(db)  # noqa: F841  held, so the clock is not read again for every row
    for rows in _batches(db, opening.id, lock=True):
        blocked = blocked_numbers(db, rows)
        for candidate in rows:
            verdict = screener.score(analysis_of(candidate), criteria)
            if verdict.group != candidate.group:
                history.add(db, opening.id, "Screened again after the filters changed.", candidate.id)
            apply_verdict(db, candidate, opening, verdict, blocked)
        db.flush()
