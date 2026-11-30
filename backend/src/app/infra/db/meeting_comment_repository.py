from typing import TYPE_CHECKING

from sqlalchemy import delete, select

from app.domain.common.errors import InvalidReferenceError
from app.domain.partner_meeting.comments import (
    MeetingComment,
    MeetingCommentId,
    MeetingCommentNotFoundError,
)
from app.domain.partner_meeting.values import PartnerMeetingId
from app.domain.user.value_objects import UserId
from app.infra.db.base_repository import SavepointWriter
from app.infra.db.models_meeting import MeetingCommentRow

if TYPE_CHECKING:
    from collections.abc import Sequence

    from app.domain.partner_meeting.comments import NewMeetingComment


def _to_comment(row: MeetingCommentRow) -> MeetingComment:
    return MeetingComment(
        meeting_id=PartnerMeetingId(row.meeting_id),
        author_id=UserId(row.author_id),
        content=row.content,
        created_at=row.created_at,
        id=MeetingCommentId(row.id),
    )


class SqlMeetingCommentRepository(SavepointWriter):
    async def add(self, comment: NewMeetingComment) -> MeetingComment:
        row = MeetingCommentRow(
            meeting_id=comment.meeting_id,
            author_id=comment.author_id,
            content=comment.content,
            created_at=comment.created_at,
        )
        await self._insert(
            row,
            {
                "fk_partner_meeting_comments_author_id_users": lambda: InvalidReferenceError(
                    "사용자", comment.author_id
                ),
            },
        )
        return _to_comment(row)

    async def list_in_creation_order(
        self, meeting_ids: Sequence[PartnerMeetingId]
    ) -> Sequence[MeetingComment]:
        if not meeting_ids:
            return ()
        statement = (
            select(MeetingCommentRow)
            .where(MeetingCommentRow.meeting_id.in_(meeting_ids))
            .order_by(
                MeetingCommentRow.meeting_id, MeetingCommentRow.created_at, MeetingCommentRow.id
            )
        )
        return [_to_comment(row) for row in await self._session.scalars(statement)]

    async def get(
        self, meeting_id: PartnerMeetingId, comment_id: MeetingCommentId
    ) -> MeetingComment:
        statement = select(MeetingCommentRow).where(
            MeetingCommentRow.meeting_id == meeting_id, MeetingCommentRow.id == comment_id
        )
        row = await self._session.scalar(statement)
        if row is None:
            raise MeetingCommentNotFoundError(comment_id)
        return _to_comment(row)

    async def delete(self, meeting_id: PartnerMeetingId, comment_id: MeetingCommentId) -> None:
        statement = (
            delete(MeetingCommentRow)
            .where(MeetingCommentRow.meeting_id == meeting_id, MeetingCommentRow.id == comment_id)
            .returning(MeetingCommentRow.id)
        )
        if await self._session.scalar(statement) is None:
            raise MeetingCommentNotFoundError(comment_id)
