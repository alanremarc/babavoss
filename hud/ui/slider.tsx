// A number that is found by dragging, with its value beside the line.
import { Slider as SliderPrimitive } from "radix-ui"
import { cn } from "./cn.ts"

/** A number between two ends. `onEnd` comes once, when the person lets go. */
export function Slider({
  label,
  value,
  onChange,
  onEnd,
  min = 0,
  max = 100,
  step = 1,
  format = String,
  disabled,
  className,
}: {
  label: string
  value: number
  onChange: (next: number) => void
  onEnd?: (next: number) => void
  min?: number
  max?: number
  step?: number
  /** The value in words, such as with its unit. */
  format?: (value: number) => string
  disabled?: boolean
  className?: string
}) {
  // The longer end holds the place, so the line keeps its length.
  const widest = Math.max(format(min).length, format(max).length, format(value).length)
  return (
    <div className={cn("flex h-7 w-full min-w-0 items-center gap-2.5", className)}>
      <SliderPrimitive.Root
        data-slot="slider"
        value={[value]}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onValueChange={([next]) => onChange(next!)}
        onValueCommit={([next]) => onEnd?.(next!)}
        className="relative flex h-full min-w-0 flex-1 touch-none items-center select-none data-disabled:opacity-50"
      >
        <SliderPrimitive.Track className="relative h-1 flex-1 overflow-hidden rounded-full bg-accent">
          <SliderPrimitive.Range className="absolute h-full bg-foreground" />
        </SliderPrimitive.Track>
        <SliderPrimitive.Thumb
          aria-label={label}
          aria-valuetext={format(value)}
          className="block size-3 rounded-full bg-foreground outline-none focus-visible:ring-4 focus-visible:ring-ring/40 pointer-coarse:size-5"
        />
      </SliderPrimitive.Root>
      <span
        aria-hidden
        className="shrink-0 text-right text-sm text-muted-foreground tabular-nums"
        style={{ width: widest + "ch" }}
      >
        {format(value)}
      </span>
    </div>
  )
}
