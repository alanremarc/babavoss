// Outer Screen Frame primitives (Layer 1: frame/*): Frame.Split (resizable/hideable sidebar + header + content),
// Frame.Canvas (100% stage + bottom-center floating toolbar + opaque collapsible floating panel), and Frame.Sheet
// (zero-sidebar single header + content). Owns chrome, slots, side preference, prefs.json persistence, and <640px drawers.
import { useEffect, useState, type ReactNode } from "react"
import { PanelLeftIcon, PanelRightIcon } from "lucide-react"
import { cn } from "../cn.ts"
import { Button } from "../components/button.tsx"
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "../components/resizable.tsx"
import { Tooltip, TooltipContent, TooltipTrigger } from "../components/tooltip.tsx"
import { readPref, writePref } from "../prefs.ts"
import { HeaderBar, HeaderSpacer } from "./bars.tsx"
import { useNarrow } from "./content.tsx"

const parsePct = (value: string, fallback: number) => {
  const n = Number.parseFloat(value)

  return Number.isFinite(n) ? n : fallback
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
 * Layer 1 `frame/split`: resizable, hideable sidebar beside a main pane (draggable split when wide, overlay drawer
 * below 640px — never stacked vertically). The sidebar toggle lives in the sidebar header and stays at the exact same
 * edge position on collapse, honoring `side` ("left" | "right"). Collapse state and dragged width persist in prefs.json.
 */
export function FrameSplit({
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
            <HeaderBar label={headerLabel ?? sidebarLabel}>
              {hasSidebar && !open && side === "left" && toggleButton}
              <div className="flex min-w-0 items-center gap-1">{headerNav}</div>
              <HeaderSpacer />
              {headerTools && <div className="flex shrink-0 items-center gap-1">{headerTools}</div>}
              {hasSidebar && !open && side === "right" && toggleButton}
            </HeaderBar>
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

/**
 * Layer 1 `frame/canvas`: full-bleed interactive stage (`children`) with zero docked chrome, a floating top identity
 * pill, a bottom-center floating icon toolbar, an optional quiet corner HUD, and an opaque collapsible floating
 * sidebar/inspector card honoring `side` ("left" | "right") without resizing the stage underneath.
 */
export function FrameCanvas({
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
        {identity || (side === "left" && toggleButton) ? (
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
            "absolute top-13 bottom-14 z-30 flex w-68 max-w-[calc(100%-1.5rem)] flex-col overflow-hidden rounded-lg border bg-popover shadow-sm",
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

/** Layer 1 `frame/sheet`: zero-sidebar single header (`headerNav` left, `headerTools` right) + full-height content slot. */
export function FrameSheet({
  headerNav,
  headerTools,
  headerLabel = "Page",
  className,
  children,
}: {
  headerNav?: ReactNode
  headerTools?: ReactNode
  headerLabel?: string
  className?: string
  children: ReactNode
}) {
  return (
    <div className={cn("flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background", className)}>
      <HeaderBar label={headerLabel}>
        <div className="flex min-w-0 items-center gap-1">{headerNav}</div>
        <HeaderSpacer />
        {headerTools && <div className="flex shrink-0 items-center gap-1">{headerTools}</div>}
      </HeaderBar>
      {children}
    </div>
  )
}

export const Frame = {
  Split: FrameSplit,
  Canvas: FrameCanvas,
  Sheet: FrameSheet,
} as const
