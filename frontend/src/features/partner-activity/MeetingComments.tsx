import { useState } from 'react'
import { useMarkMeetingCommentRead, useRemoveMeetingComment } from '../../data/partnerMeetings'
import { formatStamp } from '../../shared/format'
import { userLabel } from '../../shared/model/period'
import type { MeetingComment } from '../../shared/model/types'
import { ConfirmDialog } from '../../shared/ui/ConfirmDialog'
import { ErrorBanner } from '../../shared/ui/ErrorBanner'

interface MeetingCommentsProps {
  readonly meetingId: number
  readonly comments: readonly MeetingComment[]
  readonly canDelete: (comment: MeetingComment) => boolean
}

export function MeetingComments({ meetingId, comments, canDelete }: MeetingCommentsProps) {
  const [deleting, setDeleting] = useState<MeetingComment | null>(null)
  const remove = useRemoveMeetingComment(meetingId)
  const markRead = useMarkMeetingCommentRead(meetingId)

  function close() {
    remove.reset()
    setDeleting(null)
  }

  return (
    <>
      <ErrorBanner error={markRead.error} />
      <ul className="meeting-comments" aria-label="미팅 댓글">
        {comments.map((comment) => (
          <li key={comment.id}>
            <div className="meeting-comment-heading">
              {comment.unread && (
                <button type="button" disabled={markRead.isPending} onClick={() => markRead.mutate(comment.id)}>읽음</button>
              )}
              <strong>{userLabel(comment.author)} (<time dateTime={comment.createdAt}>{formatStamp(comment.createdAt, 'seconds')}</time>)</strong>
              {canDelete(comment) && <button type="button" aria-label="댓글 삭제" onClick={() => setDeleting(comment)}>삭제</button>}
            </div>
            <p className="meeting-comment-body">{comment.content}</p>
          </li>
        ))}
      </ul>
      {deleting && (
        <ConfirmDialog
          title="댓글 삭제" message="이 댓글을 삭제할까요?" confirmLabel="삭제" danger busy={remove.isPending}
          onConfirm={() => remove.mutate(deleting.id, { onSuccess: close })}
          onCancel={() => { if (!remove.isPending) close() }}
        >
          <ErrorBanner error={remove.error} />
        </ConfirmDialog>
      )}
    </>
  )
}
