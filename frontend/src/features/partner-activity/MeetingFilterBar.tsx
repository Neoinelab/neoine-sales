import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useFreshUpdatedPeriods, useUpdatedPeriods } from '../../data/deals'
import { isDateValue } from '../../shared/model/dateText'
import { resolvePeriodChoice, type DuePeriodChoice } from '../../shared/model/periodChoice'
import { selectedUpdatedPeriod } from '../../shared/model/updatedPeriod'
import { ErrorBanner } from '../../shared/ui/ErrorBanner'
import { PeriodField } from '../../shared/ui/PeriodField'
import { TextField } from '../../shared/ui/fields'
import { UserSelect } from '../../shared/ui/UserSelect'
import type { MeetingConditions } from './useMeetingSearchParams'

interface MeetingFilterBarProps {
  /** URL의 현재 조건. 바깥에서 바뀌면(뒤로 가기·초기화) 입력 칸도 따라간다. */
  applied: MeetingConditions
  onSearch: (patch: Partial<MeetingConditions>) => void
  onReset: () => void
}

export function MeetingFilterBar({ applied, onSearch, onReset }: MeetingFilterBarProps) {
  const [partner, setPartner] = useState(applied.partner)
  const [seenPartner, setSeenPartner] = useState(applied.partner)
  const [content, setContent] = useState(applied.content)
  const [seenContent, setSeenContent] = useState(applied.content)
  if (applied.partner !== seenPartner) {
    setSeenPartner(applied.partner)
    setPartner(applied.partner)
  }
  if (applied.content !== seenContent) {
    setSeenContent(applied.content)
    setContent(applied.content)
  }
  const periodsQuery = useUpdatedPeriods()
  const fetchFresh = useFreshUpdatedPeriods()
  const [pending, setPending] = useState<DuePeriodChoice | null>(null)
  const periodSeq = useRef(0)
  useLayoutEffect(() => () => {
    periodSeq.current += 1
  }, [])
  const latestSearch = useRef(onSearch)
  useLayoutEffect(() => {
    latestSearch.current = onSearch
  }, [onSearch])
  const [customKey, setCustomKey] = useState<string | null>(null)
  const dateKey = `${applied.from}|${applied.to}`
  const [refreshError, setRefreshError] = useState<unknown>(null)
  const choice = pending ?? (customKey === dateKey ? 'custom' : selectedUpdatedPeriod(applied.from, applied.to, periodsQuery.data?.periods))

  async function choosePeriod(value: DuePeriodChoice) {
    const seq = ++periodSeq.current
    setRefreshError(null)
    if (value === 'custom') {
      setPending(null)
      setCustomKey(dateKey)
      return
    }
    setCustomKey(null)
    if (value === '') {
      setPending(null)
      onSearch({ from: '', to: '' })
      return
    }
    setPending(value)
    try {
      const resolved = resolvePeriodChoice(value, await fetchFresh())
      if (seq !== periodSeq.current) return
      latestSearch.current({ from: resolved?.from ?? '', to: resolved?.to ?? '' })
    } catch (error) {
      if (seq === periodSeq.current) setRefreshError(error)
    } finally {
      if (seq === periodSeq.current) setPending(null)
    }
  }

  function changeDate(field: 'from' | 'to', value: string) {
    if (value !== '' && !isDateValue(value)) return
    const dates = { from: applied.from, to: applied.to, [field]: value }
    setCustomKey(`${dates.from}|${dates.to}`)
    onSearch(dates)
  }

  function reset() {
    periodSeq.current += 1
    setPartner('')
    setContent('')
    setRefreshError(null)
    setPending(null)
    setCustomKey(null)
    onReset()
  }

  function searchText(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter' || event.defaultPrevented) return
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
    event.preventDefault()
    onSearch({ partner, content })
  }

  return (
    <form className="meeting-filters" role="search" aria-label="미팅 기록 검색" onSubmit={(event) => event.preventDefault()}>
      <TextField label="파트너" name="partner" maxLength={200} value={partner} onChange={setPartner} onKeyDown={searchText} />
      <PeriodField
        label="미팅 날짜"
        value={choice}
        onChange={(value) => void choosePeriod(value)}
        presets={periodsQuery.data}
        from={applied.from}
        to={applied.to}
        onFromChange={(from) => changeDate('from', from)}
        onToChange={(to) => changeDate('to', to)}
      />
      <TextField label="미팅 내용" name="content" maxLength={100} value={content} onChange={setContent} onKeyDown={searchText} />
      <UserSelect label="작성자" name="author" value={applied.author} onChange={(author) => onSearch({ author })} includeResigned />
      <div className="filter-buttons">
        <button type="button" onClick={reset}>
          초기화
        </button>
      </div>
      {periodsQuery.data === undefined && <ErrorBanner error={periodsQuery.error} />}
      <ErrorBanner error={refreshError} />
    </form>
  )
}
