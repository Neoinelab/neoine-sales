import sqlalchemy as sa
from alembic import op

from app.infra.db.base import identity_key

revision = "f3b7c2d9a108"
down_revision = "e2a6c1f8b407"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "partner_meeting_comments",
        sa.Column("id", sa.BigInteger(), identity_key(), nullable=False),
        sa.Column("meeting_id", sa.BigInteger(), nullable=False),
        sa.Column("author_id", sa.BigInteger(), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_partner_meeting_comments")),
        sa.ForeignKeyConstraint(
            ["meeting_id"],
            ["partner_meetings.id"],
            name=op.f("fk_partner_meeting_comments_meeting_id_partner_meetings"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["author_id"],
            ["users.id"],
            name=op.f("fk_partner_meeting_comments_author_id_users"),
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint(
            r"content ~ '\S'", name=op.f("ck_partner_meeting_comments_content_not_blank")
        ),
    )
    op.create_index(
        "ix_partner_meeting_comments_meeting_order",
        "partner_meeting_comments",
        ["meeting_id", "created_at", "id"],
    )
    op.create_index(
        "ix_partner_meeting_comments_author_id", "partner_meeting_comments", ["author_id"]
    )


def downgrade() -> None:
    op.drop_table("partner_meeting_comments")
