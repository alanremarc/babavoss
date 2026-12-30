// Draws only the rows on the screen, for lists with thousands of them.
import { useLayoutEffect, useState } from "react"
import type { RefObject } from "react"

const SPARE = 12
/** Finds the rows in view of the nearest part that scrolls. All rows have one height. */
export function useWindow(ref: RefObject<HTMLElement | null>, count: number, height: number) {
  const [range, setRange] = useState<readonly [number, number]>([0, 60])
  useLayoutEffect(() => {
    const list = ref.current
    if (!list) return
    const pane = list.closest<HTMLElement>(".pane") ?? document.documentElement
    function measure() {
      const top = pane.getBoundingClientRect().top - list!.getBoundingClientRect().top
      const from = Math.max(0, Math.floor(top / height) - SPARE)
      const to = Math.max(from, Math.ceil((top + pane.clientHeight) / height) + SPARE)
      setRange((was) => (was[0] === from && was[1] === to ? was : [from, to]))
    }
    measure()
    const sizes = new ResizeObserver(measure)
    sizes.observe(pane)
    // What stands above the list can become shorter, and the rows then come into view without a scroll.
    for (const part of pane.children) sizes.observe(part)
    pane.addEventListener("scroll", measure, { passive: true })
    return () => {
      sizes.disconnect()
      pane.removeEventListener("scroll", measure)
    }
  }, [ref, count, height])
  return [Math.min(range[0], count), Math.min(range[1], count)] as const
}
