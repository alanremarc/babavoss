// A picture that the person looks into: the wheel zooms towards the pointer, a drag moves it, and a double click goes in
// and out.
import { useEffect, useRef, useState } from "react"
import { ChevronLeft, ChevronRight, Minus, Plus, Scan } from "lucide-react"
import { Bias } from "./bias.ts"
import { Button } from "./button.tsx"
import { cn } from "./cn.ts"
import { working } from "./confirm.tsx"
import { useKeys } from "./keys.ts"
import { Text } from "./layout.tsx"

const whole = { scale: 1, x: 0, y: 0 }
type View = typeof whole
const most = 8

export function Zoom({
  url: next,
  words,
  waiting,
  label,
  onStep,
  onError,
}: {
  url?: string
  /** Said in place of the picture. */
  words?: string
  /** The next picture is being read. The one before stays until then. */
  waiting: boolean
  label: string
  onStep?: (by: 1 | -1) => void
  onError: () => void
}) {
  const place = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number }>(undefined)
  const [view, setView] = useState(whole)
  const [loaded, setLoaded] = useState("")
  const [url, setURL] = useState(next)
  if (next && next !== url) {
    setURL(next)
    setView(whole)
  }
  const shown = waiting ? url : words ? undefined : next
  /** Some of the picture always stays in the place. */
  function within({ scale, x, y }: View): View {
    if (scale === 1) return whole
    const { clientWidth, clientHeight } = place.current!
    const held = (at: number, size: number) =>
      Math.min(Math.max(at, (-size * (scale - 1)) / 2), (size * (scale - 1)) / 2)
    return { scale, x: held(x, clientWidth), y: held(y, clientHeight) }
  }
  /** Keeps the point of the picture at (x, y) where it is, counted from the middle. */
  const zoom = (by: number, x = 0, y = 0) =>
    setView((v) => {
      const scale = Math.min(most, Math.max(1, v.scale * by))
      return within({ scale, x: x - ((x - v.x) * scale) / v.scale, y: y - ((y - v.y) * scale) / v.scale })
    })
  function middle(e: { clientX: number; clientY: number }) {
    const box = place.current!.getBoundingClientRect()
    return [e.clientX - box.left - box.width / 2, e.clientY - box.top - box.height / 2] as const
  }
  // React listens to the wheel in a way that cannot keep the page from scrolling.
  useEffect(() => {
    const box = place.current!
    const turn = (e: WheelEvent) => {
      e.preventDefault()
      zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)), ...middle(e))
    }
    box.addEventListener("wheel", turn, { passive: false })
    return () => box.removeEventListener("wheel", turn)
  }, [])
  useKeys({
    ArrowLeft: onStep && (() => onStep(-1)),
    ArrowRight: onStep && (() => onStep(1)),
    "+": () => zoom(1.5),
    "-": () => zoom(1 / 1.5),
    "0": () => setView(whole),
  })
  const zoomed = view.scale > 1 && !!shown
  return (
    <div className="flex min-h-0 w-full flex-1 flex-col">
      <div
        ref={place}
        className={cn(
          "grid min-h-0 flex-1 touch-none place-items-center overflow-hidden rounded-2xl select-none",
          zoomed ? "cursor-grab active:cursor-grabbing" : shown && "cursor-zoom-in"
        )}
        onPointerDown={(e) => {
          if (e.button || !zoomed) return
          drag.current = { x: e.clientX - view.x, y: e.clientY - view.y }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          const from = drag.current
          if (from) setView((v) => within({ ...v, x: e.clientX - from.x, y: e.clientY - from.y }))
        }}
        onLostPointerCapture={() => (drag.current = undefined)}
        onDoubleClick={(e) => zoom(zoomed ? 0 : 2.5, ...middle(e))}
      >
        {shown ? (
          <img
            key={shown}
            alt={label}
            src={shown}
            draggable={false}
            aria-busy={waiting || undefined}
            className={cn(
              "max-h-full min-h-0 max-w-full rounded-2xl object-contain",
              working,
              loaded === shown && "checkered"
            )}
            style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
            onLoad={() => setLoaded(shown)}
            onError={onError}
          />
        ) : (
          words && <Text tone="muted">{words}</Text>
        )}
      </div>
      <Bias value={bar}>
        <div className="flex h-10 shrink-0 items-center justify-center text-sm text-muted-foreground tabular-nums [&_[data-size=icon]]:size-7 [&_[data-size=icon]_svg]:size-3.5">
          {onStep && <Button icon={ChevronLeft} hint="Previous picture" shortcut="←" onClick={() => onStep(-1)} />}
          <Button icon={Minus} hint="Zoom out" shortcut="-" disabled={!zoomed} onClick={() => zoom(1 / 1.5)} />
          <span className="w-12 text-center">{Math.round(view.scale * 100)}%</span>
          <Button
            icon={Plus}
            hint="Zoom in"
            shortcut="+"
            disabled={!shown || view.scale === most}
            onClick={() => zoom(1.5)}
          />
          <Button icon={Scan} hint="Whole picture" shortcut="0" disabled={!zoomed} onClick={() => setView(whole)} />
          {onStep && <Button icon={ChevronRight} hint="Next picture" shortcut="→" onClick={() => onStep(1)} />}
        </div>
      </Bias>
    </div>
  )
}
const bar = { layout: "Bar" } as const
