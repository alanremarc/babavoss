// The edge of a panel. It drags, and the arrows move it.
import { useRef } from "react"
import type { PointerEvent } from "react"
import { cn } from "../ui/cn.ts"
import { PANEL_MAX, PANEL_MIN } from "./panels.ts"

export function Edge({
  label,
  at,
  width,
  onWidth,
  onEnd,
}: {
  label: string
  /** The side of the panel it stands on. */
  at: "left" | "right"
  width: number
  onWidth: (width: number) => void
  onEnd: (width: number) => void
}) {
  const from = useRef<{ x: number; width: number }>(undefined)
  const grows = at === "right" ? 1 : -1
  const within = (width: number) => Math.round(Math.min(Math.max(width, PANEL_MIN), PANEL_MAX, innerWidth - 320))
  const moved = (e: PointerEvent) => within(from.current!.width + (e.clientX - from.current!.x) * grows)
  return (
    <div
      role="separator"
      aria-label={label}
      aria-orientation="vertical"
      aria-valuenow={width}
      aria-valuemin={PANEL_MIN}
      aria-valuemax={PANEL_MAX}
      tabIndex={0}
      className={cn(
        "absolute inset-y-0 z-20 w-2 cursor-col-resize touch-none after:absolute after:inset-y-0 after:left-[3px] after:w-0.5 hover:after:bg-border active:after:bg-ring",
        at === "right" ? "-right-1" : "-left-1"
      )}
      onPointerDown={(e) => {
        if (e.button) return
        e.currentTarget.setPointerCapture(e.pointerId)
        from.current = { x: e.clientX, width }
      }}
      onPointerMove={(e) => from.current && onWidth(moved(e))}
      onPointerUp={(e) => {
        if (!from.current) return
        onEnd(moved(e))
        from.current = undefined
      }}
      onLostPointerCapture={() => (from.current = undefined)}
      onKeyDown={(e) => {
        const step = { ArrowLeft: -16, ArrowRight: 16 }[e.key]
        if (!step) return
        e.preventDefault()
        onWidth(within(width + step * grows))
        onEnd(within(width + step * grows))
      }}
    />
  )
}
