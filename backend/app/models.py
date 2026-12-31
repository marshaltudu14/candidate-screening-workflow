import uuid
from datetime import UTC, datetime

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    Index,
    LargeBinary,
    String,
    Text,
    Uuid,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base, Json, UTCDateTime

STATES = (
    "check", "not_matched", "matched", "queued", "calling", "shortlisted",
    "unreachable", "not_interested", "do_not_call", "needs_attention",
)
GROUPS = ("matched", "check", "not_matched")
FILE_STATUSES = ("waiting", "reading", "added", "updated", "duplicate", "unreadable", "rejected")
CALL_STATUSES = ("in_progress", "connected", "no_answer", "busy", "failed", "no_result")


def one_of(column: str, values: tuple[str, ...]) -> CheckConstraint:
    quoted = ",".join(f"'{v}'" for v in values)
    return CheckConstraint(f'"{column}" in ({quoted})', name=f"ck_{column}")


def where(clause: str) -> dict:
    return {"postgresql_where": text(clause), "sqlite_where": text(clause)}


class Row:
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=lambda: datetime.now(UTC))


class User(Row, Base):
    __tablename__ = "users"
    email: Mapped[str] = mapped_column(String(254))
    name: Mapped[str] = mapped_column(String(120))
    password_hash: Mapped[str] = mapped_column(String(200))
    # These two are no longer read (wrong tries are counted in auth/limits.py); the schema is forward-only.
    failed_logins: Mapped[int] = mapped_column(default=0)
    locked_until: Mapped[datetime | None] = mapped_column(UTCDateTime)
    deleted_at: Mapped[datetime | None] = mapped_column(UTCDateTime)  # history keeps the name


Index("uq_users_email", func.lower(User.email), unique=True)


class LoginSession(Row, Base):
    __tablename__ = "sessions"
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime)


class Opening(Row, Base):
    __tablename__ = "openings"
    title: Mapped[str] = mapped_column(String(120))
    company_name: Mapped[str] = mapped_column(String(120))
    language: Mapped[str] = mapped_column(String(2))
    must_have: Mapped[list] = mapped_column(Json)
    good_to_have: Mapped[list] = mapped_column(Json)
    min_years: Mapped[float]
    location: Mapped[str | None] = mapped_column(String(200))
    education: Mapped[str | None] = mapped_column(String(200))
    call_context: Mapped[str] = mapped_column(Text)
    questions: Mapped[list] = mapped_column(Json)
    rules: Mapped[dict] = mapped_column(Json)
    assistant_instructions: Mapped[str] = mapped_column(Text, default="")
    faq: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(10), default="open")
    calling_on: Mapped[bool] = mapped_column(default=False)
    version: Mapped[int] = mapped_column(default=1)
    __table_args__ = (one_of("status", ("open", "closed")), one_of("language", ("en", "hi")))
    __mapper_args__ = {"version_id_col": version}


class Upload(Row, Base):
    __tablename__ = "uploads"
    opening_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("openings.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    contact_confirmed: Mapped[bool]


class ResumeFile(Row, Base):
    __tablename__ = "files"
    upload_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("uploads.id", ondelete="CASCADE"), index=True)
    opening_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("openings.id", ondelete="CASCADE"))
    filename: Mapped[str] = mapped_column(String(255))
    storage_key: Mapped[str | None] = mapped_column(String(64))
    sha256: Mapped[str | None] = mapped_column(String(64))
    mime: Mapped[str | None] = mapped_column(String(100))
    size: Mapped[int]
    status: Mapped[str] = mapped_column(String(12))
    message: Mapped[str | None] = mapped_column(String(300))
    candidate_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("candidates.id", ondelete="SET NULL"), index=True
    )
    tries: Mapped[int] = mapped_column(default=0)
    claimed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    __table_args__ = (
        one_of("status", FILE_STATUSES),
        Index("ix_files_status_created", "status", "created_at"),
        Index(
            "uq_files_opening_sha", "opening_id", "sha256", unique=True,
            **where("status not in ('duplicate','rejected')"),
        ),
    )


class Candidate(Row, Base):
    __tablename__ = "candidates"
    opening_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("openings.id", ondelete="CASCADE"))
    name: Mapped[str | None] = mapped_column(String(120))
    phone: Mapped[str | None] = mapped_column(String(16))
    email: Mapped[str | None] = mapped_column(String(254))
    state: Mapped[str] = mapped_column(String(20))
    reason: Mapped[str | None] = mapped_column(String(30))
    group: Mapped[str | None] = mapped_column("group", String(12))
    score: Mapped[int | None]
    decided_by: Mapped[str] = mapped_column(String(10), default="system")
    profile: Mapped[dict] = mapped_column(Json, default=dict)
    resume_text: Mapped[str | None] = mapped_column(Text, deferred=True)
    chunks: Mapped[list] = mapped_column(Json, default=list, deferred=True)
    vectors: Mapped[bytes | None] = mapped_column(LargeBinary, deferred=True)
    results: Mapped[list] = mapped_column(Json, default=list)
    # {questions, answers}: typed by a recruiter for someone no connected call has answers for
    typed_answers: Mapped[dict | None] = mapped_column(Json)
    screener_version: Mapped[str | None] = mapped_column(String(80))
    resume_file_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    contact_confirmed_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    attempts: Mapped[int] = mapped_column(default=0)
    next_call_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    queued_provider: Mapped[str | None] = mapped_column(String(10))
    current_call_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    state_since: Mapped[datetime] = mapped_column(UTCDateTime, default=lambda: datetime.now(UTC))
    updated_at: Mapped[datetime | None] = mapped_column(
        UTCDateTime, default=lambda: datetime.now(UTC), onupdate=lambda: datetime.now(UTC)
    )
    version: Mapped[int] = mapped_column(default=1)
    __table_args__ = (
        one_of("state", STATES),
        one_of("group", GROUPS),
        CheckConstraint("decided_by in ('system','recruiter')", name="ck_decided_by"),
        Index("uq_candidates_phone", "opening_id", "phone", unique=True, **where("phone is not null")),
        Index("uq_candidates_email", "opening_id", "email", unique=True, **where("email is not null")),
        Index("ix_candidates_opening_state", "opening_id", "state"),
        Index("ix_candidates_state_since", "state", "state_since"),
        Index("ix_candidates_queue", "next_call_at", **where("state = 'queued'")),
        Index("ix_candidates_phone", "phone"),
    )
    __mapper_args__ = {"version_id_col": version}


# Candidate lists: one index per sort order, trigrams for search, and what is left to purge.
UNPURGED = "resume_text is not null or resume_file_id is not null"
Index("ix_candidates_recent", Candidate.created_at.desc(), Candidate.id)
Index("ix_candidates_score", Candidate.score.desc().nulls_last(), Candidate.id).ddl_if(dialect="postgresql")
Index("ix_candidates_waiting", Candidate.state_since, Candidate.id)
Index("ix_candidates_changed", Candidate.state_since.desc(), Candidate.id)
for _column in (Candidate.name, Candidate.phone, Candidate.email):
    Index(
        f"ix_candidates_{_column.key}_trgm", func.lower(_column).label(_column.key),
        postgresql_using="gin", postgresql_ops={_column.key: "gin_trgm_ops"},
    ).ddl_if(dialect="postgresql")
Index(
    "ix_candidates_unpurged", func.coalesce(Candidate.updated_at, Candidate.state_since), **where(UNPURGED)
)


class Call(Row, Base):
    __tablename__ = "calls"
    candidate_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("candidates.id", ondelete="CASCADE"), index=True
    )
    phone: Mapped[str] = mapped_column(String(16))
    provider: Mapped[str] = mapped_column(String(10))
    attempt_id: Mapped[str | None] = mapped_column(String(100), unique=True)
    status: Mapped[str] = mapped_column(String(12), default="in_progress")
    outcome: Mapped[str | None] = mapped_column(String(20))
    questions: Mapped[list] = mapped_column(Json, default=list)
    answers: Mapped[dict] = mapped_column(Json, default=dict)
    corrected: Mapped[dict] = mapped_column(Json, default=dict)
    summary: Mapped[str | None] = mapped_column(Text)
    transcript: Mapped[list] = mapped_column(Json, default=list)
    duration: Mapped[float | None]
    failure_reason: Mapped[str | None] = mapped_column(String(300))
    automatic: Mapped[bool] = mapped_column(default=True)
    started_at: Mapped[datetime] = mapped_column(UTCDateTime)
    ended_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    result_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    sim_due_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    __table_args__ = (
        one_of("status", CALL_STATUSES),
        Index("ix_calls_phone_started", "phone", "started_at"),
        Index("ix_calls_in_progress", "status", **where("status = 'in_progress'")),
        Index("ix_calls_with_transcript", "candidate_id", **where("length(cast(transcript as text)) > 2")),
    )


class DoNotCall(Row, Base):
    __tablename__ = "do_not_call"
    phone: Mapped[str] = mapped_column(String(16))
    source: Mapped[str] = mapped_column(String(20))
    lifted_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    lifted_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    lift_reason: Mapped[str | None] = mapped_column(String(500))
    __table_args__ = (Index("uq_dnc_active", "phone", unique=True, **where("lifted_at is null")),)


class Event(Row, Base):
    __tablename__ = "events"
    opening_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("openings.id", ondelete="CASCADE"))
    candidate_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, index=True)
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    text: Mapped[str] = mapped_column(String(700))
    __table_args__ = (Index("ix_events_opening_created", "opening_id", "created_at"),)


class AppSettings(Base):
    __tablename__ = "settings"
    id: Mapped[int] = mapped_column(primary_key=True, default=1)
    paused: Mapped[bool] = mapped_column(default=False)
    clock_offset_seconds: Mapped[int] = mapped_column(default=0)
    window_start: Mapped[str] = mapped_column(String(5), default="10:00")
    window_end: Mapped[str] = mapped_column(String(5), default="19:00")
    days: Mapped[list] = mapped_column(Json, default=lambda: [1, 2, 3, 4, 5, 6])
    max_attempts: Mapped[int] = mapped_column(default=3)
    retry_gap_minutes: Mapped[int] = mapped_column(default=180)
    max_parallel: Mapped[int] = mapped_column(default=4)
    retention_days: Mapped[int] = mapped_column(default=180)  # 0 keeps everything
    version: Mapped[int] = mapped_column(default=1)
    __table_args__ = (CheckConstraint("id = 1", name="ck_single_row"),)
