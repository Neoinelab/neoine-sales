import type { ActionUpdateInput } from '../../../shared/model/inputs'
import type { DealAction } from '../../../shared/model/types'
import { dueDatePatch, encodePair, nextActionPatch, nextActionTextPatch, progressPatch } from './actionEdit'
import { ActionNextPairInput } from './ActionNextPairInput'
import { ActionTextArea } from './ActionTextArea'
import { InlineEdit } from './InlineEdit'

interface ActionInlineFieldProps {
  action: DealAction
  field: 'progress' | 'nextAction' | 'nextActionWithDueDate' | 'dueDate'
  canEdit: boolean
  saving: boolean
  onSave: (patch: Partial<ActionUpdateInput>) => Promise<void>
}

export function ActionInlineField({ action, field, canEdit, saving, onSave }: ActionInlineFieldProps) {
  if (field === 'dueDate') {
    return (
      <InlineEdit
        label="Due Date"
        kind="date"
        saveOnBlur
        otherSaving={saving}
        canEdit={canEdit && Boolean(action.nextAction)}
        display={action.dueDate ?? '—'}
        initial={action.dueDate ?? ''}
        onSave={(value) => onSave(dueDatePatch(action, value))}
      />
    )
  }
  const paired = field === 'nextActionWithDueDate'
  const currentText = (field === 'progress' ? action.progress : action.nextAction) ?? ''
  const label = { progress: '진행사항', nextAction: 'Next Action', nextActionWithDueDate: 'Next Action · Due Date' }[field]
  const patch = { progress: progressPatch, nextAction: nextActionTextPatch, nextActionWithDueDate: nextActionPatch }[field]
  return (
    <InlineEdit
      label={label}
      fill
      saveOnBlur
      otherSaving={saving}
      kind="custom"
      canEdit={canEdit}
      display={<span className="dd-action-text">{currentText || '—'}</span>}
      initial={paired ? encodePair(currentText, action.dueDate ?? '') : currentText}
      control={paired ? ActionNextPairInput : ActionTextArea}
      onSave={(value) => onSave(patch(action, value))}
    />
  )
}
