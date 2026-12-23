// The baba last in view in this tab, to go back to it from the sheet of the home

import { useCallback, useEffect, useRef } from "react"
import { recall, remember } from "./session.ts"

const lastBabaKey = (slug: string): string => `studio.lastBaba.${slug}`

export function useLastBaba(slug: string, activeId: string | null): () => string | null {
  const last = useRef<string | null>(recall(lastBabaKey(slug)))

  useEffect(() => {
    if (activeId) {
      last.current = activeId
      remember(lastBabaKey(slug), activeId)
    }
  }, [activeId, slug])

  return useCallback(() => last.current, [])
}
