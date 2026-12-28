import type { Risk } from '../model/types'
import './ui.css'

/** Risk 배지. 색만으로 구분하지 않도록 텍스트를 함께 둔다. null이면 아무것도 그리지 않는다. */
export function RiskBadge({ risk, notClosed = false }: { risk: Risk; notClosed?: boolean }) {
  if (!risk && !notClosed) return null
  return (
    <>
      {notClosed && <span className="badge risk-not-closed">Not Closed</span>}
      {(risk === 'overdue' || risk === 'overdue_stale') && <span className="badge risk-overdue">기한초과</span>}
      {(risk === 'stale' || risk === 'overdue_stale') && <span className="badge risk-stale">미업데이트</span>}
    </>
  )
}

/** 목록 행(tr)에 붙일 클래스. 우선순위 Not Closed(빨강) > 기한초과(노랑) > 미업데이트(주황). */
export function riskRowClass(risk: Risk, notClosed = false): string {
  if (notClosed) return 'risk-not-closed'
  if (risk === 'overdue' || risk === 'overdue_stale') return 'risk-overdue'
  if (risk === 'stale') return 'risk-stale'
  return ''
}
