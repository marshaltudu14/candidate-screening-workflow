"""Call instructions and FAQ, resume retention, removable recruiters.

Revision ID: 0002
Revises: 0001
"""
import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Defaults in the database: rows that exist and code still running keep working.
    for name in ("assistant_instructions", "faq"):
        op.add_column("openings", sa.Column(name, sa.Text(), nullable=False, server_default=""))
    op.add_column(
        "settings", sa.Column("retention_days", sa.Integer(), nullable=False, server_default="180")
    )
    op.add_column("users", sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("candidates", sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True))
    op.execute("UPDATE candidates SET updated_at = state_since")


def downgrade() -> None:
    op.drop_column("candidates", "updated_at")
    op.drop_column("users", "deleted_at")
    op.drop_column("settings", "retention_days")
    for name in ("faq", "assistant_instructions"):
        op.drop_column("openings", name)
