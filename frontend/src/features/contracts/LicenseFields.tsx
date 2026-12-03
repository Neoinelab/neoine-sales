import { useId, type RefObject } from 'react'
import { isDateValue } from '../../shared/model/dateText'
import { AMOUNT_LABEL } from '../../shared/model/money'
import { AmountInput } from '../../shared/ui/AmountInput'
import { DateInput } from '../../shared/ui/DateInput'
import { licenseDays } from './licenseDraft'
import { licenseEnd } from './licensePeriod'

interface LicenseFieldsProps {
  start: string
  end: string
  disabled: boolean
  startError?: string
  endError?: string
  amount: string
  amountDisabled: boolean
  amountError?: string
  onAmountChange: (value: string) => void
  startRef: RefObject<HTMLInputElement | null>
  onChange: (patch: { start?: string; end?: string }) => void
}

export function LicenseFields({
  start, end, disabled, startError, endError, startRef, onChange,
  amount, amountDisabled, amountError, onAmountChange,
}: LicenseFieldsProps) {
  const days = licenseDays(start, end)
  const amountId = useId()
  const amountErrorId = `${amountId}-error`
  function changeStart(next: string) {
    onChange(isDateValue(next) && next !== start
      ? { start: next, end: licenseEnd(next, 1, 'year') }
      : { start: next })
  }
  return (
    <div className="contract-license-fields">
      <div className="contract-license-grid">
        <div className="field">
          <label htmlFor="license-start">라이선스 시작일</label>
          <DateInput id="license-start" inputRef={startRef} value={start} disabled={disabled} error={startError} onChange={changeStart} />
        </div>
        <div className="field">
          <label htmlFor="license-end">라이선스 종료일</label>
          <DateInput id="license-end" value={end} disabled={disabled} error={endError} onChange={(next) => onChange({ end: next })} />
        </div>
      </div>
      <div className="field contract-license-amount">
        <label htmlFor={amountId}>{AMOUNT_LABEL}</label>
        <AmountInput
          id={amountId}
          name="amount"
          value={amount}
          disabled={amountDisabled}
          aria-invalid={amountError ? true : undefined}
          aria-describedby={amountError ? amountErrorId : undefined}
          onChange={onAmountChange}
        />
        {amountError && <p id={amountErrorId} className="field-error">{amountError}</p>}
      </div>
      <div className="contract-license-end">
        <span className="contract-edit-label">라이선스 유지 기간</span>
        <span>{days === null ? '-' : `${days}일 (종료일 포함)`}</span>
      </div>
    </div>
  )
}
