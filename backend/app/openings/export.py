"""The shortlist as CSV. Cells that a spreadsheet would run as a formula are quoted."""
import csv
import io
import re

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.candidates.answers import source
from app.candidates.schemas import answers_of
from app.models import Call, Candidate, Opening

BOM = "\ufeff"


def safe(value) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "Yes" if value else "No"
    if isinstance(value, float):
        value = f"{value:g}"
    text = str(value)
    return f"'{text}" if text.startswith(("=", "+", "-", "@", "\t", "\r")) else text


def phone_cell(phone: str | None) -> str:
    """A validated number cannot be a formula: written readable, without the quote."""
    if phone and re.fullmatch(r"\+91\d{10}", phone):
        return f"+91 {phone[3:8]} {phone[8:]}"
    return safe(phone)


def shortlist_csv(db: Session, opening: Opening) -> str:
    candidates = list(db.scalars(
        select(Candidate).where(Candidate.opening_id == opening.id, Candidate.state == "shortlisted")
        .order_by(Candidate.score.desc().nulls_last(), Candidate.id)
    ))
    calls = db.scalars(
        select(Call).join(Candidate, Candidate.id == Call.candidate_id)
        .where(Candidate.opening_id == opening.id, Candidate.state == "shortlisted",
               Call.status == "connected")
        .order_by(Call.started_at)
    )
    latest = {call.candidate_id: call for call in calls}  # later calls replace earlier ones
    answered = {
        c.id: {(a["question_id"], a["question"]): a["value"] for a in answers_of(source(c, latest.get(c.id)))}
        for c in candidates
    }
    # A column per question as it was worded when asked; before anyone was asked, today's questions.
    columns = list(dict.fromkeys(key for answers in answered.values() for key in answers))
    columns = columns or [(q["id"], q["text"]) for q in opening.questions]
    out = io.StringIO()
    writer = csv.writer(out)
    headers = [text for _, text in columns]
    writer.writerow([safe(h) for h in ["Name", "Phone", "Email", "Years", *headers, "Summary"]])
    for candidate in candidates:
        call = latest.get(candidate.id)
        row = [candidate.name, candidate.phone, candidate.email, (candidate.profile or {}).get("years")]
        row += [answered[candidate.id].get(key) for key in columns]
        row.append(call.summary if call else None)
        writer.writerow([phone_cell(v) if i == 1 else safe(v) for i, v in enumerate(row)])
    return BOM + out.getvalue()
