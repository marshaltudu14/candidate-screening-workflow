"""A candidate's name comes from their resume, and the agent says it: name characters only, and short."""
import unicodedata

LONGEST = 40
PUNCTUATION = " .'’-"


def spoken_name(name: str | None) -> str:
    """Letters of any script with their marks, and name punctuation; "" when nothing is left."""
    kept = "".join(
        c for c in name or "" if unicodedata.category(c)[0] in "LM" or c in PUNCTUATION or c.isspace()
    )
    words = kept.split()
    if not any(unicodedata.category(c)[0] == "L" for c in kept):
        return ""
    out = ""
    for word in words:
        longer = f"{out} {word}".strip()
        if len(longer) > LONGEST:
            break
        out = longer
    return out or words[0][:LONGEST]
