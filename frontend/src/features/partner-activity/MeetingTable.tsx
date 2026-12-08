import { userLabel } from '../../shared/model/period'
import type { MeetingComment, PartnerMeeting, PartnerMeetingListItem, PartnerMeetingSort, SortOrder } from '../../shared/model/types'
import { SortableHeader } from '../../shared/ui/SortableHeader'
import { MeetingComments } from './MeetingComments'

const COLUMNS: readonly { label: string; sort: PartnerMeetingSort }[] = [
  { label: '파트너', sort: 'partner' },
  { label: '미팅 날짜', sort: 'meetingDate' },
  { label: '미팅 내용', sort: 'content' },
  { label: '작성자', sort: 'author' },
]

interface MeetingTableProps {
  rows: readonly PartnerMeetingListItem[]
  sort: PartnerMeetingSort
  order: SortOrder
  onSort: (column: PartnerMeetingSort) => void
  /** 관리 열을 둘지(쓸 수 있는 역할). */
  manage: boolean
  canEdit: (meeting: PartnerMeeting) => boolean
  onEdit: (meeting: PartnerMeeting) => void
  onDelete: (meeting: PartnerMeeting) => void
  readonly canDeleteComment: (comment: MeetingComment) => boolean
  readonly onComment: (meeting: PartnerMeeting) => void
  targetMeetingId?: number
  targetCommentId?: number
}

export function MeetingTable({ rows, sort, order, onSort, manage, canEdit, onEdit, onDelete, canDeleteComment, onComment, targetMeetingId, targetCommentId }: MeetingTableProps) {
  return (
    <div className="table-scroll meeting-table-scroll">
      <table className="meeting-table" aria-label="파트너 미팅 기록">
        <thead>
          <tr>
            {COLUMNS.map((column) => (
              <SortableHeader key={column.sort} label={column.label} active={sort === column.sort} order={order} onSort={() => onSort(column.sort)} />
            ))}
            {manage && <SortableHeader label="관리" active={false} order={order} />}
          </tr>
        </thead>
        {rows.map((meeting) => (
          <tbody key={meeting.id}>
            <tr>
              <td>{meeting.partnerCompany}</td>
              <td className="meeting-date">{meeting.meetingDate}</td>
              <td>
                <div className="meeting-content">{meeting.content}</div>
              </td>
              <td>{userLabel(meeting.author)}</td>
              {manage && (
                <td className="meeting-actions">
                  <button type="button" className="meeting-action-comment" onClick={() => onComment(meeting)}>댓글</button>
                  {canEdit(meeting) && (
                    <>
                      <button type="button" className="meeting-action-edit" onClick={() => onEdit(meeting)}>
                        수정
                      </button>
                      <button type="button" className="meeting-action-delete" onClick={() => onDelete(meeting)}>
                        삭제
                      </button>
                    </>
                  )}
                </td>
              )}
            </tr>
            {meeting.comments.length > 0 && (
              <tr className="meeting-comments-row">
                <td colSpan={2} />
                <td colSpan={manage ? 3 : 2}>
                  <MeetingComments meetingId={meeting.id} comments={meeting.comments} canDelete={canDeleteComment} targetCommentId={meeting.id === targetMeetingId ? targetCommentId : undefined} />
                </td>
              </tr>
            )}
          </tbody>
        ))}
      </table>
    </div>
  )
}
