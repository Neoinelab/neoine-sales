import { useState } from 'react'
import { useMarkCommentRead, useRemoveComment } from '../../../data/comments'
import type { Query } from '../../../data/result'
import { formatStamp } from '../../../shared/format'
import { canDeleteComment, type Viewer } from '../../../shared/model/permissions'
import { userLabel } from '../../../shared/model/period'
import type { DealComment } from '../../../shared/model/types'
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog'
import { ErrorBanner } from '../../../shared/ui/ErrorBanner'
import { useRevealComment } from '../../../shared/ui/useRevealComment'
import { messageOf } from './detailHelpers'
import './comments.css'

interface CommentListProps {
  dealCode: string
  comments: Query<DealComment[]>
  me: Viewer | null
  canMarkRead: boolean
  onViewAction?: (actionId: number) => void
  targetCommentId?: number
}

/** Comment 목록(최근순)과 삭제. 읽는 중·빈 상태·읽기 오류를 보이고, 삭제 버튼은 본인 Comment의 sales와 admin에게만 있다. */
export function CommentList({ dealCode, comments, me, canMarkRead, onViewAction, targetCommentId }: CommentListProps) {
  const remove = useRemoveComment()
  const markRead = useMarkCommentRead()
  const [target, setTarget] = useState<DealComment | null>(null)
  const [error, setError] = useState<unknown>(null)
  const items = comments.data ?? []
  const linkedItem = useRevealComment(targetCommentId, items.some((comment) => comment.id === targetCommentId))
  const showLinked = onViewAction !== undefined

  async function confirmDelete() {
    if (!target) return
    setError(null)
    try {
      await remove.mutateAsync({ dealCode, commentId: target.id })
    } catch (caught) {
      setError(caught)
    }
    setTarget(null)
  }

  return (
    <div className="cm-wrap">
      <ErrorBanner error={error} format={messageOf} />
      <ErrorBanner error={markRead.error} format={messageOf} />
      <ErrorBanner error={comments.error} format={messageOf} />
      {comments.isPending && comments.data === undefined && !comments.isError && <p role="status">불러오는 중…</p>}
      {comments.isSuccess && items.length === 0 && !comments.isError && <p className="hint">등록된 Comment가 없습니다.</p>}
      {items.length > 0 && (
        <ul className="cm-list" aria-label="Comment 목록">
          {items.map((c) => (
            <li key={c.id} className={c.id === targetCommentId ? 'cm-item comment-link-target' : 'cm-item'} tabIndex={c.id === targetCommentId ? -1 : undefined} ref={c.id === targetCommentId ? linkedItem : undefined}>
              <div className="cm-head">
                {c.readAt === null && canMarkRead && c.author.id !== me?.id && (
                  <button type="button" className="dd-small comment-unread-deal" disabled={markRead.isPending} onClick={() => markRead.mutate({ dealCode, commentId: c.id })}>
                    확인
                  </button>
                )}
                {c.readAt === null && !canMarkRead && <span className="comment-read-status">안읽음</span>}
                <span>
                  <strong>{userLabel(c.author)}</strong> · {formatStamp(c.createdAt)}
                </span>
                {me !== null && canDeleteComment(me, c.author.id) && (
                  <button type="button" className="danger dd-small" aria-label="Comment 삭제" onClick={() => setTarget(c)}>
                    삭제
                  </button>
                )}
              </div>
              <p className="cm-body">{c.body}</p>
              {showLinked &&
                (c.actionId !== null ? (
                  <button
                    type="button"
                    className="dd-small cm-action"
                    aria-label="Action 보기"
                    aria-describedby={`comment-action-${c.id} comment-next-action-${c.id}`}
                    onClick={onViewAction.bind(null, c.actionId)}
                  >
                    <span id={`comment-action-${c.id}`} title={c.action?.progress ?? undefined}><strong>Action</strong> {c.action?.progress ?? '—'}</span>
                    <span id={`comment-next-action-${c.id}`} title={c.action?.nextAction ?? undefined}><strong>Next Action</strong> {c.action?.nextAction ?? '—'}</span>
                  </button>
                ) : (
                  <span className="cm-deal-mark">Deal Comment</span>
                ))}
            </li>
          ))}
        </ul>
      )}
      {target && (
        <ConfirmDialog
          title="Comment 삭제"
          message="이 Comment를 삭제합니다. 삭제는 Deal History에 기록됩니다."
          confirmLabel="삭제"
          danger
          busy={remove.isPending}
          onConfirm={() => void confirmDelete()}
          onCancel={() => setTarget(null)}
        />
      )}
    </div>
  )
}
