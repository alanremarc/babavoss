// The parts of a surface's content the kit has an opinion on, so contents read alike: a toolbar with its spacer,
// address chip and segments, a resizable/hideable sidebar split, a document's page, an empty line, and whether a
// content is narrow.
import { useEffect, useRef, useState, type ReactNode } from "react"
import { CheckIcon, CopyIcon } from "lucide-react"
import { cn } from "../cn.ts"
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "../components/resizable.tsx"

const muted = "text-muted-foreground"
const ring = "outline-none focus-visible:ring-2 focus-visible:ring-ring"
/** A bar's height and row, as the shell's bars have. */
const bar = "flex h-bar shrink-0 items-center"

/** A navigation sidebar with a fixed heading aligned to the toolbar and a scrollable, edge-to-edge list. */
export function WorkbenchSidebar({ label, title, className, children }: { label: string; title: ReactNode; className?: string; children: ReactNode }) {
  return (
    <nav aria-label={label} className={cn("flex min-h-0 shrink-0 flex-col bg-sidebar", className)}>
      <header className="flex h-bar shrink-0 items-center gap-2 border-b px-3 text-body font-semibold">{title}</header>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </nav>
  )
}

export const workbenchSidebarRow = [
  "flex h-row w-full items-center gap-2 px-3 text-start text-meta text-muted-foreground outline-none hover:bg-foreground/6 hover:text-foreground",
  "focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring",
  "aria-[current]:bg-foreground/8 aria-[current]:text-foreground",
].join(" ")

/**
 * Whether an element is narrower than `below` pixels, followed as it resizes: content that stacks its columns where its
 * tab or a split leaves it narrow. Give the element the returned ref; until it is measured, it is not narrow.
 */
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

/** A content's toolbar, the first row of its area: groups of controls, a spacer between ends. */
export function WorkbenchToolbar({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="toolbar" aria-label={label} className={`${bar} gap-1 border-b px-2`}>
      {children}
    </div>
  )
}

/** Pushes what follows it in a toolbar to the far end. */
export const WorkbenchSpacer = () => <div className="flex-1" />

/** One choice among a few, shown side by side: a view, a lens. */
export function WorkbenchSegments<T extends string>({
  label,
  options,
  value,
  set,
}: {
  label: string
  options: { id: T; label: string }[]
  value: T
  set: (value: T) => void
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex h-row shrink-0 rounded-md bg-foreground/5 p-0.5">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          className={`flex-1 rounded-[5px] px-2 text-meta ${ring} ${value === o.id ? "bg-background text-foreground shadow-xs" : `${muted} hover:text-foreground`}`}
          onClick={() => set(o.id)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/**
 * A document's page, under its toolbar: it scrolls itself, in one measured column, or across the whole width when
 * `wide`. `title` heads it, `aside` runs quieter after the title, `meta` is the line of facts under it. Its children are
 * its blocks.
 */
export function WorkbenchPage({
  title,
  aside,
  meta,
  wide,
  children,
}: {
  title?: ReactNode
  aside?: ReactNode
  meta?: ReactNode
  wide?: boolean
  children: ReactNode
}) {
  return (
    <div className="@container min-h-0 flex-1 overflow-y-auto">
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

/** A region's quiet line when it has nothing to show, centred in it. */
export const WorkbenchEmpty = ({ children }: { children: ReactNode }) => (
  <div className={`grid min-h-0 flex-1 place-items-center p-6 text-center ${muted}`}>
    <div className="max-w-72">{children}</div>
  </div>
)

/** A one-click copyable URI chip for the active resource, with brief confirmation feedback. */
export function WorkbenchAddress({ uri, label, className }: { uri: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => () => clearTimeout(timer.current), [])

  const copy = () => {
    void navigator.clipboard
      ?.writeText(uri)
      .then(() => {
        clearTimeout(timer.current)
        setCopied(true)
        timer.current = setTimeout(() => setCopied(false), 1500)
      })
      .catch(() => {})
  }

  return (
    <button
      type="button"
      title={copied ? "Copied" : `Copy ${uri}`}
      aria-label={copied ? "Copied address" : `Copy ${uri}`}
      onClick={copy}
      className={cn(
        `inline-flex h-row max-w-56 min-w-0 shrink items-center gap-1 rounded-full bg-foreground/[0.04] px-2 font-mono text-meta transition-colors hover:bg-foreground/[0.08] ${ring}`,
        copied ? "text-foreground" : `${muted} hover:text-foreground`,
        className,
      )}
    >
      <span className="min-w-0 truncate">{copied ? "Copied" : (label ?? uri)}</span>
      {copied ? <CheckIcon aria-hidden className="size-glyph shrink-0" /> : <CopyIcon aria-hidden className="size-glyph shrink-0 opacity-70" />}
    </button>
  )
}

/** State for a hideable sidebar that starts open when wide and collapses to an overlay drawer below `below` pixels. */
export function useSidebar(below = 640, initialOpen = true) {
  const [ref, narrow] = useNarrow(below)
  const [sidebarOpen, setSidebarOpen] = useState(initialOpen)
  const [drawerOpen, setDrawerOpen] = useState(false)

  useEffect(() => {
    if (!narrow) setDrawerOpen(false)
  }, [narrow])

  const open = narrow ? drawerOpen : sidebarOpen
  const toggle = () => (narrow ? setDrawerOpen((was) => !was) : setSidebarOpen((was) => !was))
  const close = () => {
    if (narrow) setDrawerOpen(false)
  }

  return { ref, narrow, open, toggle, close }
}

/**
 * A resizable, hideable sidebar beside a main pane: a draggable split when wide, and an overlay drawer when narrow —
 * never stacked into one column. Respects `side` ("left" | "right") on both wide splits and narrow drawers, and keeps
 * the main pane mounted when the sidebar toggles or crosses the narrow threshold.
 */
export function WorkbenchSplit({
  sidebar,
  open,
  narrow,
  onClose,
  side = "left",
  defaultSize = "24%",
  minSize = "16%",
  maxSize = "45%",
  containerRef,
  children,
}: {
  sidebar: ReactNode
  open: boolean
  narrow: boolean
  onClose: () => void
  side?: "left" | "right"
  defaultSize?: string
  minSize?: string
  maxSize?: string
  containerRef: (node: HTMLElement | null) => void
  children: ReactNode
}) {
  useEffect(() => {
    if (!narrow || !open) return

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose()
    }

    window.addEventListener("keydown", onKey)

    return () => window.removeEventListener("keydown", onKey)
  }, [narrow, open, onClose])

  const docked = !narrow && open
  const aside = <div className="flex h-full min-h-0 flex-col overflow-hidden">{sidebar}</div>

  return (
    <div ref={containerRef} className="relative flex h-full min-h-0 flex-1 overflow-hidden">
      {narrow && open && (
        <div className={cn("absolute inset-0 z-30 flex", side === "right" ? "flex-row-reverse" : "flex-row")}>
          <div className={cn("flex h-full w-60 max-w-[80%] shrink-0 flex-col overflow-hidden bg-sidebar shadow-lg", side === "right" ? "border-l" : "border-r")}>
            {sidebar}
          </div>
          <button type="button" aria-label="Close sidebar" className="flex-1 bg-background/60 backdrop-blur-[1px]" onClick={onClose} />
        </div>
      )}
      <ResizablePanelGroup orientation="horizontal" className="min-h-0 flex-1">
        {docked && side === "left" && (
          <>
            <ResizablePanel key="sidebar" id="sidebar" defaultSize={defaultSize} minSize={minSize} maxSize={maxSize}>
              {aside}
            </ResizablePanel>
            <ResizableHandle />
          </>
        )}
        <ResizablePanel key="main" id="main" minSize="45%">
          <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">{children}</div>
        </ResizablePanel>
        {docked && side === "right" && (
          <>
            <ResizableHandle />
            <ResizablePanel key="sidebar" id="sidebar" defaultSize={defaultSize} minSize={minSize} maxSize={maxSize}>
              {aside}
            </ResizablePanel>
          </>
        )}
      </ResizablePanelGroup>
    </div>
  )
}
