"""The interface a screener implements. Swap in a stronger model here without touching the workflow."""
from dataclasses import dataclass, field
from typing import Protocol


class Unreadable(Exception):
    pass


@dataclass
class Profile:
    name: str | None = None
    phone: str | None = None
    email: str | None = None
    years: float | None = None
    location: str | None = None
    education: str | None = None


@dataclass
class Analysis:
    profile: Profile
    chunks: list[str] = field(default_factory=list)
    vectors: list[list[float]] = field(default_factory=list)


@dataclass
class Criteria:
    must_have: list[dict]  # {term, aliases}
    good_to_have: list[dict]
    min_years: float
    location: str | None
    education: str | None
    rules: dict  # experience_mode, location_mode, education_mode, not_matched_below


@dataclass
class Verdict:
    group: str  # matched | check | not_matched
    score: int
    results: list[dict]  # {kind, term, result, evidence}


class TextExtractor(Protocol):
    def extract(self, data: bytes, mime: str) -> str: ...


class Screener(Protocol):
    version: str

    def analyse(self, text: str) -> Analysis: ...

    def embed(self, texts: list[str]) -> list[list[float]]: ...

    def score(self, analysis: Analysis, criteria: Criteria) -> Verdict: ...
