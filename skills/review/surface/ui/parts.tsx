// What the review page's views say, as the page reads them, and the few atoms it draws them with: a finding as a dot whose
// colour is its severity and whose fill is its state, a perspective's score as it stands (a number, stale, or nothing),
// and how long ago.
import { useEffect, useState } from "react"
import { cn } from "babavoss/kit"
import type { SeatStep, Severity, State, Step } from "../src/records.ts"
import type { Counts } from "../src/score.ts"

export { SEVERITIES } from "../src/records.ts"
export type { Severity, State }

export type ReviewRow = {
  at: string
  n: number
  base: string
  head: string
  score: number | null
  standing: "reading" | "complete" | "incomplete"
  signed: string
  open: number
  reseated?: number
  worktree?: string
  t: number
}
export type FindingRow = { at: string; k: number; perspective: string; severity: Severity; where: string; text: string; state: State }
export type PerspectiveCell = { at: string; name: string; score: number | null; signed: boolean; stale: boolean; seat: string; reseated?: number; sum: string } & Counts
export type ReviewView = ReviewRow & {
  said: string
  base_tree: string
  head_tree: string
  moved: boolean
  complete: boolean
  stale?: string[]
  unsigned?: string[]
  perspectives: PerspectiveCell[]
  arithmetic: { weights: Record<Severity, number>; rule: string }
  findings: FindingRow[]
  files: { path: string; status: string; plus: number; minus: number; lines: number }[]
  account_text: string | null
}
export type PerspectiveView = {
  framing: string
  seat: string
  reseated?: number
  seats?: SeatStep[]
  base: string
  said: string
  head_tree: string
  diff: string
  moved: boolean
  findings: (FindingRow & { breaks: string })[]
  signed: { head: string; note: string; stale: boolean } | null
  score: number | null
  sum: string
}
export type FindingView = FindingRow & {
  n: number
  file: string
  line: number
  breaks: string
  tree: string
  current: boolean
  weight: number
  quote: { from: number; lines: string[] } | null
  trail: Step[]
  perspective_page: { at: string }
}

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
