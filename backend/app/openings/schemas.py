import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class Text(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)


class Skill(Text):
    term: str = Field(min_length=1, max_length=60)
    aliases: list[str] = Field(default_factory=list, max_length=10)

    @field_validator("aliases")
    @classmethod
    def short_aliases(cls, value: list[str]) -> list[str]:
        if any(len(a) > 60 for a in value):
            raise ValueError("Use 60 characters or fewer for each.")
        return [a.strip() for a in value if a.strip()]


class Question(Text):
    id: str
    text: str = Field(min_length=1, max_length=300)
    kind: Literal["yes_no", "number", "text"]
    accept: dict | None = None

    @field_validator("id")
    @classmethod
    def safe_id(cls, value: str) -> str:
        if not re.fullmatch(r"[a-z0-9_]{1,20}", value):
            raise ValueError("Use up to 20 small letters, digits or _.")
        return value

    @model_validator(mode="after")
    def accept_fits_kind(self):
        rule = self.accept
        if rule is None:
            return self

        def number(value) -> bool:
            return isinstance(value, int | float) and not isinstance(value, bool)

        if self.kind == "yes_no":
            fits = set(rule) == {"equals"} and isinstance(rule["equals"], bool)
        elif self.kind == "number":
            fits = bool(rule) and set(rule) <= {"min", "max"} and all(number(v) for v in rule.values())
            if fits and "min" in rule and "max" in rule:
                fits = rule["min"] <= rule["max"]
        else:
            fits = False
        if not fits:
            raise ValueError("The accepted answer does not fit this question.")
        return self


Mode = Literal["required", "show"]


class Rules(BaseModel):
    experience_mode: Mode = "required"
    location_mode: Mode = "show"
    education_mode: Mode = "show"
    not_matched_below: int = Field(50, ge=0, le=100)


class OpeningInput(Text):
    title: str = Field(min_length=1, max_length=120)
    company_name: str = Field(min_length=1, max_length=120)
    language: Literal["en", "hi"]
    must_have: list[Skill] = Field(min_length=1, max_length=15)
    good_to_have: list[Skill] = Field(default_factory=list, max_length=15)
    min_years: float = Field(ge=0, le=50)
    location: str | None = Field(None, max_length=200)
    education: str | None = Field(None, max_length=200)
    call_context: str = Field("", max_length=1500)
    questions: list[Question] = Field(default_factory=list, max_length=8)
    rules: Rules = Field(default_factory=Rules)
    assistant_instructions: str = Field("", max_length=1500)
    faq: str = Field("", max_length=3000)

    @field_validator("location", "education")
    @classmethod
    def blank_is_none(cls, value: str | None) -> str | None:
        return value or None

    @field_validator("questions")
    @classmethod
    def unique_ids(cls, value: list[Question]) -> list[Question]:
        if len({q.id for q in value}) != len(value):
            raise ValueError("Each question needs its own id.")
        return value


class OpeningUpdate(OpeningInput):
    version: int


class CallingInput(BaseModel):
    on: bool
    version: int


class StatusInput(BaseModel):
    status: Literal["open", "closed"]
    version: int
