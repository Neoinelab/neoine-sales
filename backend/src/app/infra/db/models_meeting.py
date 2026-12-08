"""파트너 미팅 기록 ORM 모델. models.py 끝에서 import해 등록한다."""

from datetime import date, datetime

from sqlalchemy import BigInteger, CheckConstraint, Date, DateTime, ForeignKey, Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.infra.db.base import Base, identity_key
from app.infra.db.models import AuditColumns


class PartnerMeetingRow(AuditColumns, Base):
    """파트너 회사와의 미팅 기록. Deal과 연결되지 않는다."""

    __tablename__ = "partner_meetings"

    partner_company: Mapped[str] = mapped_column(String(200))
    meeting_date: Mapped[date] = mapped_column(Date)
    content: Mapped[str] = mapped_column(Text)
    created_by_user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="RESTRICT")
    )

    __table_args__ = (
        CheckConstraint(r"partner_company <> '' and partner_company !~ '\s'", name="company_valid"),
        CheckConstraint(r"content ~ '\S'", name="content_not_blank"),
        Index("ix_partner_meetings_meeting_date_id", "meeting_date", "id"),
        Index("ix_partner_meetings_created_by_user_id", "created_by_user_id"),
    )


class MeetingCommentRow(Base):
    __tablename__ = "partner_meeting_comments"

    id: Mapped[int] = mapped_column(BigInteger, identity_key(), primary_key=True)
    meeting_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("partner_meetings.id", ondelete="CASCADE")
    )
    author_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="RESTRICT"))
    content: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        CheckConstraint(r"content ~ '\S'", name="content_not_blank"),
        Index("ix_partner_meeting_comments_meeting_order", "meeting_id", "created_at", "id"),
        Index("ix_partner_meeting_comments_author_id", "author_id"),
    )


class MeetingCommentReadRow(Base):
    __tablename__ = "partner_meeting_comment_reads"

    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    comment_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("partner_meeting_comments.id", ondelete="CASCADE"), primary_key=True
    )
    read_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

    __table_args__ = (Index("ix_partner_meeting_comment_reads_comment_id", "comment_id"),)
