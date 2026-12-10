from typing import TYPE_CHECKING

from app.domain.partner_meeting.comments import NewMeetingComment, meeting_comment_content

if TYPE_CHECKING:
    from app.application.deal.inputs import Actor
    from app.application.ports.clock import Clock
    from app.application.ports.unit_of_work import UnitOfWorkFactory
    from app.domain.partner_meeting.comments import MeetingComment, MeetingCommentId
    from app.domain.partner_meeting.values import PartnerMeetingId


class MeetingComments:
    def __init__(self, uow_factory: UnitOfWorkFactory, clock: Clock) -> None:
        self._uow_factory = uow_factory
        self._clock = clock

    async def write(self, meeting_id: PartnerMeetingId, raw: str, actor: Actor) -> MeetingComment:
        content = meeting_comment_content(raw)
        async with self._uow_factory() as uow:
            await uow.partner_meetings.get(meeting_id, for_update=True)
            comment = await uow.meeting_comments.add(
                NewMeetingComment(meeting_id, actor.user_id, content, self._clock.now())
            )
            await uow.commit()
        return comment

    async def delete(
        self, meeting_id: PartnerMeetingId, comment_id: MeetingCommentId, actor: Actor
    ) -> None:
        async with self._uow_factory() as uow:
            comment = await uow.meeting_comments.get(meeting_id, comment_id)
            comment.ensure_deletable_by(actor.user_id, actor.role)
            await uow.meeting_comments.delete(meeting_id, comment_id)
            await uow.commit()

    async def mark_read(
        self, meeting_id: PartnerMeetingId, comment_id: MeetingCommentId, actor: Actor
    ) -> None:
        async with self._uow_factory() as uow:
            comment = await uow.meeting_comments.get(meeting_id, comment_id, for_update=True)
            meeting = await uow.partner_meetings.get(meeting_id)
            if meeting.author_user_id == actor.user_id and comment.author_id != actor.user_id:
                await uow.meeting_comments.mark_read(comment_id, actor.user_id, self._clock.now())
            await uow.commit()
