import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { gateway } from '../../gateway'
import { dealCodeOf } from '../../test/detailTestUtils'
import { defaultMock } from '../../test/fake/default'
import { USER_ID } from '../../test/fake/seed/ids'
import { seedVendorId } from '../../test/fixtures/vendors'
import { renderAt } from '../../test/mockApp'
import { pinClock, unpinClock } from '../../test/partnerMeetings'


const LOAD = { timeout: 8000 }
const DEAL_NOT_WON = 'Won인 Deal의 계약만 발급하거나 갱신할 수 있습니다.'
const ISSUE = '발급(신규)'

beforeEach(() => pinClock())
afterEach(() => {
  unpinClock()
  vi.restoreAllMocks()
})

async function openContractOfDeal12(leaveWon: boolean, role: 'admin' | 'sales' = 'sales') {
  const code = await dealCodeOf(12)
  const view = await renderAt('/contracts', { role }) // renderAt이 데이터를 시드로 되돌리므로 Won 이탈은 그 뒤에 한다
  if (leaveWon) {
    await defaultMock.signInAs(USER_ID.root)
    await gateway.deals.applyChange(code, {
      change: { field: 'forecastKey', value: 'commit' },
      resolution: { statusKey: 'technical_evaluation' },
      deleteLicenseContracts: false,
    })
    await defaultMock.signInAs(role === 'admin' ? USER_ID.root : USER_ID.kim)
  }
  await screen.findByRole('table', { name: '계약 목록' }, LOAD)
  const bar = within(screen.getByLabelText('계약 검색'))
  await view.user.type(bar.getByRole('textbox', { name: '고객사명' }), '바른제약')
  await view.user.keyboard('{Enter}')
  const cell = await within(screen.getByRole('table', { name: '계약 목록' })).findByText('바른제약 PAM', undefined, LOAD)
  await view.user.click(cell.closest('tr')!.querySelectorAll('td')[1]!)
  return { ...view, dlg: await screen.findByRole('dialog', { name: /^계약 수정 - / }) }
}

describe('Won이 아닌 Deal의 계약 대화상자', () => {
  // Deal이 Won이면 발급 버튼이 활성이고 힌트가 없다.
  // 테스트 코드: LC-048
  it('keeps the issue button enabled and shows no hint while the deal is Won', async () => {
    // when: 대화상자를 연다 (전제: dealIsWon이 true인 미발급 계약 대화상자)
    const { dlg } = await openContractOfDeal12(false)

    // then: 발급 버튼이 활성이고 힌트가 없다
    expect(within(dlg).getByRole('button', { name: ISSUE })).toBeEnabled()
    expect(within(dlg).queryByText(DEAL_NOT_WON)).not.toBeInTheDocument()
  })

  it('shows why issuance requires a Won Deal without opening the dates or sending a request', async () => {
    const issue = vi.spyOn(gateway.licenseContracts, 'issue')
    const { user, dlg } = await openContractOfDeal12(true)
    await user.click(within(dlg).getByRole('button', { name: ISSUE }))
    expect(within(dlg).getByRole('button', { name: ISSUE })).toBeEnabled()
    expect(within(dlg).getByRole('button', { name: '미발급' })).toBeDisabled()
    expect(within(dlg).getByLabelText('라이선스 시작일')).toBeDisabled()
    expect(issue).not.toHaveBeenCalled()
    expect(within(dlg).getByRole('alert')).toHaveTextContent(DEAL_NOT_WON)
  })

  // Won이 아니어도 계약 종료와 저장은 동작한다.
  // 테스트 코드: LC-048
  it('still lets the user end the contract and save the fields', async () => {
    // when: 계약 종료와 저장 버튼을 본다
    const { dlg } = await openContractOfDeal12(true)

    // then: 계약 종료·저장 버튼이 활성이다
    expect(within(dlg).getByRole('button', { name: '종료' })).toBeEnabled()
    expect(within(dlg).getByRole('button', { name: '저장' })).toBeEnabled()
  })

  // Won이 아니어도 admin에게는 삭제가 보인다.
  // 테스트 코드: LC-048
  it('still shows 계약삭제 to an admin', async () => {
    // when: 대화상자를 연다 (전제: admin으로 연 dealIsWon false 대화상자)
    const { dlg } = await openContractOfDeal12(true, 'admin')

    // then: 삭제 버튼이 보인다
    expect(within(dlg).getByRole('button', { name: '계약삭제' })).toBeEnabled()
  })
})

describe('계약 팝업의 인라인 Deal 수정', () => {
  it('saves Vendor and the focused product draft only with the contract Save button', async () => {
    const code = await dealCodeOf(12)
    const { user, dlg } = await openContractOfDeal12(false)
    const original = await gateway.deals.get(code)
    const updateDeal = vi.spyOn(gateway.deals, 'update')
    const updateContract = vi.spyOn(gateway.licenseContracts, 'update')
    const fields = within(within(dlg).getByRole('region', { name: 'Deal 정보' }))
    const draft = within(dlg).getByLabelText('Note')
    await user.clear(draft)
    await user.type(draft, '저장하지 않은 계약 메모')

    expect(within(dlg).queryByRole('button', { name: 'Deal 수정' })).not.toBeInTheDocument()
    expect(fields.getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual(['Vendor 수정', '제품명 수정'])
    await user.click(fields.getByRole('button', { name: 'Vendor 수정' }))
    const select = fields.getByRole('combobox', { name: 'Vendor' })
    await user.selectOptions(select, 'Okta')
    await waitFor(() => expect(fields.getByRole('button', { name: 'Vendor 수정' })).toHaveTextContent('Okta'))

    await user.click(fields.getByRole('button', { name: '제품명 수정' }))
    const product = fields.getByRole('textbox', { name: '제품명' })
    await user.clear(product)
    await user.type(product, '신규 라이선스 제품')
    await user.keyboard('{Enter}')

    expect(updateDeal).not.toHaveBeenCalled()
    expect(updateContract).not.toHaveBeenCalled()
    expect(await gateway.deals.get(code)).toMatchObject({ vendor: original.vendor, product: original.product })
    await user.click(within(dlg).getByRole('button', { name: '저장' }))
    await waitFor(() => expect(dlg).not.toBeInTheDocument())
    expect(updateContract).toHaveBeenCalledExactlyOnceWith(expect.any(Number), expect.objectContaining({
      note: '저장하지 않은 계약 메모',
      dealPatch: { vendorId: seedVendorId('Okta'), product: '신규 라이선스 제품' },
    }))
    expect(await gateway.deals.get(code)).toMatchObject({ name: original.name, vendor: { name: 'Okta' }, product: '신규 라이선스 제품', ownerId: original.ownerId })
    const table = within(screen.getByRole('table', { name: '계약 목록' }))
    const row = table.getByRole('row', { name: /바른제약 PAM/ })
    expect(row).toHaveTextContent('신규 라이선스 제품')
    expect(row).toHaveTextContent('Okta')
  })

  it('discards the staged Vendor, product and contract fields with Cancel', async () => {
    const code = await dealCodeOf(12)
    const { user, dlg } = await openContractOfDeal12(false)
    const original = await gateway.deals.get(code)
    const updateDeal = vi.spyOn(gateway.deals, 'update')
    const updateContract = vi.spyOn(gateway.licenseContracts, 'update')
    const fields = within(within(dlg).getByRole('region', { name: 'Deal 정보' }))
    await user.click(fields.getByRole('button', { name: 'Vendor 수정' }))
    await user.selectOptions(fields.getByRole('combobox', { name: 'Vendor' }), 'Okta')
    await user.click(fields.getByRole('button', { name: '제품명 수정' }))
    const product = fields.getByRole('textbox', { name: '제품명' })
    await user.clear(product)
    await user.type(product, '취소할 제품')
    await user.tab()
    expect(fields.getByRole('button', { name: '제품명 수정' })).toHaveTextContent('취소할 제품')
    await user.type(within(dlg).getByLabelText('Note'), '취소할 메모')

    await user.click(within(dlg).getByRole('button', { name: '취소' }))

    expect(dlg).not.toBeInTheDocument()
    expect(updateDeal).not.toHaveBeenCalled()
    expect(updateContract).not.toHaveBeenCalled()
    expect(await gateway.deals.get(code)).toMatchObject({ vendor: original.vendor, product: original.product })
  })

  it('cancels product editing with Escape without closing the contract', async () => {
    const code = await dealCodeOf(12)
    const { user, dlg } = await openContractOfDeal12(false)
    const fields = within(within(dlg).getByRole('region', { name: 'Deal 정보' }))
    await user.click(fields.getByRole('button', { name: '제품명 수정' }))
    const product = fields.getByRole('textbox', { name: '제품명' })
    await user.clear(product)
    await user.type(product, '취소할 제품명')
    const updateDeal = vi.spyOn(gateway.deals, 'update')

    await user.keyboard('{Escape}')

    expect(dlg).toBeVisible()
    expect(fields.getByRole('button', { name: '제품명 수정' })).toHaveFocus()
    expect(updateDeal).not.toHaveBeenCalled()
    expect((await gateway.deals.get(code)).product).toBe('PAM')
  })

  it('keeps a rejected product edit open and lets the user retry', async () => {
    const { user, dlg } = await openContractOfDeal12(false)
    const fields = within(within(dlg).getByRole('region', { name: 'Deal 정보' }))
    const update = vi.spyOn(gateway.licenseContracts, 'update').mockRejectedValueOnce(new Error('제품명을 저장하지 못했습니다.'))
    await user.click(fields.getByRole('button', { name: '제품명 수정' }))
    const product = fields.getByRole('textbox', { name: '제품명' })
    await user.clear(product)
    await user.type(product, '수정한 제품')
    const save = within(dlg).getByRole('button', { name: '저장' })
    await user.click(save)

    expect(await within(dlg).findByRole('alert')).toHaveTextContent('제품명을 저장하지 못했습니다.')
    expect(fields.getByRole('button', { name: '제품명 수정' })).toHaveTextContent('수정한 제품')
    await user.click(save)
    await waitFor(() => expect(dlg).not.toBeInTheDocument())
    expect(update).toHaveBeenLastCalledWith(expect.any(Number), expect.objectContaining({ dealPatch: { product: '수정한 제품' } }))
  })
})
