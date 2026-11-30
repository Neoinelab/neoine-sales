from typing import TYPE_CHECKING

from app.domain.partner_meeting.comments import (
    MeetingComment,
    MeetingCommentId,
    MeetingCommentNotFoundError,
)

if TYPE_CHECKING:
    from collections.abc import Sequence

    from app.domain.partner_meeting.comments import NewMeetingComment
    from app.domain.partner_meeting.values import PartnerMeetingId


class FakeMeetingCommentRepository:
    def __init__(self) -> None:
        self._items: dict[MeetingCommentId, MeetingComment] = {}
        self._sequence = 0

    async def add(self, comment: NewMeetingComment) -> MeetingComment:
        self._sequence += 1
        saved = MeetingComment(
            comment.meeting_id,
            comment.author_id,
            comment.content,
            comment.created_at,
            MeetingCommentId(self._sequence),
        )
        self._items[saved.id] = saved
        return saved

    async def list_in_creation_order(
        self, meeting_ids: Sequence[PartnerMeetingId]
    ) -> Sequence[MeetingComment]:
        ids = set(meeting_ids)
        return sorted(
            (comment for comment in self._items.values() if comment.meeting_id in ids),
            key=lambda comment: (comment.meeting_id, comment.created_at, comment.id),
        )

    async def get(
        self, meeting_id: PartnerMeetingId, comment_id: MeetingCommentId
    ) -> MeetingComment:
        comment = self._items.get(comment_id)
        if comment is None or comment.meeting_id != meeting_id:
            raise MeetingCommentNotFoundError(comment_id)
        return comment

    async def delete(self, meeting_id: PartnerMeetingId, comment_id: MeetingCommentId) -> None:
        await self.get(meeting_id, comment_id)
        del self._items[comment_id]

    def delete_for_meeting(self, meeting_id: PartnerMeetingId) -> None:
        self._items = {
            key: comment for key, comment in self._items.items() if comment.meeting_id != meeting_id
        }
