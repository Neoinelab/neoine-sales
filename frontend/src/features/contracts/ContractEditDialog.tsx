import { useEffect, useId, useRef, useState } from 'react'
import { usePermissions } from '../../data/auth'
import { useIssueContract, useRemoveContract, useRenewContract, useUpdateContract } from '../../data/licenseContracts'
import { CONTRACT_STATUSES, isIssuedStatus } from '../../shared/model/licenseContractTypes'
import { formatWon, parseAmountInput, WON_MAX } from '../../shared/model/money'
import type { ContractStatus, ContractStatusChange, InspectionCycle, LicenseContract, LicenseContractFields } from '../../shared/model/types'
import { ConfirmDialog } from '../../shared/ui/ConfirmDialog'
import { Modal } from '../../shared/ui/Modal'
import { SelectField, TextArea, TextField } from '../../shared/ui/fields'
import { messageOf } from '../deals/detail/detailHelpers'
import { ContractAttachments } from './ContractAttachments'
import { ContractDealFields } from './ContractDealFields'
import { INSPECTION_LABELS, STATUS_LABELS } from './contractLabels'
import { currentLicenseValues, endError, startError, startLicenseDraft, type LicenseDraft } from './licenseDraft'
import { LicenseFields } from './LicenseFields'

interface ContractEditDialogProps {
  contract: LicenseContract
  /** 서버 시계의 오늘('YYYY-MM-DD'). 발급 시작일 기본값. */
  today: string
  /** 저장·발급·갱신·종료·삭제가 성공했을 때. 호출처가 알림을 보이고 대화상자를 닫는다. */
  onDone: (message: string) => void
  onClose: () => void
}

const INSPECTIONS = Object.keys(INSPECTION_LABELS) as InspectionCycle[]

type Confirming = 'end' | 'remove' | null

/**
 * 라이선스 칸은 상태 옆 발급·갱신 버튼을 눌러야 활성화된다. 삭제(admin)는 확인 뒤 바로 반영된다.
 * 첨부는 올리는 즉시 반영된다. 서버 거절(409·422 등)은 대화상자 안 알림으로 보이고 닫히지 않는다.
 */
export function ContractEditDialog({ contract, today, onDone, onClose }: ContractEditDialogProps) {
  const { canWrite, isAdmin } = usePermissions()
  const update = useUpdateContract()
  const issue = useIssueContract()
  const renew = useRenewContract()
  const remove = useRemoveContract()
  const [fields, setFields] = useState<LicenseContractFields>({ techOwner: contract.techOwner, inspection: contract.inspection, note: contract.note })
  const [dealDraft, setDealDraft] = useState(() => ({ vendor: contract.vendor, product: contract.product }))
  const [contractAmount, setContractAmount] = useState(contract.amount === null ? '' : formatWon(contract.amount))
  const [license, setLicense] = useState<(LicenseDraft & { amountText: string }) | null>(null)
  const [statusChange, setStatusChange] = useState<ContractStatusChange>()
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [statusError, setStatusError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<Confirming>(null)
  const startRef = useRef<HTMLInputElement | null>(null)
  const statusId = useId()
  const mode = license?.mode
  // 칸이 활성화(disabled 해제)된 렌더 뒤에 시작일 칸으로 포커스를 옮긴다.
  useEffect(() => {
    if (mode) startRef.current?.focus()
  }, [mode])
  const set = (patch: Partial<LicenseContractFields>) => setFields((prev) => ({ ...prev, ...patch }))

  const shown = license ?? currentLicenseValues(contract)
  const status = mode === 'issue' ? 'issued_new' : mode === 'renew' ? 'issued_renewal' : statusChange ?? contract.status
  const busy = update.isPending || issue.isPending || renew.isPending || remove.isPending
  const startMessage = license && submitted ? startError(license.start) : undefined
  const endMessage = license && submitted ? endError(license.start, license.end) : undefined
  const amountText = license?.amountText ?? contractAmount
  const amount = parseAmountInput(amountText)
  const amountRequired = license !== null || contract.amount !== null
  const amountMessage = amount === null && (amountText !== '' || amountRequired)
    ? amountText === ''
      ? '계약 금액을 입력하세요.'
      : `계약 금액은 1~${formatWon(WON_MAX)}원 사이의 정수로 입력하세요.`
    : undefined

  function beginLicense(mode: LicenseDraft['mode']) {
    if (!contract.dealIsWon) {
      setStatusError('Won인 Deal의 계약만 발급하거나 갱신할 수 있습니다.')
      return
    }
    setStatusError(null)
    setError(null)
    setStatusChange(undefined)
    setLicense({
      ...startLicenseDraft(contract, mode, today),
      amountText: mode === 'issue' && contract.dealRevenueAmount !== null ? formatWon(contract.dealRevenueAmount) : '',
    })
    setSubmitted(false)
  }

  async function run(action: () => Promise<unknown>, message: string) {
    setError(null)
    try {
      await action()
      onDone(message)
    } catch (caught) {
      setConfirming(null)
      setError(messageOf(caught))
    }
  }

  function stageStatus(status: ContractStatusChange) {
    setError(null)
    setConfirming(null)
    setLicense(null)
    setSubmitted(false)
    setStatusChange(status)
  }

  function selectStatus(next: ContractStatus) {
    setStatusError(null)
    setError(null)
    if (next === contract.status) {
      setLicense(null)
      setStatusChange(undefined)
      setSubmitted(false)
      return
    }
    if (contract.status === 'ended') {
      setStatusError('종료된 계약의 상태는 변경할 수 없습니다.')
      return
    }
    switch (next) {
      case 'not_issued':
        setStatusError('발급된 계약은 미발급으로 변경할 수 없습니다.')
        break
      case 'issued_new':
        if (contract.status === 'not_issued') beginLicense('issue')
        else setStatusError('미발급 계약만 신규 발급할 수 있습니다.')
        break
      case 'renewal_negotiating':
        if (isIssuedStatus(contract.status)) stageStatus(next)
        else setStatusError('발급 상태 계약만 갱신협의중으로 변경할 수 있습니다.')
        break
      case 'issued_renewal':
        if (isIssuedStatus(contract.status)) beginLicense('renew')
        else setStatusError('발급 상태 계약만 갱신할 수 있습니다.')
        break
      case 'ended':
        setConfirming('end')
    }
  }

  function save() {
    setSubmitted(true)
    if (amountMessage) return
    const vendorId = dealDraft.vendor?.id
    const dealPatch = {
      ...(vendorId !== undefined && vendorId !== contract.vendor?.id ? { vendorId } : {}),
      ...(dealDraft.product !== contract.product ? { product: dealDraft.product } : {}),
    }
    const values = {
      ...fields,
      ...(amount === null ? {} : { amount }),
      ...(Object.keys(dealPatch).length > 0 ? { dealPatch } : {}),
    }
    if (license === null) {
      const fields = { ...values, ...(statusChange === undefined ? {} : { status: statusChange }) }
      const message = statusChange === 'ended' ? '계약을 종료했습니다.' : '계약을 수정했습니다.'
      void run(() => update.mutateAsync({ id: contract.id, fields }), message)
      return
    }
    if (startError(license.start) || endError(license.start, license.end)) return
    const input = { ...values, start: license.start, end: license.end }
    if (license.mode === 'issue') void run(() => issue.mutateAsync({ id: contract.id, input }), '라이선스를 발급했습니다.')
    else void run(() => renew.mutateAsync({ id: contract.id, input }), '라이선스를 갱신했습니다.')
  }

  return (
    <Modal
      title={`계약 수정 - ${contract.dealName}`}
      className="contract-edit-dialog"
      onClose={() => { if (!busy) onClose() }}
      footer={
        <>
          {isAdmin && (
            <button type="button" className="danger contract-delete-button" disabled={busy} onClick={() => setConfirming('remove')}>
              계약삭제
            </button>
          )}
          <button type="button" disabled={busy} onClick={onClose}>
            취소
          </button>
          {canWrite && (
            <button type="button" className="primary" disabled={busy} onClick={save}>
              저장
            </button>
          )}
        </>
      }
    >
      <ContractDealFields
        contract={contract}
        draft={dealDraft}
        canEdit={canWrite && !busy}
        onChange={(patch) => setDealDraft((prev) => ({ ...prev, ...patch }))}
      />
      <div className="contract-edit-license">
        <fieldset aria-labelledby={statusId} className="contract-edit-status">
          <div className="contract-edit-status-row">
            <span id={statusId} className="contract-edit-label">상태</span>
            <span className="contract-status-cell">
              <span className="badge contract-status" data-status={status} role="status">
                {STATUS_LABELS[status]}
              </span>
              {CONTRACT_STATUSES.map((next) => (
                <button
                  key={next}
                  type="button"
                  className="contract-license-button"
                  disabled={!canWrite || busy || status === next}
                  onClick={() => selectStatus(next)}
                >
                  {STATUS_LABELS[next]}
                </button>
              ))}
            </span>
          </div>
        </fieldset>
        {canWrite && contract.status === 'issued_renewal' && (
          <button type="button" className="contract-license-button" disabled={busy || mode === 'renew'} onClick={() => beginLicense('renew')}>
            라이선스 갱신
          </button>
        )}
        {statusError && <p role="alert" className="error contract-status-message">{statusError}</p>}
        {license && <p className="hint contract-status-message">{license.mode === 'issue' ? '저장하면 발급(신규)됩니다' : '저장하면 발급(갱신)됩니다'}</p>}
        {!license && statusChange && <p className="hint contract-status-message">저장하면 상태가 반영됩니다.</p>}
      </div>
      <LicenseFields
        {...shown}
        disabled={!license}
        startError={startMessage}
        endError={endMessage}
        amount={amountText}
        amountDisabled={!canWrite || busy}
        amountError={submitted ? amountMessage : undefined}
        onAmountChange={(amountText) => {
          if (license) setLicense({ ...license, amountText })
          else setContractAmount(amountText)
        }}
        startRef={startRef}
        onChange={(patch) => setLicense((prev) => (prev ? { ...prev, ...patch } : prev))}
      />
      <div className="contract-edit-grid">
        <TextField label="기술담당" name="techOwner" value={fields.techOwner} disabled={!canWrite} onChange={(techOwner) => set({ techOwner })} />
        <SelectField
          label="점검주기"
          name="inspection"
          value={fields.inspection}
          disabled={!canWrite}
          onChange={(inspection) => set({ inspection: inspection as InspectionCycle })}
        >
          {INSPECTIONS.map((cycle) => (
            <option key={cycle} value={cycle}>
              {INSPECTION_LABELS[cycle]}
            </option>
          ))}
        </SelectField>
      </div>
      <TextArea label="Note" name="note" value={fields.note} disabled={!canWrite} onChange={(note) => set({ note })} />
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <ContractAttachments contractId={contract.id} />
      {confirming === 'end' && (
        <ConfirmDialog
          title="계약 종료 확인"
          message={`저장하면 Deal ${contract.dealName}의 계약이 종료됩니다. 종료한 계약은 다시 발급·갱신할 수 없습니다.`}
          confirmLabel="종료"
          onConfirm={() => stageStatus('ended')}
          onCancel={() => setConfirming(null)}
        />
      )}
      {confirming === 'remove' && (
        <ConfirmDialog
          title="계약 삭제"
          message={`Deal ${contract.dealName}의 계약과 첨부 파일을 삭제합니다. 삭제한 계약은 복구할 수 없습니다.`}
          confirmLabel="삭제"
          danger
          busy={remove.isPending}
          onConfirm={() => void run(() => remove.mutateAsync(contract.id), '계약을 삭제했습니다.')}
          onCancel={() => setConfirming(null)}
        />
      )}
    </Modal>
  )
}
