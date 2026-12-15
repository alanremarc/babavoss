// The magnification ladder: a press-and-drag scrubbable 5-bar zoom control in the header (`1 · Workspace` through
// `5 · Source`). Pressing anywhere on the track captures the pointer, previews each reachable level live as you drag
// left or right (Escape cancels mid-drag), and commits the navigation once on pointer release; a plain click jumps
// straight to the clicked bar's level.
import { useEffect, useRef, useState } from "react"
import { cn } from "babavoss/kit"
import { useTab } from "babavoss/ui"
import { LEVEL_NAMES, snapLevel, type Level } from "../src/zoom.ts"
import { RING } from "./parts.tsx"

export type Step = { level: Level; route: string; label: string }

const HEIGHTS = ["h-1.5", "h-2", "h-2.5", "h-3", "h-3.5"] as const

const rawLevelAt = (clientX: number, rect: DOMRect): Level => {
  if (rect.width <= 0) return 1

  const ratio = (clientX - rect.left) / rect.width
  const index = Math.max(0, Math.min(LEVEL_NAMES.length - 1, Math.floor(ratio * LEVEL_NAMES.length)))

  return (index + 1) as Level
}

export function Ladder({ targets, level }: { targets: readonly (Step | undefined)[]; level: Level }) {
  const { route, navigate } = useTab()
  const trackRef = useRef<HTMLDivElement>(null)
  const dragPointerRef = useRef<number | null>(null)
  const [dragging, setDragging] = useState(false)
  const [scrubLevel, setScrubLevel] = useState<Level | null>(null)
  const [hoverLevel, setHoverLevel] = useState<Level | null>(null)

  const activeLevel = scrubLevel ?? hoverLevel ?? level
  const previewingNew = activeLevel !== level && Boolean(targets[activeLevel - 1])
  const shownStep = targets[activeLevel - 1]
  const shownName = LEVEL_NAMES[activeLevel - 1]
  const showReadout = dragging || hoverLevel !== null

  // Reset transient preview whenever the committed route changes underneath.
  useEffect(() => {
    dragPointerRef.current = null
    setDragging(false)
    setScrubLevel(null)
  }, [route])

  // Escape mid-drag cancels the scrub cleanly without committing navigation.
  useEffect(() => {
    if (!dragging) return

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      event.preventDefault()
      event.stopPropagation()

      const pointerId = dragPointerRef.current

      dragPointerRef.current = null
      if (pointerId !== null && trackRef.current?.hasPointerCapture(pointerId)) {
        trackRef.current.releasePointerCapture(pointerId)
      }
      setDragging(false)
      setScrubLevel(null)
    }

    window.addEventListener("keydown", onKeyDown, true)

    return () => window.removeEventListener("keydown", onKeyDown, true)
  }, [dragging])

  const resolveAt = (clientX: number): Level => {
    const rect = trackRef.current?.getBoundingClientRect()

    if (!rect) return level

    return snapLevel(rawLevelAt(clientX, rect), level, targets)
  }

  const stepBy = (delta: -1 | 1) => {
    let cursor = level + delta

    while (cursor >= 1 && cursor <= LEVEL_NAMES.length) {
      const target = targets[cursor - 1]

      if (target && target.route !== route) {
        navigate(target.route)

        return
      }
      cursor += delta
    }
  }

  const jumpBoundary = (end: "first" | "last") => {
    const indices = end === "first" ? [0, 1, 2, 3, 4] : [4, 3, 2, 1, 0]

    for (const idx of indices) {
      const target = targets[idx]

      if (target) {
        if (target.route !== route) navigate(target.route)

        return
      }
    }
  }

  return (
    <div className="flex items-center gap-1.5">
      {showReadout && (
        <span
          aria-hidden
          className={cn(
            "hidden max-w-44 items-center gap-1.5 truncate rounded-sm px-1.5 py-0.5 text-badge sm:inline-flex",
            dragging ? "bg-foreground/[0.08] text-foreground" : "bg-foreground/[0.04] text-muted-foreground",
          )}
        >
          <span className={cn(" shrink-0 font-mono font-medium tabular-nums", previewingNew && "text-primary")}>
            {activeLevel}·{shownName}
          </span>
          {shownStep?.label && <span className="truncate opacity-85">{shownStep.label}</span>}
        </span>
      )}

      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label="Magnification zoom ladder (press and drag or use arrow keys)"
        aria-valuemin={1}
        aria-valuemax={LEVEL_NAMES.length}
        aria-valuenow={activeLevel}
        aria-valuetext={`Level ${activeLevel} of ${LEVEL_NAMES.length}: ${shownName}${shownStep?.label ? ` (${shownStep.label})` : ""}`}
        title={
          dragging
            ? `Release to commit Level ${activeLevel} · ${shownName} (Esc cancels)`
            : `Level ${activeLevel} · ${shownName}${shownStep?.label ? ` — ${shownStep.label}` : ""} (click or drag to zoom)`
        }
        onPointerDown={(event) => {
          if (event.button !== 0) return
          event.preventDefault()
          event.currentTarget.setPointerCapture(event.pointerId)
          dragPointerRef.current = event.pointerId
          setDragging(true)
          setScrubLevel(resolveAt(event.clientX))
        }}
        onPointerMove={(event) => {
          const next = resolveAt(event.clientX)

          if (dragPointerRef.current === event.pointerId) {
            setScrubLevel((prev) => (prev === next ? prev : next))
          } else {
            setHoverLevel((prev) => (prev === next ? prev : next))
          }
        }}
        onPointerUp={(event) => {
          if (dragPointerRef.current !== event.pointerId) return

          const committed = resolveAt(event.clientX)
          const target = targets[committed - 1]

          dragPointerRef.current = null
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId)
          }
          setDragging(false)
          setScrubLevel(null)

          if (target && target.route !== route) {
            navigate(target.route)
          }
        }}
        onPointerCancel={(event) => {
          if (dragPointerRef.current === event.pointerId) {
            dragPointerRef.current = null
            setDragging(false)
            setScrubLevel(null)
          }
        }}
        onPointerLeave={() => {
          if (dragPointerRef.current === null) setHoverLevel(null)
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
            event.preventDefault()
            event.stopPropagation()
            stepBy(-1)
          } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
            event.preventDefault()
            event.stopPropagation()
            stepBy(1)
          } else if (event.key === "Home") {
            event.preventDefault()
            event.stopPropagation()
            jumpBoundary("first")
          } else if (event.key === "End") {
            event.preventDefault()
            event.stopPropagation()
            jumpBoundary("last")
          }
        }}
        className={cn(
          "flex h-7 shrink-0 cursor-ew-resize items-end rounded-md px-1.5 pb-1.5 transition-colors touch-none select-none",
          dragging ? "bg-foreground/[0.09] ring-1 ring-border" : "hover:bg-foreground/[0.05]",
          RING,
        )}
      >
        {LEVEL_NAMES.map((name, index) => {
          const n = (index + 1) as Level
          const reachable = Boolean(targets[index])
          const isTarget = n === activeLevel
          const isCommittedHere = n === level
          const isUnderActive = n < activeLevel

          return (
            <span key={name} aria-hidden className="flex h-full w-3.5 items-end justify-center">
              <span
                className={cn(
                  "w-1.5 rounded-[1.5px] transition-all motion-reduce:transition-none",
                  HEIGHTS[index],
                  isTarget
                    ? dragging && !isCommittedHere
                      ? "scale-x-110 bg-primary"
                      : "bg-foreground"
                    : isUnderActive && reachable
                      ? dragging
                        ? "bg-primary/50"
                        : "bg-foreground/50"
                      : reachable
                        ? "bg-foreground/22"
                        : "bg-foreground/[0.08]",
                )}
              />
            </span>
          )
        })}
      </div>
    </div>
  )
}
