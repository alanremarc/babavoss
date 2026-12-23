// The keys of a skill's pages: Escape and Left zoom out, Right zooms in, Up and Down lead to the neighbours or along the rows

import { useEffect } from "react"
import type { PrimitivePlace, Step } from "../../core/skill-steps.ts"
import type { Level } from "../../core/zoom.ts"
import { isOverlayOpen } from "../../parts/dom.ts"
import { useStudio } from "../../tab/context.ts"

function isTyping(el: Element | null): boolean {
  return el instanceof HTMLElement && (el.isContentEditable || el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT")
}

export function useZoomKeys({
  steps,
  targets,
  level,
  primitive,
  stageEl,
}: {
  readonly steps: readonly Step[]
  readonly targets: readonly (Step | undefined)[]
  readonly level: Level
  readonly primitive: PrimitivePlace | null
  /** What holds the rows of the page. */
  readonly stageEl: HTMLElement | null
}): void {
  const { navigate } = useStudio()

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || isTyping(document.activeElement) || isOverlayOpen()) {
        return
      }
      const parentStep = steps.length > 1 ? steps[steps.length - 2] : undefined

      if (event.key === "Escape" || event.key === "ArrowLeft") {
        if (parentStep) {
          event.preventDefault()
          navigate(parentStep.route)
        }

        return
      }
      if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        if (primitive) {
          const target = event.key === "ArrowUp" ? primitive.previous : primitive.next

          if (target) {
            event.preventDefault()
            navigate(target)
          }

          return
        }
        const rows = [...(stageEl?.querySelectorAll<HTMLElement>("[data-zoom-row]") ?? [])]

        if (rows.length > 0) {
          event.preventDefault()
          const cur = rows.indexOf(document.activeElement as HTMLElement)
          const delta = event.key === "ArrowDown" ? 1 : -1
          const nextIdx = cur < 0 ? (delta > 0 ? 0 : rows.length - 1) : (cur + delta + rows.length) % rows.length
          rows[nextIdx]?.focus()
        }

        return
      }
      if (event.key === "ArrowRight") {
        const focusedRoute = (document.activeElement as HTMLElement | null)?.dataset?.route

        if (focusedRoute) {
          event.preventDefault()
          navigate(focusedRoute)

          return
        }
        const deeper = targets[level]

        if (deeper) {
          event.preventDefault()
          navigate(deeper.route)
        }
      }
    }
    window.addEventListener("keydown", onKeyDown, true)

    return () => window.removeEventListener("keydown", onKeyDown, true)
  }, [steps, targets, level, primitive, stageEl, navigate])
}
