import { Link } from 'react-router'
import type { CommentCount } from '../model/types'

function CommentCountLink({ to, unread, total }: CommentCount & { to: string }) {
  const label = `Comments 보기 (읽지 않은 ${unread}건 / 전체 ${total}건)`
  return (
    <Link to={to} className="comment-count-link" aria-label={label} title={label}>
      <span className={unread > 0 ? 'comment-count-unread' : undefined}>{unread}</span>
      <span>/{total}</span>
    </Link>
  )
}

export function CommentCell({ to, count, compose }: { to: string; count?: CommentCount; compose?: string | (() => void) }) {
  const icon = (
    <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M3 3.5h14v10H9l-4 3v-3H3z M7.5 8.5h5 M10 6v5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
  const label = 'Comment 추가'

  return (
    <div className="comment-cell-controls">
      {count ? <CommentCountLink to={to} {...count} /> : '—'}
      {typeof compose === 'string' && <Link to={compose} className="comment-compose-icon" aria-label={label} title={label}>{icon}</Link>}
      {typeof compose === 'function' && <button type="button" className="comment-compose-icon" aria-label={label} title={label} onClick={compose}>{icon}</button>}
    </div>
  )
}
