"""The real screener on a small labelled set. `pytest -m models`, inside the built image."""
import pytest

from app.screening.types import Criteria

pytestmark = pytest.mark.models

RULES = {"experience_mode": "required", "location_mode": "show", "education_mode": "show",
         "not_matched_below": 50}

# (skill asked for, resume lines, the mark a recruiter would give)
LABELLED = [
    ("customer support", ["Handled inbound customer calls and resolved complaints for a telecom"], "partial"),
    ("customer support", ["Customer support executive at a bank call centre"], "met"),
    ("customer support", ["Designed steel structures for warehouses"], "missing"),
    ("patient care", ["Looked after patients on a surgical ward"], "partial"),
    ("patient care", ["Maintained accounts and filed monthly tax returns"], "missing"),
    ("REST APIs", ["Built RESTful web services consumed by mobile apps"], "partial"),
    ("REST APIs", ["Trained new sales staff at a retail store"], "missing"),
    ("data entry", ["Typed invoices and records into the billing system every day"], "partial"),
    ("data entry", ["Drove a delivery van across the city"], "missing"),
    ("Java", ["Wrote backend services in Python and Django"], "missing"),
    ("Java", ["Front end work in JavaScript and React"], "missing"),
    ("night shifts", ["Willing to work in rotational shifts including nights"], "met"),
    ("accounting", ["Managed ledgers, GST filing and bank reconciliation"], "partial"),
    ("accounting", ["Cooked North Indian food in a hotel kitchen"], "missing"),
]


def marked(term: str, lines: list[str]) -> str:
    from app.screening import get_screener
    from app.screening.types import Analysis, Profile

    screener = get_screener()
    analysis = Analysis(Profile(), lines, screener.embed(lines))
    criteria = Criteria([{"term": term, "aliases": []}], [], 0, None, None, RULES)
    return screener.score(analysis, criteria).results[0]["result"]


@pytest.fixture(scope="module", autouse=True)
def real_screener():
    from app.screening import get_screener
    from app.settings import get_settings

    settings = get_settings()
    before = settings.screening_backend
    settings.screening_backend = "real"
    get_screener.cache_clear()
    yield
    settings.screening_backend = before
    get_screener.cache_clear()


def test_unrelated_work_is_never_counted():
    wrong = [(t, lines) for t, lines, label in LABELLED if label == "missing" and marked(t, lines) == "met"]
    assert wrong == []


def test_marks_on_the_labelled_set():
    got = [(term, lines[0], label, marked(term, lines)) for term, lines, label in LABELLED]
    wrong = [row for row in got if row[2] != row[3]]
    assert len(wrong) <= 0.25 * len(got), "\n".join(map(str, wrong))
