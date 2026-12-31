"""Indexes for the candidate lists, search and the retention purge.

Revision ID: 0003
Revises: 0002
"""
import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

SEARCHED = ("name", "phone", "email")
UNPURGED = "resume_text is not null or resume_file_id is not null"
HAS_TRANSCRIPT = "length(cast(transcript as text)) > 2"


def upgrade() -> None:
    # Indexes only: rows and code still running are unaffected.
    op.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")
    op.create_index("ix_candidates_recent", "candidates", [sa.text("created_at DESC"), "id"])
    op.create_index("ix_candidates_score", "candidates", [sa.text("score DESC NULLS LAST"), "id"])
    op.create_index("ix_candidates_waiting", "candidates", ["state_since", "id"])
    for column in SEARCHED:
        op.create_index(
            f"ix_candidates_{column}_trgm", "candidates", [sa.text(f"lower({column}) gin_trgm_ops")],
            postgresql_using="gin",
        )
    op.create_index(
        "ix_candidates_unpurged", "candidates", [sa.text("coalesce(updated_at, state_since)")],
        postgresql_where=sa.text(UNPURGED),
    )
    op.create_index(
        "ix_calls_with_transcript", "calls", ["candidate_id"], postgresql_where=sa.text(HAS_TRANSCRIPT)
    )


def downgrade() -> None:
    op.drop_index("ix_calls_with_transcript", table_name="calls")
    op.drop_index("ix_candidates_unpurged", table_name="candidates")
    for column in SEARCHED:
        op.drop_index(f"ix_candidates_{column}_trgm", table_name="candidates")
    for name in ("waiting", "score", "recent"):
        op.drop_index(f"ix_candidates_{name}", table_name="candidates")
