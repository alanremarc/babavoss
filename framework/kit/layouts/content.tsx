// Content-area layout primitives (Layer 2: content/*): measured prose/document (Content.Prose), dense hairline list
// (Content.List + Content.Row), dual-pane split that switches to segments when narrow (Content.Split), full-bleed
// interactive stage (Content.Stage), @container responsive thumbnail grid (Content.Grid), and empty state (Content.Empty).
import { useEffect, useState, type ReactNode } from "react"
import { ChevronRightIcon } from "lucide-react"
import { cn } from "../cn.ts"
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
    <div className={cn("@container min-h-0 flex-1 overflow-y-auto", className)}>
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
    <div className={cn("min-h-0 flex-1 overflow-y-auto", className)}>
      <div className="divide-y divide-border/60 border-b">{children}</div>
    </div>
  )
}

/** A single hairline row inside Content.List with optional leading icon, title, subtitle, trailing meta, and drill chevron. */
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
}: {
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
      <button type="button" onClick={onClick} className={base}>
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
    <div ref={ref} className={cn("flex min-h-0 flex-1 flex-col overflow-hidden", className)}>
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
    <div role={label ? "region" : undefined} aria-label={label} className={cn("relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background", className)}>
      {children}
    </div>
  )
}

/** Responsive @container auto-fit grid (`content/grid`) for side-by-side visual comparisons, galleries, and variants. */
export function ContentGrid({ minItemWidth = "13rem", className, children }: { minItemWidth?: string; className?: string; children: ReactNode }) {
  return (
    <div className={cn("@container min-h-0 flex-1 overflow-y-auto p-4", className)}>
      <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(${minItemWidth}, 100%), 1fr))` }}>
        {children}
      </div>
    </div>
  )
}

/** A region's quiet line when it has nothing to show, centred in it. */
export const ContentEmpty = ({ children }: { children: ReactNode }) => (
  <div className={`grid min-h-0 flex-1 place-items-center p-6 text-center ${muted}`}>
    <div className="max-w-72">{children}</div>
  </div>
)

export const Content = {
  Prose: ContentProse,
  List: ContentList,
  Row: ContentRow,
  Split: ContentSplit,
  Stage: ContentStage,
  Grid: ContentGrid,
  Empty: ContentEmpty,
} as const
