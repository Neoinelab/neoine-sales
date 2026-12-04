import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { gateway } from '../../gateway'
import type { LicenseContract } from '../../shared/model/types'
import { allContracts, showAllContractStatuses } from '../../test/licenseContracts'
import { renderAt } from '../../test/mockApp'
import { pinClock, unpinClock } from '../../test/partnerMeetings'

/** 계약 종료와 admin 삭제. 자동 종료는 없다. 시계는 2027-03-15 고정. */
const LOAD = { timeout: 8000 }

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
const first = (status: LicenseContract['status']) => {
  const shown = contracts.slice(0, 50)
  const found = shown.find((c) => c.status === status && contracts.filter((x) => x.dealName === c.dealName).length === 1)
  if (!found) throw new Error(`첫 쪽에 ${status} 계약이 없다`)
  return found
}
const rowOf = (code: string) => rows().find((r) => within(r).getAllByRole('cell')[0]?.textContent === code)

async function openEdit(c: LicenseContract, role: 'admin' | 'sales' | 'user' = 'sales') {
  const view = await renderAt('/contracts', { role })
  await screen.findByRole('table', { name: '계약 목록' }, LOAD)
  if (c.status === 'ended') await showAllContractStatuses(view.user)
  await view.user.click(within(rowOf(c.dealName)!).getAllByRole('cell')[1]!)
  return { ...view, dlg: await screen.findByRole('dialog', { name: `계약 수정 - ${c.dealName}` }) }
}
const statusGroup = (dlg: HTMLElement) => within(dlg).getByRole('group', { name: '상태' })

describe('갱신협의중 상태', () => {
  it.each(['issued_new', 'issued_renewal'] as const)('changes %s to 갱신협의중 without replacing the contract or its dates', async (status) => {
    const c = first(status)
    const { user, dlg } = await openEdit(c)
    const start = within(dlg).getByLabelText('라이선스 시작일')
    const end = within(dlg).getByLabelText('라이선스 종료일')
    const note = within(dlg).getByLabelText('Note')
    await user.clear(note)
    await user.type(note, '협의 메모 초안')
    const dates = [c.licenseStart?.replaceAll('-', '.'), c.licenseEnd?.replaceAll('-', '.')]

    await user.click(within(statusGroup(dlg)).getByRole('button', { name: '갱신협의중' }))

    expect(within(statusGroup(dlg)).getByRole('status')).toHaveTextContent('갱신협의중')
    expect(start).toHaveValue(dates[0])
    expect(end).toHaveValue(dates[1])
    expect(start).toBeDisabled()
    expect(end).toBeDisabled()
    expect(note).toHaveValue('협의 메모 초안')
    expect(within(statusGroup(dlg)).getByRole('button', { name: '발급(갱신)' })).toBeEnabled()
    expect(await gateway.licenseContracts.get(c.id)).toMatchObject({ status, note: c.note })
    expect(rowOf(c.dealName)).not.toHaveTextContent('갱신협의중')

    await user.click(within(dlg).getByRole('button', { name: '저장' }))
    await waitFor(() => expect(dlg).not.toBeInTheDocument())
    expect(await gateway.licenseContracts.get(c.id)).toMatchObject({
      status: 'renewal_negotiating', note: '협의 메모 초안', licenseStart: c.licenseStart, licenseEnd: c.licenseEnd, amount: c.amount,
    })
    await waitFor(() => expect(rowOf(c.dealName)).toHaveTextContent('갱신협의중'))
  })

  it.each([
    { button: '갱신협의중', label: '갱신협의중' },
    { button: '종료', label: '종료' },
  ])('discards the $label draft when cancelling the edit dialog', async ({ button, label }) => {
    const c = first('issued_new')
    const { user, dlg } = await openEdit(c)
    await user.click(within(statusGroup(dlg)).getByRole('button', { name: button }))
    if (label === '종료') {
      const confirmation = await screen.findByRole('dialog', { name: '계약 종료 확인' })
      await user.click(within(confirmation).getByRole('button', { name: '종료' }))
    }
    expect(within(statusGroup(dlg)).getByRole('status')).toHaveTextContent(label)

    await user.click(within(dlg).getByRole('button', { name: '취소' }))

    expect(dlg).not.toBeInTheDocument()
    expect(await gateway.licenseContracts.get(c.id)).toMatchObject({ status: c.status, endedOn: c.endedOn })
  })

  it('restores the saved status while preserving other edits', async () => {
    const c = first('issued_new')
    const { user, dlg } = await openEdit(c)
    const group = within(statusGroup(dlg))
    const note = within(dlg).getByLabelText('Note')
    await user.clear(note)
    await user.type(note, '유지할 메모')
    await user.click(group.getByRole('button', { name: '갱신협의중' }))
    expect(group.getByRole('button', { name: '갱신협의중' })).toBeDisabled()
    await user.click(group.getByRole('button', { name: '발급(신규)' }))
    expect(group.getByRole('button', { name: '발급(신규)' })).toBeDisabled()
    expect(group.getByRole('button', { name: '갱신협의중' })).toBeEnabled()
    await user.click(within(dlg).getByRole('button', { name: '저장' }))
    await waitFor(() => expect(dlg).not.toBeInTheDocument())
    expect(await gateway.licenseContracts.get(c.id)).toMatchObject({ status: 'issued_new', note: '유지할 메모' })
  })
})

describe('계약 종료', () => {
  // 종료가 아닌 계약의 상태 묶음에 계약 종료 버튼이 있다.
  // 테스트 코드: LC-057
  it.each(['not_issued', 'issued_new', 'issued_renewal'] as const)('has a 계약 종료 button in the status group of an %s contract', async (status) => {
    // when: 대화상자를 연다 (전제: sales로 연 미발급·발급(신규)·발급(갱신) 계약 대화상자)
    const { dlg } = await openEdit(first(status))

    // then: 상태 묶음에 계약 종료 버튼이 보인다
    expect(within(statusGroup(dlg)).getByRole('button', { name: '종료' })).toBeVisible()
  })

  it('disables all five state buttons for a read-only user', async () => {
    const { dlg } = await openEdit(first('issued_new'), 'user')
    const buttons = within(statusGroup(dlg)).getAllByRole('button')
    expect(buttons).toHaveLength(5)
    for (const button of buttons) expect(button).toBeDisabled()
  })

  // 계약 종료는 확인 창을 띄우고 취소하면 요청하지 않는다.
  // 테스트 코드: LC-057
  it('asks for confirmation and ends nothing when cancelled', async () => {
    // given: 발급(신규) 계약 대화상자
    const c = first('issued_new')
    const end = vi.spyOn(gateway.licenseContracts, 'end')
    const { user, dlg } = await openEdit(c)

    // when: 계약 종료를 누르고 확인 창에서 취소한다
    await user.click(within(statusGroup(dlg)).getByRole('button', { name: '종료' }))
    const confirm = await screen.findByRole('dialog', { name: '계약 종료 확인' })
    await user.click(within(confirm).getByRole('button', { name: '취소' }))

    // then: 종료 요청이 없고 대화상자는 그대로다
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '계약 종료 확인' })).not.toBeInTheDocument())
    expect(end).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: `계약 수정 - ${c.dealName}` })).toBeVisible()
  })

  // 테스트 코드: LC-057
  it('ends the contract only on Save and removes it from the default list', async () => {
    // given: 발급(신규) 계약 대화상자
    const c = first('issued_new')
    const { user, dlg } = await openEdit(c)

    // when: 계약 종료를 누르고 확인 창에서 종료를 누른다
    await user.click(within(statusGroup(dlg)).getByRole('button', { name: '종료' }))
    await user.click(within(await screen.findByRole('dialog', { name: '계약 종료 확인' })).getByRole('button', { name: '종료' }))

    expect(within(statusGroup(dlg)).getByRole('status')).toHaveTextContent('종료')
    expect(await gateway.licenseContracts.get(c.id)).toMatchObject({ status: c.status, endedOn: null })
    expect(rowOf(c.dealName)).toBeVisible()
    await user.click(within(dlg).getByRole('button', { name: '저장' }))

    expect(await screen.findByText('계약을 종료했습니다.')).toBeVisible()
    expect(await gateway.licenseContracts.get(c.id)).toMatchObject({ status: 'ended', endedOn: '2027-03-15' })
    await waitFor(() => expect(rowOf(c.dealName)).toBeUndefined())
    await showAllContractStatuses(user)
    await waitFor(() => expect(within(rowOf(c.dealName)!).getAllByRole('cell')[8]?.textContent).toBe('종료'))
  })

  // 종료가 409로 실패하면 서버 문구를 보인다.
  // 테스트 코드: LC-037
  it('shows the server message when ending fails (409)', async () => {
    // given: 서버가 종료에 409를 주도록 준비한 계약
    const c = first('not_issued')
    vi.spyOn(gateway.licenseContracts, 'update').mockRejectedValue(Object.assign(new Error('이미 종료된 계약입니다.'), { status: 409 }))
    const { user, dlg } = await openEdit(c)

    // when: 계약 종료를 누르고 확인한다
    await user.click(within(statusGroup(dlg)).getByRole('button', { name: '종료' }))
    await user.click(within(await screen.findByRole('dialog', { name: '계약 종료 확인' })).getByRole('button', { name: '종료' }))
    await user.click(within(dlg).getByRole('button', { name: '저장' }))

    // then: 서버 문구가 보인다
    expect(await screen.findByText('이미 종료된 계약입니다.')).toBeVisible()
  })
})

describe('계약 삭제', () => {
  // admin은 어떤 상태든 삭제 버튼을 보고 확인 뒤 삭제한다.
  // 테스트 코드: LC-061
  it.each(['not_issued', 'issued_new', 'ended'] as const)('shows 계약삭제 to an admin for an %s contract and deletes it after confirmation', async (status) => {
    // given: admin으로 연 미발급·발급(신규)·종료 계약 대화상자
    const c = first(status)
    const remove = vi.spyOn(gateway.licenseContracts, 'remove')
    const { user, dlg } = await openEdit(c, 'admin')

    // when: 삭제를 누른다
    await user.click(within(dlg).getByRole('button', { name: '계약삭제' }))
    const confirm = await screen.findByRole('dialog', { name: '계약 삭제' })
    // then: 확인 창에 Deal 이름이 보인다
    expect(confirm).toHaveTextContent(c.dealName)

    // when: 확인 창에서 삭제를 누른다
    await user.click(within(confirm).getByRole('button', { name: '삭제' }))

    // then: 삭제 요청, 계약을 삭제했습니다 알림, 표에서 행이 사라진다
    expect(await screen.findByText('계약을 삭제했습니다.')).toBeVisible()
    expect(remove).toHaveBeenCalledWith(c.id)
    await waitFor(() => expect(rowOf(c.dealName)).toBeUndefined())
  })

  // 삭제 확인에서 취소하면 계약이 남는다.
  // 테스트 코드: LC-061
  it('keeps the contract when the delete confirmation is cancelled', async () => {
    // given: admin으로 연 계약 대화상자
    const c = first('issued_new')
    const remove = vi.spyOn(gateway.licenseContracts, 'remove')
    const { user, dlg } = await openEdit(c, 'admin')

    await user.click(within(dlg).getByRole('button', { name: '계약삭제' }))
    // when: 삭제를 누르고 확인 창에서 취소한다
    await user.click(within(await screen.findByRole('dialog', { name: '계약 삭제' })).getByRole('button', { name: '취소' }))

    // then: 삭제 요청이 없고 계약이 남는다
    expect(remove).not.toHaveBeenCalled()
    expect(rowOf(c.dealName)).toBeDefined()
  })

  // sales와 user에게는 삭제 버튼이 없다.
  // 테스트 코드: LC-061
  it.each(['sales', 'user'] as const)('does not show 계약삭제 to a %s', async (role) => {
    // when: 대화상자를 연다 (전제: sales 또는 user로 연 계약 대화상자)
    const { dlg } = await openEdit(first('issued_new'), role)

    // then: 삭제 버튼이 없다
    expect(within(dlg).queryByRole('button', { name: '계약삭제' })).not.toBeInTheDocument()
  })
})
