from collections.abc import Mapping

from pydantic import BaseModel

from app.domain.partner_meeting.comments import MeetingComment
from app.domain.user.value_objects import UserId
from app.domain.user.value_objects import UserRef as DomainUserRef
from app.web.schemas.common import RequestModel
from app.web.schemas.server_datetime import ServerDateTime
from app.web.schemas.user_ref import UserRef, ref_of


class MeetingCommentRequest(RequestModel):
    content: str


class MeetingCommentResponse(BaseModel):
    id: int
    author: UserRef
    content: str
    created_at: ServerDateTime
    unread: bool

    @classmethod
    def from_record(
        cls, comment: MeetingComment, refs: Mapping[UserId, DomainUserRef], *, unread: bool = False
    ) -> MeetingCommentResponse:
        return cls(
            id=comment.id,
            author=ref_of(refs, comment.author_id),
            content=comment.content,
            created_at=comment.created_at,
            unread=unread,
        )
