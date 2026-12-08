import { useComments } from '../../../data/comments'
import { canMarkCommentsRead, type Viewer } from '../../../shared/model/permissions'
import type { DealAction, DealDetail } from '../../../shared/model/types'
import { CommentComposer } from './CommentComposer'
import { CommentList } from './CommentList'
import './comments.css'

interface ActionCommentsProps {
  deal: DealDetail
  action: DealAction
  me: Viewer | null
  focusComment?: boolean
}

export function ActionComments({ deal, action, me, focusComment }: ActionCommentsProps) {
  const comments = useComments(deal.code, action.id)
  return (
    <section className="cm-section" aria-label="Action Comment">
      <h3>{comments.data ? `Comment (${comments.data.length})` : 'Comment'}</h3>
      <CommentList dealCode={deal.code} comments={comments} me={me} canMarkRead={me !== null && canMarkCommentsRead(me, deal.ownerId)} />
      {me !== null && <CommentComposer dealCode={deal.code} actionId={action.id} focus={focusComment ? 'modal' : undefined} />}
    </section>
  )
}
