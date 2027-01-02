// A picture that the person looks into: the wheel zooms towards the pointer, a drag moves it, and a double click goes in
// and out.
import { useState } from "react"
import { ChevronLeft, ChevronRight, Minus, Plus, Scan } from "lucide-react"
import { Bias } from "./bias.ts"
import { Button } from "./button.tsx"
import { cn } from "./cn.ts"
import { working } from "./confirm.tsx"
import { useKeys } from "./keys.ts"
import { Text } from "./layout.tsx"
import { most, useZoom } from "./use-zoom.ts"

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
  const { place, view, zoomed: enlarged, zoom, whole, bind } = useZoom()
  const [loaded, setLoaded] = useState("")
  const [url, setURL] = useState(next)
  if (next && next !== url) {
    setURL(next)
    whole()
  }
  const shown = waiting ? url : words ? undefined : next
  useKeys({
    ArrowLeft: onStep && (() => onStep(-1)),
    ArrowRight: onStep && (() => onStep(1)),
    "+": () => zoom(1.5),
    "-": () => zoom(1 / 1.5),
    "0": whole,
  })
  const zoomed = enlarged && !!shown
  return (
    <div className="flex min-h-0 w-full flex-1 flex-col">
      <div
        ref={place}
        className={cn(
          "grid min-h-0 flex-1 touch-none place-items-center overflow-hidden rounded-2xl select-none",
          zoomed ? "cursor-grab active:cursor-grabbing" : shown && "cursor-zoom-in"
        )}
        {...(shown ? bind : {})}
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
            style={{ transform: view.transform }}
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
          <Button icon={Scan} hint="Whole picture" shortcut="0" disabled={!zoomed} onClick={whole} />
          {onStep && <Button icon={ChevronRight} hint="Next picture" shortcut="→" onClick={() => onStep(1)} />}
        </div>
      </Bias>
    </div>
  )
}
const bar = { layout: "Bar" } as const
