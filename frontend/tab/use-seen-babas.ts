// The babas this tab had in view, the last one first, so that the palette can lead back to the one before

import { useEffect, useState } from "react"
import { recall, remember } from "./session.ts"
import { noteUsed } from "./used-babas.ts"

const seenKey = (slug: string): string => `studio.seen.${slug}`

/** Returns the baba that was in view before the present one, or last when none is in view. */
export function useSeenBabas(slug: string, activeId: string | null): string | null {
  const [seen, setSeen] = useState<readonly string[]>(() => (recall(seenKey(slug)) ?? "").split(" ").filter(Boolean))
  if (activeId && seen[0] !== activeId) {
    setSeen([activeId, ...seen.filter((id) => id !== activeId)].slice(0, 20))
  }

  useEffect(() => remember(seenKey(slug), seen.join(" ")), [seen, slug])

  useEffect(() => {
    if (!activeId) {
      return
    }
    noteUsed(activeId)

    return () => noteUsed(activeId)
  }, [activeId])

  return seen.find((id) => id !== activeId) ?? null
}
