import sqlalchemy as sa
from alembic import op

revision = "c7e9d3b5a806"
down_revision = "b6d8f2c4a705"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "partner_meeting_comment_reads",
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("comment_id", sa.BigInteger(), nullable=False),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("user_id", "comment_id"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(
            ["comment_id"], ["partner_meeting_comments.id"], ondelete="CASCADE"
        ),
    )
    op.create_index(
        "ix_partner_meeting_comment_reads_comment_id",
        "partner_meeting_comment_reads",
        ["comment_id"],
    )


def downgrade() -> None:
    op.drop_table("partner_meeting_comment_reads")
