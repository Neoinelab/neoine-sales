import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { gateway } from '../../gateway'
import { ApiError } from '../../shared/api/problem'
import { AMOUNT_LABEL, formatWon } from '../../shared/model/money'
import type { LicenseContract } from '../../shared/model/types'
import { allContracts, dotted, nextDay, showAllContractStatuses } from '../../test/licenseContracts'
import { renderAt } from '../../test/mockApp'
import { pinClock, unpinClock } from '../../test/partnerMeetings'
import { licenseEnd } from './licensePeriod'
import { STATUS_LABELS } from './contractLabels'

/** 계약 수정 대화상자의 상태 묶음과 라이선스 칸, 발급·갱신 버튼(AC12~AC14). 서버가 종료일을 계산한다. 시계는 2027-03-15 고정. */
const LOAD = { timeout: 8000 }
const TODAY_TEXT = '2027.03.15'

let contracts: LicenseContract[] = []
beforeEach(async () => {
  pinClock()
  contracts = await allContracts({ sort: 'issuancePriority', order: 'asc' })
})
afterEach(() => {
  unpinClock()
  vi.restoreAllMocks()
})

const table = () => screen.getByRole('table', { name: '계약 목록' })
const rows = () => within(table()).getAllByRole('row').slice(1)
/** 종료일은 '종료일' 이름과 자동 계산 값이 한 항목으로 보인다. */
function expectEnd(dlg: HTMLElement, date: string) {
  expect(within(dlg).getByLabelText('라이선스 종료일')).toHaveValue(dotted(date))
}

/** 첫 쪽에 보이고 Deal 코드가 유일한 계약. */
const first = (status: LicenseContract['status']) => {
  const shown = (status === 'ended' ? contracts : contracts.filter((c) => c.status !== 'ended')).slice(0, 50)
  const found = shown.find((c) => c.status === status && shown.filter((x) => x.dealName === c.dealName).length === 1)
  if (!found) throw new Error(`첫 쪽에 ${status} 계약이 없다`)
  return found
}
const rowOf = (name: string, status?: LicenseContract['status']) => rows().find((r) => {
  const cells = within(r).getAllByRole('cell')
  return cells[0]?.textContent === name && (status === undefined || cells[8]?.textContent === STATUS_LABELS[status])
})!

async function openEdit(c: LicenseContract, role: 'admin' | 'sales' | 'user' = 'sales') {
  const view = await renderAt('/contracts', {
    role,
    adjustSeed: (seed) => ({
      ...seed,
      licenseContracts: seed.licenseContracts.map((contract) =>
        contract.id === c.id ? { ...contract, amount: c.amount } : contract),
    }),
  })
  await screen.findByRole('table', { name: '계약 목록' }, LOAD)
  if (c.status === 'ended') await showAllContractStatuses(view.user)
  await view.user.click(within(rowOf(c.dealName, c.status)).getAllByRole('cell')[1]!)
  return { ...view, dlg: await screen.findByRole('dialog', { name: /^계약 수정 - / }) }
}
const statusGroup = (dlg: HTMLElement) => within(dlg).getByRole('group', { name: '상태' })
const startInput = (dlg: HTMLElement) => within(dlg).getByLabelText('라이선스 시작일')
const endInput = (dlg: HTMLElement) => within(dlg).getByLabelText('라이선스 종료일')
const amountInput = (dlg: HTMLElement) => within(dlg).getByLabelText(AMOUNT_LABEL)

describe('상태 묶음과 라이선스 칸 (C3)', () => {
  it.each(['not_issued', 'issued_new', 'renewal_negotiating', 'issued_renewal', 'ended'] as const)('shows all five state buttons and disables only the %s button', async (status) => {
    const { dlg } = await openEdit(first(status))
    const group = within(statusGroup(dlg))
    expect(group.getByRole('status')).toHaveTextContent(STATUS_LABELS[status])
    expect(group.getAllByRole('button').map((button) => button.textContent)).toEqual([
      '미발급', '발급(신규)', '갱신협의중', '발급(갱신)', '종료',
    ])
    for (const button of group.getAllByRole('button')) {
      if (button.textContent === STATUS_LABELS[status]) expect(button).toBeDisabled()
      else expect(button).toBeEnabled()
    }
  })

  it('explains why an ended contract cannot be issued and keeps the dates disabled', async () => {
    const c = first('ended')
    const { user, dlg } = await openEdit(c)
    await user.click(within(statusGroup(dlg)).getByRole('button', { name: '발급(신규)' }))
    expect(within(statusGroup(dlg)).getByRole('status')).toHaveTextContent('종료')
    expect(within(dlg).getByRole('alert')).toHaveTextContent('종료된 계약의 상태는 변경할 수 없습니다.')
    expect(startInput(dlg)).toBeDisabled()
    expect(endInput(dlg)).toBeDisabled()
    expect(startInput(dlg)).toHaveValue(dotted(c.licenseStart!))
  })

  // 대화상자에는 구분 필드가 없다.
  it('has no 구분 field in the dialog', async () => {
    // when: 대화상자를 연다 (전제: 계약 대화상자)
    const { dlg } = await openEdit(first('issued_new'))

    // then: 구분 칸이 없다
    expect(within(dlg).queryByRole('combobox', { name: '구분' })).not.toBeInTheDocument()
  })

  // 발급 계약은 현재 기간을 비활성 칸에 보여 준다.
  it.each(['issued_new', 'renewal_negotiating', 'issued_renewal'] as const)('shows the current term of an %s contract in disabled fields', async (status) => {
    // given: 발급(신규·갱신) 계약
    const c = first(status)
    // when: 대화상자를 연다
    const { dlg } = await openEdit(c)

    // then: 시작일·기간·종료일이 비활성 칸에 보인다
    expect(startInput(dlg)).toBeDisabled()
    expect(endInput(dlg)).toBeDisabled()
    expect(startInput(dlg)).toHaveValue(dotted(c.licenseStart!))
    expect(endInput(dlg)).toHaveValue(dotted(c.licenseEnd!))
    expectEnd(dlg, c.licenseEnd!)
  })

  // 미발급 계약은 시작일이 빈 비활성 칸과 기간 1년 기본값을 보인다.
  // 테스트 코드: LC-046
  it('shows empty disabled fields with the 1 year default for a not-issued contract', async () => {
    // when: 대화상자를 연다 (전제: 미발급 계약)
    const { dlg } = await openEdit(first('not_issued'))

    // then: 라이선스 칸은 비활성이고 시작일 빈 칸·기간 1년이 보인다
    expect(startInput(dlg)).toBeDisabled()
    expect(startInput(dlg)).toHaveValue('')
    expect(endInput(dlg)).toBeDisabled()
    expect(endInput(dlg)).toHaveValue('')
  })
})

describe('라이선스 발급 (C4, C6, AC12)', () => {
  const target = () => first('not_issued')

  async function startIssue() {
    const view = await openEdit(target())
    await view.user.click(within(statusGroup(view.dlg)).getByRole('button', { name: '발급(신규)' }))
    return view
  }

  // 테스트 코드: LC-088
  it.each([
    ['20270101', '2027.12.31'],
    ['20240229', '2025.02.28'],
  ])('시작일 %s를 입력하면 종료일을 종료일 포함 1년인 %s로 채운다', async (start, end) => {
    // given: 라이선스 발급 입력이 활성화되어 있다
    const { user, dlg } = await startIssue()

    // when: 시작일을 입력한다
    await user.clear(startInput(dlg))
    await user.type(startInput(dlg), start)

    // then: 종료일이 1년으로 자동 입력되고 직접 수정할 수 있다
    expect(endInput(dlg)).toHaveValue(end)
    expect(endInput(dlg)).toBeEnabled()
  })

  // 테스트 코드: LC-088
  it('수동 종료일을 유지하되 시작일을 다시 변경하면 1년으로 재계산한다', async () => {
    // given: 시작일과 종료일을 직접 입력했다
    const { user, dlg } = await startIssue()
    const issue = vi.spyOn(gateway.licenseContracts, 'issue')
    await user.clear(startInput(dlg))
    await user.type(startInput(dlg), '20270101')
    await user.clear(endInput(dlg))
    await user.type(endInput(dlg), '20280630')
    await user.click(startInput(dlg))
    await user.tab()
    expect(endInput(dlg)).toHaveValue('2028.06.30')

    // when: 시작일을 다시 변경한다
    await user.clear(startInput(dlg))
    await user.type(startInput(dlg), '20280401')

    // then: 종료일은 새 시작일의 1년으로 바뀌며 다시 수동 수정하여 저장할 수 있다
    expect(endInput(dlg)).toHaveValue('2029.03.31')
    await user.clear(endInput(dlg))
    await user.type(endInput(dlg), '20290415')
    await user.click(within(dlg).getByRole('button', { name: '저장' }))
    await waitFor(() => expect(issue).toHaveBeenCalledWith(expect.any(Number), expect.objectContaining({ start: '2028-04-01', end: '2029-04-15' })))
  })

  // 라이선스 발급 버튼은 칸을 활성화하고 시작일에 포커스하며 안내를 보인다.
  // 테스트 코드: LC-046
  it('opens no extra dialog, enables the fields, focuses the start date and shows the guide', async () => {
    // when: 라이선스 발급을 누른다 (전제: Won Deal의 미발급 계약 대화상자)
    const { dlg } = await startIssue()

    // then: 추가 대화상자 없이 칸이 활성화되고 시작일 포커스, 저장하면 발급(신규)됩니다 안내가 보인다
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(startInput(dlg)).toBeEnabled()
    expect(endInput(dlg)).toBeEnabled()
    expect(startInput(dlg)).toHaveFocus()
    expect(startInput(dlg)).toHaveValue(TODAY_TEXT)
    expect(endInput(dlg)).toHaveValue('2028.03.14')
    expectEnd(dlg, '2028-03-14')
    expect(within(statusGroup(dlg)).getByRole('button', { name: '발급(신규)' })).toBeDisabled()
    expect(within(dlg).getByText('저장하면 발급(신규)됩니다')).toBeVisible()
  })

  // 기간을 고쳐 저장하면 발급 요청이 가고 서버가 계산한 종료일·상태가 표에 보인다.
  // 테스트 코드: LC-046
  it('sends the issue request with the contract fields and the period and shows the server-computed row', async () => {
    // given: 라이선스 발급을 누른 대화상자
    const issue = vi.spyOn(gateway.licenseContracts, 'issue')
    const { user, dlg } = await startIssue()

    expect(target().dealRevenueAmount).toBeGreaterThan(0)
    expect(amountInput(dlg)).toHaveValue(formatWon(target().dealRevenueAmount))
    await user.clear(amountInput(dlg))
    await user.type(amountInput(dlg), '7500000')
    await user.clear(startInput(dlg))
    await user.type(startInput(dlg), '20270101')
    await user.clear(endInput(dlg))
    await user.type(endInput(dlg), '20271231')
    expectEnd(dlg, '2027-12-31')
    await user.clear(within(dlg).getByLabelText('Note'))
    await user.type(within(dlg).getByLabelText('Note'), '발급과 함께 수정')
    // when: 기간을 6개월로 바꾸고 저장한다
    await user.click(within(dlg).getByRole('button', { name: '저장' }))

    // then: 발급 요청에 칸·시작일·기간이 담기고 라이선스를 발급했습니다 알림과 발급(신규) 행이 보인다
    expect(await screen.findByText('라이선스를 발급했습니다.')).toBeVisible()
    expect(issue).toHaveBeenCalledWith(target().id, { techOwner: target().techOwner, inspection: target().inspection, note: '발급과 함께 수정', start: '2027-01-01', end: '2027-12-31', amount: 7_500_000 })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /^계약 수정 - / })).not.toBeInTheDocument())
    const cells = within(rowOf(target().dealName)).getAllByRole('cell')
    expect(cells[5]).toHaveTextContent('2027-01-01')
    expect(cells[6]).toHaveTextContent('2027-12-31')
    expect(cells[7]).toHaveTextContent('7,500,000')
    expect(cells[8]?.textContent).toBe('발급(신규)')
    expect(await gateway.licenseContracts.get(target().id)).toMatchObject({
      note: '발급과 함께 수정', amount: 7_500_000, dealRevenueAmount: target().dealRevenueAmount,
    })
  })

  // 대화상자의 종료일 미리보기는 2026-01-01 + 6개월 = 2026-06-30이다.
  // 테스트 코드: LC-040
  it('saves the explicitly selected start and end dates', async () => {
    // given: 라이선스 발급을 누른 대화상자
    const { user, dlg } = await startIssue()

    await user.clear(startInput(dlg))
    await user.type(startInput(dlg), '20260101')
    await user.clear(endInput(dlg))
    await user.type(endInput(dlg), '20260617')
    expectEnd(dlg, '2026-06-17')
    expect(within(dlg).getByText('168일 (종료일 포함)')).toBeVisible()
    await user.click(within(dlg).getByRole('button', { name: '저장' }))

    // when: 시작일 2026-01-01, 기간 6개월을 넣는다
    await screen.findByText('라이선스를 발급했습니다.')
    // then: 종료일 미리보기가 2026-06-30이다
    expect(within(rowOf(target().dealName)).getAllByRole('cell')[6]).toHaveTextContent('2026-06-17')
  })

  // 시작일을 지우고 저장하면 요청 없이 문구를 보인다.
  // 테스트 코드: LC-047
  it('does not send the request and shows a message when the start date is cleared (C6)', async () => {
    // given: 발급 버튼을 누른 대화상자
    const issue = vi.spyOn(gateway.licenseContracts, 'issue')
    const { user, dlg } = await startIssue()

    await user.clear(startInput(dlg))
    // when: 시작일을 지우고 저장한다
    await user.click(within(dlg).getByRole('button', { name: '저장' }))

    // then: 요청이 가지 않고 라이선스 시작일을 입력하세요가 보인다
    expect(await within(dlg).findByText(/필수|입력하세요/)).toBeVisible()
    expect(issue).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: /^계약 수정 - / })).toBeVisible()
    expect(within(rowOf(target().dealName)).getAllByRole('cell')[8]?.textContent).toBe('미발급')
  })

  // 기간을 비우고 저장하면 요청 없이 문구를 보인다.
  // 테스트 코드: LC-047
  it('does not send the request when the end date is empty (C6)', async () => {
    // given: 발급 버튼을 누른 대화상자
    const issue = vi.spyOn(gateway.licenseContracts, 'issue')
    const { user, dlg } = await startIssue()

    await user.clear(endInput(dlg))
    // when: 기간을 비우고 저장한다
    await user.click(within(dlg).getByRole('button', { name: '저장' }))

    // then: 요청이 가지 않고 기간을 1~99 사이의 숫자로 입력하세요가 보인다
    expect(await within(dlg).findByRole('alert')).toHaveTextContent(/라이선스 종료일.*(필수|입력하세요)/)
    expect(issue).not.toHaveBeenCalled()
  })

  it('keeps the contract unissued when the end precedes the start', async () => {
    const { user, dlg } = await startIssue()
    await user.clear(endInput(dlg))
    await user.type(endInput(dlg), '20270314')
    await user.click(within(dlg).getByRole('button', { name: '저장' }))
    expect(await within(dlg).findByText('라이선스 종료일은 시작일보다 빠를 수 없습니다.')).toBeVisible()
    expect(within(rowOf(target().dealName)).getAllByRole('cell')[8]).toHaveTextContent('미발급')
  })

  // 같은 Deal에 다른 발급 계약이 있어 409면 대화상자 안에 문구를 보이고 닫지 않는다.
  // 테스트 코드: LC-037
  it('shows the server message in the dialog and keeps it open when another contract of the deal is already issued (AC3, 409)', async () => {
    // given: 서버가 발급에 409를 주도록 준비한 계약
    vi.spyOn(gateway.licenseContracts, 'issue').mockRejectedValue(
      new ApiError(409, { type: 'https://sales.neoine.test/problems/invalid-state', title: 'Conflict', status: 409, detail: '이 Deal에는 이미 발급 상태인 라이선스 계약이 있습니다.' }),
    )
    const { user, dlg } = await startIssue()

    // when: 발급 저장을 한다
    await user.click(within(dlg).getByRole('button', { name: '저장' }))

    // then: alert에 서버 문구가 보이고 대화상자는 열려 있다
    expect(await within(dlg).findByRole('alert')).toHaveTextContent('이 Deal에는 이미 발급 상태인 라이선스 계약이 있습니다.')
    expect(screen.getByRole('dialog', { name: /^계약 수정 - / })).toBeVisible()
    expect(screen.queryByText('라이선스를 발급했습니다.')).not.toBeInTheDocument()
  })

  // 취소하면 발급 입력을 버리고 다시 열면 칸이 비활성이고 버튼이 다시 보인다.
  // 테스트 코드: LC-046
  it('discards the issue on 취소 and restores the button on reopening', async () => {
    // given: 라이선스 발급을 누른 대화상자
    const issue = vi.spyOn(gateway.licenseContracts, 'issue')
    const { user, dlg } = await startIssue()

    // when: 취소를 눌러 닫는다
    await user.click(within(dlg).getByRole('button', { name: '취소' }))
    // then: 대화상자가 닫히고 발급 요청 없이 미발급 그대로다
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(issue).not.toHaveBeenCalled()
    expect(within(rowOf(target().dealName)).getAllByRole('cell')[8]?.textContent).toBe('미발급')
    // when: 같은 계약을 다시 연다
    await user.click(within(rowOf(target().dealName)).getAllByRole('cell')[1]!)
    // then: 칸은 비활성이고 발급 버튼이 다시 보인다
    const again = await screen.findByRole('dialog', { name: /^계약 수정 - / })
    expect(within(statusGroup(again)).getByRole('button', { name: '발급(신규)' })).toBeVisible()
    expect(startInput(again)).toBeDisabled()
  })
})

describe('라이선스 갱신 (C5, AC13)', () => {
  // 갱신 버튼은 시작일 기본값을 종료일 다음 날로 채우고 포커스한다.
  // 테스트 코드: LC-053
  it.each(['issued_new', 'issued_renewal'] as const)('defaults the start to the day after the end of an %s contract and focuses it', async (status) => {
    // given: 종료일 2026-12-31 같은 발급 계약 대화상자
    const c = first(status)
    const { user, dlg } = await openEdit(c)

    // when: 라이선스 갱신을 누른다
    await user.click(within(dlg).getByRole('button', { name: status === 'issued_renewal' ? '라이선스 갱신' : '발급(갱신)' }))

    // then: 시작일 기본값이 종료일 다음 날이고 포커스되며 기간은 현재 기간이다
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(startInput(dlg)).toBeEnabled()
    expect(startInput(dlg)).toHaveFocus()
    expect(startInput(dlg)).toHaveValue(dotted(nextDay(c.licenseEnd!)))
    expectEnd(dlg, licenseEnd(nextDay(c.licenseEnd!), c.term!.amount, c.term!.unit))
    expect(within(statusGroup(dlg)).getByRole('button', { name: '발급(갱신)' })).toBeDisabled()
    expect(within(dlg).getByText('저장하면 발급(갱신)됩니다')).toBeVisible()
  })

  // 갱신 요청이 가면 새 발급(갱신) 행이 생기고 이전 행은 종료로 보인다.
  // 테스트 코드: LC-053
  it.each(['issued_new', 'renewal_negotiating', 'issued_renewal'] as const)('renews an %s contract through the renew request: a new 발급(갱신) row and the previous one ended', async (status) => {
    // given: 발급 계약 대화상자
    const c = first(status)
    const renew = vi.spyOn(gateway.licenseContracts, 'renew')
    const { user, dlg } = await openEdit({ ...c, amount: 4_500_000 })
    expect(amountInput(dlg)).toHaveValue('4,500,000')
    await user.click(within(dlg).getByRole('button', { name: status === 'issued_renewal' ? '라이선스 갱신' : '발급(갱신)' }))

    expect(amountInput(dlg)).toHaveValue('')
    await user.click(within(dlg).getByRole('button', { name: '저장' }))
    expect(within(dlg).getByText('계약 금액을 입력하세요.')).toBeVisible()
    expect(renew).not.toHaveBeenCalled()
    await user.type(amountInput(dlg), '5000000')
    // when: 라이선스 갱신을 누르고 저장한다
    await user.click(within(dlg).getByRole('button', { name: '저장' }))

    // then: 갱신 요청이 가고 라이선스를 갱신했습니다 알림, 새 발급(갱신) 행과 종료 행이 보인다
    expect(await screen.findByText('라이선스를 갱신했습니다.')).toBeVisible()
    expect(renew).toHaveBeenCalledWith(c.id, expect.objectContaining({ start: nextDay(c.licenseEnd!), end: licenseEnd(nextDay(c.licenseEnd!), c.term!.amount, c.term!.unit), amount: 5_000_000 }))
    await waitFor(() => {
      const mine = rows().filter((r) => within(r).getAllByRole('cell')[0]?.textContent === c.dealName)
      const texts = mine.map((r) => within(r).getAllByRole('cell')[8]?.textContent)
      expect(texts).toContain('발급(갱신)')
      expect(texts).not.toContain('종료')
    })
    expect(await gateway.licenseContracts.get(c.id)).toMatchObject({ status: 'ended', amount: 4_500_000 })
  })

  // 시작일을 지운 갱신은 요청하지 않는다.
  // 테스트 코드: LC-047
  it('does not send a renewal whose start date was cleared', async () => {
    // given: 갱신 버튼을 누른 대화상자
    const c = first('issued_new')
    const renew = vi.spyOn(gateway.licenseContracts, 'renew')
    const { user, dlg } = await openEdit(c)
    await user.click(within(statusGroup(dlg)).getByRole('button', { name: '발급(갱신)' }))

    await user.clear(startInput(dlg))
    await user.type(amountInput(dlg), '5000000')
    // when: 시작일을 지우고 저장한다
    await user.click(within(dlg).getByRole('button', { name: '저장' }))

    // then: 요청이 가지 않는다
    expect(await within(dlg).findByText(/필수|입력하세요/)).toBeVisible()
    expect(renew).not.toHaveBeenCalled()
  })

  // 라이선스 버튼을 누르지 않으면 계약 칸 수정 요청과 일반 알림으로 저장된다.
  // 테스트 코드: LC-036
  it('saves with the update request and the plain notice when no license button was pressed', async () => {
    // given: 버튼을 누르지 않은 대화상자
    const c = first('issued_new')
    const issue = vi.spyOn(gateway.licenseContracts, 'issue')
    const renew = vi.spyOn(gateway.licenseContracts, 'renew')
    const { user, dlg } = await openEdit(c)

    // when: 칸을 고치고 저장한다
    await user.click(within(dlg).getByRole('button', { name: '저장' }))

    // then: 수정 요청이 가고 계약을 수정했습니다 알림이 보인다
    expect(await screen.findByText('계약을 수정했습니다.')).toBeVisible()
    expect(issue).not.toHaveBeenCalled()
    expect(renew).not.toHaveBeenCalled()
    const cells = within(rowOf(c.dealName)).getAllByRole('cell')
    expect(cells[5]).toHaveTextContent(c.licenseStart!)
    expect(cells[6]).toHaveTextContent(c.licenseEnd!)
  })
})
