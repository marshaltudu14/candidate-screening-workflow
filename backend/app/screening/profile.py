"""Phone, email, years and a first-line name by pattern. No model involved."""
import re
from datetime import date

EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]*\w")
PHONE = re.compile(r"(?<!\w)(?:\+?\s?91[\s-]?|0)?(?:[6-9]\d{4}[\s-]?\d{5}|00000[\s-]?000\d{2})(?!\d)")
MOBILE = re.compile(r"\+91[6-9]\d{9}")
SAMPLE = re.compile(r"\+9100000000\d{2}")

MONTHS = ("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec")
_MONTH = r"(?:(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*[' ]?|(\d{1,2})[/.])?"
RANGE = re.compile(
    rf"(?<!\w){_MONTH}((?:19|20)\d\d)\s*(?:-|–|—|to|till)\s*"
    rf"(?:{_MONTH}((?:19|20)\d\d)|(present|current|now|date|till date))",
    re.IGNORECASE,
)
STATED = re.compile(
    r"(\d{1,2}(?:\.\d)?)\s*\+?\s*(?:years?|yrs?)\b[^.\n]{0,30}?experience|"
    r"experience\s*[:\-–]?\s*(\d{1,2}(?:\.\d)?)\s*\+?\s*(?:years?|yrs?)",
    re.IGNORECASE,
)
# Someone's age is not their experience: taken out before the years are read.
AGE = re.compile(
    r"\bage[d:\s\-–=]*\d{1,2}(\s*(years?|yrs?)(\s+old)?)?|\b\d{1,2}\s*(years?|yrs?)\s*(old|of age)\b",
    re.IGNORECASE,
)
STUDY = re.compile(
    r"\b(b\.?tech|b\.?e|b\.?sc|b\.?com|b\.?a|m\.?tech|mca|bca|mba|bachelor|master|diploma|degree|"
    r"school|college|university|institute|ssc|hsc|cbse|1[02]th)\b",
    re.IGNORECASE,
)
HEADING = re.compile(
    r"^\W*(education|qualifications?|academics?|experience|work experience|employment|"
    r"professional experience|projects|skills)\W*$",
    re.IGNORECASE,
)


def normalise_phone(raw: str | None, allow_sample: bool) -> str | None:
    """An Indian mobile as +91XXXXXXXXXX. Sample numbers pass only for the simulator."""
    if not raw:
        return None
    digits = re.sub(r"[\s()-]", "", raw)
    if not re.fullmatch(r"\+?\d+", digits):
        return None
    digits = digits.lstrip("+")
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    phone = f"+91{digits}"
    if MOBILE.fullmatch(phone) or (allow_sample and SAMPLE.fullmatch(phone)):
        return phone
    return None


def find_phone(text: str, allow_sample: bool) -> str | None:
    for match in PHONE.finditer(text):
        if phone := normalise_phone(match.group(), allow_sample):
            return phone
    return None


def find_email(text: str) -> str | None:
    match = EMAIL.search(text)
    return match.group().lower() if match else None


def _month(name: str, number: str, default: int) -> int:
    if name:
        return MONTHS.index(name.lower()) + 1
    return min(max(int(number), 1), 12) if number else default


def find_years(text: str, today: date | None = None) -> float | None:
    """A stated figure wins; otherwise work date ranges, overlaps merged, study ranges left out."""
    text = AGE.sub(" ", text)
    stated = [float(a or b) for a, b in STATED.findall(text)]
    if stated:
        return min(max(stated), 50.0)
    today = today or date.today()
    spans, studying = [], False
    for line in text.splitlines():
        if heading := HEADING.match(line):
            studying = heading.group(1).lower().startswith(("edu", "qual", "acad"))
            continue
        if studying or STUDY.search(line):
            continue
        for m1, n1, y1, m2, n2, y2, ongoing in RANGE.findall(line):
            start = int(y1) * 12 + _month(m1, n1, 1)
            end = today.year * 12 + today.month if ongoing else int(y2) * 12 + _month(m2, n2, 1)
            if start < end:
                spans.append((start, end))
    if not spans:
        return None
    months, reached = 0, 0
    for start, end in sorted(spans):
        months += max(0, end - max(start, reached))
        reached = max(reached, end)
    return round(months / 12, 1)


NOT_A_NAME = re.compile(
    r"resume|curriculum|vitae|profile|summary|objective|details|experience|education|"
    r"skills|developer|engineer|nurse|executive|manager",
    re.IGNORECASE,
)


def guess_name(text: str) -> str | None:
    """`Name:` line, else the first short line made of words only."""
    if labelled := re.search(r"^\W*(?:full |candidate )?name\s*[:\-–]\s*(.+)$", text, re.I | re.M):
        return labelled.group(1).strip()[:120] or None
    for line in [ln.strip() for ln in text.splitlines() if ln.strip()][:5]:
        words = line.split()
        plain = re.fullmatch(r"[^\W\d_][^\d_@:|,/]*", line)
        if 1 < len(words) <= 4 and plain and not NOT_A_NAME.search(line):
            return line.title() if line.isupper() else line
    return None
