"""Deterministic grouping. Only the listed criteria are looked for; resume text cannot change the rules."""
import re
from collections.abc import Callable

from app.screening.types import Analysis, Criteria, Verdict

Embed = Callable[[list[str]], list[list[float]]]
WORTH = {"met": 1.0, "partial": 0.5, "missing": 0.0}


def whole_word(term: str) -> re.Pattern:
    words = r"\s+".join(re.escape(w) for w in term.split())
    return re.compile(rf"(?<![\w+#]){words}(?![\w+#])", re.IGNORECASE)


def _cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b, strict=True))
    norm = (sum(x * x for x in a) * sum(y * y for y in b)) ** 0.5
    return dot / norm if norm else 0.0


NEGATED = re.compile(r"\b(not|no|pending|applied|expired|awaiting)\b", re.IGNORECASE)
NUMBER_SIGN = re.compile(r"\bno\s*[.:#-]?\s*(?=\d)", re.IGNORECASE)  # "Reg. no. 4455"
CLAUSE = re.compile(r"(?<=[.;!?])\s+|[;|•]")


def negated(text: str) -> bool:
    return NEGATED.search(NUMBER_SIGN.sub(" ", text)) is not None


def remember_terms(embed: Embed) -> Embed:
    """Skill terms are the same for every candidate of a run: each is embedded once."""
    known: dict[str, list[float]] = {}

    def terms(texts: list[str]) -> list[list[float]]:
        new = [t for t in dict.fromkeys(texts) if t not in known]
        if len(known) + len(new) > 1000:
            known.clear()
            new = list(dict.fromkeys(texts))
        if new:
            known.update(zip(new, embed(new), strict=True))
        return [known[t] for t in texts]

    return terms


def _skill(skill: dict, analysis: Analysis, vector: list[float] | None, t_met: float, t_partial: float):
    patterns = [whole_word(t) for t in [skill["term"], *skill.get("aliases", [])] if t.strip()]
    doubtful = None
    for chunk in analysis.chunks:
        for clause in CLAUSE.split(NUMBER_SIGN.sub(" ", chunk)):
            if any(p.search(clause) for p in patterns):
                if not NEGATED.search(clause):
                    return "met", chunk[:300]
                doubtful = doubtful or chunk
    if doubtful:  # "pending", "not", "expired": a person reads it
        return "partial", doubtful[:300]
    if vector is None or not analysis.vectors:
        return "missing", None
    best, chunk = max(
        ((_cosine(vector, v), c) for v, c in zip(analysis.vectors, analysis.chunks, strict=True)),
        key=lambda pair: pair[0],
    )
    if best >= t_met and not negated(chunk):
        return "met", chunk[:300]
    if best >= t_partial:
        return "partial", chunk[:300]
    return "missing", None


def _years(number: float) -> str:
    return f"{number:g} year{'' if number == 1 else 's'}"


def _experience(years: float | None, needed: float) -> str:
    if years is None:
        return "partial"
    if years >= needed:
        return "met"
    return "partial" if years >= needed - 1 else "missing"


def _found(wanted: str, profile_value: str | None, chunks: list[str]):
    pattern = whole_word(wanted)
    for chunk in chunks:
        if pattern.search(chunk):
            return "met", chunk[:300]
    if profile_value and pattern.search(profile_value):
        return "met", profile_value[:300]
    return "partial", None


def score(analysis: Analysis, criteria: Criteria, embed: Embed, t_met: float, t_partial: float) -> Verdict:
    rules = criteria.rules
    skills = [*criteria.must_have, *criteria.good_to_have]
    vectors = embed([s["term"] for s in skills]) if analysis.vectors else [None] * len(skills)
    results: list[dict] = []
    for index, skill in enumerate(skills):
        result, evidence = _skill(skill, analysis, vectors[index], t_met, t_partial)
        kind = "must" if index < len(criteria.must_have) else "good"
        results.append({"kind": kind, "term": skill["term"], "result": result, "evidence": evidence})

    def share(kind: str) -> float | None:
        marks = [WORTH[r["result"]] for r in results if r["kind"] == kind]
        return sum(marks) / len(marks) if marks else None

    coverage = share("must") or 0.0
    good = share("good")
    total = round(80 * coverage + 20 * (1.0 if good is None else good))

    # A "required" filter can hold the group back; a "show" filter is information only.
    required: list[tuple[str, str]] = []
    if criteria.min_years > 0:
        years = analysis.profile.years
        result = _experience(years, criteria.min_years)
        results.append({
            "kind": "experience", "term": _years(criteria.min_years), "result": result,
            "evidence": None if years is None else f"About {_years(years)}",
        })
        if rules["experience_mode"] == "required":
            required.append(("experience", result))
    for kind, wanted, seen in (
        ("location", criteria.location, analysis.profile.location),
        ("education", criteria.education, analysis.profile.education),
    ):
        if not wanted:
            continue
        result, evidence = _found(wanted, seen, analysis.chunks)
        results.append({"kind": kind, "term": wanted, "result": result, "evidence": evidence})
        if rules[f"{kind}_mode"] == "required":
            required.append((kind, result))

    every_must = all(r["result"] == "met" for r in results if r["kind"] == "must")
    if coverage * 100 < rules["not_matched_below"] or ("experience", "missing") in required:
        group = "not_matched"
    elif every_must and all(result == "met" for _, result in required):
        group = "matched"
    else:
        group = "check"
    return Verdict(group=group, score=total, results=results)
