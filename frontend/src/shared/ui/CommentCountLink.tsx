import { Link } from 'react-router'
import type { CommentCount } from '../model/types'

export function CommentCountLink({ to, unread, total }: CommentCount & { to: string }) {
  const label = `Comments 보기 (읽지 않은 ${unread}건 / 전체 ${total}건)`
  return (
    <Link to={to} className="comment-count-link" aria-label={label} title={label}>
      <span className={unread > 0 ? 'comment-count-unread' : undefined}>{unread}</span>
      <span>/{total}</span>
    </Link>
  )
}
