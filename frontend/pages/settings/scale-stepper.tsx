// The size of text: two buttons, and a figure between them to drag, type over with keys, or click back to 100%

import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from "react"
import { MinusIcon, PlusIcon } from "lucide-react"
import { cn } from "babavoss/ui"
import { clampScale, SCALE_FINE_STEP, SCALE_MAX, SCALE_MIN, SCALE_STEP } from "../../core/appearance-choices.ts"

export function ScaleStepper({
  value,
  onPreview,
  onCommit,
}: {
  readonly value: number
  readonly onPreview: (next: number) => void
  readonly onCommit: (next: number) => void
}) {
  const [draft, setDraft] = useState<number | null>(null)
  const [scrubbing, setScrubbing] = useState(false)
  const dragRef = useRef<{
    startX: number
    startVal: number
    currentVal: number
    moved: boolean
    cancelled: boolean
  } | null>(null)

  const displayed = draft ?? value
  const pct = Math.round(displayed * 100)

  useEffect(() => {
    if (!scrubbing) {
      return
    }
    const onKey = (ev: globalThis.KeyboardEvent) => {
      if (ev.key !== "Escape" || !dragRef.current) {
        return
      }
      ev.preventDefault()
      const original = dragRef.current.startVal
      dragRef.current.cancelled = true
      dragRef.current = null
      setDraft(null)
      setScrubbing(false)
      onPreview(original)
    }
    window.addEventListener("keydown", onKey)

    return () => window.removeEventListener("keydown", onKey)
  }, [scrubbing, onPreview])

  const onReadoutPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) {
      return
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      startX: event.clientX,
      startVal: value,
      currentVal: value,
      moved: false,
      cancelled: false,
    }
  }

  const onReadoutPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current
    if (!drag || drag.cancelled) {
      return
    }
    const dx = event.clientX - drag.startX
    if (!drag.moved && Math.abs(dx) < 3) {
      return
    }
    if (!drag.moved) {
      drag.moved = true
      setScrubbing(true)
    }
    const step = event.altKey ? SCALE_FINE_STEP : SCALE_STEP
    const pxPerStep = event.altKey ? 6 : 12
    const steps = Math.trunc(dx / pxPerStep)
    const next = clampScale(drag.startVal + steps * step)
    if (next !== drag.currentVal) {
      drag.currentVal = next
      setDraft(next)
      onPreview(next)
    }
  }

  const finishReadoutDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current
    if (!drag) {
      return
    }
    dragRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    setDraft(null)
    setScrubbing(false)
    if (drag.cancelled) {
      return
    }
    if (!drag.moved) {
      if (Math.round(drag.startVal * 100) !== 100) {
        onCommit(1)
      }
      return
    }
    if (drag.currentVal !== drag.startVal) {
      onCommit(drag.currentVal)
    }
  }

  const onReadoutKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const step = event.altKey ? SCALE_FINE_STEP : SCALE_STEP
    if (event.key === "ArrowUp" || event.key === "ArrowRight") {
      event.preventDefault()
      onCommit(clampScale(displayed + step))
    } else if (event.key === "ArrowDown" || event.key === "ArrowLeft") {
      event.preventDefault()
      onCommit(clampScale(displayed - step))
    } else if (event.key === "Home") {
      event.preventDefault()
      onCommit(SCALE_MIN)
    } else if (event.key === "End") {
      event.preventDefault()
      onCommit(SCALE_MAX)
    } else if (event.key === "0" || event.key === "Backspace") {
      event.preventDefault()
      onCommit(1)
    }
  }

  return (
    <div data-slot="scale-stepper" className="inline-flex w-fit items-center gap-0.5 rounded-md bg-well p-0.5">
      <button
        type="button"
        aria-label="Decrease text size"
        title="Decrease text size (−5%)"
        disabled={pct <= 85}
        onClick={() => onCommit(clampScale(displayed - SCALE_STEP))}
        className="inline-flex size-6 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-35 outline-none"
      >
        <MinusIcon className="size-3" aria-hidden />
      </button>
      <button
        type="button"
        role="spinbutton"
        data-slot="scale-stepper-readout"
        aria-label="Text size"
        aria-valuemin={85}
        aria-valuemax={125}
        aria-valuenow={pct}
        aria-valuetext={`${pct}%`}
        title={pct === 100 ? "Drag horizontally to scrub (Alt = 1% steps)" : "Click to reset to 100%, or drag to scrub"}
        onPointerDown={onReadoutPointerDown}
        onPointerMove={onReadoutPointerMove}
        onPointerUp={finishReadoutDrag}
        onPointerCancel={finishReadoutDrag}
        onKeyDown={onReadoutKeyDown}
        className={cn(
          "inline-flex h-6 min-w-13 cursor-ew-resize touch-none items-center justify-center rounded-sm bg-card px-2 text-meta font-medium text-foreground shadow-2xs tabular-nums select-none outline-none focus-visible:ring-2 focus-visible:ring-ring",
          scrubbing && "ring-2 ring-ring/40",
        )}
      >
        {pct}%
      </button>
      <button
        type="button"
        aria-label="Increase text size"
        title="Increase text size (+5%)"
        disabled={pct >= 125}
        onClick={() => onCommit(clampScale(displayed + SCALE_STEP))}
        className="inline-flex size-6 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-35 outline-none"
      >
        <PlusIcon className="size-3" aria-hidden />
      </button>
    </div>
  )
}
