from typing import TYPE_CHECKING

from app.application.partner_meeting.dto import UnreadMeetingCommentTarget
from app.domain.partner_meeting.comments import (
    MeetingComment,
    MeetingCommentId,
    MeetingCommentNotFoundError,
)

if TYPE_CHECKING:
    from collections.abc import Sequence
    from datetime import datetime

    from app.domain.partner_meeting.comments import NewMeetingComment
    from app.domain.partner_meeting.values import PartnerMeetingId
    from app.domain.user.value_objects import UserId
    from tests.fakes.partner_meetings import FakePartnerMeetingRepository


class FakeMeetingCommentRepository:
    def __init__(self) -> None:
        self._items: dict[MeetingCommentId, tuple[MeetingComment, set[UserId]]] = {}
        self._sequence = 0
        self._meetings: FakePartnerMeetingRepository | None = None

    def wire(self, meetings: FakePartnerMeetingRepository) -> None:
        self._meetings = meetings

    async def add(self, comment: NewMeetingComment) -> MeetingComment:
        self._sequence += 1
        saved = MeetingComment(
            comment.meeting_id,
            comment.author_id,
            comment.content,
            comment.created_at,
            MeetingCommentId(self._sequence),
        )
        self._items[saved.id] = (saved, set())
        return saved

    async def list_in_creation_order(
        self, meeting_ids: Sequence[PartnerMeetingId]
    ) -> Sequence[MeetingComment]:
        ids = set(meeting_ids)
        return sorted(
            (comment for comment, _ in self._items.values() if comment.meeting_id in ids),
            key=lambda comment: (comment.meeting_id, comment.created_at, comment.id),
        )

    async def get(
        self,
        meeting_id: PartnerMeetingId,
        comment_id: MeetingCommentId,
        *,
        for_update: bool = False,
    ) -> MeetingComment:
        found = self._items.get(comment_id)
        if found is None or found[0].meeting_id != meeting_id:
            raise MeetingCommentNotFoundError(comment_id)
        return found[0]

    async def delete(self, meeting_id: PartnerMeetingId, comment_id: MeetingCommentId) -> None:
        await self.get(meeting_id, comment_id)
        del self._items[comment_id]

    def delete_for_meeting(self, meeting_id: PartnerMeetingId) -> None:
        self._items = {
            key: entry for key, entry in self._items.items() if entry[0].meeting_id != meeting_id
        }

    async def read_ids(
        self, reader: UserId, comment_ids: Sequence[MeetingCommentId]
    ) -> set[MeetingCommentId]:
        return {key for key in comment_ids if key in self._items and reader in self._items[key][1]}

    async def mark_read(self, comment_id: MeetingCommentId, reader: UserId, at: datetime) -> None:
        self._items[comment_id][1].add(reader)

    async def unread_for_activity_author(
        self, reader: UserId
    ) -> tuple[int, UnreadMeetingCommentTarget | None]:
        if self._meetings is None:
            return 0, None
        meeting_ids = {
            meeting.id
            for meeting in self._meetings._items.values()
            if meeting.author_user_id == reader
        }
        unread = [
            c
            for c, reads in self._items.values()
            if c.meeting_id in meeting_ids and c.author_id != reader and reader not in reads
        ]
        first = max(unread, key=lambda c: (c.created_at, c.id), default=None)
        return len(unread), (
            None if first is None else UnreadMeetingCommentTarget(first.meeting_id, first.id)
        )
