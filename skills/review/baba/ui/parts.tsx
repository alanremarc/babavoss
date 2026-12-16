// What the review page's views say, as the page reads them, and the few atoms it draws them with: a finding as a dot whose
// colour is its severity and whose fill is its state, a perspective's score as it stands (a number, stale, or nothing),
// and how long ago.
import { useEffect, useState } from "react"
import { cn } from "babavoss/ui"
import type { Views } from "../src/baba.ts"
import type { Severity, State } from "../src/records.ts"

export { SEVERITIES } from "../src/records.ts"
export type { Severity, State }

export type ReviewRow = Views["/"]["reviews"][number]
export type ReviewView = Views["/:n"]
export type FindingRow = ReviewView["findings"][number]
export type PerspectiveCell = ReviewView["perspectives"][number]
export type PerspectiveView = Views["/:n/perspectives/:name"]
export type FindingView = Views["/:n/findings/:k"]

const FILL: Record<Severity, { fill: string; ring: string }> = {
  blocker: { fill: "bg-destructive", ring: "border-destructive" },
  should: { fill: "bg-warning", ring: "border-warning" },
  note: { fill: "bg-muted-foreground/60", ring: "border-muted-foreground/60" },
}

/** A finding as a dot: its colour the severity; filled while open, a ring once answered (fixed or disputed, still counted), faint once closed. */
export const Pin = ({ severity, state, size = 8 }: { severity: Severity; state: State; size?: number }) => {
  const look = FILL[severity]
  const shape = state === "open" ? look.fill : state === "closed" ? "bg-muted-foreground/25" : cn("border-[1.5px] bg-transparent", look.ring)

  return <span aria-label={`${severity}, ${state}`} role="img" className={cn("inline-block shrink-0 rounded-full", shape)} style={{ width: size, height: size }} />
}

/** A perspective's score as it stands: a number once signed, struck through with "stale" once the tree moved, a dash while unsigned. */
export const Score = ({ cell, className }: { cell: Pick<PerspectiveCell, "score" | "signed" | "stale">; className?: string }) =>
  !cell.signed ? (
    <span className={cn("text-muted-foreground/60", className)}>—</span>
  ) : (
    <span className={cn("tabular-nums", cell.stale ? "text-muted-foreground line-through decoration-warning/70" : "text-foreground", className)}>{cell.score}</span>
  )

export const ago = (t: number, now: number) => {
  const s = Math.max(0, Math.round((now - t) / 1000))

  return !t ? "" : s < 60 ? "now" : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`
}

export function useNow(ms: number) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms)

    return () => clearInterval(timer)
  }, [ms])

  return now
}

/** A group's quiet head: its name, how many, and what stands at its end. */
export const Head = ({ title, count, children }: { title: string; count?: number; children?: React.ReactNode }) => (
  <div className="flex min-h-7 items-center gap-2 px-2">
    <span className="text-meta font-medium text-muted-foreground">{title}</span>
    {count !== undefined && <span className="font-mono text-meta text-muted-foreground/60 tabular-nums">{count}</span>}
    {children !== undefined && <span className="ml-auto flex items-center gap-1">{children}</span>}
  </div>
)
