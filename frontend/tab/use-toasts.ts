// Short messages to the person, each gone after a moment

import { useCallback, useRef, useState } from "react"

interface Toast {
  readonly id: number
  readonly text: string
}

export function useToasts() {
  const [toasts, setToasts] = useState<readonly Toast[]>([])
  const seqRef = useRef(0)

  const notify = useCallback((text: string) => {
    seqRef.current += 1
    const id = seqRef.current
    setToasts((cur) => [...cur, { id, text }])
    setTimeout(() => {
      setToasts((cur) => cur.filter((t) => t.id !== id))
    }, 2600)
  }, [])

  return { toasts, notify }
}
