// Outer Screen Frame primitives (Layer 1: frame/*): Frame.Split (resizable/hideable sidebar + header + content),
// Frame.Canvas (100% stage + bottom-center floating toolbar + opaque collapsible floating panel), and Frame.Sheet
// (zero-sidebar single header + content). Owns chrome, slots, side preference, prefs.json persistence, and <640px drawers.
import { useEffect, useState, type ReactNode } from "react"
import { PanelLeftIcon, PanelRightIcon } from "lucide-react"
import { cn } from "../cn.ts"
import { Button } from "../components/button.tsx"
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "../components/resizable.tsx"
import { usePref } from "../prefs.ts"
import { HeaderBar, HeaderSpacer } from "./bars.tsx"
import { useNarrow } from "./content.tsx"
import { FrameChromeContext, useDocumentSide } from "./context.ts"

const parsePct = (value: string, fallback: number) => {
  const n = Number.parseFloat(value)

  return Number.isFinite(n) ? n : fallback
}

/** Dismisses a narrow overlay drawer on Escape. */
function useDrawerEscape(active: boolean, onClose: (() => void) | undefined) {
  useEffect(() => {
    if (!active || !onClose) return

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose()
    }

    window.addEventListener("keydown", onKey)

    return () => window.removeEventListener("keydown", onKey)
  }, [active, onClose])
}

/** State for a hideable sidebar whose collapse state persists across worktrees and collapses to a drawer below `below` pixels. */
export function useSidebar(storageKey?: string, below = 640, initialOpen = true) {
  const [ref, narrow] = useNarrow(below)
  const [sidebarOpen, setSidebarOpen] = usePref<boolean>(storageKey ? `babavoss.sidebar.${storageKey}.open` : undefined, initialOpen)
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
    setSidebarOpen((was) => !was)
  }
  const close = () => {
    if (narrow) setDrawerOpen(false)
  }

  return { ref, narrow, open, toggle, close, storageKey }
}

/**
 * Layer 1 `frame/split`: resizable, hideable sidebar beside a main pane (draggable split when wide, overlay drawer
 * below 640px — never stacked vertically). Pass `id` to let Frame.Split own sidebar persistence, narrow detection, and
 * drawer dismissal automatically; controlled `open`/`onToggle`/`narrow`/`containerRef` props remain supported for previews.
 */
export function FrameSplit({
  id,
  sidebar,
  sidebarTitle,
  sidebarLabel = "Sidebar",
  hasSidebar = true,
  defaultOpen = true,
  below = 640,
  headerNav,
  headerTools,
  headerLabel,
  open: controlledOpen,
  narrow: controlledNarrow,
  onToggle: controlledToggle,
  onClose: controlledClose,
  storageKey: controlledStorageKey,
  side,
  defaultSize = "24%",
  minSize = "16%",
  maxSize = "45%",
  containerRef: controlledRef,
  children,
}: {
  id?: string
  sidebar: ReactNode
  sidebarTitle: ReactNode
  sidebarLabel?: string
  hasSidebar?: boolean
  defaultOpen?: boolean
  below?: number
  headerNav?: ReactNode
  headerTools?: ReactNode
  headerLabel?: string
  open?: boolean
  narrow?: boolean
  onToggle?: () => void
  onClose?: () => void
  storageKey?: string
  side?: "left" | "right"
  defaultSize?: string
  minSize?: string
  maxSize?: string
  containerRef?: (node: HTMLElement | null) => void
  children: ReactNode
}) {
  const docSide = useDocumentSide()
  const resolvedSide = side ?? docSide
  const key = controlledStorageKey ?? id
  const internal = useSidebar(key, below, defaultOpen)
  const open = controlledOpen ?? internal.open
  const narrow = controlledNarrow ?? internal.narrow
  const onToggle = controlledToggle ?? internal.toggle
  const onClose = controlledClose ?? internal.close
  const containerRef = controlledRef ?? internal.ref

  const minPct = parsePct(minSize, 16)
  const maxPct = parsePct(maxSize, 45)
  const fallbackPct = parsePct(defaultSize, 24)
  const [rawPct, setPct] = usePref<number>(key ? `babavoss.sidebar.${key}.size` : undefined, fallbackPct)
  const widthPct = Math.min(maxPct, Math.max(minPct, rawPct))

  useDrawerEscape(narrow && open, onClose)

  const docked = hasSidebar && !narrow && open
  const drawer = hasSidebar && narrow && open
  const ToggleIcon = resolvedSide === "right" ? PanelRightIcon : PanelLeftIcon
  const toggleLabel = open ? "Hide sidebar" : "Show sidebar"
  const toggleButton = (
    <Button variant="ghost" size="icon-sm" tip={toggleLabel} aria-pressed={open} onClick={onToggle}>
      <ToggleIcon />
    </Button>
  )
  const sidebarPanel = (
    <FrameChromeContext.Provider value={{ closeDrawer: onClose, narrow, side: resolvedSide }}>
      <nav aria-label={sidebarLabel} className="flex h-full min-h-0 flex-col bg-sidebar">
        <header className="flex h-bar shrink-0 items-center gap-1 border-b px-2 text-body font-semibold">
          {resolvedSide === "left" && toggleButton}
          <span className="min-w-0 flex-1 truncate px-1">{sidebarTitle}</span>
          {resolvedSide === "right" && toggleButton}
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto">{sidebar}</div>
      </nav>
    </FrameChromeContext.Provider>
  )

  return (
    <div ref={containerRef} data-baba-layout="Frame.Split" data-baba-layout-level="L1" className="relative flex h-full min-h-0 flex-1 overflow-hidden">
      {drawer && (
        <div className={cn("absolute inset-0 z-30 flex", resolvedSide === "right" ? "flex-row-reverse" : "flex-row")}>
          <div
            className={cn(
              "flex h-full w-60 max-w-[80%] shrink-0 flex-col overflow-hidden bg-sidebar shadow-lg",
              resolvedSide === "right" ? "border-l" : "border-r",
            )}
          >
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
            const clamped = Number(Math.min(maxPct, Math.max(minPct, next)).toFixed(2))

            setPct(clamped)
          }
        }}
      >
        {docked && resolvedSide === "left" && (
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
              {hasSidebar && !open && resolvedSide === "left" && toggleButton}
              <div className="flex min-w-0 items-center gap-1">{headerNav}</div>
              <HeaderSpacer />
              {headerTools && <div className="flex shrink-0 items-center gap-1">{headerTools}</div>}
              {hasSidebar && !open && resolvedSide === "right" && toggleButton}
            </HeaderBar>
            {children}
          </div>
        </ResizablePanel>
        {docked && resolvedSide === "right" && (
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
 * sidebar/inspector card honoring `side` ("left" | "right") without resizing the stage underneath. Pass `id` to let
 * Frame.Canvas own panel state and persistence automatically, or pass controlled `open`/`onToggle`/`onClose`.
 */
export function FrameCanvas({
  id,
  identity,
  headerExtra,
  toolbar,
  toolbarLabel = "Canvas tools",
  panel,
  panelTitle,
  panelLabel = "Canvas panel",
  panelHeaderTools,
  defaultOpen = true,
  below = 640,
  hud,
  open: controlledOpen,
  narrow: controlledNarrow,
  onToggle: controlledToggle,
  onClose: controlledClose,
  side,
  containerRef: controlledRef,
  children,
}: {
  id?: string
  identity?: ReactNode
  headerExtra?: ReactNode
  toolbar?: ReactNode
  toolbarLabel?: string
  panel?: ReactNode
  panelTitle?: ReactNode
  panelLabel?: string
  panelHeaderTools?: ReactNode
  defaultOpen?: boolean
  below?: number
  hud?: ReactNode
  open?: boolean
  narrow?: boolean
  onToggle?: () => void
  onClose?: () => void
  side?: "left" | "right"
  containerRef?: (node: HTMLElement | null) => void
  children: ReactNode
}) {
  const docSide = useDocumentSide()
  const resolvedSide = side ?? docSide
  const internal = useSidebar(id, below, defaultOpen)
  const isControlled = controlledOpen !== undefined || controlledToggle !== undefined
  const open = isControlled ? (controlledOpen ?? false) : internal.open
  const narrow = controlledNarrow ?? internal.narrow
  const onToggle = isControlled ? controlledToggle : internal.toggle
  const onClose = isControlled ? controlledClose : internal.close
  const containerRef = controlledRef ?? internal.ref
  const hasPanel = panel !== undefined && onToggle !== undefined

  useDrawerEscape(narrow && open, onClose)

  const ToggleIcon = resolvedSide === "right" ? PanelRightIcon : PanelLeftIcon
  const toggleLabel = open ? "Hide panel" : "Show panel"
  const toggleButton = hasPanel ? (
    <Button variant="ghost" size="icon-sm" tip={toggleLabel} aria-pressed={open} onClick={onToggle}>
      <ToggleIcon />
    </Button>
  ) : null

  return (
    <div
      ref={containerRef}
      data-baba-layout="Frame.Canvas"
      data-baba-layout-level="L1"
      className="relative flex h-full min-h-0 flex-1 overflow-hidden bg-background"
    >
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
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {identity || (resolvedSide === "left" && toggleButton) ? (
            <div className="pointer-events-auto inline-flex h-bar max-w-[min(56rem,calc(100%-1.5rem))] min-w-0 items-center gap-1 rounded-full border bg-popover/95 px-2.5 shadow-xs backdrop-blur-xs">
              {resolvedSide === "left" && toggleButton}
              {identity}
            </div>
          ) : null}
          {headerExtra && (
            <div className="pointer-events-auto inline-flex h-bar shrink-0 items-center gap-1 rounded-full border bg-popover/95 px-2 shadow-xs backdrop-blur-xs">
              {headerExtra}
            </div>
          )}
        </div>
        {resolvedSide === "right" && toggleButton && (
          <div className="pointer-events-auto inline-flex h-bar shrink-0 items-center rounded-full border bg-popover/95 px-1 shadow-xs backdrop-blur-xs">
            {toggleButton}
          </div>
        )}
      </div>

      {hasPanel && open && (
        <FrameChromeContext.Provider value={{ closeDrawer: onClose ?? (() => {}), narrow, side: resolvedSide }}>
          <aside
            aria-label={panelLabel}
            className={cn(
              "absolute top-13 bottom-14 z-30 flex w-68 max-w-[calc(100%-1.5rem)] flex-col overflow-hidden rounded-lg border bg-popover shadow-sm",
              resolvedSide === "right" ? "right-3" : "left-3",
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
        </FrameChromeContext.Provider>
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
        <div className={cn("pointer-events-none absolute bottom-3 z-20 hidden sm:flex", resolvedSide === "left" ? "right-3" : "left-3")}>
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
    <div
      data-baba-layout="Frame.Sheet"
      data-baba-layout-level="L1"
      className={cn("flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background", className)}
    >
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
