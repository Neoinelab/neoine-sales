import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'
import { useSearchParams } from 'react-router'
import { keys } from '../../data/queryKeys'
import { isDateValue } from '../../shared/model/dateText'
import { parseId } from '../../shared/model/ids'
import type { PartnerMeetingQuery, PartnerMeetingSort, SortOrder } from '../../shared/model/types'

const SORTS: readonly PartnerMeetingSort[] = ['meetingDate', 'partner', 'content', 'author']
const DEFAULT_SORT = 'meetingDate'
const DEFAULT_ORDER = 'desc'

/** 화면에 쓰는 검색 조건(날짜는 올바른 값만 담는다). */
export interface MeetingConditions {
  partner: string
  content: string
  from: string
  to: string
  author: string
}

function sortOf(value: string | null): PartnerMeetingSort {
  return SORTS.find((s) => s === value) ?? DEFAULT_SORT
}

/** 조건·정렬은 URL이 진실이다. 기본값(미팅 날짜 내림차순)과 빈 조건은 쓰지 않는다. */
export function useMeetingSearchParams() {
  const queryClient = useQueryClient()
  const [params, setParams] = useSearchParams()
  const conditions = useMemo<MeetingConditions>(() => {
    const from = params.get('from') ?? ''
    const to = params.get('to') ?? ''
    return {
      partner: params.get('partner') ?? '',
      content: params.get('content') ?? '',
      from: isDateValue(from) ? from : '',
      to: isDateValue(to) ? to : '',
      author: parseId(params.get('author')) === undefined ? '' : (params.get('author') ?? ''),
    }
  }, [params])
  const sort = sortOf(params.get('sort'))
  // 알 수 없는 정렬(예전 `sort=deal`)은 방향도 함께 버리고 기본 정렬(미팅 날짜 내림차순)로 연다.
  const knownSort = SORTS.some((s) => s === params.get('sort'))
  const order: SortOrder = (knownSort || params.get('sort') === null) && params.get('order') === 'asc' ? 'asc' : DEFAULT_ORDER

  const query = useMemo<PartnerMeetingQuery>(() => {
    const authorId = parseId(conditions.author)
    return {
      ...(conditions.partner.trim() && { partner: conditions.partner.trim() }),
      ...(conditions.content.trim() && { content: conditions.content.trim() }),
      ...(conditions.from && { dateFrom: conditions.from }),
      ...(conditions.to && { dateTo: conditions.to }),
      ...(authorId !== undefined && { authorId }),
      sort,
      order,
    }
  }, [conditions, sort, order])

  /** 주소를 새로 쓴다(조건 + 정렬). 기본값·빈 값은 생략한다. */
  const write = useCallback(
    (next: MeetingConditions, nextSort: PartnerMeetingSort, nextOrder: SortOrder, replace = false) => {
      const out = new URLSearchParams()
      if (next.partner) out.set('partner', next.partner)
      if (next.from) out.set('from', next.from)
      if (next.to) out.set('to', next.to)
      if (next.content) out.set('content', next.content)
      if (next.author) out.set('author', next.author)
      if (nextSort !== DEFAULT_SORT) out.set('sort', nextSort)
      if (nextOrder !== DEFAULT_ORDER) out.set('order', nextOrder)
      setParams(out, { replace })
    },
    [setParams],
  )

  const search = useCallback(
    (patch: Partial<MeetingConditions>, replace?: boolean) => write({ ...conditions, ...patch }, sort, order, replace),
    [write, conditions, sort, order],
  )
  const reset = useCallback(() => {
    void queryClient.resetQueries({
      queryKey: keys.partnerMeetingList({ sort: DEFAULT_SORT, order: DEFAULT_ORDER }),
      exact: true,
    })
    setParams(new URLSearchParams())
  }, [queryClient, setParams])
  /** 같은 열이면 방향을 바꾸고, 새 열은 오름차순부터. */
  const toggleSort = useCallback(
    (column: PartnerMeetingSort) => write(conditions, column, column === sort ? (order === 'asc' ? 'desc' : 'asc') : 'asc'),
    [write, conditions, sort, order],
  )

  return {
    conditions, query, sort, order, search, reset, toggleSort,
    targetMeetingId: parseId(params.get('meeting')),
    targetCommentId: parseId(params.get('comment')),
  }
}
