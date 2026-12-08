import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { gateway } from '../../../gateway'
import { ApiError } from '../../../shared/api/problem'
import { COMMENT_NOW, openDealTab, seedComments } from '../../../test/commentScreen'
import { resetMock } from '../../../test/fake/default'
import { USER_ID } from '../../../test/fake/seed/ids'
import type { CommentSeed } from '../../../test/fake/types'

/** Comments 탭의 읽지 않은 수 배지와 Owner 읽음 처리(CM-R38·R39). Deal 1의 Owner는 김영업이다. */
beforeEach(() => resetMock({ now: COMMENT_NOW }))
afterEach(() => {
  vi.restoreAllMocks()
  resetMock({ now: null })
})

const unreadBy = (code: string, count: number, authorId: number = USER_ID.park): CommentSeed[] =>
  Array.from({ length: count }, (_, i) => ({ dealCode: code, authorId, body: `읽지 않은 ${i + 1}`, createdAt: `2026-11-12T09:${String(i % 60).padStart(2, '0')}:00+09:00` }))

const tab = () => screen.getByRole('tab', { name: /^Comments/ })

describe('Comments 탭 배지', () => {
  // 배지는 Deal의 읽지 않은 수이고 누구에게나 같으며 100건 이상은 99+다.
  // 테스트 코드: CM-069
  it('shows the unread count of the deal to everyone, caps it at 99+ and hides it at zero', async () => {
    // given: 읽지 않은 Comment 3건(Owner 김영업 것은 제외)이 있다
    const view = await openDealTab('info', { userId: USER_ID.park })
    await seedComments(view, [...unreadBy(view.code, 3), { dealCode: view.code, authorId: USER_ID.kim, body: 'Owner 글', createdAt: '2026-11-12T10:00:00+09:00', readAt: '2026-11-12T10:00:00+09:00' }])

    // when·then: 박영업이 보는 탭에 배지 "3"과 접근 이름이 있다
    await waitFor(() => expect(tab()).toHaveAccessibleName('Comments 읽지 않은 Comment 3건'))
    expect(within(tab()).getByText('3')).toBeVisible()
    view.unmount()

    // when·then: 김영업(Owner)이 보아도 같고(Deal 상세 탭에서는 읽음 처리하지 않는다), 한조회(user)도 같다
    for (const userId of [USER_ID.kim, USER_ID.han]) {
      const other = await openDealTab('info', { userId })
      await seedComments(other, unreadBy(other.code, 3))
      await waitFor(() => expect(within(tab()).getByText('3')).toBeVisible())
      other.unmount()
    }

    // given: 120건이면
    const many = await openDealTab('info', { userId: USER_ID.park })
    await seedComments(many, unreadBy(many.code, 120))
    // then: "99+"다
    await waitFor(() => expect(within(tab()).getByText('99+')).toBeVisible())
    many.unmount()

    // given: 읽지 않은 Comment가 없으면
    await openDealTab('info', { userId: USER_ID.park })
    // then: 배지가 없고 접근 이름은 "Comments"뿐이다
    await screen.findByRole('tab', { name: 'Comments' })
    expect(within(tab()).queryByText(/^\d+\+?$/)).not.toBeInTheDocument()
  })
})

describe('Owner의 읽음 처리', () => {
  it('keeps comments unread on open and updates only the clicked comment and badges', async () => {
    const markRead = vi.spyOn(gateway.comments, 'markRead')
    const view = await openDealTab('info', { userId: USER_ID.kim })
    const added = await seedComments(view, unreadBy(view.code, 3))
    const count = within(screen.getByRole('list', { name: '읽지 않은 Comment와 댓글' }))
    await view.user.click(count.getByRole('link', { name: 'Comment 3' }))
    const items = within(await screen.findByRole('list', { name: 'Comment 목록' }))
    const item = items.getByText('읽지 않은 3').closest('li')!
    expect(item).toHaveFocus()
    expect(markRead).not.toHaveBeenCalled()
    expect(items.getAllByRole('button', { name: '확인', exact: true })).toHaveLength(3)
    expect(items.getAllByText('확인', { exact: true })).toEqual(items.getAllByRole('button', { name: '확인', exact: true }))

    await view.user.click(within(item).getByRole('button', { name: '확인', exact: true }))

    await waitFor(() => expect(within(item).queryByRole('button', { name: '확인', exact: true })).not.toBeInTheDocument())
    expect(markRead).toHaveBeenCalledExactlyOnceWith(view.code, [added[2]!.id])
    expect(items.getAllByRole('button', { name: '확인', exact: true })).toHaveLength(2)
    expect(within(item).queryByText('확인', { exact: true })).not.toBeInTheDocument()
    expect(within(tab()).getByText('2')).toBeVisible()
    expect(count.getByRole('link', { name: 'Comment 2' })).toHaveAttribute('href', `/deals/${view.code}?tab=comments&comment=${added[1]!.id}`)
    expect(count.queryByRole('link', { name: '댓글 0' })).not.toBeInTheDocument()
  })

  it.each([
    ['다른 sales', { userId: USER_ID.park }],
    ['admin', { role: 'admin' as const }],
    ['user', { role: 'user' as const }],
  ])('keeps unread comments visible without a read button for %s', async (_who, options) => {
    const markRead = vi.spyOn(gateway.comments, 'markRead')
    const view = await openDealTab('info', options)
    await seedComments(view, unreadBy(view.code, 2, USER_ID.root))

    await view.user.click(tab())
    const items = within(await screen.findByRole('list', { name: 'Comment 목록' }))
    expect(markRead).not.toHaveBeenCalled()
    expect(items.queryByRole('button', { name: '확인', exact: true })).not.toBeInTheDocument()
    expect(items.getAllByText('안읽음')).toHaveLength(2)
    expect(items.queryByRole('button', { name: '안읽음' })).not.toBeInTheDocument()
    expect(within(tab()).getByText('2')).toBeVisible()
  })

  it('keeps the unread button and count when saving fails and lets the owner retry', async () => {
    const markRead = vi
      .spyOn(gateway.comments, 'markRead')
      .mockRejectedValueOnce(new ApiError(503, { type: 'https://sales.neoine.test/problems/storage-unavailable', title: 'x', status: 503, detail: '잠시 후 다시 시도하세요.' }))
    const view = await openDealTab('info', { userId: USER_ID.kim })
    const [one] = await seedComments(view, unreadBy(view.code, 1))
    await view.user.click(tab())
    const button = await screen.findByRole('button', { name: '확인', exact: true })
    await view.user.click(button)

    expect(await screen.findByRole('alert')).toHaveTextContent('잠시 후 다시 시도하세요.')
    expect(within(tab()).getByText('1')).toBeVisible()
    expect(button).toBeEnabled()

    await view.user.click(button)
    await waitFor(() => expect(button).not.toBeInTheDocument())
    expect(markRead.mock.calls).toEqual([[view.code, [one!.id]], [view.code, [one!.id]]])
    expect(within(tab()).queryByText('1')).not.toBeInTheDocument()
  })
})
