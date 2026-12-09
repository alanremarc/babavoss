// The parts of a surface's content the kit has an opinion on, so contents read alike: a toolbar with its spacer,
// compact 2-click address copy button and segments, a resizable/hideable sidebar split with session persistence,
// an FS-tree sidebar, a document's page, an empty line, and whether a content is narrow.
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react"
import { CheckIcon, ChevronRightIcon, CopyIcon, FileIcon, FolderIcon, FolderOpenIcon, PanelLeftIcon, PanelRightIcon } from "lucide-react"
import { cn } from "../cn.ts"
import { Button } from "../components/button.tsx"
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "../components/resizable.tsx"
import { Tooltip, TooltipContent, TooltipTrigger } from "../components/tooltip.tsx"
import { readPref, writePref } from "../prefs.ts"

const muted = "text-muted-foreground"
const ring = "outline-none focus-visible:ring-2 focus-visible:ring-ring"
/** A bar's height and row, as the shell's bars have. */
const bar = "flex h-bar shrink-0 items-center"

const parsePct = (value: string, fallback: number) => {
  const n = Number.parseFloat(value)

  return Number.isFinite(n) ? n : fallback
}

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

/** One choice among a few, shown side by side: a view, a lens. Passing `icon` renders compact icon toggles with tooltips. */
export function WorkbenchSegments<T extends string>({
  label,
  options,
  value,
  set,
}: {
  label: string
  options: { id: T; label: string; icon?: ReactNode }[]
  value: T
  set: (value: T) => void
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex h-row shrink-0 rounded-md bg-foreground/5 p-0.5">
      {options.map((o) => {
        const button = (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={value === o.id}
            aria-label={o.icon ? o.label : undefined}
            className={cn(
              `inline-flex items-center justify-center rounded-[5px] text-meta ${ring}`,
              o.icon ? "w-6 px-0 [&_svg]:size-glyph" : "flex-1 px-2",
              value === o.id ? "bg-background text-foreground shadow-xs" : `${muted} hover:text-foreground`,
            )}
            onClick={() => set(o.id)}
          >
            {o.icon ?? o.label}
          </button>
        )

        if (!o.icon) return button

        return (
          <Tooltip key={o.id}>
            <TooltipTrigger asChild>{button}</TooltipTrigger>
            <TooltipContent>{o.label}</TooltipContent>
          </Tooltip>
        )
      })}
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

/**
 * A compact resource copy button that requires a second click to copy — icon-only at rest, arms into "Copy?" on the
 * first click (auto-cancelling on timeout, Escape, or blur), and copies on the second click with a brief check mark.
 */
export function WorkbenchAddress({ uri, className }: { uri: string; className?: string }) {
  const [state, setState] = useState<"idle" | "confirm" | "copied">("idle")
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    clearTimeout(timer.current)
    setState("idle")
  }, [uri])

  useEffect(() => () => clearTimeout(timer.current), [])

  const disarm = () => {
    clearTimeout(timer.current)
    setState("idle")
  }

  const click = () => {
    if (state === "idle") {
      clearTimeout(timer.current)
      setState("confirm")
      timer.current = setTimeout(() => setState("idle"), 3000)

      return
    }
    if (state === "confirm") {
      clearTimeout(timer.current)
      void navigator.clipboard
        ?.writeText(uri)
        .then(() => {
          setState("copied")
          timer.current = setTimeout(() => setState("idle"), 1500)
        })
        .catch(() => setState("idle"))
    }
  }

  const tip = state === "confirm" ? "Click again to copy" : state === "copied" ? "Copied" : "Copy address"

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={state === "confirm" ? "Confirm copy address" : state === "copied" ? "Copied address" : "Copy address"}
          onClick={click}
          onBlur={() => state === "confirm" && disarm()}
          onKeyDown={(event) => {
            if (event.key === "Escape" && state === "confirm") {
              event.stopPropagation()
              disarm()
            }
          }}
          className={cn(
            `inline-flex h-row shrink-0 items-center justify-center rounded-md text-meta transition-all ${ring}`,
            state === "confirm"
              ? "gap-1 bg-foreground/[0.08] px-2 font-medium text-foreground"
              : state === "copied"
                ? "w-row bg-foreground/[0.06] text-foreground"
                : `w-row ${muted} hover:bg-muted hover:text-foreground`,
            className,
          )}
        >
          {state === "copied" ? <CheckIcon aria-hidden className="size-glyph shrink-0" /> : <CopyIcon aria-hidden className="size-glyph shrink-0" />}
          {state === "confirm" && <span>Copy?</span>}
        </button>
      </TooltipTrigger>
      <TooltipContent>{tip}</TooltipContent>
    </Tooltip>
  )
}

/** State for a hideable sidebar whose collapse state persists across worktrees and collapses to a drawer below `below` pixels. */
export function useSidebar(storageKey?: string, below = 640, initialOpen = true) {
  const [ref, narrow] = useNarrow(below)
  const [sidebarOpen, setSidebarOpen] = useState(() => {
    if (!storageKey) return initialOpen

    const stored = readPref(`babavoss.sidebar.${storageKey}.open`)

    return stored === "0" ? false : stored === "1" ? true : initialOpen
  })
  const [drawerOpen, setDrawerOpen] = useState(false)

  useEffect(() => {
    if (!narrow) setDrawerOpen(false)
  }, [narrow])

  const open = narrow ? drawerOpen : sidebarOpen
  const toggle = () => {
    if (narrow) {
      setDrawerOpen((was) => !was)

      return
    }
    setSidebarOpen((was) => {
      const next = !was

      if (storageKey) writePref(`babavoss.sidebar.${storageKey}.open`, next ? "1" : "0")

      return next
    })
  }
  const close = () => {
    if (narrow) setDrawerOpen(false)
  }

  return { ref, narrow, open, toggle, close, storageKey }
}

/**
 * A resizable, hideable sidebar beside a main pane: a draggable split when wide, and an overlay drawer when narrow —
 * never stacked into one column. The sidebar toggle lives in the sidebar header and stays in the exact same edge
 * position (left or right, following `side`) when collapsed. Both collapse state and dragged width persist in
 * sessionStorage. The header separates navigation (left) from the current page's toolbar (right).
 */
export function WorkbenchSplit({
  sidebar,
  sidebarTitle,
  sidebarLabel = "Sidebar",
  hasSidebar = true,
  headerNav,
  headerTools,
  headerLabel,
  open,
  narrow,
  onToggle,
  onClose,
  storageKey,
  side = "left",
  defaultSize = "24%",
  minSize = "16%",
  maxSize = "45%",
  containerRef,
  children,
}: {
  sidebar: ReactNode
  sidebarTitle: ReactNode
  sidebarLabel?: string
  hasSidebar?: boolean
  headerNav?: ReactNode
  headerTools?: ReactNode
  headerLabel?: string
  open: boolean
  narrow: boolean
  onToggle: () => void
  onClose: () => void
  storageKey?: string
  side?: "left" | "right"
  defaultSize?: string
  minSize?: string
  maxSize?: string
  containerRef: (node: HTMLElement | null) => void
  children: ReactNode
}) {
  const minPct = parsePct(minSize, 16)
  const maxPct = parsePct(maxSize, 45)
  const fallbackPct = parsePct(defaultSize, 24)
  const [widthPct, setWidthPct] = useState<number>(() => {
    if (!storageKey) return fallbackPct

    const stored = Number.parseFloat(readPref(`babavoss.sidebar.${storageKey}.size`) ?? "")

    return Number.isFinite(stored) ? Math.min(maxPct, Math.max(minPct, stored)) : fallbackPct
  })

  useEffect(() => {
    if (!narrow || !open) return

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose()
    }

    window.addEventListener("keydown", onKey)

    return () => window.removeEventListener("keydown", onKey)
  }, [narrow, open, onClose])

  const docked = hasSidebar && !narrow && open
  const drawer = hasSidebar && narrow && open
  const ToggleIcon = side === "right" ? PanelRightIcon : PanelLeftIcon
  const toggleLabel = open ? "Hide sidebar" : "Show sidebar"
  const toggleButton = (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-pressed={open} aria-label={toggleLabel} onClick={onToggle}>
          <ToggleIcon />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{toggleLabel}</TooltipContent>
    </Tooltip>
  )
  const sidebarPanel = (
    <nav aria-label={sidebarLabel} className="flex h-full min-h-0 flex-col bg-sidebar">
      <header className="flex h-bar shrink-0 items-center gap-1 border-b px-2 text-body font-semibold">
        {side === "left" && toggleButton}
        <span className="min-w-0 flex-1 truncate px-1">{sidebarTitle}</span>
        {side === "right" && toggleButton}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">{sidebar}</div>
    </nav>
  )

  return (
    <div ref={containerRef} className="relative flex h-full min-h-0 flex-1 overflow-hidden">
      {drawer && (
        <div className={cn("absolute inset-0 z-30 flex", side === "right" ? "flex-row-reverse" : "flex-row")}>
          <div className={cn("flex h-full w-60 max-w-[80%] shrink-0 flex-col overflow-hidden bg-sidebar shadow-lg", side === "right" ? "border-l" : "border-r")}>
            {sidebarPanel}
          </div>
          <button type="button" aria-label="Close sidebar" className="flex-1 bg-background/60 backdrop-blur-[1px]" onClick={onClose} />
        </div>
      )}
      <ResizablePanelGroup
        orientation="horizontal"
        className="min-h-0 flex-1"
        onLayoutChanged={(layout, meta) => {
          if (!meta.isUserInteraction || !docked) return

          const next = layout.sidebar

          if (typeof next === "number" && next > 0) {
            const clamped = Math.min(maxPct, Math.max(minPct, next))

            setWidthPct(clamped)
            if (storageKey) writePref(`babavoss.sidebar.${storageKey}.size`, clamped.toFixed(2))
          }
        }}
      >
        {docked && side === "left" && (
          <>
            <ResizablePanel key="sidebar" id="sidebar" defaultSize={`${widthPct}%`} minSize={minSize} maxSize={maxSize}>
              <div className="flex h-full min-h-0 flex-col overflow-hidden">{sidebarPanel}</div>
            </ResizablePanel>
            <ResizableHandle />
          </>
        )}
        <ResizablePanel key="main" id="main" minSize="45%">
          <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            <WorkbenchToolbar label={headerLabel ?? sidebarLabel}>
              {hasSidebar && !open && side === "left" && toggleButton}
              <div className="flex min-w-0 items-center gap-1">{headerNav}</div>
              <WorkbenchSpacer />
              {headerTools && <div className="flex shrink-0 items-center gap-1">{headerTools}</div>}
              {hasSidebar && !open && side === "right" && toggleButton}
            </WorkbenchToolbar>
            {children}
          </div>
        </ResizablePanel>
        {docked && side === "right" && (
          <>
            <ResizableHandle />
            <ResizablePanel key="sidebar" id="sidebar" defaultSize={`${widthPct}%`} minSize={minSize} maxSize={maxSize}>
              <div className="flex h-full min-h-0 flex-col overflow-hidden">{sidebarPanel}</div>
            </ResizablePanel>
          </>
        )}
      </ResizablePanelGroup>
    </div>
  )
}

/** A filesystem-style sidebar tree container for nested sections, groups, and entries. */
export function WorkbenchTree({ label, className, children }: { label?: string; className?: string; children: ReactNode }) {
  return (
    <div role="tree" aria-label={label} className={cn("flex flex-col py-1 select-none", className)}>
      {children}
    </div>
  )
}

const treeRow = [
  "flex h-row w-full items-center gap-1.5 pr-2 text-start text-meta text-muted-foreground outline-none hover:bg-foreground/6 hover:text-foreground",
  "focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring",
  "aria-[current]:bg-foreground/8 aria-[current]:font-medium aria-[current]:text-foreground",
].join(" ")

/** A collapsible folder/section node in a WorkbenchTree, with optional sessionStorage persistence. */
export function WorkbenchTreeGroup({
  label,
  depth = 0,
  defaultOpen = true,
  open: controlledOpen,
  onToggle,
  storageKey,
  count,
  icon,
  active,
  onSelect,
  children,
}: {
  label: ReactNode
  depth?: number
  defaultOpen?: boolean
  open?: boolean
  onToggle?: () => void
  storageKey?: string
  count?: number
  icon?: ReactNode
  active?: boolean
  onSelect?: () => void
  children?: ReactNode
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(() => {
    if (!storageKey) return defaultOpen

    const stored = readPref(`babavoss.tree.${storageKey}`)

    return stored === "0" ? false : stored === "1" ? true : defaultOpen
  })
  const open = controlledOpen ?? uncontrolledOpen
  const setOpen = (next: boolean) => {
    setUncontrolledOpen(next)
    if (storageKey) writePref(`babavoss.tree.${storageKey}`, next ? "1" : "0")
  }
  const toggle = () => {
    if (onToggle) onToggle()
    else setOpen(!open)
  }
  const indent = `${0.5 + depth * 0.75}rem`
  const guide = `${0.5 + depth * 0.75 + 0.375}rem`
  const glyph =
    icon === undefined ? (
      open ? (
        <FolderOpenIcon aria-hidden className="size-glyph shrink-0 text-muted-foreground/80" />
      ) : (
        <FolderIcon aria-hidden className="size-glyph shrink-0 text-muted-foreground/80" />
      )
    ) : (
      icon
    )

  return (
    <div role="treeitem" aria-expanded={open} className="flex flex-col">
      <div
        className={cn(treeRow, active && "bg-foreground/8 font-medium text-foreground")}
        style={{ paddingLeft: indent }}
      >
        <button
          type="button"
          aria-label={open ? "Collapse group" : "Expand group"}
          onClick={toggle}
          className="inline-flex size-4 shrink-0 items-center justify-center rounded-xs text-muted-foreground/80 hover:text-foreground"
        >
          <ChevronRightIcon aria-hidden className={cn("size-3 transition-transform motion-reduce:transition-none", open && "rotate-90")} />
        </button>
        <button
          type="button"
          aria-current={active ? "page" : undefined}
          onClick={() => {
            if (onSelect) {
              if (!open && !onToggle) setOpen(true)
              onSelect()
            } else {
              toggle()
            }
          }}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-start outline-none"
        >
          {glyph}
          <span className="min-w-0 flex-1 truncate">{label}</span>
          {count !== undefined && <span className="font-mono text-meta font-normal text-muted-foreground/70 tabular-nums">{count}</span>}
        </button>
      </div>
      {open && children && (
        <div role="group" className="relative flex flex-col">
          <span aria-hidden className="pointer-events-none absolute top-0 bottom-0 w-px bg-border/60" style={{ left: guide }} />
          {children}
        </div>
      )}
    </div>
  )
}

/** A leaf entry inside a WorkbenchTree, indented to align with its nesting depth. */
export function WorkbenchTreeItem({
  label,
  depth = 0,
  icon,
  active,
  href,
  title,
  meta,
  onClick,
}: {
  label: ReactNode
  depth?: number
  icon?: ReactNode
  active?: boolean
  href?: string
  title?: string
  meta?: ReactNode
  onClick?: (event: MouseEvent<HTMLElement>) => void
}) {
  const indent = `${0.5 + depth * 0.75 + 1.125}rem`
  const glyph = icon === undefined ? <FileIcon aria-hidden className="size-glyph shrink-0 opacity-65" /> : icon
  const inner = (
    <>
      {glyph}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {meta && <span className="shrink-0 font-mono text-meta text-muted-foreground/70 tabular-nums">{meta}</span>}
    </>
  )

  if (href) {
    return (
      <a
        role="treeitem"
        href={href}
        title={title}
        aria-current={active ? "page" : undefined}
        className={treeRow}
        style={{ paddingLeft: indent }}
        onClick={onClick}
      >
        {inner}
      </a>
    )
  }

  return (
    <button
      role="treeitem"
      type="button"
      title={title}
      aria-current={active ? "page" : undefined}
      className={treeRow}
      style={{ paddingLeft: indent }}
      onClick={onClick}
    >
      {inner}
    </button>
  )
}

/**
 * A freeform canvas screen: full-bleed interactive stage (`children`) with zero docked chrome, a floating top identity
 * pill, a bottom-center floating icon toolbar, an optional quiet corner HUD, and a collapsible floating sidebar/inspector
 * card that respects `side` ("left" | "right") without ever resizing or reflowing the stage underneath.
 */
export function WorkbenchCanvas({
  identity,
  toolbar,
  toolbarLabel = "Canvas tools",
  panel,
  panelTitle,
  panelLabel = "Canvas panel",
  panelHeaderTools,
  hud,
  open = false,
  narrow = false,
  onToggle,
  onClose,
  side = "left",
  containerRef,
  children,
}: {
  identity?: ReactNode
  toolbar?: ReactNode
  toolbarLabel?: string
  panel?: ReactNode
  panelTitle?: ReactNode
  panelLabel?: string
  panelHeaderTools?: ReactNode
  hud?: ReactNode
  open?: boolean
  narrow?: boolean
  onToggle?: () => void
  onClose?: () => void
  side?: "left" | "right"
  containerRef?: (node: HTMLElement | null) => void
  children: ReactNode
}) {
  const hasPanel = panel !== undefined && onToggle !== undefined

  useEffect(() => {
    if (!narrow || !open || !onClose) return

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose()
    }

    window.addEventListener("keydown", onKey)

    return () => window.removeEventListener("keydown", onKey)
  }, [narrow, open, onClose])

  const ToggleIcon = side === "right" ? PanelRightIcon : PanelLeftIcon
  const toggleLabel = open ? "Hide panel" : "Show panel"
  const toggleButton = hasPanel ? (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-pressed={open} aria-label={toggleLabel} onClick={onToggle}>
          <ToggleIcon />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{toggleLabel}</TooltipContent>
    </Tooltip>
  ) : null

  return (
    <div ref={containerRef} className="relative flex h-full min-h-0 flex-1 overflow-hidden bg-background">
      <div className="relative flex h-full min-h-0 min-w-0 flex-1 overflow-hidden">{children}</div>

      {hasPanel && narrow && open && onClose && (
        <button
          type="button"
          aria-label="Close panel"
          className="absolute inset-0 z-20 bg-background/40 backdrop-blur-[1px]"
          onClick={onClose}
        />
      )}

      <div className="pointer-events-none absolute inset-x-3 top-3 z-30 flex items-center justify-between gap-2">
        {(identity || (side === "left" && toggleButton)) ? (
          <div className="pointer-events-auto inline-flex h-bar max-w-[min(24rem,calc(100%-3rem))] min-w-0 items-center gap-1 rounded-full border bg-popover/95 px-2 shadow-xs backdrop-blur-xs">
            {side === "left" && toggleButton}
            {identity}
          </div>
        ) : (
          <span />
        )}
        {side === "right" && toggleButton && (
          <div className="pointer-events-auto inline-flex h-bar shrink-0 items-center rounded-full border bg-popover/95 px-1 shadow-xs backdrop-blur-xs">
            {toggleButton}
          </div>
        )}
      </div>

      {hasPanel && open && (
        <aside
          aria-label={panelLabel}
          className={cn(
            "absolute top-13 bottom-14 z-30 flex w-64 max-w-[calc(100%-1.5rem)] flex-col overflow-hidden rounded-lg border bg-popover/95 shadow-md backdrop-blur-xs",
            side === "right" ? "right-3" : "left-3",
          )}
        >
          {(panelTitle !== undefined || panelHeaderTools !== undefined) && (
            <header className="flex h-bar shrink-0 items-center justify-between gap-1 border-b px-2.5 text-body font-semibold">
              <span className="min-w-0 truncate">{panelTitle}</span>
              {panelHeaderTools && <div className="flex shrink-0 items-center gap-1">{panelHeaderTools}</div>}
            </header>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto">{panel}</div>
        </aside>
      )}

      {toolbar && (
        <div className="pointer-events-none absolute inset-x-3 bottom-3 z-30 flex items-center justify-center">
          <div
            role="toolbar"
            aria-label={toolbarLabel}
            className="pointer-events-auto inline-flex items-center gap-1 rounded-full border bg-popover/95 px-2 py-1 shadow-sm backdrop-blur-xs"
          >
            {toolbar}
          </div>
        </div>
      )}

      {hud && (
        <div className={cn("pointer-events-none absolute bottom-3 z-20 hidden sm:flex", side === "left" ? "right-3" : "left-3")}>
          <div className="pointer-events-auto inline-flex h-bar items-center gap-1 rounded-full border bg-popover/90 px-2 font-mono text-meta text-muted-foreground shadow-xs backdrop-blur-xs tabular-nums">
            {hud}
          </div>
        </div>
      )}
    </div>
  )
}
