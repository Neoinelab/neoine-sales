import { useId, type ReactNode } from 'react'
import { useVendors } from '../../data/vendors'
import { parseId } from '../../shared/model/ids'
import { userLabel } from '../../shared/model/period'
import type { LicenseContract } from '../../shared/model/types'
import { InlineEdit } from '../deals/detail/InlineEdit'
import { VENDOR_REQUIRED_MESSAGE } from '../deals/form/formState'

function DealValue({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="contract-deal-value">
      <span className="contract-edit-label">{label}</span>
      {typeof value === 'string' ? <span>{value || '-'}</span> : value}
    </div>
  )
}

type DealDraft = Pick<LicenseContract, 'vendor' | 'product'>

interface ContractDealFieldsProps {
  contract: LicenseContract
  draft: DealDraft
  canEdit: boolean
  onChange: (patch: Partial<DealDraft>) => void
}

export function ContractDealFields({ contract, draft, canEdit, onChange }: ContractDealFieldsProps) {
  const headingId = useId()
  const vendors = useVendors().data ?? []
  const { vendor, product } = draft
  const vendorOptions = vendors.map(({ id, name }) => ({ value: String(id), label: name }))
  if (vendor === null) vendorOptions.unshift({ value: '', label: '선택하세요' })

  return (
    <section aria-labelledby={headingId} className="contract-deal-values">
      <h3 id={headingId} className="contract-deal-heading">Deal 정보</h3>
      <div className="contract-edit-grid">
        <DealValue label="고객사명" value={contract.customer} />
        <DealValue label="Vendor" value={(
          <InlineEdit
            label="Vendor"
            canEdit={canEdit && vendors.length > 0}
            kind="select"
            options={vendorOptions}
            initial={vendor ? String(vendor.id) : ''}
            display={vendor?.name ?? '-'}
            onSave={async (value) => {
              const selected = vendors.find(({ id }) => id === parseId(value))
              if (!selected) throw new Error(VENDOR_REQUIRED_MESSAGE)
              onChange({ vendor: { id: selected.id, name: selected.name } })
            }}
          />
        )} />
        <DealValue label="제품명" value={(
          <InlineEdit
            label="제품명"
            canEdit={canEdit}
            saveOnBlur
            initial={product}
            display={product || '-'}
            onSave={async (value) => onChange({ product: value.trim() })}
          />
        )} />
        <DealValue label="파트너사" value={contract.partner ?? ''} />
        <DealValue label="담당영업" value={userLabel(contract.salesOwner)} />
      </div>
    </section>
  )
}
