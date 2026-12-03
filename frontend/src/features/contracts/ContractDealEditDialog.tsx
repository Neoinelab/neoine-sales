import { useState } from 'react'
import { useDeal } from '../../data/deals'
import { useLabels } from '../../data/labels'
import type { DealDetail, Me } from '../../shared/model/types'
import { ErrorBanner } from '../../shared/ui/ErrorBanner'
import { Modal } from '../../shared/ui/Modal'
import { DealForm } from '../deals/form/DealForm'

interface ContractDealEditDialogProps {
  dealCode: string
  me: Me
  onSaved: (deal: DealDetail) => void
  onClose: () => void
}

export function ContractDealEditDialog({ dealCode, me, onSaved, onClose }: ContractDealEditDialogProps) {
  const deal = useDeal(dealCode)
  const labels = useLabels()
  const [labelsSettled, setLabelsSettled] = useState(false)
  if (!labelsSettled && !labels.isPending) setLabelsSettled(true)
  const title = 'Deal 수정'

  if (deal.data && labelsSettled) {
    return <DealForm original={deal.data} me={me} dialog={{ title, onSaved, onClose }} />
  }

  return (
    <Modal title={title} className="deal-form-dialog" onClose={onClose} footer={<button type="button" onClick={onClose}>취소</button>}>
      {deal.error ? <ErrorBanner error={deal.error} /> : <p role="status">불러오는 중…</p>}
    </Modal>
  )
}
