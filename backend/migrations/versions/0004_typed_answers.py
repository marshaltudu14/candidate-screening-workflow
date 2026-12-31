"""Answers typed without a connected call, and the index of the "latest change" list.

Revision ID: 0004
Revises: 0003
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Nullable: existing rows and code still running are unaffected.
    op.add_column(
        "candidates", sa.Column("typed_answers", sa.JSON().with_variant(postgresql.JSONB(), "postgresql"))
    )
    op.create_index("ix_candidates_changed", "candidates", [sa.text("state_since DESC"), "id"])


def downgrade() -> None:
    op.drop_index("ix_candidates_changed", table_name="candidates")
    op.drop_column("candidates", "typed_answers")
