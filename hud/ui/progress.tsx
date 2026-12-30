// How far something is: one share, or the parts of a whole with their words.
import { cn } from "./cn.ts"
import type { DotMark } from "./dot.tsx"
import { Text } from "./layout.tsx"

const tones: Record<DotMark["tone"], string> = {
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-destructive",
  busy: "bg-selection",
  muted: "bg-input",
}
type ProgressProps = {
  /** What it is about, for a person who does not see it. */
  label: string
} & (
  | {
      /** Between 0 and 1. */
      value: number
      parts?: undefined
    }
  | {
      value?: undefined
      /** The parts in their order, such as tickets by state. Each is as wide as its count, and its word stands below. */
      parts: readonly { title: string; count: number; tone: DotMark["tone"] }[]
    }
)

/** A thin bar that says how far something is. Say in words what happens beside it. */
export function Progress({ label, value, parts }: ProgressProps) {
  if (!parts)
    return (
      <div
        role="progressbar"
        aria-label={label}
        aria-valuenow={Math.round(value * 100)}
        className="h-1 overflow-hidden rounded-full bg-accent"
      >
        <div
          className="h-full rounded-full bg-foreground"
          style={{ width: Math.min(1, Math.max(0, value)) * 100 + "%" }}
        />
      </div>
    )
  const shown = parts.filter((part) => part.count)
  return (
    <div role="group" aria-label={label} className="grid gap-2">
      <div aria-hidden className="flex h-1.5 gap-0.5 overflow-hidden rounded-full">
        {shown.map((part) => (
          <span key={part.title} className={cn("min-w-1 basis-0", tones[part.tone])} style={{ flexGrow: part.count }} />
        ))}
      </div>
      <Text as="div" size="small" tone="muted" className="flex flex-wrap gap-x-3.5 gap-y-0.5">
        {shown.map((part) => (
          <span key={part.title} className="inline-flex items-center gap-1.5">
            <span aria-hidden className={cn("size-1.5 rounded-full", tones[part.tone])} />
            {part.count.toLocaleString()} {part.title}
          </span>
        ))}
      </Text>
    </div>
  )
}
