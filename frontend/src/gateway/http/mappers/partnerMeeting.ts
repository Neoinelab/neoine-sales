import type { Schemas } from '../../../shared/api/client'
import type { MeetingComment, PartnerMeeting, PartnerMeetingInput, PartnerMeetingListItem, PartnerMeetingSort } from '../../../shared/model/types'
import { toUserRef } from './user'

export function toMeetingComment(comment: Schemas['MeetingCommentResponse']): MeetingComment {
  return { id: comment.id, author: toUserRef(comment.author), content: comment.content, createdAt: comment.created_at, unread: comment.unread }
}

export function toPartnerMeeting(row: Schemas['PartnerMeetingResponse']): PartnerMeeting {
  return {
    id: row.id,
    partnerCompany: row.partner_company,
    meetingDate: row.meeting_date,
    content: row.content,
    author: toUserRef(row.author),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function toPartnerMeetingListItem(row: Schemas['PartnerMeetingListItem']): PartnerMeetingListItem {
  return { ...toPartnerMeeting(row), comments: (row.comments ?? []).map(toMeetingComment) }
}

export function toMeetingBody(input: PartnerMeetingInput): Schemas['MeetingItemRequest'] {
  return { partner_company: input.partnerCompany, meeting_date: input.meetingDate, content: input.content }
}

export function toWireSort(sort: PartnerMeetingSort): Schemas['PartnerMeetingSort'] {
  return sort === 'meetingDate' ? 'meeting_date' : sort
}
