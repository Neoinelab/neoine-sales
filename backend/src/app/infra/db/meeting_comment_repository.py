from typing import TYPE_CHECKING

from sqlalchemy import delete, exists, func, select
from sqlalchemy.dialects.postgresql import insert

from app.application.partner_meeting.dto import UnreadMeetingCommentTarget
from app.domain.common.errors import InvalidReferenceError
from app.domain.partner_meeting.comments import (
    MeetingComment,
    MeetingCommentId,
    MeetingCommentNotFoundError,
)
from app.domain.partner_meeting.values import PartnerMeetingId
from app.domain.user.value_objects import UserId
from app.infra.db.base_repository import SavepointWriter
from app.infra.db.models_meeting import MeetingCommentReadRow, MeetingCommentRow, PartnerMeetingRow

if TYPE_CHECKING:
    from collections.abc import Sequence
    from datetime import datetime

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
        self,
        meeting_id: PartnerMeetingId,
        comment_id: MeetingCommentId,
        *,
        for_update: bool = False,
    ) -> MeetingComment:
        statement = select(MeetingCommentRow).where(
            MeetingCommentRow.meeting_id == meeting_id, MeetingCommentRow.id == comment_id
        )
        if for_update:
            statement = statement.with_for_update()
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

    async def read_ids(
        self, reader: UserId, comment_ids: Sequence[MeetingCommentId]
    ) -> set[MeetingCommentId]:
        if not comment_ids:
            return set()
        statement = select(MeetingCommentReadRow.comment_id).where(
            MeetingCommentReadRow.user_id == reader,
            MeetingCommentReadRow.comment_id.in_(comment_ids),
        )
        return {MeetingCommentId(value) for value in await self._session.scalars(statement)}

    async def mark_read(self, comment_id: MeetingCommentId, reader: UserId, at: datetime) -> None:
        await self._session.execute(
            insert(MeetingCommentReadRow)
            .values(comment_id=comment_id, user_id=reader, read_at=at)
            .on_conflict_do_nothing()
        )

    async def unread_for_activity_author(
        self, reader: UserId
    ) -> tuple[int, UnreadMeetingCommentTarget | None]:
        read = exists().where(
            MeetingCommentReadRow.comment_id == MeetingCommentRow.id,
            MeetingCommentReadRow.user_id == reader,
        )
        statement = (
            select(func.count().over(), MeetingCommentRow.meeting_id, MeetingCommentRow.id)
            .select_from(MeetingCommentRow)
            .join(PartnerMeetingRow, PartnerMeetingRow.id == MeetingCommentRow.meeting_id)
            .where(
                PartnerMeetingRow.created_by_user_id == reader,
                MeetingCommentRow.author_id != reader,
                ~read,
            )
            .order_by(MeetingCommentRow.created_at.desc(), MeetingCommentRow.id.desc())
            .limit(1)
        )
        row = (await self._session.execute(statement)).one_or_none()
        if row is None:
            return 0, None
        total, meeting_id, comment_id = row
        return int(total), UnreadMeetingCommentTarget(meeting_id, comment_id)
