// Where the person left each screen, so that coming back finds the same rows.
import { createContext, useLayoutEffect, useRef } from "react"
import type { RefObject } from "react"

type Place = { top: number; row: string }
const left = new Map<string, Place>()
/** A row says that it was opened. */
export const Leave = createContext<(row: string) => void>(() => {})

/** Starts a new place at its top and an earlier one where it was left. Returns what a row calls when it opens. */
export function useReturn(pane: RefObject<HTMLElement | null>, place: string) {
  const shown = useRef<string>(undefined)
  const returning = useRef<Place>(undefined)
  useLayoutEffect(() => {
    const root = pane.current!
    if (shown.current !== place) {
      shown.current = place
      returning.current = left.get(place)
      left.delete(place)
      root.scrollTop = 0
    }
    // Rows can arrive later than the screen, so the place waits for them.
    const at = returning.current
    if (!at) return
    root.scrollTop = at.top
    const row = root.querySelector<HTMLElement>(`[data-object="${CSS.escape(at.row)}"]`)
    row?.focus({ preventScroll: true })
    if (row) returning.current = undefined
  })
  return (row: string) => void left.set(place, { top: pane.current!.scrollTop, row })
}
