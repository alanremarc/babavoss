// Time as a line of parts, each as long as it takes.
import { useBias } from "./bias.ts"
import { cn } from "./cn.ts"
import { dotTones } from "./dot.tsx"
import type { DotMark } from "./dot.tsx"

/** Shows the parts of something that plays. A click goes to a moment. */
export function Timeline({
  label,
  parts,
  at,
  selected,
  onSeek,
}: {
  label: string
  parts: readonly { id: string; title: string; length: number; mark?: DotMark }[]
  /** The moment it is at, counted like the lengths. */
  at: number
  /** The part that is open beside it. It stands out from those that are over. */
  selected?: string
  /** Called with the part and the moment in the whole. */
  onSeek: (id: string, at: number) => void
}) {
  // Over the pictures of a strip it is a thin line.
  const thin = useBias().layout === "Strip"
  const starts = parts.map((_, i) => parts.slice(0, i).reduce((sum, part) => sum + part.length, 0))
  return (
    <div
      role="group"
      aria-label={label}
      className={cn("flex min-w-0 flex-1 items-center gap-0.5", thin ? "h-4" : "h-7")}
    >
      {parts.map(({ id, title, length, mark }, i) => {
        const from = starts[i]!
        const done = Math.min(Math.max((at - from) / length, 0), 1)
        const now = at >= from && (at < from + length || i === parts.length - 1)
        return (
          <button
            key={id}
            type="button"
            aria-current={now || undefined}
            aria-label={mark ? `${title}: ${mark.label}` : title}
            title={mark ? `${title}: ${mark.label}` : title}
            style={{ flexGrow: length }}
            className="group/part relative h-full min-w-1 basis-0"
            onClick={(e) => {
              const box = e.currentTarget.getBoundingClientRect()
              // The keyboard has no place on the line, so it goes to the start.
              const share = e.detail ? (e.clientX - box.left) / box.width : 0
              onSeek(id, from + share * length)
            }}
          >
            <span
              className={cn(
                "absolute inset-x-0 top-1/2 -translate-y-1/2 overflow-hidden rounded-full bg-accent group-hover/part:bg-input",
                thin ? "h-1" : "h-1.5"
              )}
            >
              <span
                className={cn(
                  "block h-full",
                  selected === undefined || selected === id ? "bg-foreground" : "bg-foreground/45"
                )}
                style={{ width: done * 100 + "%" }}
              />
            </span>
            {mark && (
              <span
                className={cn("absolute top-0 left-1/2 size-1 -translate-x-1/2 rounded-full", dotTones[mark.tone])}
              />
            )}
          </button>
        )
      })}
    </div>
  )
}
