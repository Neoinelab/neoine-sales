from typing import TYPE_CHECKING

import pytest

from app.application.partner_meeting.dto import UnreadMeetingCommentTarget
from app.domain.partner_meeting.comments import NewMeetingComment
from app.infra.db.meeting_comment_repository import SqlMeetingCommentRepository
from app.infra.db.partner_meeting_repository import SqlPartnerMeetingRepository
from app.infra.db.user_repository import SqlUserRepository
from tests.factories import NOW
from tests.factories_partner_meeting import make_meeting
from tests.support.database import rolled_back_session
from tests.support.user_ids import uid
from tests.support.user_seed import ensure_users

if TYPE_CHECKING:
    from sqlalchemy.engine import URL


@pytest.mark.integration
async def test_postgres_preserves_comment_order_and_cascades_only_the_deleted_activity(
    test_database_url: URL,
) -> None:
    async with rolled_back_session(test_database_url) as session:
        meetings = SqlPartnerMeetingRepository(session)
        comments = SqlMeetingCommentRepository(session)
        first = make_meeting()
        second = make_meeting()
        await ensure_users(SqlUserRepository(session), first.author_user_id, second.author_user_id)
        await meetings.add(first)
        await meetings.add(second)
        early = await comments.add(NewMeetingComment(first.id, first.author_user_id, "먼저", NOW))
        kept = await comments.add(
            NewMeetingComment(second.id, second.author_user_id, "다른 활동", NOW)
        )
        late = await comments.add(NewMeetingComment(first.id, first.author_user_id, "나중", NOW))
        assert list(await comments.list_in_creation_order([first.id])) == [early, late]

        await meetings.delete(first.id)

        assert list(await comments.list_in_creation_order([first.id, second.id])) == [kept]


@pytest.mark.integration
async def test_postgres_unread_targets_only_the_readers_activities_and_excludes_own_comments(
    test_database_url: URL,
) -> None:
    async with rolled_back_session(test_database_url) as session:
        meetings = SqlPartnerMeetingRepository(session)
        comments = SqlMeetingCommentRepository(session)
        reader, other = uid("reader"), uid("other")
        meeting = make_meeting(author=reader)
        other_meeting = make_meeting(author=other)
        await ensure_users(SqlUserRepository(session), reader, other)
        await meetings.add(meeting)
        await meetings.add(other_meeting)
        comment = await comments.add(NewMeetingComment(meeting.id, other, "확인할 댓글", NOW))
        await comments.add(NewMeetingComment(meeting.id, reader, "내가 쓴 댓글", NOW))
        foreign = await comments.add(NewMeetingComment(other_meeting.id, reader, "다른 활동", NOW))

        assert await comments.unread_for_activity_author(reader) == (
            1,
            UnreadMeetingCommentTarget(meeting.id, comment.id),
        )
        assert await comments.unread_for_activity_author(other) == (
            1,
            UnreadMeetingCommentTarget(other_meeting.id, foreign.id),
        )

        for _ in range(2):
            await comments.mark_read(comment.id, reader, NOW)
        assert await comments.read_ids(reader, [comment.id]) == {comment.id}
        assert await comments.unread_for_activity_author(reader) == (0, None)

        await meetings.delete(meeting.id)
        assert await comments.read_ids(reader, [comment.id]) == set()
