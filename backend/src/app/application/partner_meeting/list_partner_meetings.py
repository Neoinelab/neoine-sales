from typing import TYPE_CHECKING

from app.application.partner_meeting.dto import PartnerMeetingPage

if TYPE_CHECKING:
    from app.application.ports.partner_meeting_repository import PartnerMeetingQuery
    from app.application.ports.unit_of_work import UnitOfWorkFactory
    from app.domain.user.value_objects import UserId


class ListPartnerMeetings:
    """조건에 맞는 미팅 한 페이지와 전체 건수."""

    def __init__(self, uow_factory: UnitOfWorkFactory) -> None:
        self._uow_factory = uow_factory

    async def execute(
        self, query: PartnerMeetingQuery, reader: UserId | None = None
    ) -> PartnerMeetingPage:
        async with self._uow_factory() as uow:
            items = await uow.partner_meetings.search(query)
            total = await uow.partner_meetings.count(query)
            comments = await uow.meeting_comments.list_in_creation_order(
                [item.id for item in items]
            )
            unread = set()
            if reader is not None:
                owned = {item.id for item in items if item.author_user_id == reader}
                unread = {
                    comment.id
                    for comment in comments
                    if comment.meeting_id in owned and comment.author_id != reader
                }
                unread.difference_update(await uow.meeting_comments.read_ids(reader, list(unread)))
        return PartnerMeetingPage(
            items=items,
            total=total,
            offset=query.offset,
            limit=query.limit,
            comments=comments,
            unread_comment_ids=frozenset(unread),
        )
