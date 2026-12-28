import { screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { COMMENT_NOW, openDealTab, seedComments } from '../../test/commentScreen'
import { resetMock } from '../../test/fake/default'
import { USER_ID } from '../../test/fake/seed/ids'
import { renderAt } from '../../test/mockApp'
import { pinClock, unpinClock } from '../../test/partnerMeetings'

const LIST = '읽지 않은 Comment와 댓글'

/** 상단 바 우측의 읽지 않은 Comment·댓글 수는 0이 아닐 때만 보인다(CM-R49). */
describe('상단 바 읽지 않은 수', () => {
  beforeEach(() => resetMock({ now: COMMENT_NOW }))
  afterEach(() => {
    vi.restoreAllMocks()
    resetMock({ now: null })
  })

  // 읽지 않은 Comment만 있으면 "Comment N"만 보이고 "댓글 0"은 없다.
  // 테스트 코드: CM-091
  it('shows only Comment N when no comment on activities is unread', async () => {
    // given: Owner(김영업)에게 읽지 않은 Deal Comment 2건이 있고 읽지 않은 댓글은 없다
    const view = await openDealTab('info', { userId: USER_ID.kim })
    await seedComments(view, [1, 2].map((n) => ({ dealCode: view.code, authorId: USER_ID.park, body: `읽지 않은 ${n}`, createdAt: `2026-11-12T09:0${n}:00+09:00` })))

    // when: 상단 바를 본다
    const count = within(await screen.findByRole('list', { name: LIST }))

    // then: "Comment 2"만 있고 "댓글 0"은 없다
    expect(count.getByRole('link', { name: 'Comment 2' })).toBeVisible()
    expect(count.queryByText(/^댓글/)).not.toBeInTheDocument()
  })

  // 읽지 않은 Comment가 0이면 "Comment 0"이 보이지 않는다.
  // 테스트 코드: CM-091
  it('does not show Comment 0 when only comments on activities are unread', async () => {
    // given: 읽지 않은 Deal Comment는 없고 미팅 댓글 1건이 읽지 않음인 사용자
    await renderAt('/deals', { role: 'sales', adjustSeed: (seed) => ({
      ...seed,
      partnerMeetings: seed.partnerMeetings?.map((meeting, index) => index === 0 ? {
        ...meeting,
        authorId: USER_ID.kim,
        comments: [{ id: 1, content: '확인 부탁드립니다', authorId: USER_ID.park, createdAt: meeting.createdAt }],
      } : meeting),
    }) })

    // when: 상단 바를 본다
    const count = within(await screen.findByRole('list', { name: LIST }))

    // then: "댓글 1"만 있고 "Comment 0"은 없다
    expect(count.getByRole('link', { name: '댓글 1' })).toBeVisible()
    expect(count.queryByText(/^Comment/)).not.toBeInTheDocument()
  })
})

describe('상단 바 읽지 않은 수가 모두 0일 때', () => {
  beforeEach(pinClock)
  afterEach(unpinClock)

  // 둘 다 0이면 목록 자체가 없다.
  // 테스트 코드: CM-092
  it('renders no unread list when both counts are zero', async () => {
    // given: 읽지 않은 Comment와 댓글이 없는 사용자(user 역할)
    await renderAt('/deals', { role: 'user' })

    // when: 상단 바가 그려질 때까지 기다린다
    await screen.findByRole('button', { name: '사용자 메뉴' })

    // then: 읽지 않은 목록도 "Comment 0"·"댓글 0" 글자도 없다
    expect(screen.queryByRole('list', { name: LIST })).not.toBeInTheDocument()
    expect(screen.queryByText('Comment 0')).not.toBeInTheDocument()
    expect(screen.queryByText('댓글 0')).not.toBeInTheDocument()
  })
})
