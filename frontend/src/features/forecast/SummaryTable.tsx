import type { ForecastCell, ForecastColumn, ForecastSummary, ForecastSummaryRow } from '../../shared/model/types'
import { AMOUNT_LABEL } from '../../shared/model/money'
import { AmountText } from '../../shared/ui/AmountText'

function displayColumns(columns: ForecastColumn[]): { open: ForecastColumn[]; closed: ForecastColumn[] } {
  return {
    open: columns.filter((c) => c.outcome === 'open').reverse(),
    closed: [...columns.filter((c) => c.outcome === 'won'), ...columns.filter((c) => c.outcome === 'lost')],
  }
}

export function CellValue({ cell }: { cell: ForecastCell | undefined }) {
  if (!cell || cell.count === 0) return <span className="fc-zero">—</span>
  return (
    <>
      {cell.count}건 · <AmountText amount={cell.amount} />
    </>
  )
}

interface Props {
  summary: ForecastSummary
  selectedId: number | undefined
  /** 없으면 담당자 이름을 선택할 수 없는 텍스트로 그린다(스냅숏 모드). */
  onSelect?: (ownerId: number | undefined) => void
}

interface RowProps {
  row: ForecastSummaryRow
  open: ForecastColumn[]
  closed: ForecastColumn[]
  selected: boolean
  onSelect: (() => void) | undefined
}

function OwnerRow({ row, open, closed, selected, onSelect }: RowProps) {
  return (
    <tr className={onSelect && selected ? 'fc-selected' : undefined}>
      <th scope="row">
        {onSelect ? (
          <button type="button" className="fc-owner" aria-pressed={selected} onClick={onSelect}>
            {row.ownerName}
          </button>
        ) : (
          row.ownerName
        )}
      </th>
      {open.map((c) => (
        <td key={c.key} className="fc-num">
          <CellValue cell={row.cells[c.key]} />
        </td>
      ))}
      <td className="fc-num fc-total">
        <CellValue cell={row.total} />
      </td>
      {closed.map((c) => (
        <td key={c.key} className="fc-num">
          <CellValue cell={row.cells[c.key]} />
        </td>
      ))}
    </tr>
  )
}

export function SummaryTable({ summary, selectedId, onSelect }: Props) {
  const { open, closed } = displayColumns(summary.columns)
  const { totalRow } = summary
  return (
    // 가로 스크롤 영역은 키보드로 스크롤할 수 있어야 하므로 포커스를 받는다(WCAG 2.1.1).
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <div className="fc-scroll" tabIndex={0} role="region" aria-label="담당자별 Forecast 표 (가로 스크롤)">
      <table className="fc-table" aria-label="담당자별 Forecast 요약">
        <caption className="hint">셀 값: 건수 · {AMOUNT_LABEL}</caption>
        <thead>
          <tr>
            <th scope="col">담당자</th>
            {open.map((c) => (
              <th key={c.key} scope="col" className="fc-num">
                {c.name}
              </th>
            ))}
            <th scope="col" className="fc-num fc-total">
              Total(Open)
            </th>
            {closed.map((c) => (
              <th key={c.key} scope="col" className="fc-num">
                {c.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {summary.rows.map((row) => (
            <OwnerRow
              key={row.ownerId ?? 'none'}
              row={row}
              open={open}
              closed={closed}
              selected={row.ownerId === selectedId}
              onSelect={onSelect && (() => onSelect(row.ownerId === selectedId ? undefined : (row.ownerId ?? undefined)))}
            />
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">합계</th>
            {open.map((c) => (
              <td key={c.key} className="fc-num">
                <CellValue cell={totalRow.cells[c.key]} />
              </td>
            ))}
            <td className="fc-num fc-total">
              <CellValue cell={totalRow.total} />
            </td>
            {closed.map((c) => (
              <td key={c.key} className="fc-num">
                <CellValue cell={totalRow.cells[c.key]} />
              </td>
            ))}
          </tr>
        </tfoot>
      </table>
    </div>
  )
}
