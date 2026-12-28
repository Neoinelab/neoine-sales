/** Risk(기한초과/미업데이트) 판정 순수 함수(A-0 계약, 구현은 A-1). 계획 6.3, R03/R04. */

import { FORECAST_LOST, FORECAST_WON, STATUS_CONTRACT_COMPLETED } from './constants'
import { datePart, daysBetween } from './dates'
import type { Risk } from './types'

export interface RiskInput {
  forecastKey: string
  statusKey: string
  /** Open인 Next Action의 Due Date 중 가장 이른 값. 없으면 null(기한초과 아님). */
  earliestOpenDue: string | null
  /** DealRow.lastUpdatedOn(YYYY-MM-DD): 모든 Action의 가장 최근 수행일, Action이 없으면 등록일. */
  lastUpdatedOn: string
}

/**
 * 규칙
 * - Forecast가 종결(`won`/`lost`)이면 항상 null.
 * - 기한초과: earliestOpenDue < 오늘(달력 날짜 비교). earliestOpenDue === 오늘은 기한초과 아님.
 * - 미업데이트: 오늘 - lastUpdatedOn의 달력 일수 >= staleDays(경고 기준, 기본 14). 기준-1일째는 정상, 기준일째부터 stale.
 * - 둘 다면 'overdue_stale'.
 * `now`는 오프셋 포함 ISO 문자열이며 '오늘'은 그 문자열이 나타내는 현지 달력 날짜다(clock.ts의 now()).
 */
export function computeRisk(input: RiskInput, now: string, staleDays: number): Risk {
  if (isClosedForecast(input.forecastKey)) return null
  const today = datePart(now)
  const overdue = input.earliestOpenDue !== null && input.earliestOpenDue < today
  const stale = input.statusKey !== STATUS_CONTRACT_COMPLETED && daysBetween(today, datePart(input.lastUpdatedOn)) >= staleDays
  if (overdue && stale) return 'overdue_stale'
  if (overdue) return 'overdue'
  return stale ? 'stale' : null
}

/** 행 단위 기한초과: Next Action이 Open이고 Due가 오늘보다 앞(달력 날짜 비교). */
export function isOverdueRow(status: string | null, dueDate: string | null, today: string): boolean {
  return status === 'open' && dueDate !== null && dueDate < today
}

/** Not Closed: Forecast가 Open(Won·Lost 아님)인데 Expected Close가 오늘(앱 시계)보다 앞이다. 서버 risk와 별도 표시(RK-R23). */
export function isNotClosed(forecastKey: string, revenueDate: string, today: string): boolean {
  return !isClosedForecast(forecastKey) && revenueDate < today
}

/** 종결(Won·Lost) Forecast인지. key 기준. */
export function isClosedForecast(forecastKey: string): boolean {
  return forecastKey === FORECAST_WON || forecastKey === FORECAST_LOST
}

/** Status 진입 후 경과 일수(달력 날짜 차, UTC 변환 없음). 당일 0, 미래(음수)는 0. */
export function statusDays(statusChangedOn: string, now: string): number {
  return Math.max(0, daysBetween(datePart(now), datePart(statusChangedOn)))
}
