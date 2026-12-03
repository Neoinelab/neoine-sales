import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { gateway } from '../../gateway'
import { dealCodeOf } from '../../test/detailTestUtils'
import { defaultMock } from '../../test/fake/default'
import { USER_ID } from '../../test/fake/seed/ids'
import { renderAt } from '../../test/mockApp'
import { pinClock, unpinClock } from '../../test/partnerMeetings'

/**
 * Won이 아닌 Deal의 계약: 계약 응답의 dealIsWon이 false면 '라이선스 발급' 버튼이 비활성화되고 힌트가 보인다.
 * 계약 종료·삭제(admin)·저장은 그대로다. 시드 12번 Deal('바른제약 PAM')은 Won이고 미발급 계약 1건뿐이다.
 */
const LOAD = { timeout: 8000 }
const DEAL_NOT_WON = 'Won인 Deal의 계약만 발급하거나 갱신할 수 있습니다.'
const ISSUE = /라이.스 발급/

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

  // Deal이 Won이 아니면 발급 버튼이 비활성이고 힌트를 보인다.
  // 테스트 코드: LC-048
  it('disables the issue button and shows the hint when the deal left Won', async () => {
    // when: 대화상자를 연다 (전제: dealIsWon이 false인 미발급 계약 대화상자)
    const { dlg } = await openContractOfDeal12(true)

    // then: 발급 버튼이 비활성이고 Won인 Deal의 계약만 발급하거나 갱신할 수 있습니다 힌트가 보인다
    expect(within(dlg).getByRole('button', { name: ISSUE })).toBeDisabled()
    expect(within(dlg).getByText(DEAL_NOT_WON)).toBeVisible()
  })

  // 비활성 발급 버튼을 눌러도 서버를 부르지 않는다.
  // 테스트 코드: LC-048
  it('does not call the server when the disabled issue button is clicked', async () => {
    // given: dealIsWon이 false인 대화상자
    const issue = vi.spyOn(gateway.licenseContracts, 'issue')
    const { user, dlg } = await openContractOfDeal12(true)

    // when: 비활성 라이선스 발급 버튼을 누른다
    await user.click(within(dlg).getByRole('button', { name: ISSUE }))

    // then: 버튼은 비활성이고 발급 요청이 가지 않는다
    expect(within(dlg).getByRole('button', { name: ISSUE })).toBeDisabled()
    expect(issue).not.toHaveBeenCalled()
    expect(within(dlg).queryByRole('alert')).not.toBeInTheDocument()
  })

  // Won이 아니어도 계약 종료와 저장은 동작한다.
  // 테스트 코드: LC-048
  it('still lets the user end the contract and save the fields', async () => {
    // when: 계약 종료와 저장 버튼을 본다
    const { dlg } = await openContractOfDeal12(true)

    // then: 계약 종료·저장 버튼이 활성이다
    expect(within(dlg).getByRole('button', { name: '계약 종료' })).toBeEnabled()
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

describe('계약 팝업의 Deal 수정', () => {
  async function openDealEditor(contractNote?: string) {
    const code = await dealCodeOf(12)
    const view = await openContractOfDeal12(false)
    if (contractNote !== undefined) {
      const note = within(view.dlg).getByLabelText('Note')
      await view.user.clear(note)
      await view.user.type(note, contractNote)
    }
    await view.user.click(within(view.dlg).getByRole('button', { name: 'Deal 수정' }))
    const editor = within(await screen.findByRole('dialog', { name: 'Deal 수정' }))
    await editor.findByLabelText('Deal Name')
    return { ...view, code, editor }
  }

  it('saves the linked Deal, refreshes the contract summary and leaves its draft intact', async () => {
    const { user, code, editor, dlg } = await openDealEditor('저장하지 않은 계약 메모')
    const original = await gateway.deals.get(code)
    const updateContract = vi.spyOn(gateway.licenseContracts, 'update')
    await user.clear(editor.getByLabelText('Deal Name'))
    await user.type(editor.getByLabelText('Deal Name'), '바른제약 계약 연동')
    await user.clear(editor.getByLabelText('Product'))
    await user.type(editor.getByLabelText('Product'), '신규 라이선스 제품')
    const draft = within(dlg).getByLabelText('Note')

    await user.click(editor.getByRole('button', { name: '저장' }))

    expect(await screen.findByRole('dialog', { name: '계약 수정 - 바른제약 계약 연동' })).toBeVisible()
    expect(screen.queryByRole('dialog', { name: 'Deal 수정' })).not.toBeInTheDocument()
    expect(within(dlg).getByRole('group', { name: 'Deal 정보' })).toHaveTextContent('신규 라이선스 제품')
    expect(draft).toHaveValue('저장하지 않은 계약 메모')
    expect(await gateway.deals.get(code)).toMatchObject({ name: '바른제약 계약 연동', product: '신규 라이선스 제품', ownerId: original.ownerId })
    expect(updateContract).not.toHaveBeenCalled()
    const table = within(screen.getByRole('table', { name: '계약 목록' }))
    expect(table.getByRole('row', { name: /바른제약 계약 연동/ })).toHaveTextContent('신규 라이선스 제품')
  })

  it('cancels the Deal draft with Escape and returns to the contract popup', async () => {
    const { user, code, editor, dlg } = await openDealEditor()
    const name = editor.getByLabelText('Deal Name')
    await user.clear(name)
    await user.type(name, '취소할 Deal 이름')
    const updateDeal = vi.spyOn(gateway.deals, 'update')

    await user.keyboard('{Escape}')

    expect(screen.queryByRole('dialog', { name: 'Deal 수정' })).not.toBeInTheDocument()
    expect(within(dlg).getByRole('button', { name: 'Deal 수정' })).toHaveFocus()
    expect(updateDeal).not.toHaveBeenCalled()
    expect((await gateway.deals.get(code)).name).toBe('바른제약 PAM')
  })

  it('closes the contract popup if the Deal change deletes the linked contract', async () => {
    const { user, code, editor } = await openDealEditor()
    await user.selectOptions(editor.getByLabelText('Forecast'), 'Commit')
    const sync = within(await screen.findByRole('dialog', { name: '함께 바꿀 값 선택' }))
    await user.click(sync.getByRole('radio', { name: '기술평가' }))
    await user.click(sync.getByRole('button', { name: '확인' }))
    await user.click(editor.getByRole('button', { name: '저장' }))

    const exit = within(await screen.findByRole('dialog', { name: '라이선스 계약 처리' }))
    await user.click(exit.getByRole('button', { name: '삭제' }))

    expect(await screen.findByText('Deal을 수정했습니다. 연결된 계약이 삭제되었습니다.')).toBeVisible()
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /^계약 수정/ })).not.toBeInTheDocument())
    expect(await gateway.deals.get(code)).toMatchObject({ forecastKey: 'commit', licenseContractCount: 0 })
  })
})
