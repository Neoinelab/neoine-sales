import { useEffect, useRef, useState } from 'react'
import { useCommentWriting, useCreateComment } from '../../../data/comments'
import { messageOf } from './detailHelpers'

interface CommentComposerProps {
  dealCode: string
  /** 있으면 그 Action의 Comment, 없으면 Deal Comment. */
  actionId?: number
  focus?: 'inline' | 'modal'
}

export function CommentComposer({ dealCode, actionId, focus }: CommentComposerProps) {
  const create = useCreateComment()
  const [body, setBody] = useState('')
  const [error, setError] = useState<string | null>(null)
  const boxRef = useRef<HTMLTextAreaElement>(null)
  const writing = useCommentWriting()
  const refocus = useRef(false)

  useEffect(() => {
    if (focus === 'inline') boxRef.current?.focus()
  }, [focus])

  // 저장 중에는 입력 칸이 꺼져 포커스를 둘 수 없으므로, 다시 켜진 뒤에 포커스를 돌려준다.
  useEffect(() => {
    if (!writing && refocus.current) {
      refocus.current = false
      boxRef.current?.focus()
    }
  }, [writing])

  async function save() {
    if (writing || !body.trim()) return
    setError(null)
    try {
      await create.mutateAsync({ dealCode, body, ...(actionId === undefined ? {} : { actionId }) })
      setBody('')
      refocus.current = true
      boxRef.current?.focus()
    } catch (caught) {
      setError(messageOf(caught))
    }
  }

  return (
    <div className="cm-composer">
      <div className="comment-input-row">
        <label className="field">
          <span>Comment 입력</span>
          <textarea
            ref={boxRef}
            rows={3}
            placeholder="Comment를 입력하세요"
            disabled={writing}
            data-autofocus={focus === 'modal' ? '' : undefined}
            value={body}
            aria-invalid={error ? true : undefined}
            onChange={(e) => {
              setBody(e.target.value)
              setError(null)
            }}
          />
        </label>
        <button type="button" className="primary" disabled={writing || !body.trim()} onClick={() => void save()}>
          저장
        </button>
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </div>
  )
}
