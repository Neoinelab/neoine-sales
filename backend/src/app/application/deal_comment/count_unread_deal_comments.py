from dataclasses import dataclass
from typing import TYPE_CHECKING

from app.application.deal_comment.views import UnreadDealCommentTarget  # noqa: TC001
from app.application.partner_meeting.dto import UnreadMeetingCommentTarget  # noqa: TC001
from app.domain.auth.principal import Permission
from app.domain.deal.code import DealCode
from app.domain.deal.errors import DealNotFoundError

if TYPE_CHECKING:
    from app.application.deal.inputs import Actor
    from app.application.deal_comment.views import CommentCounts
    from app.application.ports.unit_of_work import UnitOfWorkFactory


@dataclass(frozen=True, slots=True)
class UnreadCommentCounts:
    deal_comments: int
    meeting_comments: int
    deal_target: UnreadDealCommentTarget | None
    meeting_target: UnreadMeetingCommentTarget | None


class CountUnreadDealComments:
    def __init__(self, uow_factory: UnitOfWorkFactory) -> None:
        self._uow_factory = uow_factory

    async def execute(self, code: str) -> CommentCounts:
        deal_code = DealCode.parse_or_none(code)
        if deal_code is None:
            raise DealNotFoundError(code)
        async with self._uow_factory() as uow:
            await uow.deals.get(deal_code)
            return await uow.deal_comments.counts(deal_code)

    async def for_viewer(self, actor: Actor) -> UnreadCommentCounts:
        async with self._uow_factory() as uow:
            deal_comments, deal_target = (
                await uow.deal_comments.unread_for_owner(actor.user_id)
                if actor.role.allows(Permission.WRITE)
                else (0, None)
            )
            (
                meeting_comments,
                meeting_target,
            ) = await uow.meeting_comments.unread_for_activity_author(actor.user_id)
            return UnreadCommentCounts(
                deal_comments=deal_comments,
                meeting_comments=meeting_comments,
                deal_target=deal_target,
                meeting_target=meeting_target,
            )
