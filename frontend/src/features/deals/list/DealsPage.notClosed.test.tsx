import { readFileSync } from 'node:fs'
import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { gateway } from '../../../gateway'
import { USER_ID } from '../../../test/fake/seed/ids'
import { dealInput } from '../../../test/fake/testing'
import { ruleOf } from '../../../test/cssRule'
import { renderAt } from '../../../test/mockApp'
import { isoDay, rowOf } from './testHelpers'

const css = readFileSync('src/shared/ui/ui.css', 'utf8')

describe('Not Closed 표시', () => {
  // Open이고 Expected Close가 지난 Deal은 Not Closed 배지와 붉은 행 클래스를 보인다.
  // 테스트 코드: RK-091
  it('shows the Not Closed badge and row class for an open deal past its Expected Close', async () => {
    // given: Forecast가 Open이고 Expected Close가 어제인 Deal
    const { client } = await renderAt('/deals?q=지난마감 Open&year=all')
    await gateway.deals.create(dealInput(USER_ID.kim, { name: '지난마감 Open', revenueDate: isoDay(-1) }))

    // when: 목록을 다시 읽는다
    await client.invalidateQueries()

    // then: 이름 옆에 Not Closed 배지가 있고 행 클래스가 risk-not-closed다
    const row = await rowOf(/지난마감 Open/)
    expect(within(row).getByText('Not Closed')).toBeVisible()
    expect(row).toHaveClass('risk-not-closed')
  })

  // Expected Close가 오늘이거나 이후인 Open Deal에는 표시가 없다.
  // 테스트 코드: RK-092
  it('shows no Not Closed mark when Expected Close is today or later', async () => {
    // given: Expected Close가 오늘인 Deal과 내일인 Deal
    const { client } = await renderAt('/deals?q=마감경계&year=all')
    await gateway.deals.create(dealInput(USER_ID.kim, { name: '마감경계 오늘', revenueDate: isoDay(0) }))
    await gateway.deals.create(dealInput(USER_ID.kim, { name: '마감경계 내일', revenueDate: isoDay(1) }))

    // when: 목록을 다시 읽는다
    await client.invalidateQueries()

    // then: 두 행 모두 배지·클래스가 없다
    for (const name of [/마감경계 오늘/, /마감경계 내일/]) {
      const row = await rowOf(name)
      expect(within(row).queryByText('Not Closed')).not.toBeInTheDocument()
      expect(row).not.toHaveClass('risk-not-closed')
    }
  })

  // Won·Lost Deal은 Expected Close가 지났어도 표시가 없다.
  // 테스트 코드: RK-093
  it('shows no Not Closed mark on won and lost deals even when Expected Close has passed', async () => {
    // given: Expected Close가 과거인 시드 Won Deal(청명대학교 SSO/MFA)과 Lost Deal(새론병원 SSO)
    await renderAt('/deals?q=청명대학교 SSO&year=all')
    const won = await rowOf(/청명대학교 SSO\/MFA/)
    expect(within(won).queryByText('Not Closed')).not.toBeInTheDocument()
    expect(won).not.toHaveClass('risk-not-closed')

    // when: Lost Deal을 연다
    const { client } = await renderAt('/deals?q=새론병원 SSO&year=all')
    await client.invalidateQueries()

    // then: 둘 다 표시가 없다
    const lost = await rowOf(/새론병원 SSO/)
    expect(within(lost).queryByText('Not Closed')).not.toBeInTheDocument()
    expect(lost).not.toHaveClass('risk-not-closed')
  })

  // Not Closed는 기한초과·미업데이트와 함께 이 순서로 붙고 행 클래스는 Not Closed가 우선이다.
  // 테스트 코드: RK-094
  it('shows all three badges in order and prefers the Not Closed row class', async () => {
    // given: 기한초과이면서 미업데이트인 시드 Deal(하늘카드 AD 보안 강화)의 Expected Close를 과거로 옮긴다
    const { client } = await renderAt('/deals?q=하늘카드 AD 보안 강화&year=all')
    const code = (await gateway.deals.list({ keyword: '하늘카드 AD 보안 강화', limit: 5 })).items[0]?.code ?? ''
    await gateway.deals.update(code, { revenueDate: isoDay(-3) })

    // when: 목록을 다시 읽는다
    await client.invalidateQueries()

    // then: Not Closed → 기한초과 → 미업데이트 순서로 배지가 있고 행 클래스는 risk-not-closed다
    const row = await rowOf(/하늘카드 AD 보안 강화/)
    await waitFor(() => expect(within(row).getByText('Not Closed')).toBeVisible())
    const labels = ['Not Closed', '기한초과', '미업데이트']
    const texts = Array.from(row.querySelectorAll('.deal-name .badge')).map((el) => el.textContent)
    expect(texts).toEqual(labels)
    expect(row).toHaveClass('risk-not-closed')
    expect(row).not.toHaveClass('risk-overdue')
    expect(row).not.toHaveClass('risk-stale')
  })

  // 범례에 Not Closed 줄이 있고 세 배지는 서로 다른 색 변수를 쓴다.
  // 테스트 코드: RK-095
  it('lists Not Closed in the legend and colors the badges yellow, orange and red', async () => {
    // given: Deals 목록
    await renderAt('/deals?year=all')

    // when: 범례를 읽는다
    const legend = await screen.findByRole('list', { name: 'Risk 범례' })

    // then: Not Closed 배지와 설명이 있다
    expect(within(legend).getByText('Not Closed')).toHaveClass('risk-not-closed')
    expect(within(legend).getByText('Open인데 Expected Close가 지났습니다')).toBeVisible()
    // then: 기한초과 노랑(warn), 미업데이트 주황(orange), Not Closed 빨강(bad)
    expect(ruleOf(css, '.badge.risk-overdue')).toContain('--ui-warn-bg')
    expect(ruleOf(css, '.badge.risk-stale')).toContain('--ui-orange-bg')
    expect(ruleOf(css, '.badge.risk-not-closed')).toContain('--ui-bad-bg')
    expect(ruleOf(css, 'tr.risk-not-closed > td')).toContain('--risk-not-closed')
  })
})
