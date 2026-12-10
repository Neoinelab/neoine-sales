import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { COMMENT_NOW, commentItems, seedComments } from '../../../test/commentScreen'
import { dealCodeOf } from '../../../test/detailTestUtils'
import { resetMock } from '../../../test/fake/default'
import { USER_ID } from '../../../test/fake/seed/ids'
import type { CommentSeed } from '../../../test/fake/types'
import { renderAt } from '../../../test/mockApp'
import { ALL_DEALS, rowOf } from './testHelpers'

/** Deals 목록의 읽지 않은 Comment 배지(CM-R48, DL-R28). Deal 1(한빛은행 ITDR 도입)의 Owner는 김영업이다. */
beforeEach(() => resetMock({ now: COMMENT_NOW }))
afterEach(() => resetMock({ now: null }))

const unread = (dealCode: string, count: number, authorId: number = USER_ID.root): CommentSeed[] =>
  Array.from({ length: count }, (_, i) => ({ dealCode, authorId, body: `읽지 않은 ${i + 1}`, createdAt: `2026-11-12T09:${String(i % 60).padStart(2, '0')}:00+09:00` }))

/** 목록이 떠 있는 동안 Fake 저장소에 Comment를 넣고 목록을 다시 읽게 한다. */
async function seedUnread(client: Parameters<typeof seedComments>[0]['client'], rows: readonly CommentSeed[]) {
  return seedComments({ client }, rows)
}

describe('Deals 목록 읽지 않은 Comment 배지', () => {
  it.each([
    ['admin', { role: 'admin' as const }, false],
    ['Deal 담당자', { userId: USER_ID.park }, true],
    ['user', { role: 'user' as const }, false],
  ])('shows personal unread counts and the total in the Comments cell for %s', async (_who, who, canAcknowledge) => {
    // given: Deal 3(기한초과)에 3건, Deal 6에 150건, Deal 10에는 읽은 Comment만 있다
    const overdue = await dealCodeOf(3)
    const many = await dealCodeOf(6)
    const readOnly = await dealCodeOf(10)
    const { client } = await renderAt(ALL_DEALS, { ...who, adjustSeed: (seed) => ({
      ...seed,
      deals: seed.deals.map((deal) => [overdue, many].includes(deal.code) ? { ...deal, ownerId: USER_ID.park } : deal),
    }) })
    await rowOf(/미래전자 EDR 교체/)
    await seedUnread(client, [
      ...unread(overdue, 3),
      ...unread(many, 150),
      { dealCode: readOnly, authorId: USER_ID.root, body: '읽은 글', createdAt: '2026-11-12T09:00:00+09:00', readAt: '2026-11-12T10:00:00+09:00' },
    ])

    // when: 목록을 본다(이미 열려 있다)
    const row = await rowOf(/미래전자 EDR 교체/)

    const link = within(row).getByRole('link', { name: '미래전자 EDR 교체' })
    const pending = canAcknowledge ? 3 : 0
    const badge = await within(row).findByRole('link', { name: `Comments 보기 (읽지 않은 ${pending}건 / 전체 3건)` })
    expect(badge).toHaveTextContent(`${pending}/3`)
    const commentsCell = within(row).getAllByRole('cell').at(-1)
    if (!commentsCell) throw new Error('Comments 셀이 없습니다.')
    expect(commentsCell).toContainElement(badge)
    expect(within(commentsCell).getByRole('link', { name: 'Comment 추가' })).toBeVisible()
    expect(link.closest('td')).not.toContainElement(badge)
    expect(within(await rowOf(/우주항공연구원 ZTNA/)).getByRole('link', { name: 'Comments 보기 (읽지 않은 0건 / 전체 1건)' })).toHaveTextContent('0/1')
    const largePending = canAcknowledge ? 150 : 0
    expect(within(await rowOf(/푸른물류 SSO 도입/)).getByRole('link', { name: `Comments 보기 (읽지 않은 ${largePending}건 / 전체 150건)` })).toHaveTextContent(`${largePending}/150`)
  })

  // 상세에서 Comment를 쓰고 목록으로 돌아오면 배지가 새 값이다(목록 캐시 무효화, CM-R44).
  // 테스트 코드: DL-110
  it('focuses the Deal composer from the icon and updates the count after saving', async () => {
    // given: Deal 1에 읽지 않은 Comment 1건, 박영업이 목록을 연다
    const code = await dealCodeOf(1)
    const { client, user } = await renderAt(ALL_DEALS, { userId: USER_ID.park })
    await rowOf(/한빛은행 ITDR 도입/)
    await seedUnread(client, unread(code, 1))
    const deal = within(await rowOf(/한빛은행 ITDR 도입/))
    const counts = await deal.findByRole('link', { name: 'Comments 보기 (읽지 않은 0건 / 전체 1건)' })
    expect(counts).toHaveTextContent('0/1')

    // when: 상세의 Comments 탭에서 Comment를 저장하고 상단 메뉴 Deals로 돌아온다
    await user.click(deal.getByRole('link', { name: 'Comment 추가' }))
    expect(await screen.findByRole('tab', { name: /^Comments/, selected: true })).toBeVisible()
    const composer = await screen.findByLabelText('Comment 입력')
    expect(composer).toHaveFocus()
    await user.type(composer, '새 Comment')
    await user.click(screen.getByRole('button', { name: '저장' }))
    await waitFor(() => expect(commentItems()).toHaveLength(2))
    const headerCounts = within(screen.getByRole('list', { name: '읽지 않은 Comment와 댓글' }))
    expect(headerCounts.getByText('Comment 0')).toBeVisible()
    // then: 저장 직후 Deal 목록 캐시는 모두 무효화되어 있다(CM-R44)
    await waitFor(() => {
      const lists = client.getQueryCache().findAll({ queryKey: ['deals', 'list'] })
      expect(lists.length).toBeGreaterThan(0)
      expect(lists.every((q) => q.state.isInvalidated)).toBe(true)
    })
    await user.click(screen.getByRole('link', { name: 'Deals' }))

    expect(await within(await rowOf(/한빛은행 ITDR 도입/)).findByRole('link', { name: 'Comments 보기 (읽지 않은 0건 / 전체 2건)' })).toHaveTextContent('0/2')
  })

  it('keeps the total on the returned list after the owner reads the comments', async () => {
    // given: Deal 1에 읽지 않은 Comment 1건, Owner 김영업이 목록을 연다
    const code = await dealCodeOf(1)
    const { client, user } = await renderAt(ALL_DEALS, { userId: USER_ID.kim })
    await rowOf(/한빛은행 ITDR 도입/)
    await seedUnread(client, unread(code, 1))
    const counts = await within(await rowOf(/한빛은행 ITDR 도입/)).findByRole('link', { name: 'Comments 보기 (읽지 않은 1건 / 전체 1건)' })

    await user.click(counts)
    const comments = await screen.findByRole('list', { name: 'Comment 목록' })
    await user.click(within(comments).getByRole('button', { name: '확인' }))
    await waitFor(() => {
      const lists = client.getQueryCache().findAll({ queryKey: ['deals', 'list'] })
      expect(lists.length).toBeGreaterThan(0)
      expect(lists.every((q) => q.state.isInvalidated)).toBe(true)
    })
    await user.click(screen.getByRole('link', { name: 'Deals' }))

    const row = await rowOf(/한빛은행 ITDR 도입/)
    expect(await within(row).findByRole('link', { name: 'Comments 보기 (읽지 않은 0건 / 전체 1건)' })).toHaveTextContent('0/1')
  })
})
