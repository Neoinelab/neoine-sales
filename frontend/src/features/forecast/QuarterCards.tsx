import type { ForecastSummary } from '../../shared/model/types'
import { AmountText } from '../../shared/ui/AmountText'
import { periodLabel, type ForecastFilters } from './forecastParams'

export function QuarterCards({ summary, filters }: { summary: ForecastSummary; filters: ForecastFilters }) {
  const period = periodLabel(filters)
  const cards = [
    { key: 'open', label: 'Open 합계(단위:원)', ...summary.totalRow.total },
    ...(['won', 'lost'] as const).map((outcome) => {
      const tally = summary.columns.filter((column) => column.outcome === outcome).reduce(
        (sum, column) => {
          const cell = summary.totalRow.cells[column.key]
          return { count: sum.count + (cell?.count ?? 0), amount: sum.amount + (cell?.amount ?? 0) }
        },
        { count: 0, amount: 0 },
      )
      return { key: outcome, label: outcome === 'won' ? 'Won (별도, 단위:원)' : 'Lost (별도, 단위:원)', ...tally }
    }),
  ]
  return (
    <section className="fc-cards" aria-label={`${period} 요약`}>
      {cards.map(({ key, label, amount, count }) => (
        <div key={key} className={`fc-card fc-card-${key}`}>
          <h2>{label}</h2>
          <p className="fc-card-value"><AmountText amount={amount} /></p>
          <p className="hint">{period} · {count}건</p>
        </div>
      ))}
    </section>
  )
}
