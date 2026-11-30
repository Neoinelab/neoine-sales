from dataclasses import dataclass
from typing import TYPE_CHECKING, NewType

from app.domain.auth.errors import AccessDeniedError
from app.domain.common.errors import InvalidValueError, NotFoundError
from app.domain.common.validation import reject_nul
from app.domain.partner_meeting.policy import can_edit_meeting

if TYPE_CHECKING:
    from datetime import datetime

    from app.domain.auth.principal import Role
    from app.domain.partner_meeting.values import PartnerMeetingId
    from app.domain.user.value_objects import UserId

MeetingCommentId = NewType("MeetingCommentId", int)


class MeetingCommentNotFoundError(NotFoundError):
    def __init__(self, comment_id: MeetingCommentId) -> None:
        super().__init__("미팅 댓글", comment_id, message="미팅 댓글을 찾을 수 없습니다.")


def meeting_comment_content(raw: str) -> str:
    reject_nul(raw, "댓글")
    content = raw.strip()
    if not content:
        raise InvalidValueError("댓글을 입력하세요.")
    return content


@dataclass(frozen=True, slots=True)
class NewMeetingComment:
    meeting_id: PartnerMeetingId
    author_id: UserId
    content: str
    created_at: datetime


@dataclass(frozen=True, slots=True)
class MeetingComment(NewMeetingComment):
    id: MeetingCommentId

    def ensure_deletable_by(self, user_id: UserId, role: Role) -> None:
        if not can_edit_meeting(user_id, role, self.author_id):
            raise AccessDeniedError("댓글 작성자 또는 admin만 댓글을 삭제할 수 있습니다.")
