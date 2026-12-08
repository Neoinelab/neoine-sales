import { useComments } from '../../../data/comments'
import { canMarkCommentsRead, type Viewer } from '../../../shared/model/permissions'
import type { DealDetail } from '../../../shared/model/types'
import { CommentComposer } from './CommentComposer'
import { CommentList } from './CommentList'
import './comments.css'

interface CommentsTabProps {
  deal: DealDetail
  me: Viewer | null
  focusComment?: boolean
  targetCommentId?: number
  /** "Action 보기": Actions 탭에서 그 Action의 상세 팝업을 연다. */
  onViewAction: (actionId: number) => void
}

export function CommentsTab({ deal, me, onViewAction, focusComment, targetCommentId }: CommentsTabProps) {
  const comments = useComments(deal.code)
  return (
    <div className="dd-page cm-section">
      <CommentList dealCode={deal.code} comments={comments} me={me} canMarkRead={me !== null && canMarkCommentsRead(me, deal.ownerId)} onViewAction={onViewAction} targetCommentId={targetCommentId} />
      {me !== null && <CommentComposer dealCode={deal.code} focus={focusComment ? 'inline' : undefined} />}
    </div>
  )
}
