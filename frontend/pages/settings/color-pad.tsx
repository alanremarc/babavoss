// A field to pick a theme's hue and vividness from, with its wash and a surprise under it

import { type KeyboardEvent, type PointerEvent, useRef, useState } from "react"
import { DicesIcon } from "lucide-react"
import { bounded, Button, Segmented, VIVID_CHROMA, type Theme } from "babavoss/ui"
import { HUE_STOPS, surpriseTheme, WASH_OPTIONS, washOf } from "../../core/appearance-choices.ts"

export function ColorPad({
  value,
  dark,
  onPreview,
  onCommit,
}: {
  readonly value: Theme
  readonly dark: boolean
  readonly onPreview: (theme: Theme) => void
  readonly onCommit: (theme: Theme) => void
}) {
  const padRef = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)
  const [draft, setDraft] = useState<Theme | null>(null)
  const displayed = draft ?? value
  const latest = useRef(displayed)
  latest.current = displayed

  const pickAt = (clientX: number, clientY: number): Theme => {
    const rect = padRef.current!.getBoundingClientRect()
    const x = Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)))
    const y = Math.min(1, Math.max(0, (clientY - rect.top) / Math.max(1, rect.height)))

    return bounded({
      hue: Math.round(x * 360),
      tint: latest.current.tint,
      vivid: Math.round((1 - y) * 100),
    })
  }

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.currentTarget.focus({ preventScroll: true })
    event.currentTarget.setPointerCapture(event.pointerId)
    dragging.current = true
    const next = pickAt(event.clientX, event.clientY)
    latest.current = next
    setDraft(next)
    onPreview(next)
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) {
      return
    }
    const next = pickAt(event.clientX, event.clientY)
    latest.current = next
    setDraft(next)
    onPreview(next)
  }

  const finishDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) {
      return
    }
    dragging.current = false
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    const committed = latest.current
    setDraft(null)
    onCommit(committed)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 15 : 5
    let next: Theme | undefined

    if (event.key === "ArrowRight") {
      next = bounded({ ...displayed, hue: (displayed.hue + step) % 360 })
    } else if (event.key === "ArrowLeft") {
      next = bounded({ ...displayed, hue: (displayed.hue - step + 360) % 360 })
    } else if (event.key === "ArrowUp") {
      next = bounded({ ...displayed, vivid: displayed.vivid + step })
    } else if (event.key === "ArrowDown") {
      next = bounded({ ...displayed, vivid: displayed.vivid - step })
    }

    if (!next) {
      return
    }
    event.preventDefault()
    onCommit(next)
  }

  const puckLeft = `${(displayed.hue / 360) * 100}%`
  const puckTop = `${100 - displayed.vivid}%`
  const wash = washOf(displayed.tint)
  const neutralFloor = dark ? "oklch(0.24 0 0)" : "oklch(0.92 0 0)"

  return (
    <div data-slot="dynamic-theme-pad" className="flex flex-col gap-2.5 pt-0.5">
      <div
        ref={padRef}
        role="slider"
        tabIndex={0}
        aria-label="Color field: drag horizontally for hue and vertically for vividness"
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(displayed.hue)}
        aria-valuetext={`Hue ${Math.round(displayed.hue)} degrees, vividness ${Math.round(displayed.vivid)}%`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onKeyDown={onKeyDown}
        style={{
          backgroundImage: `linear-gradient(to bottom, transparent 0%, ${neutralFloor} 100%), linear-gradient(to right, ${HUE_STOPS})`,
        }}
        className="relative h-24 w-full cursor-crosshair touch-none overflow-hidden rounded-lg ring-1 ring-foreground/12 ring-inset select-none outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span
          aria-hidden
          style={{
            left: puckLeft,
            top: puckTop,
            backgroundColor: `oklch(${dark ? 0.72 : 0.56} ${(displayed.vivid / 100) * VIVID_CHROMA} ${displayed.hue})`,
          }}
          className="pointer-events-none absolute size-4.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background shadow-md ring-1 ring-foreground/25 transition-transform duration-75"
        />
      </div>

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-meta text-muted-foreground">Wash</span>
          <Segmented
            label="Program wash"
            value={wash}
            options={WASH_OPTIONS.map((o) => ({ value: o.id, label: o.label }))}
            onChange={(id) => {
              const target = WASH_OPTIONS.find((o) => o.id === id)

              if (target) {
                onCommit(bounded({ ...displayed, tint: target.tint }))
              }
            }}
          />
        </div>
        <Button type="button" variant="outline" size="sm" className="gap-1.5 text-meta" onClick={() => onCommit(surpriseTheme(displayed.hue))}>
          <DicesIcon className="size-3.5" aria-hidden />
          <span>Surprise</span>
        </Button>
      </div>
    </div>
  )
}
