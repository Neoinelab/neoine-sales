from typing import TYPE_CHECKING, Protocol

if TYPE_CHECKING:
    from collections.abc import Sequence

    from app.domain.partner_meeting.comments import (
        MeetingComment,
        MeetingCommentId,
        NewMeetingComment,
    )
    from app.domain.partner_meeting.values import PartnerMeetingId


class MeetingCommentRepository(Protocol):
    async def add(self, comment: NewMeetingComment) -> MeetingComment: ...

    async def list_in_creation_order(
        self, meeting_ids: Sequence[PartnerMeetingId]
    ) -> Sequence[MeetingComment]: ...

    async def get(
        self, meeting_id: PartnerMeetingId, comment_id: MeetingCommentId
    ) -> MeetingComment: ...

    async def delete(self, meeting_id: PartnerMeetingId, comment_id: MeetingCommentId) -> None: ...
