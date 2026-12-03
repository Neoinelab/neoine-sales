import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { useCreateDeal, useUpdateDeal } from '../../../data/deals'
import { useLabels } from '../../../data/labels'
import { formatWon } from '../../../shared/model/money'
import type { SyncApplied } from '../../../shared/model/sync'
import type { DealDetail, Me } from '../../../shared/model/types'
import { ErrorBanner } from '../../../shared/ui/ErrorBanner'
import { Modal } from '../../../shared/ui/Modal'
import '../../../shared/ui/kvGrid.css'
import { useDealListPath } from '../../../shared/ui/useDealListPath'
import { SyncNotice } from '../../../shared/sync/SyncNotice'
import { useWonExitConfirm, type WonExitDecision } from '../useWonExitConfirm'
import { BantSection } from './BantSection'
import { CustomerSection } from './CustomerSection'
import { DealInfoSection } from './DealInfoSection'
import {
  bantTexts,
  emptyForm,
  formFromDeal,
  hasErrors,
  toDealInput,
  toDealPatch,
  validateForm,
  type DealFormState,
  type FormErrors,
} from './formState'
import { PartnerSection } from './PartnerSection'
import type { SetField } from './sectionTypes'
import './form.css'

interface DealFormProps {
  /** 수정이면 불러온 Deal, 신규면 undefined. */
  original?: DealDetail
  readonly me: Me
  readonly dialog?: {
    title: string
    onSaved: (deal: DealDetail) => void
    onClose: () => void
  }
}

/** 등록·수정 공용 폼. 검증 → 저장 → 상세로 이동하고, Status/Forecast 변경은 draft에 반영만 한다(저장 시 일괄). */
export function DealForm({ original, me, dialog }: DealFormProps) {
  const navigate = useNavigate()
  const listPath = useDealListPath()
  const create = useCreateDeal()
  const update = useUpdateDeal()
  const labelsQuery = useLabels()
  const wonExit = useWonExitConfirm()
  const labels = labelsQuery.data ?? []
  const form = useRef<HTMLFormElement>(null)
  const [state, setState] = useState<DealFormState>(() => (original ? formFromDeal(original, labels) : emptyForm(me.role === 'sales' ? String(me.id) : '')))
  const [errors, setErrors] = useState<FormErrors>({})
  const [syncNotice, setSyncNotice] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<unknown>(null)
  const [saving, setSaving] = useState(false)

  // Label 목록이 늦게(재조회 포함) 도착하거나 이름이 바뀌어도, 사용자가 건드리지 않은 BANT 칸은 현재 이름으로 다시 채운다.
  const shownBant = useRef(original ? bantTexts(original.bant, labels) : null)
  useEffect(() => {
    if (!original || !labelsQuery.data) return
    const next = bantTexts(original.bant, labelsQuery.data)
    const prevShown = shownBant.current
    shownBant.current = next
    if (!prevShown) return
    setState((prev) => {
      const bant = { ...prev.bant }
      for (const c of Object.keys(bant) as (keyof typeof bant)[]) if (bant[c] === prevShown[c]) bant[c] = next[c]
      return { ...prev, bant }
    })
  }, [original, labelsQuery.data])

  const set: SetField = (key, value) => setState((prev) => ({ ...prev, [key]: value }))

  /** 동기화 결과를 draft에 반영한다. 매출 확정값이 있으면 금액·Expected Close도 함께 바꾼다. */
  function onApplied(applied: SyncApplied) {
    setState((prev) => ({
      ...prev,
      statusKey: applied.patch.statusKey ?? prev.statusKey,
      forecastKey: applied.patch.forecastKey ?? prev.forecastKey,
      revenueAmount: applied.revenue ? formatWon(applied.revenue.amount) : prev.revenueAmount,
      revenueDate: applied.revenue ? applied.revenue.date : prev.revenueDate,
    }))
    setSyncNotice(applied.notice)
  }

  function focusFirstInvalid() {
    // 오류가 화면에 그려진 다음에 문서 순서상 첫 번째 잘못된 입력으로 이동한다.
    window.setTimeout(() => form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(), 0)
  }

  function finish(saved: DealDetail, notice: string) {
    if (dialog) dialog.onSaved(saved)
    else navigate(`/deals/${saved.code}`, { state: { notice } })
  }

  function cancel() {
    if (saving) return
    if (dialog) dialog.onClose()
    else navigate(original ? `/deals/${original.code}` : listPath)
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (saving) return
    const found = validateForm(state, original?.owner)
    setErrors(found)
    setSaveError(null)
    if (hasErrors(found)) return focusFirstInvalid()
    // Won을 벗어나는 저장이면 라이선스 계약 처리를 묻는다(저장 직전). 취소하면 폼을 그대로 둔다.
    const exit: WonExitDecision = original
      ? await wonExit.ask(original, { statusKey: state.statusKey, forecastKey: state.forecastKey }, original)
      : { proceed: true }
    if (!exit.proceed) return
    setSaving(true)
    try {
      if (original) {
        const { bant, ...patch } = toDealPatch(state, original, labels)
        // Label 목록을 못 읽었으면 입력을 비활성화했으므로 BANT는 보내지 않아 기존 선택을 그대로 둔다.
        const body = {
          ...(labelsQuery.error ? patch : { ...patch, bant }),
          ...(exit.deleteLicenseContracts === undefined ? {} : { deleteLicenseContracts: exit.deleteLicenseContracts }),
        }
        const saved = await update.mutateAsync({ code: original.code, patch: body })
        finish(saved, '저장되었습니다.')
      } else {
        const saved = await create.mutateAsync(toDealInput(state, labels))
        finish(saved, `Deal ${saved.code}이(가) 등록되었습니다.`)
      }
    } catch (failure) {
      setSaveError(failure)
      setSaving(false)
    }
  }

  const section = { state, set, errors, ...(original ? { original } : {}) }
  const content = (
    <form ref={form} className="deal-form" noValidate onSubmit={(e) => void onSubmit(e)}>
      {syncNotice && <SyncNotice notice={syncNotice} draft onClose={() => setSyncNotice(null)} />}
      <DealInfoSection {...section} me={me} onApplied={onApplied} />
      <CustomerSection {...section} />
      <PartnerSection {...section} />
      <BantSection {...section} />
      {wonExit.dialog}
      <div className="form-actions">
        <ErrorBanner error={saveError} />
        <button type="submit" className="primary" disabled={saving}>
          {saving ? '저장 중…' : '저장'}
        </button>
        <button type="button" disabled={saving} onClick={cancel}>
          취소
        </button>
      </div>
    </form>
  )
  return dialog ? <Modal title={dialog.title} className="deal-form-dialog" onClose={cancel}>{content}</Modal> : content
}
