// Audit pulse figure: one clean-rate line over status strips per skill or target, with reload and journal markers on one shared axis

import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react"
import { ArrowDownRightIcon, ArrowUpRightIcon } from "lucide-react"
import { cn } from "babavoss/ui"
import {
  TROUBLE_KINDS,
  troubleSeverity,
  type AuditAnalytics,
  type AuditCell,
  type AuditSeverity,
  type AuditVerdict,
  type TroubleKind,
} from "./audit-analytics.ts"

export const TROUBLE_LABEL: Readonly<Record<TroubleKind, string>> = {
  conflict: "Conflict",
  denied: "Denied",
  refused: "Refused",
  slow: "Slow",
  heavy: "Heavy view",
  surface: "Surface quality",
}

export const VERDICT: Readonly<Record<Exclude<AuditVerdict, "idle">, { readonly label: string; readonly dot: string }>> = {
  smooth: { label: "Running smoothly", dot: "bg-success" },
  improving: { label: "Getting smoother", dot: "bg-success" },
  rough: { label: "A few rough spots", dot: "bg-warning" },
  attention: { label: "Needs attention", dot: "bg-destructive" },
}

export const SEVERITY_FILL: Readonly<Record<AuditSeverity, string>> = {
  error: "bg-destructive",
  warn: "bg-warning",
}

const RELOAD_MARK = "block size-1.5 rotate-45 rounded-[1px] bg-muted-foreground"
const NOTE_MARK = "block size-1.5 rounded-full bg-foreground"
const LABEL_COL = "w-24 shrink-0 sm:w-32"
const VALUE_COL = "w-14 shrink-0"
const LINE_TOP = 10
const LINE_BOTTOM = 90

interface Point {
  readonly x: number
  readonly y: number
}

// Monotone cubic (Fritsch–Carlson): smooth, but never overshoots past a real data point.
function smoothPath(pts: readonly Point[]): string {
  const first = pts[0]
  if (!first) {
    return ""
  }
  if (pts.length === 1) {
    return `M${first.x},${first.y}`
  }

  const n = pts.length
  const dx: number[] = []
  const slope: number[] = []
  for (let i = 0; i < n - 1; i += 1) {
    const w = pts[i + 1]!.x - pts[i]!.x
    dx.push(w)
    slope.push((pts[i + 1]!.y - pts[i]!.y) / w)
  }

  const tan: number[] = [slope[0]!]
  for (let i = 1; i < n - 1; i += 1) {
    tan.push(slope[i - 1]! * slope[i]! <= 0 ? 0 : (slope[i - 1]! + slope[i]!) / 2)
  }
  tan.push(slope[n - 2]!)

  for (let i = 0; i < n - 1; i += 1) {
    const s = slope[i]!
    if (s === 0) {
      tan[i] = 0
      tan[i + 1] = 0
      continue
    }
    const a = tan[i]! / s
    const b = tan[i + 1]! / s
    const h = a * a + b * b
    if (h > 9) {
      const k = 3 / Math.sqrt(h)
      tan[i] = k * a * s
      tan[i + 1] = k * b * s
    }
  }

  let d = `M${first.x},${first.y}`
  for (let i = 0; i < n - 1; i += 1) {
    const p = pts[i]!
    const q = pts[i + 1]!
    const third = dx[i]! / 3
    d += `C${p.x + third},${p.y + tan[i]! * third} ${q.x - third},${q.y - tan[i + 1]! * third} ${q.x},${q.y}`
  }

  return d
}

function formatClock(ms: number, withDate: boolean): string {
  const d = new Date(ms)
  const time = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
  if (!withDate) {
    return time
  }

  return `${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })} ${time}`
}

function formatSpan(startMs: number | null, endMs: number | null, withDate: boolean): string | null {
  if (startMs === null) {
    return null
  }
  const from = formatClock(startMs, withDate)
  const to = endMs === null ? from : formatClock(endMs, withDate)

  return from === to ? from : `${from} – ${to}`
}

function cellClean(cell: AuditCell): number {
  return cell.bad === 0 ? 100 : Math.min(99, Math.round(((cell.total - cell.bad) / cell.total) * 100))
}

export function StripCell({ cell, active }: { readonly cell: AuditCell; readonly active: boolean }) {
  // Colour is reserved for trouble: clean activity stays neutral so the eye lands only where something went wrong.
  const fill =
    cell.total === 0
      ? "bg-foreground/[0.045]"
      : cell.severity === null
        ? "bg-foreground/[0.17]"
        : SEVERITY_FILL[cell.severity]
  const opacity = cell.severity === null ? undefined : 0.5 + 0.5 * (cell.bad / cell.total)

  return (
    <span className="block h-full min-w-0 flex-1 px-px">
      <span
        style={{ opacity }}
        className={cn("block h-full rounded-[3px] transition-transform duration-100", fill, active && "scale-y-125")}
      />
    </span>
  )
}

function TrendMark({ trend }: { readonly trend: number | null }) {
  if (trend === null || Math.abs(trend) < 5) {
    return null
  }
  const Icon = trend > 0 ? ArrowUpRightIcon : ArrowDownRightIcon

  return (
    <Icon
      aria-label={trend > 0 ? "improving" : "getting worse"}
      className={cn("size-3 shrink-0", trend > 0 ? "text-success" : "text-destructive")}
    />
  )
}

function LegendSwatch({ className, label }: { readonly className: string; readonly label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className={cn("size-2 rounded-[2px]", className)} />
      <span>{label}</span>
    </span>
  )
}

export function AuditPulse({
  analytics,
  onPickRow,
}: {
  readonly analytics: AuditAnalytics
  readonly onPickRow?: (name: string) => void
}) {
  const { columns, rows } = analytics
  const n = columns.length
  const trackRef = useRef<HTMLDivElement | null>(null)
  const [hoverCol, setHoverCol] = useState<number | null>(null)
  const [hoverRow, setHoverRow] = useState<number | null>(null)
  const [hoverY, setHoverY] = useState(0)

  const hasNotes = columns.some((c) => c.notes.length > 0)
  const firstMs = columns[0]?.startMs ?? null
  const lastMs = columns[n - 1]?.endMs ?? null
  const withDate =
    firstMs !== null && new Date(firstMs).toDateString() !== new Date(lastMs ?? Date.now()).toDateString()

  // The floor follows the data (snapped to tens) so a 90→100 recovery is as legible as a 40→100 one.
  const lowest = columns.reduce((min, c) => Math.min(min, c.cleanPct), 100)
  const floor = Math.max(0, Math.min(80, Math.floor((lowest - 5) / 10) * 10))
  const yOf = (pct: number) => LINE_BOTTOM - ((pct - floor) / (100 - floor)) * (LINE_BOTTOM - LINE_TOP)
  const points: Point[] = columns.map((c) => ({ x: c.index + 0.5, y: yOf(c.cleanPct) }))
  const line = smoothPath(points)
  const lastPoint = points[n - 1]
  const area = lastPoint && n > 1 ? `${line}L${lastPoint.x},100L${points[0]!.x},100Z` : ""

  const onMove = (ev: ReactPointerEvent<HTMLDivElement>) => {
    const rect = trackRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0 || n === 0) {
      return
    }
    const col = Math.floor(((ev.clientX - rect.left) / rect.width) * n)
    setHoverCol(col >= 0 && col < n ? col : null)
    setHoverY(ev.clientY - ev.currentTarget.getBoundingClientRect().top)
  }
  const onLeave = () => {
    setHoverCol(null)
    setHoverRow(null)
  }

  const activeCol = hoverCol === null ? null : (columns[hoverCol] ?? null)
  const activeRow = hoverRow === null ? null : (rows[hoverRow] ?? null)
  const activeCell: AuditCell | null = activeCol && activeRow ? (activeRow.cells[activeCol.index] ?? null) : activeCol
  const activePoint = activeCol ? points[activeCol.index] : undefined
  // The readout sits beside the hovered column, on whichever side has more room, just above the pointer.
  const tipSide =
    activeCol === null
      ? {}
      : activeCol.index < n / 2
        ? { left: `calc(${((activeCol.index + 1) / n) * 100}% + 8px)` }
        : { right: `calc(${((n - activeCol.index) / n) * 100}% + 8px)` }

  return (
    <figure
      aria-label={`Clean rate ${analytics.cleanPct}% across ${analytics.operations} operations, oldest to newest`}
      className="relative m-0 flex flex-col select-none"
      onPointerMove={onMove}
      onPointerLeave={onLeave}
    >
      {/* Clean-rate line */}
      <div className="flex" onPointerEnter={() => setHoverRow(null)}>
        <div className={cn(LABEL_COL, "relative font-mono text-badge text-subtle-foreground tabular-nums")}>
          <span className="absolute right-3 -translate-y-1/2" style={{ top: `${LINE_TOP}%` }}>
            100%
          </span>
          <span className="absolute right-3 -translate-y-1/2" style={{ top: `${LINE_BOTTOM}%` }}>
            {floor}%
          </span>
        </div>
        <div ref={trackRef} className="relative h-32 min-w-0 flex-1">
          <span
            aria-hidden
            className="absolute inset-x-0 border-t border-dashed border-border"
            style={{ top: `${LINE_TOP}%` }}
          />
          <span aria-hidden className="absolute inset-x-0 border-t border-border-subtle" style={{ top: `${LINE_BOTTOM}%` }} />
          {n > 1 && (
            <svg
              aria-hidden
              viewBox={`0 0 ${n} 100`}
              preserveAspectRatio="none"
              className="absolute inset-0 size-full overflow-visible"
            >
              <defs>
                <linearGradient id="audit-pulse-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--cat-1)" stopOpacity={0.13} />
                  <stop offset="100%" stopColor="var(--cat-1)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <path d={area} fill="url(#audit-pulse-fill)" />
              <path
                d={line}
                fill="none"
                stroke="var(--cat-1)"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
          )}
          {lastPoint && (
            <span
              aria-hidden
              className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-cat-1 ring-2 ring-background"
              style={{ left: `${(lastPoint.x / n) * 100}%`, top: `${lastPoint.y}%` }}
            />
          )}
          {activeCol && activePoint && (
            <span
              aria-hidden
              className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-cat-1 bg-background"
              style={{ left: `${(activePoint.x / n) * 100}%`, top: `${activePoint.y}%` }}
            />
          )}
        </div>
        <div className={VALUE_COL} />
      </div>

      {/* Marker lane: where the agent spoke up (dot) and where a rebuilt skill landed (diamond) */}
      <div className="flex h-4 items-center" onPointerEnter={() => setHoverRow(null)}>
        <div className={LABEL_COL} />
        <div className="flex min-w-0 flex-1">
          {columns.map((c) => (
            <span key={c.index} className="flex min-w-0 flex-1 items-center justify-center gap-0.5">
              {c.notes.length > 0 && <span aria-hidden className={NOTE_MARK} />}
              {c.reloads > 0 && <span aria-hidden className={RELOAD_MARK} />}
            </span>
          ))}
        </div>
        <div className={VALUE_COL} />
      </div>

      {/* Status strips */}
      <div className="flex flex-col">
        {rows.map((row, i) => {
          const dimmed = hoverRow !== null && hoverRow !== i
          const label = (
            <span className="block truncate pr-3 text-left font-mono text-meta" title={row.name}>
              {row.name}
            </span>
          )

          return (
            <div
              key={row.name}
              onPointerEnter={() => setHoverRow(i)}
              onClick={onPickRow ? () => onPickRow(row.name) : undefined}
              className={cn(
                "flex h-7 items-center transition-opacity duration-150",
                onPickRow && "cursor-pointer",
                dimmed && "opacity-45",
              )}
            >
              <div className={cn(LABEL_COL, hoverRow === i ? "text-foreground" : "text-muted-foreground")}>
                {onPickRow ? (
                  <button
                    type="button"
                    className="block w-full cursor-pointer rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {label}
                  </button>
                ) : (
                  label
                )}
              </div>
              <div className="flex h-4 min-w-0 flex-1">
                {row.cells.map((cell, c) => (
                  <StripCell key={c} cell={cell} active={hoverRow === i && hoverCol === c} />
                ))}
              </div>
              <div
                className={cn(
                  VALUE_COL,
                  "flex items-center justify-end gap-1 font-mono text-meta tabular-nums",
                  row.bad === 0 ? "text-subtle-foreground" : "text-foreground",
                )}
              >
                <TrendMark trend={row.trend} />
                <span>{row.cleanPct}%</span>
              </div>
            </div>
          )
        })}
      </div>

      {/* Axis ends + legend */}
      <div className="mt-2 flex text-badge text-subtle-foreground">
        <div className={LABEL_COL} />
        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <span className="font-mono tabular-nums">
            {firstMs === null ? "oldest" : formatClock(firstMs, withDate)}
            <span className="px-1.5 opacity-60">→</span>
            {lastMs === null ? "newest" : formatClock(lastMs, withDate)}
          </span>
          <span className="flex items-center gap-3">
            <LegendSwatch className="bg-foreground/[0.17]" label="clean" />
            <LegendSwatch className="bg-warning" label="friction" />
            <LegendSwatch className="bg-destructive" label="blocked" />
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden className={RELOAD_MARK} />
              <span>reload</span>
            </span>
            {hasNotes && (
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden className={NOTE_MARK} />
                <span>journal</span>
              </span>
            )}
          </span>
        </div>
        <div className={VALUE_COL} />
      </div>

      {/* Shared column hover: band + readout */}
      {activeCol && (
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 bottom-7 flex">
          <div className={LABEL_COL} />
          <div className="relative min-w-0 flex-1">
            <span
              className="absolute inset-y-0 rounded-sm bg-foreground/[0.045]"
              style={{ left: `${(activeCol.index / n) * 100}%`, width: `${100 / n}%` }}
            />
            <div
              className="absolute z-10 flex min-w-32 flex-col gap-1 rounded-md border border-border bg-popover px-2.5 py-2 text-meta text-popover-foreground shadow-md"
              style={{ ...tipSide, top: Math.max(72, hoverY - 14), transform: "translateY(-100%)" }}
            >
              <span className="font-mono text-badge whitespace-nowrap text-subtle-foreground tabular-nums">
                {activeRow ? `${activeRow.name} · ` : ""}
                {formatSpan(activeCol.startMs, activeCol.endMs, withDate) ?? `step ${activeCol.index + 1}`}
              </span>
              {activeCell && activeCell.total > 0 ? (
                <>
                  <span className="flex items-baseline gap-1.5 whitespace-nowrap">
                    <span className="font-mono text-large font-semibold tabular-nums">
                      {activeRow ? cellClean(activeCell) : activeCol.cleanPct}%
                    </span>
                    <span className="text-muted-foreground">
                      {activeRow ? "clean" : "clean lately"} · {activeCell.total} op{activeCell.total === 1 ? "" : "s"}
                    </span>
                  </span>
                  {TROUBLE_KINDS.filter((k) => activeCell.trouble[k] > 0).map((k) => (
                    <span key={k} className="flex items-center justify-between gap-4 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5">
                        <span className={cn("size-2 rounded-[2px]", SEVERITY_FILL[troubleSeverity(k)])} />
                        <span>{TROUBLE_LABEL[k]}</span>
                      </span>
                      <span className="font-mono tabular-nums">{activeCell.trouble[k]}</span>
                    </span>
                  ))}
                </>
              ) : (
                <span className="whitespace-nowrap text-muted-foreground">idle</span>
              )}
              {activeCol.reloads > 0 && (
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-muted-foreground">
                  <span className={RELOAD_MARK} />
                  <span>reloaded{activeCol.reloads > 1 ? ` ×${activeCol.reloads}` : ""}</span>
                </span>
              )}
              {activeCol.notes.slice(-2).map((note) => (
                <span key={note.ts + note.text} className="flex w-56 items-start gap-1.5 border-t border-border-subtle pt-1.5">
                  <span className={cn(NOTE_MARK, "mt-1 shrink-0")} />
                  <span className="line-clamp-3 text-foreground">{note.text}</span>
                </span>
              ))}
              {activeCol.notes.length > 2 && (
                <span className="whitespace-nowrap text-muted-foreground">+{activeCol.notes.length - 2} more in the journal</span>
              )}
            </div>
          </div>
          <div className={VALUE_COL} />
        </div>
      )}
    </figure>
  )
}

/** Quiet baseline pulse rendered when a workspace or window has zero operations recorded yet. */
export function IdlePulse({ note }: { readonly note: string }) {
  return (
    <figure aria-label={note} className="m-0 flex flex-col select-none">
      <div className="flex">
        <div className={cn(LABEL_COL, "relative font-mono text-badge text-subtle-foreground/60 tabular-nums")}>
          <span className="absolute right-3 -translate-y-1/2" style={{ top: `${LINE_TOP}%` }}>
            100%
          </span>
          <span className="absolute right-3 -translate-y-1/2" style={{ top: `${LINE_BOTTOM}%` }}>
            0%
          </span>
        </div>
        <div className="relative flex h-32 min-w-0 flex-1 items-center justify-center">
          <span
            aria-hidden
            className="absolute inset-x-0 border-t border-dashed border-border"
            style={{ top: `${LINE_TOP}%` }}
          />
          <span aria-hidden className="absolute inset-x-0 border-t border-border-subtle" style={{ top: `${LINE_BOTTOM}%` }} />
          <span className="text-meta text-subtle-foreground">{note}</span>
        </div>
        <div className={VALUE_COL} />
      </div>

      <div className="mt-3 flex h-7 items-center">
        <span className={cn(LABEL_COL, "truncate pr-3 text-right text-meta text-subtle-foreground")}>
          —
        </span>
        <div className="flex min-w-0 flex-1 items-center gap-0.5">
          {Array.from({ length: 24 }, (_, i) => (
            <span key={i} aria-hidden className="h-2.5 flex-1 rounded-[2px] bg-foreground/[0.04]" />
          ))}
        </div>
        <span className={cn(VALUE_COL, "pl-3 text-right font-mono text-meta text-subtle-foreground tabular-nums")}>
          —
        </span>
      </div>

      <div className="mt-3 flex items-center text-badge text-subtle-foreground">
        <div className={LABEL_COL} />
        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2">
          <span className="font-mono tabular-nums">
            oldest<span className="px-1.5 opacity-60">→</span>newest
          </span>
          <span className="flex items-center gap-3">
            <LegendSwatch className="bg-foreground/[0.17]" label="clean" />
            <LegendSwatch className="bg-warning" label="friction" />
            <LegendSwatch className="bg-destructive" label="blocked" />
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden className={RELOAD_MARK} />
              <span>reload</span>
            </span>
          </span>
        </div>
        <div className={VALUE_COL} />
      </div>
    </figure>
  )
}
