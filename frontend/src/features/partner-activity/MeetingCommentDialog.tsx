import { useState } from 'react'
import { useAddMeetingComment } from '../../data/partnerMeetings'
import { ErrorBanner } from '../../shared/ui/ErrorBanner'
import { Modal } from '../../shared/ui/Modal'

interface MeetingCommentDialogProps {
  readonly meetingId: number
  readonly onClose: () => void
}

export function MeetingCommentDialog({ meetingId, onClose }: MeetingCommentDialogProps) {
  const [content, setContent] = useState('')
  const saveComment = useAddMeetingComment(meetingId)
  const busy = saveComment.isPending

  return (
    <Modal title="댓글 작성" onClose={() => { if (!busy) onClose() }} footer={
      <button type="button" onClick={onClose} disabled={busy}>취소</button>
    }>
      <div className="comment-input-row">
        <label className="field">
          <span>댓글 내용</span>
          <textarea rows={5} value={content} onChange={(event) => setContent(event.target.value)} data-autofocus readOnly={busy} />
        </label>
        <button type="button" className="primary" disabled={busy || !content.trim()} onClick={() => saveComment.mutate(content, { onSuccess: onClose })}>
          저장
        </button>
      </div>
      <ErrorBanner error={saveComment.error} />
    </Modal>
  )
}
