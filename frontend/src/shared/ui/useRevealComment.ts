import { useEffect, useRef } from 'react'

export function useRevealComment(commentId: number | undefined, available: boolean) {
  const item = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (commentId === undefined || !available) return
    item.current?.focus({ preventScroll: true })
    item.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [available, commentId])
  return item
}
