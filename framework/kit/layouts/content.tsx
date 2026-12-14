// Content-area layout primitives (Layer 2: content/*): measured prose/document (Content.Prose), dense hairline list
// (Content.List + Content.Row), sortable narrow-safe table (Content.Table), dual-pane split that switches to segments
// when narrow (Content.Split), full-bleed interactive stage (Content.Stage), @container responsive thumbnail grid
// (Content.Grid), calm empty state (Content.Empty), and inline error panel (Content.Error).
import { useEffect, useMemo, useState, type ReactNode } from "react"
import { ArrowDownIcon, ArrowUpIcon, ChevronRightIcon } from "lucide-react"
import { type ActMark } from "../act.ts"
import { cn } from "../cn.ts"
import { Alert, AlertAction, AlertDescription, AlertTitle } from "../components/alert.tsx"
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "../components/resizable.tsx"
import { HeaderSegments } from "./bars.tsx"

const muted = "text-muted-foreground"

/** Measures whether an element is narrower than `below` pixels using ResizeObserver. */
export function useNarrow(below: number) {
  const [node, setNode] = useState<HTMLElement | null>(null)
  const [narrow, setNarrow] = useState(false)

  useEffect(() => {
    if (!node) return

    const observer = new ResizeObserver(([entry]) => setNarrow(entry!.contentRect.width < below))

    observer.observe(node)

    return () => observer.disconnect()
  }, [node, below])

  return [setNode, narrow] as const
}

/** Single measured column (`content/prose`) for documents, settings, specs, and detail pages. */
export function ContentProse({
  title,
  aside,
  meta,
  wide,
  className,
  children,
}: {
  title?: ReactNode
  aside?: ReactNode
  meta?: ReactNode
  wide?: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <div data-baba-layout="Content.Prose" data-baba-layout-level="L2" className={cn("@container min-h-0 flex-1 overflow-y-auto", className)}>
      <article className={`flex flex-col gap-4 px-4 pt-3 pb-8 ${wide ? "" : "mx-auto max-w-4xl"}`}>
        {(title !== undefined || meta !== undefined) && (
          <header className="flex flex-col gap-1">
            {title !== undefined && (
              <h2 className="flex flex-wrap items-baseline gap-x-2 text-large font-semibold">
                {title}
                {aside !== undefined && <span className={`font-normal ${muted}`}>{aside}</span>}
              </h2>
            )}
            {meta !== undefined && <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-meta ${muted}`}>{meta}</div>}
          </header>
        )}
        {children}
      </article>
    </div>
  )
}

/** Edge-to-edge dense hairline row list (`content/list`) for tables, checks, runs, issues, and drill-down indexes. */
export function ContentList({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div data-baba-layout="Content.List" data-baba-layout-level="L2" className={cn("min-h-0 flex-1 overflow-y-auto", className)}>
      <div className="divide-y divide-border/60 border-b">{children}</div>
    </div>
  )
}

/**
 * A single hairline row inside Content.List with optional leading icon, title, subtitle, trailing meta, and drill chevron.
 * Takes `act` from babavoss/ui whole: its handler is `onClick`, and its mark reaches the row.
 */
export function ContentRow({
  leading,
  title,
  subtitle,
  meta,
  actions,
  drill,
  active,
  onClick,
  className,
  "data-baba-act": mark,
}: ActMark & {
  leading?: ReactNode
  title: ReactNode
  subtitle?: ReactNode
  meta?: ReactNode
  actions?: ReactNode
  drill?: boolean
  active?: boolean
  onClick?: () => void
  className?: string
}) {
  const inner = (
    <>
      {leading && <span className="flex shrink-0 items-center">{leading}</span>}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-body font-medium text-foreground">{title}</span>
        {subtitle && <span className="truncate text-meta text-muted-foreground">{subtitle}</span>}
      </span>
      {actions && (
        <span className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
          {actions}
        </span>
      )}
      {meta && <span className="shrink-0 font-mono text-meta text-muted-foreground tabular-nums">{meta}</span>}
      {drill && <ChevronRightIcon aria-hidden className="size-glyph shrink-0 text-muted-foreground/70" />}
    </>
  )
  const base = cn(
    "group flex w-full items-center gap-2.5 px-4 py-2 text-start transition-colors outline-none",
    onClick && "hover:bg-foreground/[0.03] focus-visible:bg-foreground/[0.05]",
    active && "bg-foreground/[0.05]",
    className,
  )

  if (onClick) {
    return (
      <button type="button" data-baba-act={mark} onClick={onClick} className={base}>
        {inner}
      </button>
    )
  }

  return <div className={base}>{inner}</div>
}

/**
 * Dual-pane split (`content/split`) for synchronized Code + Preview or Diff comparisons: horizontal ResizablePanelGroup
 * when wide (`>= below`), switching to a single pane + icon/label Header.Segments on narrow panes — never stacked vertically.
 */
export function ContentSplit({
  primary,
  secondary,
  primaryLabel = "Primary",
  secondaryLabel = "Secondary",
  primaryIcon,
  secondaryIcon,
  below = 720,
  defaultSize = "50%",
  className,
}: {
  primary: ReactNode
  secondary: ReactNode
  primaryLabel?: string
  secondaryLabel?: string
  primaryIcon?: ReactNode
  secondaryIcon?: ReactNode
  below?: number
  defaultSize?: string
  className?: string
}) {
  const [ref, narrow] = useNarrow(below)
  const [active, setActive] = useState<"primary" | "secondary">("primary")

  return (
    <div ref={ref} data-baba-layout="Content.Split" data-baba-layout-level="L2" className={cn("flex min-h-0 flex-1 flex-col overflow-hidden", className)}>
      {narrow ? (
        <>
          <div className="flex h-bar shrink-0 items-center justify-center border-b px-2">
            <HeaderSegments
              label="Split pane"
              options={[
                { id: "primary", label: primaryLabel, ...(primaryIcon ? { icon: primaryIcon } : {}) },
                { id: "secondary", label: secondaryLabel, ...(secondaryIcon ? { icon: secondaryIcon } : {}) },
              ]}
              value={active}
              set={setActive}
            />
          </div>
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{active === "primary" ? primary : secondary}</div>
        </>
      ) : (
        <ResizablePanelGroup orientation="horizontal" className="min-h-0 flex-1">
          <ResizablePanel id="primary" defaultSize={defaultSize} minSize="25%">
            <div className="flex h-full min-h-0 flex-col overflow-hidden">{primary}</div>
          </ResizablePanel>
          <ResizableHandle />
          <ResizablePanel id="secondary" minSize="25%">
            <div className="flex h-full min-h-0 flex-col overflow-hidden">{secondary}</div>
          </ResizablePanel>
        </ResizablePanelGroup>
      )}
    </div>
  )
}

/** Full-bleed interactive container (`content/stage`) occupying 100% of the content slot with zero internal padding. */
export function ContentStage({ label, className, children }: { label?: string; className?: string; children: ReactNode }) {
  return (
    <div
      role={label ? "region" : undefined}
      aria-label={label}
      data-baba-layout="Content.Stage"
      data-baba-layout-level="L2"
      className={cn("relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background", className)}
    >
      {children}
    </div>
  )
}

/** Responsive @container auto-fit grid (`content/grid`) for side-by-side visual comparisons, galleries, and variants. */
export function ContentGrid({ minItemWidth = "13rem", className, children }: { minItemWidth?: string; className?: string; children: ReactNode }) {
  return (
    <div data-baba-layout="Content.Grid" data-baba-layout-level="L2" className={cn("@container min-h-0 flex-1 overflow-y-auto p-4", className)}>
      <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(${minItemWidth}, 100%), 1fr))` }}>
        {children}
      </div>
    </div>
  )
}

export type TableColumn<T> = {
  id: string
  header: ReactNode
  cell: (row: T) => ReactNode
  /** `"primary"` always stays visible; `"secondary"` hides cleanly below `below` (default 640px) to stay legible at 420px. */
  priority?: "primary" | "secondary"
  align?: "left" | "right"
  mono?: boolean
  sortValue?: (row: T) => string | number
  width?: string
}

/**
 * Multi-column hairline table (`content/table`) with sticky header, sortable columns, tabular numbers, and a strict
 * narrow-pane contract: columns marked `priority="secondary"` hide automatically below `below` (default 640px) so the
 * table stays readable on 420px sidekicks without horizontal-scroll soup. `act` gives each row its own action, as `act`
 * from babavoss/ui gives it with its mark: a click or Enter on the row calls it in place of `onSelect`, and the mark
 * reaches the row.
 */
export function ContentTable<T>({
  rows,
  columns,
  rowKey,
  activeKey,
  onSelect: select,
  act,
  defaultSort,
  below = 640,
  empty,
  className,
}: {
  rows: readonly T[]
  columns: readonly TableColumn<T>[]
  rowKey: (row: T) => string
  activeKey?: string
  onSelect?: (row: T) => void
  act?: (row: T) => ActMark & { onClick: () => unknown }
  defaultSort?: { id: string; dir: "asc" | "desc" }
  below?: number
  empty?: ReactNode
  className?: string
}) {
  const [ref, narrow] = useNarrow(below)
  const [sort, setSort] = useState<{ id: string; dir: "asc" | "desc" } | undefined>(defaultSort)
  const visible = useMemo(() => {
    const kept = narrow ? columns.filter((c) => c.priority !== "secondary") : columns

    return kept.length ? kept : columns.slice(0, 2)
  }, [columns, narrow])

  const sorted = useMemo(() => {
    if (!sort) return rows
    const col = columns.find((c) => c.id === sort.id)

    if (!col?.sortValue) return rows
    const getter = col.sortValue
    const dir = sort.dir === "asc" ? 1 : -1

    return [...rows].sort((a, b) => {
      const av = getter(a)
      const bv = getter(b)

      if (typeof av === "number" && typeof bv === "number") return (av - bv) * dir

      return String(av).localeCompare(String(bv)) * dir
    })
  }, [rows, columns, sort])

  const toggleSort = (id: string) =>
    setSort((cur) => (cur?.id === id ? { id, dir: cur.dir === "asc" ? "desc" : "asc" } : { id, dir: "asc" }))

  if (!rows.length && empty !== undefined) return <ContentEmpty>{empty}</ContentEmpty>

  return (
    <div ref={ref} data-baba-layout="Content.Table" data-baba-layout-level="L2" className={cn("min-h-0 flex-1 overflow-auto", className)}>
      <table className="w-full border-collapse text-start">
        <thead className="sticky top-0 z-10 border-b bg-background/95 backdrop-blur-xs">
          <tr>
            {visible.map((col) => {
              const isSorted = sort?.id === col.id

              return (
                <th
                  key={col.id}
                  scope="col"
                  style={col.width ? { width: col.width } : undefined}
                  className={cn(
                    "h-row px-3 text-meta font-medium whitespace-nowrap text-muted-foreground select-none",
                    col.align === "right" ? "text-right" : "text-left",
                  )}
                >
                  {col.sortValue ? (
                    <button
                      type="button"
                      onClick={() => toggleSort(col.id)}
                      className={cn(
                        "inline-flex items-center gap-1 outline-none hover:text-foreground focus-visible:text-foreground",
                        col.align === "right" && "flex-row-reverse",
                      )}
                    >
                      <span>{col.header}</span>
                      {isSorted &&
                        (sort.dir === "asc" ? <ArrowUpIcon aria-hidden className="size-3" /> : <ArrowDownIcon aria-hidden className="size-3" />)}
                    </button>
                  ) : (
                    col.header
                  )}
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-border/60 border-b">
          {sorted.map((row) => {
            const key = rowKey(row)
            const active = activeKey !== undefined && key === activeKey
            const own = act?.(row)
            const onSelect = own ? () => void own.onClick() : select && (() => select(row))

            return (
              <tr
                key={key}
                tabIndex={onSelect ? 0 : undefined}
                aria-selected={active || undefined}
                data-baba-act={own?.["data-baba-act"]}
                onClick={onSelect}
                onKeyDown={
                  onSelect
                    ? (event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault()
                          onSelect()
                        }
                      }
                    : undefined
                }
                className={cn(
                  "outline-none transition-colors",
                  onSelect && "cursor-pointer hover:bg-foreground/[0.03] focus-visible:bg-foreground/[0.05]",
                  active && "bg-foreground/[0.05]",
                )}
              >
                {visible.map((col) => (
                  <td
                    key={col.id}
                    className={cn(
                      "px-3 py-1.5 text-body text-foreground",
                      col.align === "right" && "text-right",
                      col.mono && "font-mono text-meta tabular-nums",
                    )}
                  >
                    {col.cell(row)}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/** A region's quiet line when it has nothing to show, centred in it. */
export const ContentEmpty = ({ children }: { children: ReactNode }) => (
  <div data-baba-layout="Content.Empty" data-baba-layout-level="L2" className={`grid min-h-0 flex-1 place-items-center p-6 text-center ${muted}`}>
    <div className="max-w-72">{children}</div>
  </div>
)

/** Standard inline destructive error panel (`content/error`) for surface views or failed reads. */
export function ContentError({
  title = "Something went wrong",
  message,
  action,
  className,
}: {
  title?: string
  message: ReactNode
  action?: ReactNode
  className?: string
}) {
  return (
    <div data-baba-layout="Content.Error" data-baba-layout-level="L2" className={cn("p-4", className)}>
      <Alert variant="destructive">
        <AlertTitle>{title}</AlertTitle>
        <AlertDescription>{message}</AlertDescription>
        {action && <AlertAction>{action}</AlertAction>}
      </Alert>
    </div>
  )
}

export const Content = {
  Prose: ContentProse,
  List: ContentList,
  Row: ContentRow,
  Table: ContentTable,
  Split: ContentSplit,
  Stage: ContentStage,
  Grid: ContentGrid,
  Empty: ContentEmpty,
  Error: ContentError,
} as const
