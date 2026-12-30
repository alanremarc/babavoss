// The edge of a panel. It drags, the arrows move it, and past its smallest width the panel is hidden.
import { useRef } from "react"
import type { CSSProperties, PointerEvent } from "react"
import { cn } from "../ui/cn.ts"
import { PANEL_MAX, PANEL_MIN, PANEL_USUAL } from "./panels.ts"
import type { PanelState } from "./panels.ts"

/** Stands in the ground around the panels and not in one of them, so that a drag can hide a panel and bring it back. */
export function Edge({
  label,
  at,
  state,
  fixed = false,
  className,
  style,
  onMove,
  onEnd,
}: {
  label: string
  /** The side of the panel it stands on. */
  at: "left" | "right"
  state: PanelState
  /** Keeps the panel in sight, because something else decides about that. */
  fixed?: boolean
  className?: string
  style?: CSSProperties
  onMove: (next: PanelState) => void
  onEnd: (next: PanelState) => void
}) {
  const from = useRef<{ x: number; state: PanelState; moved: boolean }>(undefined)
  const { hidden } = state
  const grows = at === "right" ? 1 : -1
  /** A hidden panel keeps the width it comes back with. */
  function sized(start: PanelState, by: number): PanelState {
    const width = (start.hidden ? 0 : start.width) + by * grows
    if (width < PANEL_MIN / 2 && !fixed) return { ...start, hidden: true }
    return { width: Math.round(Math.max(Math.min(width, PANEL_MAX, innerWidth - 320), PANEL_MIN)), hidden: false }
  }
  function next(e: PointerEvent) {
    const start = from.current!
    if (!start.moved) return start.state.hidden ? { ...start.state, hidden: false } : start.state
    return sized(start.state, e.clientX - start.x)
  }
  return (
    <div
      role="separator"
      aria-label={label}
      aria-orientation="vertical"
      aria-valuenow={hidden ? 0 : state.width}
      aria-valuemin={fixed ? PANEL_MIN : 0}
      aria-valuemax={PANEL_MAX}
      tabIndex={0}
      className={cn(
        "absolute z-20 w-2 cursor-col-resize touch-none after:absolute after:inset-y-0 after:left-[3px] after:w-0.5 after:rounded-full hover:after:bg-border active:after:bg-ring",
        className
      )}
      style={style}
      onPointerDown={(e) => {
        if (e.button) return
        e.currentTarget.setPointerCapture(e.pointerId)
        from.current = { x: e.clientX, state, moved: false }
      }}
      onPointerMove={(e) => {
        if (!from.current) return
        // A hand trembles, and a click is not a drag.
        if (Math.abs(e.clientX - from.current.x) > 3) from.current.moved = true
        if (from.current.moved) onMove(next(e))
      }}
      onPointerUp={(e) => {
        if (!from.current) return
        onEnd(next(e))
        from.current = undefined
      }}
      onLostPointerCapture={() => (from.current = undefined)}
      onDoubleClick={() => onEnd({ width: PANEL_USUAL, hidden: false })}
      onKeyDown={(e) => {
        const step = { ArrowLeft: -16, ArrowRight: 16 }[e.key]
        if (!step) return
        e.preventDefault()
        if (hidden) {
          if (step * grows > 0) onEnd({ ...state, hidden: false })
        } else if (!fixed && state.width <= PANEL_MIN && step * grows < 0) onEnd({ ...state, hidden: true })
        else onEnd(sized(state, step))
      }}
    />
  )
}
