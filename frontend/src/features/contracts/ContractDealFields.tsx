import { useId, useState, type ReactNode } from 'react'
import { useUpdateDeal } from '../../data/deals'
import { useVendors } from '../../data/vendors'
import { parseId } from '../../shared/model/ids'
import { userLabel } from '../../shared/model/period'
import type { DealPatch, LicenseContract } from '../../shared/model/types'
import { Notice } from '../../shared/ui/Notice'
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

export function ContractDealFields({ contract, canEdit }: { contract: LicenseContract; canEdit: boolean }) {
  const headingId = useId()
  const update = useUpdateDeal()
  const vendors = useVendors().data ?? []
  const [saved, setSaved] = useState<Pick<LicenseContract, 'vendor' | 'product'> | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const { vendor, product } = saved ?? contract
  const vendorOptions = vendors.map(({ id, name }) => ({ value: String(id), label: name }))
  if (vendor === null) vendorOptions.unshift({ value: '', label: '선택하세요' })

  async function save(patch: Pick<DealPatch, 'vendorId' | 'product'>, message: string) {
    setNotice(null)
    const deal = await update.mutateAsync({ code: contract.dealCode, patch })
    setSaved({ vendor: deal.vendor, product: deal.product })
    setNotice(message)
  }

  return (
    <section aria-labelledby={headingId} className="contract-deal-values">
      <h3 id={headingId} className="contract-deal-heading">Deal 정보</h3>
      <div className="contract-edit-grid">
        <DealValue label="고객사명" value={contract.customer} />
        <DealValue label="Vendor" value={(
          <InlineEdit
            label="Vendor"
            canEdit={canEdit && vendors.length > 0}
            otherSaving={update.isPending}
            kind="select"
            options={vendorOptions}
            initial={vendor ? String(vendor.id) : ''}
            display={vendor?.name ?? '-'}
            onSave={async (value) => {
              const vendorId = parseId(value)
              if (vendorId === undefined) throw new Error(VENDOR_REQUIRED_MESSAGE)
              await save({ vendorId }, 'Vendor가 변경되었습니다.')
            }}
          />
        )} />
        <DealValue label="제품명" value={(
          <InlineEdit
            label="제품명"
            canEdit={canEdit}
            otherSaving={update.isPending}
            initial={product}
            display={product || '-'}
            onSave={async (value) => {
              const next = value.trim()
              if (next !== product) await save({ product: next }, '제품명이 변경되었습니다.')
            }}
          />
        )} />
        <DealValue label="파트너사" value={contract.partner ?? ''} />
        <DealValue label="담당영업" value={userLabel(contract.salesOwner)} />
      </div>
      {notice && <Notice kind="success" onClose={() => setNotice(null)}>{notice}</Notice>}
    </section>
  )
}
