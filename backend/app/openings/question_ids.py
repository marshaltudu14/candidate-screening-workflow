"""A question id that was asked on a call is never given to another question."""
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Call, Candidate, Opening


def keep_unique(db: Session, opening: Opening, questions: list[dict]) -> list[dict]:
    """An asked id that was removed earlier, or comes back as another kind, is replaced."""
    asked: set[str] = set()
    query = select(Call.questions).join(Candidate, Candidate.id == Call.candidate_id)
    for rows in db.scalars(query.where(Candidate.opening_id == opening.id)):
        asked.update(q["id"] for q in rows)
    current = {q["id"]: q["kind"] for q in opening.questions}
    taken = asked | {q["id"] for q in questions}
    out, number = [], 1
    for question in questions:
        key = question["id"]
        if key in asked and current.get(key) != question["kind"]:
            while f"q{number}" in taken:
                number += 1
            question = {**question, "id": f"q{number}"}
            taken.add(question["id"])
        out.append(question)
    return out
