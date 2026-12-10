import { useToday } from '../../../data/today'
import { canEditAction, canMarkCommentsRead, type Viewer } from '../../../shared/model/permissions'
import { isOverdueRow } from '../../../shared/model/risk'
import type { ActionSortKey, CommentCount, DealAction, DealDetail, NextActionStatus } from '../../../shared/model/types'
import { CommentCell } from '../../../shared/ui/CommentCell'
import { RiskBadge } from '../../../shared/ui/RiskBadge'
import { SortableHeader } from '../../../shared/ui/SortableHeader'
import type { ActionSortState } from './actionSort'
import type { ActionUpdateInput } from '../../../shared/model/inputs'
import { ActionInlineField } from './ActionInlineField'
import { NextActionStatusCell } from './NextActionStatusCell'
import './detail.css'

interface ActionTableProps {
  actions: DealAction[]
  deal: DealDetail
  canEdit: boolean
  me: Viewer | null
  sort: ActionSortState
  onSort: (key: ActionSortKey) => void
  onOpen: (action: DealAction) => void
  /** 없으면 상태 변경 버튼을 보이지 않는다. */
  onChangeStatus?: (action: DealAction, status: NextActionStatus) => void
  statusBusy?: boolean
  commentCounts?: Readonly<Record<number, CommentCount>>
  onComposeComment?: (action: DealAction) => void
  onSave?: (action: DealAction, patch: Partial<ActionUpdateInput>) => Promise<void>
  saving?: boolean
}

/** 서버 risk가 기한초과이고, 이 행의 Next Action이 Open이며 Due가 앱 시계의 오늘보다 앞이면 true. */
function isOverdueAction(action: DealAction, deal: DealDetail, today: string): boolean {
  if (deal.risk !== 'overdue' && deal.risk !== 'overdue_stale') return false
  return isOverdueRow(action.nextActionStatus, action.dueDate, today)
}

const noop = () => undefined

export function ActionTable({ actions, deal, canEdit, me, sort, onSort, onOpen, onChangeStatus, statusBusy = false, commentCounts, onComposeComment, onSave, saving = false }: ActionTableProps) {
  const header = (label: string, key: ActionSortKey) => (
    <SortableHeader label={label} active={sort.sort === key} order={sort.order} onSort={() => onSort(key)} />
  )
  const { today } = useToday()
  const mayEdit = canEdit && me !== null && canEditAction(me, deal.ownerId)
  const canAcknowledge = me !== null && canMarkCommentsRead(me, deal.ownerId)
  return (
    <div className="dd-scroll dd-action-scroll">
      <table className="dd-table dd-action-table" aria-label="Action 목록">
        <thead>
          <tr>
            {header('수행일', 'actedAt')}
            {header('유형', 'type')}
            <SortableHeader label="진행사항" active={false} order={sort.order} />
            <SortableHeader label="Next Action" active={false} order={sort.order} />
            {header('Due Date', 'dueDate')}
            {header('상태', 'nextActionStatus')}
            <SortableHeader label="Comments" active={false} order={sort.order} />
          </tr>
        </thead>
        <tbody>
          {actions.map((a) => (
            <tr key={a.id} className="dd-action-row">
              <td className="dd-col-short">
                <a href={`?tab=actions&action=${a.id}`} onClick={(event) => { event.preventDefault(); onOpen(a) }}>{a.actedOn}</a>
              </td>
              <td className="dd-col-short">{a.type}</td>
              <td className="dd-col-long">
                {onSave ? <ActionInlineField action={a} field="progress" canEdit={mayEdit} saving={saving} onSave={(patch) => onSave(a, patch)} /> : (a.progress ?? '—')}
              </td>
              <td className="dd-col-long" id={`next-action-${a.id}`}>
                {onSave ? <ActionInlineField action={a} field="nextAction" canEdit={mayEdit} saving={saving} onSave={(patch) => onSave(a, patch)} /> : (a.nextAction ?? '—')}
              </td>
              <td className="dd-col-short">
                <div className="dd-row">
                  {onSave ? <ActionInlineField action={a} field="dueDate" canEdit={mayEdit} saving={saving} onSave={(patch) => onSave(a, patch)} /> : <span>{a.dueDate ?? '—'}</span>}
                  {isOverdueAction(a, deal, today) && <RiskBadge risk="overdue" />}
                </div>
              </td>
              <td className="dd-col-short">
                <NextActionStatusCell action={a} surface="table" canChange={mayEdit && onChangeStatus !== undefined} busy={statusBusy} describedBy={`next-action-${a.id}`} onChange={onChangeStatus ?? noop} />
              </td>
              <td className="dd-col-short">
                <CommentCell
                  to="?tab=comments"
                  count={commentCounts && {
                    unread: canAcknowledge ? commentCounts[a.id]?.unread ?? 0 : 0,
                    total: commentCounts[a.id]?.total ?? 0,
                  }}
                  compose={onComposeComment ? () => onComposeComment(a) : undefined}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
