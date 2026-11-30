import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { gateway } from '../../../gateway'
import { A_INPUT, DETAIL, addAction, fieldValue, makeGate, openActionsTab, openDetail } from '../../../test/actionDetail'
import { resetMock } from '../../../test/fake/default'

beforeEach(() => resetMock({ now: '2026-11-13T14:30:00+09:00' }))
afterEach(() => {
  vi.restoreAllMocks()
  resetMock({ now: null })
})

async function openA() {
  const view = await openActionsTab()
  await addAction(view, A_INPUT)
  return { view, dialog: within(await openDetail(view, '킥오프 미팅')) }
}

it('saves progress on Tab and keeps focus on the next field', async () => {
  const update = vi.spyOn(gateway.actions, 'update')
  const { view, dialog } = await openA()
  await view.user.click(dialog.getByRole('button', { name: '진행사항 수정' }))
  await view.user.type(dialog.getByLabelText('진행사항'), ' 후속')
  const group = within(dialog.getByRole('group', { name: '진행사항 편집' }))
  expect(group.queryByRole('button', { name: /(저장|취소)$/ })).not.toBeInTheDocument()
  const next = dialog.getByRole('button', { name: 'Next Action · Due Date 수정' })

  await view.user.tab()

  await waitFor(() => expect(dialog.getByRole('button', { name: '진행사항 수정' })).toHaveTextContent('킥오프 미팅 후속'))
  expect(next).toHaveFocus()
  expect(update).toHaveBeenCalledTimes(1)
})

it('keeps edits inside the Next Action group until focus leaves, including a calendar selection', async () => {
  const update = vi.spyOn(gateway.actions, 'update')
  const { view, dialog } = await openA()
  await view.user.click(dialog.getByRole('button', { name: 'Next Action · Due Date 수정' }))
  const group = dialog.getByRole('group', { name: 'Next Action · Due Date 편집' })
  const native = group.querySelector('input[type="date"]')
  if (!native) throw new Error('Due Date date picker is missing')
  expect(within(group).queryByRole('button', { name: /(저장|취소)$/ })).not.toBeInTheDocument()
  await view.user.tab()
  expect(dialog.getByRole('textbox', { name: 'Due Date' })).toHaveFocus()
  await view.user.tab()
  expect(dialog.getByRole('button', { name: 'Due Date 달력 열기' })).toHaveFocus()
  fireEvent.change(native, { target: { value: '2027-02-01' } })
  expect(dialog.getByRole('textbox', { name: 'Due Date' })).toHaveValue('2027.02.01')
  expect(update).not.toHaveBeenCalled()

  await view.user.click(dialog.getByLabelText('Comment 입력'))

  await waitFor(() => expect(update).toHaveBeenCalledTimes(1))
  expect(update.mock.calls[0]?.[1]).toMatchObject({ dueDate: '2027-02-01' })
})

it('discards both inputs with Escape and returns focus to the editor opener', async () => {
  const update = vi.spyOn(gateway.actions, 'update')
  const { view, dialog } = await openA()
  await view.user.click(dialog.getByRole('button', { name: 'Next Action · Due Date 수정' }))
  await view.user.type(dialog.getByLabelText('Next Action'), ' 버릴 글')
  const due = dialog.getByRole('textbox', { name: 'Due Date' })
  await view.user.clear(due)
  await view.user.type(due, '20270201')

  await view.user.keyboard('{Escape}')

  expect(dialog.getByRole('button', { name: 'Next Action · Due Date 수정' })).toHaveFocus()
  const shown = screen.getByRole('dialog', { name: DETAIL })
  expect(fieldValue(shown, 'Next Action')).toHaveTextContent(/^요구사항 문서 전달$/)
  expect(fieldValue(shown, 'Due Date')).toHaveTextContent('2027-01-15')
  expect(update).not.toHaveBeenCalled()
})

it('waits for one write before allowing another editor to save a fresh action', async () => {
  const { view, dialog } = await openA()
  const original = gateway.actions.update.bind(gateway.actions)
  const { gate, release } = makeGate()
  const update = vi.spyOn(gateway.actions, 'update').mockImplementationOnce(async (...args) => {
    await gate
    return original(...args)
  })
  await view.user.click(dialog.getByRole('button', { name: '진행사항 수정' }))
  await view.user.type(dialog.getByLabelText('진행사항'), ' 먼저 저장')
  const outside = dialog.getByLabelText('Comment 입력')
  const next = dialog.getByRole('button', { name: 'Next Action · Due Date 수정' })

  await view.user.click(outside)
  await waitFor(() => expect(next).toHaveAttribute('aria-disabled', 'true'))
  await view.user.click(next)
  expect(dialog.queryByRole('group', { name: 'Next Action · Due Date 편집' })).not.toBeInTheDocument()
  expect(update).toHaveBeenCalledTimes(1)
  release()
  await waitFor(() => expect(next).not.toHaveAttribute('aria-disabled'))

  await view.user.click(next)
  await view.user.type(dialog.getByLabelText('Next Action'), ' 보강')
  await view.user.click(outside)

  await waitFor(() => expect(update).toHaveBeenCalledTimes(2))
  expect(update.mock.calls[1]?.[1]).toMatchObject({ progress: '킥오프 미팅 먼저 저장', nextAction: '요구사항 문서 전달 보강' })
})
