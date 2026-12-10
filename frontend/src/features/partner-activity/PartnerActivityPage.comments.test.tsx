import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { gateway } from '../../gateway'
import { USER_ID } from '../../test/fake/seed/ids'
import { renderAt } from '../../test/mockApp'
import { PAGE, pinClock, rowWithContent, unpinClock, waitForRows } from '../../test/partnerMeetings'

beforeEach(pinClock)
afterEach(unpinClock)

const OTHER_MEETING = '수주 후 일정 점검'
const FIRST = '견적을 확인했습니다.'
const SECOND = '다음 미팅을 잡겠습니다.'

it('counts comments on the viewer’s activities and links to the latest one with the viewer selected', async () => {
  const { user } = await renderAt('/deals', { role: 'sales', adjustSeed: (seed) => ({
    ...seed,
    partnerMeetings: seed.partnerMeetings?.map((meeting) => meeting.content === OTHER_MEETING ? {
      ...meeting,
      authorId: USER_ID.kim,
      comments: [FIRST, SECOND].map((content, index) => ({
        id: index + 1, content, authorId: USER_ID.park, createdAt: meeting.createdAt,
      })),
    } : meeting.content === 'ITDR 가격 협상' ? {
      ...meeting,
      authorId: USER_ID.park,
      comments: [{ id: 3, content: '다른 사람의 Activity 댓글', authorId: USER_ID.han, createdAt: '2027-03-15T09:30:00+09:00' }],
    } : meeting),
  }) })
  const count = within(await screen.findByRole('list', { name: '읽지 않은 Comment와 댓글' }))
  await user.click(count.getByRole('link', { name: '댓글 2' }))
  const author = await screen.findByRole('combobox', { name: '작성자' })
  await waitFor(() => expect(author).toHaveValue(String(USER_ID.kim)))
  const first = (await screen.findByText(FIRST)).closest('li')!
  const second = screen.getByText(SECOND).closest('li')!
  expect(second).toHaveFocus()
  expect(within(second).getAllByText('확인', { exact: true })).toEqual([within(second).getByRole('button', { name: '확인' })])
  await user.click(within(second).getByRole('button', { name: '확인' }))

  await waitFor(() => expect(within(second).queryByRole('button', { name: '확인' })).not.toBeInTheDocument())
  expect(within(second).queryByText('확인', { exact: true })).not.toBeInTheDocument()
  expect(within(first).getByRole('button', { name: '확인' })).toBeVisible()
  expect(count.getByRole('link', { name: '댓글 1' })).toHaveAttribute('href', expect.stringContaining('&comment=1'))
})

it('lets a user save comments to the selected activity in creation order', async () => {
  const { user } = await renderAt(PAGE, { role: 'user' })
  await waitForRows(10)
  const row = rowWithContent(OTHER_MEETING)
  for (const content of [FIRST, SECOND]) {
    await user.click(within(row).getByRole('button', { name: '댓글' }))
    const dialog = within(screen.getByRole('dialog', { name: '댓글 작성' }))
    expect(dialog.getByRole('button', { name: '저장' })).toBeDisabled()
    await user.type(dialog.getByRole('textbox', { name: '댓글 내용' }), content)
    await user.click(dialog.getByRole('button', { name: '저장' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  }

  const tile = row.closest('tbody')
  if (!tile) throw new Error('미팅 행 그룹이 없습니다.')
  const comments = within(tile).getAllByRole('listitem')
  expect(comments.map((comment) => comment.querySelector('p')?.textContent)).toEqual([FIRST, SECOND])
  const first = comments[0]
  if (!first) throw new Error('첫 댓글이 목록에 없습니다.')
  expect(within(first).getByText('2027-03-15 10:00:00')).toHaveAttribute('datetime', '2027-03-15T10:00:00+09:00')
  expect(within(first).getByText(/한조회/)).toBeVisible()
  expect(within(first).getByRole('button', { name: '댓글 삭제' })).toBeVisible()
  expect(within(rowWithContent('ITDR 가격 협상')).queryByText(FIRST)).not.toBeInTheDocument()
})

it('discards the draft when the comment dialog is cancelled', async () => {
  const { user } = await renderAt(PAGE)
  await waitForRows(10)
  await user.click(within(rowWithContent(OTHER_MEETING)).getByRole('button', { name: '댓글' }))
  const dialog = within(screen.getByRole('dialog', { name: '댓글 작성' }))
  await user.type(dialog.getByRole('textbox', { name: '댓글 내용' }), FIRST)
  await user.click(dialog.getByRole('button', { name: '취소' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.queryByText(FIRST)).not.toBeInTheDocument()
})

it.each(['sales', 'admin', 'user'] as const)('limits comment deletion for role %s', async (role) => {
  const { user } = await renderAt(PAGE, { role, adjustSeed: (seed) => ({
    ...seed,
    partnerMeetings: seed.partnerMeetings?.map((meeting) => meeting.content === OTHER_MEETING ? {
      ...meeting,
      comments: [
        { id: 1, content: FIRST, authorId: role === 'user' ? USER_ID.han : USER_ID.kim, createdAt: meeting.createdAt },
        { id: 2, content: SECOND, authorId: USER_ID.park, createdAt: meeting.createdAt },
      ],
    } : meeting),
  }) })
  await waitForRows(10)
  const first = screen.getByText(FIRST).closest('li')
  const second = screen.getByText(SECOND).closest('li')
  if (!first || !second) throw new Error('미팅 댓글이 목록에 없습니다.')
  const ownDelete = within(first).queryByRole('button', { name: '댓글 삭제' })
  expect(within(second).queryByRole('button', { name: '댓글 삭제' }) !== null).toBe(role === 'admin')
  if (!ownDelete) throw new Error('삭제 권한이 있는 댓글의 버튼이 없습니다.')
  await user.click(ownDelete)
  const dialog = within(screen.getByRole('dialog', { name: '댓글 삭제' }))
  await user.click(dialog.getByRole('button', { name: '삭제' }))
  await waitFor(() => expect(screen.queryByText(FIRST)).not.toBeInTheDocument())
  expect(screen.getByText(SECOND)).toBeVisible()
  const page = await gateway.partnerMeetings.list({ sort: 'meetingDate', order: 'desc' }, 0, 10)
  expect(page.items.find((meeting) => meeting.content === OTHER_MEETING)?.comments.map((comment) => comment.content)).toEqual([SECOND])
})
