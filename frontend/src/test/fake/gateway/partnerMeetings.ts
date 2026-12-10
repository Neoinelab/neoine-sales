/**
 * 파트너 Activity(미팅 기록) Fake. 서버 규칙을 그대로 따른다.
 * - 읽기는 로그인한 모든 역할, 입력·수정·삭제는 sales·admin(user는 403), 수정·삭제는 작성자 본인 또는 admin
 * - 회사는 저장 시점의 대표 표기 텍스트(등록된 파트너 연락처 회사명, 대소문자 무시로 해석)
 * - 미팅은 Deal과 무관하다(Deal 입력·연결·선택지 없음, Deal을 지워도 미팅은 남는다)
 * - 일괄 입력은 원자적이고 위반을 모두 모아 `problem.itemErrors`(위치 + 문구)로 던진다(422)
 * - 판정 순서: 401 -> 403(역할) -> 422 요청 형식 -> 404 -> 403(작성자) -> 422 입력 위반
 * - 요청 형식 오류(PA-R42): 등록 목록 0개·51개 이상, 실제 날짜가 아닌 미팅 날짜, 201자 이상 회사명은 행 위반이 아니라
 *   요청 전체의 422 "요청 형식이 올바르지 않습니다"(서버 request-validation)이고 `itemErrors`가 없다
 */

import { ApiError } from '../../../shared/api/problem'
import type { PartnerMeetingsGateway } from '../../../gateway/types'
import type { MeetingComment, PartnerMeeting, PartnerMeetingInput, PartnerMeetingQuery, Role } from '../../../shared/model/types'
import { forbidden, notFound, requestValidation, validation } from '../errors'
import { takeId, type PartnerMeetingCommentRecord, type PartnerMeetingRecord, type SeedData } from '../store'
import { read, requireUser, requireWrite, write, type MockContext } from './context'
import { userRef } from './views'

export const COMPANY_NOT_FOUND = '등록된 파트너 회사가 아닙니다. 목록에서 다시 선택하세요.'
export const CONTENT_REQUIRED = '미팅 내용을 입력하세요.'
export const EDIT_FORBIDDEN = '본인 미팅 기록 또는 admin만 수정할 수 있습니다.'
export const DELETE_FORBIDDEN = '본인 미팅 기록 또는 admin만 삭제할 수 있습니다.'
export const MEETING_NOT_FOUND = '미팅 기록을 찾을 수 없습니다.'
export const DATE_RANGE_REVERSED = '미팅 날짜 범위의 시작은 끝보다 늦을 수 없습니다.'
export const DATE_OUT_OF_BOUNDS = '미팅 날짜은(는) 1900-01-01부터 2999-12-31 사이여야 합니다'
const MAX_ITEMS = 50
const PARTNER_MAX = 200
const CONTENT_KEYWORD_MAX = 100
const NUL_CONTENT = '미팅 내용에는 NUL 문자를 쓸 수 없습니다'
const MIN_DATE = '1900-01-01'
const MAX_DATE = '2999-12-31'
const PROBLEM_BASE = 'https://sales.neoine.test/problems/'

type Field = 'partner_company' | 'meeting_date' | 'content'
interface Issue {
  location: (string | number)[]
  message: string
}

const lower = (text: string): string => text.toLowerCase()

/** 서버의 `invalid-value`(errors[].location) 응답: detail은 첫 위반 문구, 위반 전체는 itemErrors. */
function invalid(issues: Issue[]): ApiError {
  return new ApiError(422, {
    type: `${PROBLEM_BASE}validation`,
    title: 'Unprocessable Entity',
    status: 422,
    detail: issues[0]?.message ?? '입력이 올바르지 않습니다.',
    itemErrors: issues,
  })
}

/** 등록된 파트너 회사(연락처 회사명의 대표 표기, 대소문자 무시로 묶음). */
function partnerCompanies(data: SeedData): string[] {
  const first = new Map<string, string>()
  const ordered = data.contacts.filter((c) => c.kind === 'partner').sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id)
  for (const contact of ordered) if (!first.has(lower(contact.company))) first.set(lower(contact.company), contact.company)
  return [...first.values()].sort((a, b) => (lower(a) < lower(b) ? -1 : lower(a) > lower(b) ? 1 : 0))
}

function resolveCompany(data: SeedData, raw: string): string | null {
  return partnerCompanies(data).find((c) => lower(c) === lower(raw)) ?? null
}

/** 서버의 date 형식 판정: 실제 달력에 있는 `YYYY-MM-DD`만 받는다(범위 판정과 별개). */
function isRealDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!m) return false
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const parsed = new Date(Date.UTC(year, month - 1, day))
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day
}

const outOfBounds = (day: string): boolean => day < MIN_DATE || day > MAX_DATE

/** 요청 형식 검사(서버 pydantic): 실제 날짜가 아닌 값과 201자 이상 회사명은 행 위반이 아니라 요청 전체의 오류다. */
function requireRequestFormat(input: PartnerMeetingInput): void {
  if (!isRealDate(input.meetingDate) || input.partnerCompany.length > PARTNER_MAX) throw requestValidation()
}

interface Checked {
  company: string
  meetingDate: string
  content: string
}

/** 한 행 검사. 순서는 회사 -> 날짜 -> 내용이다. `recheckCompany`가 false면 회사 목록을 다시 확인하지 않는다. */
function checkRow(data: SeedData, input: PartnerMeetingInput, at: (field: Field) => (string | number)[], recheckCompany: boolean): { checked: Checked | null; issues: Issue[] } {
  const issues: Issue[] = []
  const company = resolveCompany(data, input.partnerCompany)
  if (recheckCompany && company === null) issues.push({ location: at('partner_company'), message: COMPANY_NOT_FOUND })
  if (outOfBounds(input.meetingDate)) issues.push({ location: at('meeting_date'), message: DATE_OUT_OF_BOUNDS })
  const content = input.content.trim()
  if (content === '') issues.push({ location: at('content'), message: CONTENT_REQUIRED })
  else if (input.content.includes('\u0000')) issues.push({ location: at('content'), message: NUL_CONTENT })
  if (issues.length > 0) return { checked: null, issues }
  return { checked: { company: company ?? input.partnerCompany, meetingDate: input.meetingDate, content }, issues }
}

export function isMeetingCommentUnread(comment: PartnerMeetingCommentRecord, userId: number): boolean {
  return comment.authorId !== userId && !comment.readBy?.includes(userId)
}

function commentView(data: SeedData, comment: PartnerMeetingCommentRecord, unread: boolean): MeetingComment {
  return { id: comment.id, content: comment.content, author: userRef(data, comment.authorId), createdAt: comment.createdAt, unread }
}

function view(data: SeedData, record: PartnerMeetingRecord): PartnerMeeting {
  return {
    id: record.id,
    partnerCompany: record.partnerCompany,
    meetingDate: record.meetingDate,
    content: record.content,
    author: userRef(data, record.authorId),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  }
}

function records(data: SeedData): PartnerMeetingRecord[] {
  data.partnerMeetings ??= []
  return data.partnerMeetings
}

function canEdit(role: Role, userId: number, authorId: number): boolean {
  return role === 'admin' || (role === 'sales' && userId === authorId)
}

function matches(record: PartnerMeetingRecord, query: PartnerMeetingQuery): boolean {
  const has = (hay: string, needle: string | undefined): boolean => !needle?.trim() || lower(hay).includes(lower(needle.trim()))
  return (
    (query.meetingId === undefined || record.id === query.meetingId) &&
    has(record.partnerCompany, query.partner) &&
    has(record.content, query.content) &&
    (!query.dateFrom || record.meetingDate >= query.dateFrom) &&
    (!query.dateTo || record.meetingDate <= query.dateTo) &&
    (query.authorId === undefined || record.authorId === query.authorId)
  )
}

/** 정렬: 날짜 열은 (날짜, id)를 방향대로, 텍스트 열은 소문자 값을 방향대로 두고 동률은 방향과 무관하게 날짜 내림차순 -> id 내림차순. */
function sorted(data: SeedData, found: PartnerMeetingRecord[], query: PartnerMeetingQuery): PartnerMeetingRecord[] {
  const sign = query.order === 'asc' ? 1 : -1
  const newestFirst = (a: PartnerMeetingRecord, b: PartnerMeetingRecord): number => (a.meetingDate === b.meetingDate ? b.id - a.id : a.meetingDate < b.meetingDate ? 1 : -1)
  if (query.sort === 'meetingDate') {
    return [...found].sort((a, b) => sign * (a.meetingDate === b.meetingDate ? a.id - b.id : a.meetingDate < b.meetingDate ? -1 : 1))
  }
  const key = (r: PartnerMeetingRecord): string => {
    switch (query.sort) {
      case 'partner':
        return lower(r.partnerCompany)
      case 'content':
        return lower(r.content)
      default:
        return lower(userRef(data, r.authorId).name)
    }
  }
  return [...found].sort((a, b) => {
    const x = key(a)
    const y = key(b)
    return x === y ? newestFirst(a, b) : sign * (x < y ? -1 : 1)
  })
}

/** 목록 조건 검사(서버): 길이·날짜 형식은 요청 형식 오류, 텍스트 NUL -> 범위 밖 날짜 -> 역전 순으로 입력 위반이다(서버 PartnerMeetingQuery와 같은 순서). */
function checkListQuery(query: PartnerMeetingQuery): void {
  if ((query.partner?.length ?? 0) > PARTNER_MAX || (query.content?.length ?? 0) > CONTENT_KEYWORD_MAX) throw requestValidation()
  for (const day of [query.dateFrom, query.dateTo]) {
    if (day && !isRealDate(day)) throw requestValidation()
  }
  if (query.partner?.includes('\u0000')) throw validation('파트너에는 NUL 문자를 쓸 수 없습니다')
  if (query.content?.includes('\u0000')) throw validation('미팅 내용에는 NUL 문자를 쓸 수 없습니다')
  for (const day of [query.dateFrom, query.dateTo]) {
    if (day && outOfBounds(day)) throw validation(DATE_OUT_OF_BOUNDS)
  }
  if (query.dateFrom && query.dateTo && query.dateFrom > query.dateTo) throw validation(DATE_RANGE_REVERSED)
}

export function createPartnerMeetingsGateway(ctx: MockContext): PartnerMeetingsGateway {
  return {
    list: (query, offset, limit) =>
      read(ctx, () => {
        const user = requireUser(ctx)
        const data = ctx.store.data
        checkListQuery(query)
        const found = sorted(data, records(data).filter((r) => matches(r, query)), query)
        const items = found.slice(offset, offset + limit).map((record) => ({
          ...view(data, record),
          comments: (record.comments ?? []).map((comment) =>
            commentView(data, comment, record.authorId === user.id && isMeetingCommentUnread(comment, user.id))),
        }))
        return { items, total: found.length, offset, limit }
      }),
    create: (items) =>
      write(ctx, () => {
        const user = requireWrite(ctx)
        const data = ctx.store.data
        if (items.length === 0 || items.length > MAX_ITEMS) throw requestValidation()
        items.forEach(requireRequestFormat)
        const issues: Issue[] = []
        const checked: Checked[] = []
        items.forEach((input, index) => {
          const result = checkRow(data, input, (field) => ['items', index, field], true)
          issues.push(...result.issues)
          if (result.checked) checked.push(result.checked)
        })
        if (issues.length > 0) throw invalid(issues)
        const now = ctx.clock.now()
        const created = checked.map((c): PartnerMeetingRecord => ({
          id: takeId(data.counters, 'pm'),
          partnerCompany: c.company,
          meetingDate: c.meetingDate,
          content: c.content,
          authorId: user.id,
          createdAt: now,
          updatedAt: now,
        }))
        records(data).push(...created)
        return created.map((r) => view(data, r))
      }),
    update: (id, input) =>
      write(ctx, () => {
        const user = requireWrite(ctx)
        const data = ctx.store.data
        requireRequestFormat(input)
        const record = records(data).find((r) => r.id === id)
        if (!record) throw notFound(MEETING_NOT_FOUND)
        if (!canEdit(user.role, user.id, record.authorId)) throw forbidden(EDIT_FORBIDDEN)
        const companyChanged = lower(input.partnerCompany) !== lower(record.partnerCompany)
        const result = checkRow(data, input, (field) => [field], companyChanged)
        if (!result.checked) throw invalid(result.issues)
        const company = companyChanged ? result.checked.company : record.partnerCompany
        const changed =
          company !== record.partnerCompany ||
          result.checked.meetingDate !== record.meetingDate ||
          result.checked.content !== record.content
        if (changed) {
          record.partnerCompany = company
          record.meetingDate = result.checked.meetingDate
          record.content = result.checked.content
          record.updatedAt = ctx.clock.now()
        }
        return view(data, record)
      }),
    remove: (id) =>
      write(ctx, () => {
        const user = requireWrite(ctx)
        const data = ctx.store.data
        const record = records(data).find((r) => r.id === id)
        if (!record) throw notFound(MEETING_NOT_FOUND)
        if (!canEdit(user.role, user.id, record.authorId)) throw forbidden(DELETE_FORBIDDEN)
        data.partnerMeetings = records(data).filter((r) => r.id !== id)
      }),
    addComment: (id, raw) =>
      write(ctx, () => {
        const user = requireUser(ctx)
        const data = ctx.store.data
        const content = raw.trim()
        if (raw.includes('\u0000')) throw validation('댓글에는 NUL 문자를 쓸 수 없습니다')
        if (!content) throw validation('댓글을 입력하세요.')
        const meeting = records(data).find((record) => record.id === id)
        if (!meeting) throw notFound(MEETING_NOT_FOUND)
        const comment = { id: takeId(data.counters, 'pmc'), authorId: user.id, content, createdAt: ctx.clock.now() }
        meeting.comments = [...(meeting.comments ?? []), comment]
        return commentView(data, comment, false)
      }),
    removeComment: (id, commentId) =>
      write(ctx, () => {
        const user = requireUser(ctx)
        const meeting = records(ctx.store.data).find((record) => record.id === id)
        const comment = meeting?.comments?.find((entry) => entry.id === commentId)
        if (!meeting || !comment) throw notFound('미팅 댓글을 찾을 수 없습니다.')
        if (user.role !== 'admin' && user.id !== comment.authorId) throw forbidden('댓글 작성자 또는 admin만 댓글을 삭제할 수 있습니다.')
        meeting.comments = meeting.comments?.filter((entry) => entry.id !== commentId)
      }),
    markCommentRead: (id, commentId) =>
      write(ctx, () => {
        const user = requireUser(ctx)
        const meeting = records(ctx.store.data).find((record) => record.id === id)
        const comment = meeting?.comments?.find((entry) => entry.id === commentId)
        if (!meeting || !comment) throw notFound('미팅 댓글을 찾을 수 없습니다.')
        if (meeting.authorId === user.id && isMeetingCommentUnread(comment, user.id)) comment.readBy = [...(comment.readBy ?? []), user.id]
      }),
  }
}
