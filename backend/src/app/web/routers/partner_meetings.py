"""파트너 Activity(미팅 기록): 목록·일괄 등록·수정·삭제.

읽기는 모든 역할, 쓰기는 WRITE 권한이다. 수정·삭제의 본인·admin 판정은 도메인이 한다.
"""

from collections import defaultdict
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, Response, status

from app.application.deal.inputs import Actor
from app.domain.partner_meeting.comments import MeetingCommentId
from app.domain.partner_meeting.values import PartnerMeetingId
from app.web.dependencies import Provider
from app.web.permissions import require_write
from app.web.routers.responses import PROBLEM, READ_ERRORS
from app.web.schemas.ids import PathId
from app.web.schemas.meeting_comment import MeetingCommentRequest, MeetingCommentResponse
from app.web.schemas.partner_meeting import (
    MeetingBatchRequest,
    MeetingBatchResponse,
    MeetingItemRequest,
    PartnerMeetingListItem,
    PartnerMeetingPage,
    PartnerMeetingResponse,
    PartnerMeetingSearchParams,
    meeting_responses,
)
from app.web.schemas.user_ref import resolve_refs
from app.web.security import CurrentUser

router = APIRouter(prefix="/api/v1/partner-meetings", tags=["partner-meetings"])
CREATED = status.HTTP_201_CREATED
NO_CONTENT = status.HTTP_204_NO_CONTENT
LIST_ERRORS: dict[int | str, dict[str, Any]] = {422: PROBLEM}
CHANGE_ERRORS: dict[int | str, dict[str, Any]] = {403: PROBLEM, **READ_ERRORS}


def _actor(user: CurrentUser) -> Actor:
    return Actor(user_id=user.user_id, role=user.role)


@router.get("", response_model=PartnerMeetingPage, responses=LIST_ERRORS)
async def list_partner_meetings(
    params: Annotated[PartnerMeetingSearchParams, Query()], provider: Provider, user: CurrentUser
) -> PartnerMeetingPage:
    page = await provider.list_partner_meetings().execute(params.to_query(), user.user_id)
    refs = await resolve_refs(
        provider, [m.author_user_id for m in page.items] + [c.author_id for c in page.comments]
    )
    comments: dict[PartnerMeetingId, list[MeetingCommentResponse]] = defaultdict(list)
    for comment in page.comments:
        comments[comment.meeting_id].append(
            MeetingCommentResponse.from_record(
                comment, refs, unread=comment.id in page.unread_comment_ids
            )
        )
    return PartnerMeetingPage(
        items=[
            PartnerMeetingListItem(
                **PartnerMeetingResponse.from_record(meeting, refs).model_dump(),
                comments=comments[meeting.id],
            )
            for meeting in page.items
        ],
        total=page.total,
        offset=page.offset,
        limit=page.limit,
    )


@router.post(
    "",
    status_code=CREATED,
    response_model=MeetingBatchResponse,
    responses={403: PROBLEM, **LIST_ERRORS},
    dependencies=[Depends(require_write)],
)
async def register_partner_meetings(
    body: MeetingBatchRequest, user: CurrentUser, provider: Provider
) -> MeetingBatchResponse:
    meetings = await provider.register_partner_meetings().execute(body.to_inputs(), _actor(user))
    refs = await resolve_refs(provider, [m.author_user_id for m in meetings])
    return MeetingBatchResponse(items=meeting_responses(meetings, refs))


@router.put(
    "/{meeting_id}",
    response_model=PartnerMeetingResponse,
    responses=CHANGE_ERRORS,
    dependencies=[Depends(require_write)],
)
async def update_partner_meeting(
    meeting_id: PathId, body: MeetingItemRequest, user: CurrentUser, provider: Provider
) -> PartnerMeetingResponse:
    meeting = await provider.update_partner_meeting().execute(
        PartnerMeetingId(meeting_id), body.to_input(), _actor(user)
    )
    refs = await resolve_refs(provider, [meeting.author_user_id])
    return PartnerMeetingResponse.from_record(meeting, refs)


@router.delete(
    "/{meeting_id}",
    status_code=NO_CONTENT,
    response_class=Response,
    responses=CHANGE_ERRORS,
    dependencies=[Depends(require_write)],
)
async def delete_partner_meeting(meeting_id: PathId, user: CurrentUser, provider: Provider) -> None:
    await provider.delete_partner_meeting().execute(PartnerMeetingId(meeting_id), _actor(user))


@router.post(
    "/{meeting_id}/comments",
    status_code=CREATED,
    response_model=MeetingCommentResponse,
    responses=CHANGE_ERRORS,
)
async def write_meeting_comment(
    meeting_id: PathId, body: MeetingCommentRequest, user: CurrentUser, provider: Provider
) -> MeetingCommentResponse:
    comment = await provider.meeting_comments().write(
        PartnerMeetingId(meeting_id), body.content, _actor(user)
    )
    refs = await resolve_refs(provider, [comment.author_id])
    return MeetingCommentResponse.from_record(comment, refs)


@router.delete(
    "/{meeting_id}/comments/{comment_id}",
    status_code=NO_CONTENT,
    response_class=Response,
    responses=CHANGE_ERRORS,
)
async def delete_meeting_comment(
    meeting_id: PathId, comment_id: PathId, user: CurrentUser, provider: Provider
) -> None:
    await provider.meeting_comments().delete(
        PartnerMeetingId(meeting_id), MeetingCommentId(comment_id), _actor(user)
    )


@router.post(
    "/{meeting_id}/comments/{comment_id}/read",
    status_code=NO_CONTENT,
    response_class=Response,
    responses=READ_ERRORS,
)
async def mark_meeting_comment_read(
    meeting_id: PathId, comment_id: PathId, user: CurrentUser, provider: Provider
) -> None:
    await provider.meeting_comments().mark_read(
        PartnerMeetingId(meeting_id), MeetingCommentId(comment_id), _actor(user)
    )
