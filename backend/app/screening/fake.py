"""Stand-in for tests and machines without the models: word-hash vectors and pattern-found names."""
import re
import zlib

from app.screening.profile import find_email, find_phone, find_years, guess_name
from app.screening.redact import chunks, redact
from app.screening.score import remember_terms, score
from app.screening.types import Analysis, Criteria, Profile, Verdict
from app.settings import get_settings


class FakeScreener:
    version = "fake-1"

    def __init__(self):
        self._terms = remember_terms(lambda texts: self.embed(texts))

    def embed(self, texts: list[str]) -> list[list[float]]:
        out = []
        for text in texts:
            vector = [0.0] * 64
            for word in re.findall(r"\w+", text.lower()):
                vector[zlib.crc32(word.encode()) % 64] += 1.0
            norm = sum(v * v for v in vector) ** 0.5 or 1.0
            out.append([v / norm for v in vector])
        return out

    def analyse(self, text: str) -> Analysis:
        s = get_settings()
        name = guess_name(text)
        parts = chunks(redact(text, name))
        profile = Profile(
            name=name, phone=find_phone(text, s.simulated), email=find_email(text), years=find_years(text)
        )
        return Analysis(profile, parts, self.embed(parts))

    def score(self, analysis: Analysis, criteria: Criteria) -> Verdict:
        s = get_settings()
        return score(analysis, criteria, self._terms, s.t_met, s.t_partial)
