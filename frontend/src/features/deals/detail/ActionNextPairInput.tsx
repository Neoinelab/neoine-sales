import { DateInput } from '../../../shared/ui/DateInput'
import { AutoGrowTextArea } from './AutoGrowTextArea'
import { decodePair, encodePair } from './actionEdit'
import type { InlineControlContext } from './InlineEdit'

export function ActionNextPairInput({ value, onChange, commit, startHeight, busy }: InlineControlContext) {
  const { next, due } = decodePair(value)
  return (
    <>
      <AutoGrowTextArea
        label="Next Action"
        value={next}
        startHeight={startHeight}
        disabled={busy}
        // Next Action을 모두 지우면 Due Date도 비운다(Next Action 없이 Due Date는 저장할 수 없다).
        onChange={(v) => onChange(encodePair(v, v.trim() === '' ? '' : due))}
      />
      <DateInput
        aria-label="Due Date"
        disabled={busy}
        value={due}
        onChange={(v) => onChange(encodePair(next, v))}
        onEnter={(v) => commit(encodePair(next, v))}
        onPicked={(v) => commit(encodePair(next, v))}
      />
    </>
  )
}
