import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { gateway } from '../../../gateway'
import { A_INPUT, DETAIL, addAction, openActionsTab, rowWith } from '../../../test/actionDetail'
import { COMMENT_NOW, seedComments } from '../../../test/commentScreen'
import { resetMock } from '../../../test/fake/default'
import { USER_ID } from '../../../test/fake/seed/ids'

beforeEach(() => resetMock({ now: COMMENT_NOW }))
afterEach(() => {
  vi.restoreAllMocks()
  resetMock({ now: null })
})

async function openWithAP(who: { role?: 'sales' | 'admin' | 'user'; userId?: number }) {
  const view = await openActionsTab(who)
  const viewer = who.userId ?? (who.role === 'user' ? USER_ID.han : who.role === 'admin' ? USER_ID.root : USER_ID.kim)
  const a = await addAction(view, A_INPUT, USER_ID.kim, viewer)
  const p = await addAction(view, { progress: '현장 점검', type: { name: '방문' }, actedOn: '2026-11-11' }, USER_ID.kim, viewer)
  return { view, a, p }
}

const commentLink = (row: HTMLElement) => within(row).getByRole('link', { name: /^Comments 보기/ })

describe('Actions 표의 Comment 열', () => {
  it('shows each action’s unread and total counts in the Comment column', async () => {
    // given: A에 읽지 않은 Comment 2건, P에 읽은 Comment 1건이 있고 박영업이 Actions 탭을 연다
    const { view, a, p } = await openWithAP({ userId: USER_ID.park })
    await seedComments(view, [
      { dealCode: view.code, actionId: a.id, authorId: USER_ID.root, body: '읽지 않은 1', createdAt: '2026-11-12T09:00:00+09:00' },
      { dealCode: view.code, actionId: a.id, authorId: USER_ID.root, body: '읽지 않은 2', createdAt: '2026-11-12T09:10:00+09:00' },
      { dealCode: view.code, actionId: p.id, authorId: USER_ID.kim, body: '읽은 1', createdAt: '2026-11-12T09:20:00+09:00', readAt: '2026-11-12T09:20:00+09:00' },
    ])

    // when: 머리글과 두 행을 읽는다
    const headers = within(view.table).getAllByRole('columnheader').map((h) => h.textContent)
    await screen.findByRole('link', { name: 'Comments 보기 (읽지 않은 2건 / 전체 2건)' })

    expect(headers.at(-1)).toBe('Comments')
    const aRow = rowWith(view.table, '킥오프 미팅')
    expect(commentLink(aRow)).toHaveTextContent('2/2')
    const pRow = rowWith(view.table, '현장 점검')
    expect(commentLink(pRow)).toHaveTextContent('0/1')
  })

  it('shows the counts for a user, including actions without comments', async () => {
    // given: A에 읽지 않은 Comment 2건이 있고 한조회(user)가 Actions 탭을 연다
    const { view, a } = await openWithAP({ role: 'user' })
    await seedComments(view, [
      { dealCode: view.code, actionId: a.id, authorId: USER_ID.root, body: '읽지 않은 1', createdAt: '2026-11-12T09:00:00+09:00' },
      { dealCode: view.code, actionId: a.id, authorId: USER_ID.root, body: '읽지 않은 2', createdAt: '2026-11-12T09:10:00+09:00' },
    ])

    await screen.findByRole('link', { name: 'Comments 보기 (읽지 않은 2건 / 전체 2건)' })
    expect(commentLink(rowWith(view.table, '현장 점검'))).toHaveTextContent('0/0')
  })

  it('shows exact counts above 99', async () => {
    // given: A에 읽지 않은 Comment 120건
    const { view, a } = await openWithAP({ userId: USER_ID.park })
    await seedComments(view, Array.from({ length: 120 }, (_, i) => ({
      dealCode: view.code, actionId: a.id, authorId: USER_ID.root, body: `글 ${i}`, createdAt: `2026-11-12T09:${String(i % 60).padStart(2, '0')}:00+09:00`,
    })))

    await waitFor(() => expect(commentLink(rowWith(view.table, '킥오프 미팅'))).toHaveTextContent('120/120'))
  })
})

describe('Comment 탐색', () => {
  it('opens the Comments tab from an action count without changing the Next Action status', async () => {
    // given: KIM의 Action A를 박영업이 본다(상태 변경 요청 감시)
    const change = vi.spyOn(gateway.actions, 'changeNextActionStatus')
    const { view } = await openWithAP({ userId: USER_ID.park })

    await view.user.click(commentLink(rowWith(view.table, '킥오프 미팅')))

    expect(await screen.findByRole('tab', { name: /^Comments/, selected: true })).toBeVisible()
    expect(screen.queryByRole('dialog', { name: DETAIL })).not.toBeInTheDocument()
    expect(change).not.toHaveBeenCalled()
  })

  it('focuses the linked Action composer from the icon and saves a Comment as a user', async () => {
    // given: A에 Comment가 있고 한조회(user)가 본다
    const { view, a } = await openWithAP({ role: 'user' })
    await seedComments(view, [{ dealCode: view.code, actionId: a.id, authorId: USER_ID.root, body: '보기만', createdAt: '2026-11-12T09:00:00+09:00' }])

    const icon = within(rowWith(view.table, '킥오프 미팅')).getByRole('button', { name: 'Comment 추가' })
    await view.user.click(icon)

    const dialog = await screen.findByRole('dialog', { name: DETAIL })
    expect(await within(dialog).findByRole('heading', { name: 'Comment (1)' })).toBeVisible()
    expect(within(dialog).getByRole('list', { name: 'Comment 목록' })).toHaveTextContent('보기만')
    const composer = within(dialog).getByLabelText('Comment 입력')
    expect(composer).toHaveFocus()
    await view.user.type(composer, '조회 계정 Action Comment')
    await view.user.click(within(dialog).getByRole('button', { name: '저장' }))
    expect(await within(dialog).findByText('조회 계정 Action Comment')).toBeVisible()
    await view.user.click(within(dialog).getByRole('button', { name: '닫기' }))
    expect(icon).toHaveFocus()
    expect(commentLink(rowWith(view.table, '킥오프 미팅'))).toHaveTextContent('2/2')
  })

  // 테스트 코드: CM-074
  it('opens the popup from the acted date link without focusing the comment box', async () => {
    // given: 김영업(Owner·작성자)이 연 Actions 탭
    const { view } = await openWithAP({ userId: USER_ID.kim })

    await view.user.click(within(rowWith(view.table, '킥오프 미팅')).getByRole('link', { name: '2026-11-10' }))

    // then: 팝업이 열리고 포커스는 Comment 입력 칸이 아니다
    const dialog = await screen.findByRole('dialog', { name: DETAIL })
    expect(within(dialog).getByLabelText('Comment 입력')).not.toHaveFocus()
  })
})
