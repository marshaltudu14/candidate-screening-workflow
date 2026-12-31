"""Removes identity and protected details before anything is chunked, embedded or shown as evidence."""
import re

from app.screening.profile import EMAIL, PHONE

LABELS = (
    r"name|full name|candidate name|contact|mobile|phone|e-?mail|date of birth|d\.?o\.?b\.?|birth date|"
    r"age|gender|sex|marital status|religion|caste|category|community|father'?s? name|mother'?s? name|"
    r"husband'?s? name|spouse|father|mother|family.{0,20}|photo(graph)?|nationality"
)
LABELLED = re.compile(rf"^\W*({LABELS})\s*[:\-–=|]", re.IGNORECASE)
STANDALONE = re.compile(
    r"^\W*(male|female|married|unmarried|single|divorced|widowed|hindu|muslim|christian|sikh|jain|buddhist|"
    r"\d{2}\s*(years|yrs)\s*old|photo(graph)?|family details|personal (details|information))\W*$",
    re.IGNORECASE,
)
INLINE = re.compile(
    r"\b(date of birth|d\.?o\.?b\.?|age|gender|sex|marital status|religion|caste)\s*[:\-–=]\s*[\w./-]+"
    r"(\s+\d{4})?|\b\d{2}\s*(years|yrs)\s*old\b|\b(male|female|married|unmarried)\b",
    re.IGNORECASE,
)


def redact(text: str, name: str | None) -> str:
    whole_name = re.compile(rf"(?<!\w){re.escape(name)}(?!\w)", re.IGNORECASE) if name else None
    kept = []
    for line in text.splitlines():
        if LABELLED.search(line) or STANDALONE.search(line):
            continue
        line = INLINE.sub(" ", PHONE.sub(" ", EMAIL.sub(" ", line)))
        if whole_name:
            line = whole_name.sub(" ", line)
        line = re.sub(r"\s+", " ", line).strip(" |,;•-")
        if re.search(r"\w\w", line):
            kept.append(line)
    return "\n".join(kept)


def chunks(text: str, limit: int = 300, most: int = 400) -> list[str]:
    out: list[str] = []
    for line in text.splitlines():
        while len(line) > limit:
            cut = line.rfind(" ", 0, limit)
            cut = cut if cut > 0 else limit
            out.append(line[:cut].strip())
            line = line[cut:].strip()
        if line:
            out.append(line)
    return out[:most]
