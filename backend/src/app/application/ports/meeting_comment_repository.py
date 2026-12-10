from typing import TYPE_CHECKING, Protocol

if TYPE_CHECKING:
    from collections.abc import Sequence
    from datetime import datetime

    from app.application.partner_meeting.dto import UnreadMeetingCommentTarget
    from app.domain.partner_meeting.comments import (
        MeetingComment,
        MeetingCommentId,
        NewMeetingComment,
    )
    from app.domain.partner_meeting.values import PartnerMeetingId
    from app.domain.user.value_objects import UserId


class MeetingCommentRepository(Protocol):
    async def add(self, comment: NewMeetingComment) -> MeetingComment: ...

    async def list_in_creation_order(
        self, meeting_ids: Sequence[PartnerMeetingId]
    ) -> Sequence[MeetingComment]: ...

    async def get(
        self,
        meeting_id: PartnerMeetingId,
        comment_id: MeetingCommentId,
        *,
        for_update: bool = False,
    ) -> MeetingComment: ...

    async def delete(self, meeting_id: PartnerMeetingId, comment_id: MeetingCommentId) -> None: ...

    async def read_ids(
        self, reader: UserId, comment_ids: Sequence[MeetingCommentId]
    ) -> set[MeetingCommentId]: ...

    async def mark_read(
        self, comment_id: MeetingCommentId, reader: UserId, at: datetime
    ) -> None: ...

    async def unread_for_activity_author(
        self, reader: UserId
    ) -> tuple[int, UnreadMeetingCommentTarget | None]: ...
