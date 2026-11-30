import { AutoGrowTextArea } from './AutoGrowTextArea'
import type { InlineControlContext } from './InlineEdit'

export function ActionTextArea({ value, onChange, inputLabel, startHeight, busy }: InlineControlContext) {
  return <AutoGrowTextArea label={inputLabel} value={value} onChange={onChange} startHeight={startHeight} disabled={busy} />
}
