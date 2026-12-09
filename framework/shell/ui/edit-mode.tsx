// Shell-owned per-tab Edit Mode: wraps any live open surface tab in place (zero iframe remount, zero state loss).
// When active, the live surface zooms out into a floating left island on a dot-grid matte (420px / 720px / full,
// 75%–100% zoom, X-Ray outlines, component picker crosshair) and opens a resizable, collapsible floating Author
// Toolkit island on the right with live React 19 Fiber tree inspection, handles/facts, and Shell API harness.
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react"
import {
  BellIcon,
  BoxIcon,
  Code2Icon,
  CrosshairIcon,
  LayersIcon,
  MessageSquareWarningIcon,
  MonitorIcon,
  MoonIcon,
  PanelLeftIcon,
  PanelRightCloseIcon,
  PanelRightIcon,
  PanelRightOpenIcon,
  RefreshCwIcon,
  ScanIcon,
  SmartphoneIcon,
  SparklesIcon,
  SunIcon,
  TabletIcon,
  Trash2Icon,
  XIcon,
  ZoomInIcon,
} from "lucide-react"
import { Badge, Button, cn, Header, Input, Sidebar, Toolbar, usePref } from "../../kit/index.ts"
import { useConventions, useShell } from "./tab.tsx"
import {
  collectXrayNodes,
  deriveLayoutFormula,
  findInspectedNode,
  inspectContainerTree,
  inspectIframeTree,
  pickNodeAtPoint,
  summarizeTree,
  type ComponentKind,
  type InspectedNode,
} from "./fiber.ts"

export type PreviewOverrides = {
  mode?: "light" | "dark"
  side?: "left" | "right"
}

type PanelTab = "structure" | "surface" | "shell"
type ViewportSize = "narrow" | "medium" | "wide"
type PreviewMode = "inherit" | "light" | "dark"
type ZoomLevel = 0.75 | 0.85 | 1

type ShellEventEntry = {
  id: number
  kind: "notify" | "confirm" | "modal"
  source: string
  detail: string
  outcome?: string
}

const KIND_BADGE: Record<ComponentKind, { label: string; cls: string; border: string }> = {
  frame: { label: "L1", cls: "bg-primary/15 text-primary", border: "border-primary/70" },
  slot: { label: "L2", cls: "bg-chart-2/15 text-foreground", border: "border-chart-2/70" },
  kit: { label: "Kit", cls: "bg-foreground/8 text-muted-foreground", border: "border-muted-foreground/40" },
  custom: { label: "Custom", cls: "bg-chart-3/20 text-foreground font-semibold", border: "border-chart-3/80" },
}

const VIEWPORT_WIDTH_PX: Record<ViewportSize, number | undefined> = {
  narrow: 420,
  medium: 720,
  wide: undefined,
}

const ZOOM_LEVELS: readonly ZoomLevel[] = [0.75, 0.85, 1]
const TOOLKIT_MIN_W = 272
const TOOLKIT_MAX_W = 460
const TOOLKIT_DEFAULT_W = 328
const NARROW_BREAKPOINT = 760

const DOT_MATTE = {
  backgroundImage: "radial-gradient(color-mix(in oklab, var(--foreground) 10%, transparent) 1px, transparent 1px)",
  backgroundSize: "16px 16px",
}

function filterTree(nodes: readonly InspectedNode[], filter: "all" | "structure" | "custom", query: string): InspectedNode[] {
  const q = query.trim().toLowerCase()
  const match = (n: InspectedNode) => {
    const kindOk = filter === "all" || (filter === "structure" ? n.kind !== "kit" : n.kind === "custom")
    const textOk = !q || n.name.toLowerCase().includes(q)

    return kindOk && textOk
  }
  const visit = (list: readonly InspectedNode[]): InspectedNode[] => {
    const out: InspectedNode[] = []

    for (const node of list) {
      const children = visit(node.children)

      if (match(node)) out.push({ ...node, children })
      else out.push(...children)
    }

    return out
  }

  return visit(nodes)
}

function extractHandles(value: unknown, out: { name: string; description: string; open: string[] }[] = []): { name: string; description: string; open: string[] }[] {
  if (!value || typeof value !== "object") return out
  if (Array.isArray(value)) {
    for (const item of value) extractHandles(item, out)

    return out
  }
  const obj = value as Record<string, unknown>

  if (obj.kind === "handle" && typeof obj.name === "string") {
    const open = obj.open && typeof obj.open === "object" ? Object.keys(obj.open as Record<string, unknown>) : []

    out.push({ name: obj.name, description: typeof obj.description === "string" ? obj.description : "", open })

    return out
  }
  for (const child of Object.values(obj)) extractHandles(child, out)

  return out
}

function stripHandles(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripHandles)
  if (!value || typeof value !== "object") return value
  const obj = value as Record<string, unknown>

  if (obj.kind === "handle") return undefined

  return Object.fromEntries(
    Object.entries(obj).flatMap(([k, v]) => {
      const next = stripHandles(v)

      return next === undefined ? [] : [[k, next]]
    })
  )
}

function TreeBranch({
  nodes,
  depth,
  selectedId,
  hoveredId,
  onSelect,
  onHover,
}: {
  nodes: readonly InspectedNode[]
  depth: number
  selectedId?: string
  hoveredId?: string
  onSelect: (id: string) => void
  onHover: (id: string | undefined) => void
}) {
  return (
    <>
      {nodes.map((node) => {
        const badge = KIND_BADGE[node.kind]
        const active = node.id === selectedId
        const hovered = node.id === hoveredId
        const indent = `${0.5 + depth * 0.65}rem`

        return (
          <div key={node.id} className="flex flex-col">
            <button
              type="button"
              onClick={() => onSelect(node.id)}
              onMouseEnter={() => onHover(node.id)}
              onMouseLeave={() => onHover(undefined)}
              style={{ paddingLeft: indent }}
              className={cn(
                "flex h-6 w-full cursor-pointer items-center gap-1.5 pr-2 text-start text-meta transition-colors outline-none",
                active
                  ? "bg-primary/12 font-medium text-foreground"
                  : hovered
                    ? "bg-foreground/[0.06] text-foreground"
                    : "text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground"
              )}
            >
              <span className={cn("shrink-0 rounded px-1 py-0 text-badge leading-4", badge.cls)}>{badge.label}</span>
              <span className="min-w-0 flex-1 truncate font-mono">{node.name}</span>
              {node.rect && (
                <span className="shrink-0 font-mono text-badge text-muted-foreground/70 tabular-nums">
                  {node.rect.width}×{node.rect.height}
                </span>
              )}
            </button>
            {node.children.length > 0 && (
              <TreeBranch
                nodes={node.children}
                depth={depth + 1}
                selectedId={selectedId}
                hoveredId={hoveredId}
                onSelect={onSelect}
                onHover={onHover}
              />
            )}
          </div>
        )
      })}
    </>
  )
}

export function EditModeShell({
  editing,
  surface,
  label,
  description,
  address,
  route,
  isSupervised,
  iframeEl,
  onExitEdit,
  onReload,
  onDeleteSurface,
  onOverridesChange,
  children,
}: {
  editing: boolean
  surface: string
  label: string
  description?: string
  address: string
  route: string
  isSupervised: boolean
  iframeEl: HTMLIFrameElement | null
  onExitEdit: () => void
  onReload?: () => void
  onDeleteSurface?: () => void
  onOverridesChange?: (overrides: PreviewOverrides) => void
  children: ReactNode
}) {
  const { notify, confirm, modal } = useShell()
  const conventions = useConventions()

  const shellRef = useRef<HTMLDivElement>(null)
  const stageHostRef = useRef<HTMLDivElement>(null)
  const [narrowPane, setNarrowPane] = useState(false)
  const [toolkitOpenPref, setToolkitOpenPref] = usePref<string>("author.toolkit.open", "1")
  const [toolkitWidthPref, setToolkitWidthPref] = usePref<string>("author.toolkit.width", String(TOOLKIT_DEFAULT_W))
  const [narrowDrawerOpen, setNarrowDrawerOpen] = useState(false)
  const [dragWidth, setDragWidth] = useState<number>()

  const [panelTab, setPanelTab] = useState<PanelTab>("structure")
  const [viewport, setViewport] = useState<ViewportSize>("wide")
  const [sideOverride, setSideOverride] = useState<"left" | "right">()
  const [previewMode, setPreviewMode] = useState<PreviewMode>("inherit")
  const [zoom, setZoom] = useState<ZoomLevel>(1)
  const [xray, setXray] = useState(false)
  const [pickMode, setPickMode] = useState(false)
  const [selectedNodeId, setSelectedNodeId] = useState<string>()
  const [hoveredId, setHoveredId] = useState<string>()
  const [treeFilter, setTreeFilter] = useState<"all" | "structure" | "custom">("structure")
  const [treeQuery, setTreeQuery] = useState("")
  const [liveNodes, setLiveNodes] = useState<InspectedNode[]>([])
  const [snapshot, setSnapshot] = useState<unknown>()
  const [events, setEvents] = useState<ShellEventEntry[]>([])
  const lastNodesSigRef = useRef("")

  const effectiveSide = sideOverride ?? conventions.side
  const toolkitOpen = narrowPane ? narrowDrawerOpen : toolkitOpenPref !== "0"
  const setToolkitOpen = (next: boolean) => {
    if (narrowPane) setNarrowDrawerOpen(next)
    else setToolkitOpenPref(next ? "1" : "0")
  }
  const savedWidth = Math.min(TOOLKIT_MAX_W, Math.max(TOOLKIT_MIN_W, Number(toolkitWidthPref) || TOOLKIT_DEFAULT_W))
  const toolkitWidth = dragWidth ?? savedWidth

  const onOverridesChangeRef = useRef(onOverridesChange)

  onOverridesChangeRef.current = onOverridesChange

  // Propagate color-mode & sidebar-side simulation overrides to the live IframeTab while editing, and clear on exit.
  useEffect(() => {
    if (!onOverridesChangeRef.current) return
    if (!editing) {
      onOverridesChangeRef.current({})

      return
    }
    onOverridesChangeRef.current({
      ...(previewMode !== "inherit" && { mode: previewMode }),
      ...(sideOverride && { side: sideOverride }),
    })
  }, [editing, previewMode, sideOverride])

  useEffect(() => {
    if (!editing) return
    const el = shellRef.current

    if (!el) return
    const measure = () => setNarrowPane(el.clientWidth < NARROW_BREAKPOINT)

    measure()
    const observer = new ResizeObserver(measure)

    observer.observe(el)

    return () => observer.disconnect()
  }, [editing])

  useEffect(() => {
    if (!editing || (!pickMode && !(narrowPane && narrowDrawerOpen))) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      if (pickMode) setPickMode(false)
      else if (narrowPane && narrowDrawerOpen) setNarrowDrawerOpen(false)
    }

    window.addEventListener("keydown", onKey)

    return () => window.removeEventListener("keydown", onKey)
  }, [editing, pickMode, narrowPane, narrowDrawerOpen])

  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (narrowPane) return
    event.preventDefault()
    const startX = event.clientX
    const startW = toolkitWidth
    let latest = startW

    const onMove = (e: PointerEvent) => {
      latest = Math.min(TOOLKIT_MAX_W, Math.max(TOOLKIT_MIN_W, Math.round(startW + (startX - e.clientX))))
      setDragWidth(latest)
    }
    const onUp = () => {
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", onUp)
      setDragWidth(undefined)
      setToolkitWidthPref(String(latest))
    }

    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", onUp)
  }

  const refreshView = useCallback(() => {
    const path = isSupervised ? `/_s/${surface}${route === "/" ? "/" : route}` : `${address}${route === "/" ? "" : route}`

    void fetch(path, { headers: { accept: "application/json" } })
      .then((res) => (res.ok ? res.json() : undefined))
      .then((data) => {
        if (data !== undefined) setSnapshot(data)
      })
      .catch(() => {})
  }, [address, isSupervised, route, surface])

  useEffect(() => {
    if (editing) refreshView()
  }, [editing, refreshView])

  const scanTree = useCallback(() => {
    const next = iframeEl ? inspectIframeTree(iframeEl) : inspectContainerTree(stageHostRef.current, zoom)

    if (!next.length) return
    const sig = JSON.stringify(next)

    if (sig !== lastNodesSigRef.current) {
      lastNodesSigRef.current = sig
      setLiveNodes(next)
    }
  }, [iframeEl, zoom])

  const scanTreeRef = useRef(scanTree)

  scanTreeRef.current = scanTree

  useEffect(() => {
    if (!editing) {
      setPickMode(false)
      setHoveredId(undefined)

      return
    }
    lastNodesSigRef.current = ""
    scanTreeRef.current()
    const timer = window.setInterval(() => scanTreeRef.current(), 750)

    return () => window.clearInterval(timer)
  }, [editing, iframeEl, route])

  const summary = useMemo(() => summarizeTree(liveNodes), [liveNodes])
  const formula = useMemo(() => deriveLayoutFormula(liveNodes), [liveNodes])
  const filteredNodes = useMemo(() => filterTree(liveNodes, treeFilter, treeQuery), [liveNodes, treeFilter, treeQuery])
  const xrayNodes = useMemo(() => (editing && xray ? collectXrayNodes(liveNodes) : []), [editing, liveNodes, xray])
  const targetHandles = useMemo(() => extractHandles(snapshot), [snapshot])
  const targetFacts = useMemo(() => stripHandles(snapshot), [snapshot])

  const selectedNode = editing ? findInspectedNode(liveNodes, selectedNodeId) : undefined
  const hoveredNode = editing ? findInspectedNode(liveNodes, hoveredId) : undefined
  const highlighted = hoveredNode ?? selectedNode

  const pushEvent = (kind: ShellEventEntry["kind"], detail: string, outcome?: string) => {
    setEvents((cur) => [{ id: Date.now() + Math.random(), kind, source: surface, detail, ...(outcome && { outcome }) }, ...cur].slice(0, 20))
  }

  const triggerToast = (tone: "info" | "success" | "warning" | "error", withLink = false) => {
    const text =
      tone === "error"
        ? `Refused action preview on ${surface}`
        : tone === "warning"
          ? `Narrow viewport check on ${surface}`
          : tone === "success"
            ? `Verified ${surface} (${summary.custom} custom components)`
            : `Live shell toast while inspecting ${surface}`

    notify({ title: `Shell ${tone}`, text, tone, from: surface, ...(withLink && { at: address }) })
    pushEvent("notify", text, tone)
  }

  const triggerConfirm = async (destructive: boolean) => {
    const title = destructive ? `Delete ${surface} item?` : `Confirm action on ${surface}?`
    const ok = await confirm({
      title,
      description: destructive
        ? "Shell-owned destructive confirmation dialog rendered at the Shell root above the surface."
        : "Shell-owned confirmation dialog rendered at the Shell root; shell shortcuts pause while open.",
      confirmLabel: destructive ? "Delete" : "Confirm",
      destructive,
    })

    pushEvent("confirm", title, ok ? "confirmed" : "cancelled")
    notify({ text: `Confirm returned: ${ok ? "true" : "false"}`, tone: ok ? "success" : "info", from: surface })
  }

  const triggerCustomModal = () => {
    pushEvent("modal", "Custom shell modal opened", "open")
    modal({
      title: `${label} · Bird's-Eye Summary`,
      description: "Live shell-owned modal rendered at the Shell root above all tabs.",
      render: (close) => (
        <div className="flex flex-col gap-3">
          <div className="rounded-md border bg-muted/40 p-2.5 font-mono text-meta">
            <div>surface: {surface}</div>
            <div>layout: {formula}</div>
            <div>viewport: {viewport}</div>
            <div>custom components: {summary.customNames.join(", ") || "none"}</div>
          </div>
          <div className="flex justify-end">
            <Button size="sm" variant="outline" onClick={close}>
              Close
            </Button>
          </div>
        </div>
      ),
      onClose: () => pushEvent("modal", "Custom shell modal closed", "closed"),
    })
  }

  const presetPx = VIEWPORT_WIDTH_PX[viewport]
  const scaledOuterWidth = presetPx !== undefined ? Math.round(presetPx * zoom) : undefined
  const scaleInvPct = `${100 / zoom}%`

  const toolkitIsland = editing ? (
    <aside
      aria-label="Edit mode toolkit"
      style={{ width: narrowPane ? "min(88vw, 340px)" : `${toolkitWidth}px` }}
      className={cn(
        "relative flex min-h-0 shrink-0 flex-col overflow-hidden rounded-xl border border-border/80 bg-popover/95 shadow-md ring-1 ring-foreground/[0.04] backdrop-blur-md",
        narrowPane && "h-full shadow-xl"
      )}
    >
      {!narrowPane && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize toolkit"
          onPointerDown={startResize}
          className="absolute inset-y-0 left-0 z-20 w-1.5 cursor-col-resize transition-colors hover:bg-primary/30"
        />
      )}

      {/* Toolkit top row: surface identity + copy URI + delete surface + collapse + exit edit mode. */}
      <div className="flex shrink-0 items-center gap-1 border-b border-border/70 px-2.5 py-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 pl-0.5">
          <span className="truncate text-body font-medium text-foreground">{label}</span>
          <Badge variant="secondary" className="shrink-0 text-badge">
            Edit
          </Badge>
        </div>
        <Header.Copy uri={`${address}${route === "/" ? "" : route}`} />
        {onDeleteSurface && (
          <Button variant="ghost" size="icon-sm" tip={`Delete ${surface}`} onClick={onDeleteSurface}>
            <Trash2Icon />
          </Button>
        )}
        <Button variant="ghost" size="icon-sm" tip="Hide toolkit" onClick={() => setToolkitOpen(false)}>
          <PanelRightCloseIcon />
        </Button>
        <Button variant="ghost" size="icon-sm" tip="Exit edit mode" onClick={onExitEdit}>
          <XIcon />
        </Button>
      </div>

      {/* Toolkit toolbar: X-Ray, Pick, Reload, Color mode, Viewport width, Sidebar side, Zoom scale. */}
      <div className="flex shrink-0 flex-col gap-1.5 border-b border-border/70 bg-foreground/[0.02] px-2.5 py-2">
        <div className="flex items-center justify-between gap-1">
          <div className="flex items-center gap-0.5">
            <Button
              variant={xray ? "secondary" : "ghost"}
              size="icon-sm"
              tip={xray ? "Hide bird's-eye X-Ray outlines" : "Show bird's-eye X-Ray layout outlines"}
              aria-pressed={xray}
              onClick={() => setXray((was) => !was)}
            >
              <ScanIcon />
            </Button>
            <Button
              variant={pickMode ? "secondary" : "ghost"}
              size="icon-sm"
              tip={pickMode ? "Cancel component picker (Esc)" : "Pick component on live surface"}
              aria-pressed={pickMode}
              onClick={() => setPickMode((was) => !was)}
            >
              <CrosshairIcon />
            </Button>
            {onReload && (
              <Button variant="ghost" size="icon-sm" tip="Reload live surface" onClick={onReload}>
                <RefreshCwIcon />
              </Button>
            )}
          </div>
          <Header.Segments
            label="Preview color mode"
            options={[
              { id: "inherit", label: "Inherit shell mode", icon: <SparklesIcon aria-hidden /> },
              { id: "light", label: "Light mode", icon: <SunIcon aria-hidden /> },
              { id: "dark", label: "Dark mode", icon: <MoonIcon aria-hidden /> },
            ]}
            value={previewMode}
            set={(m) => setPreviewMode(m as PreviewMode)}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-1">
          <Header.Segments
            label="Preview width"
            options={[
              { id: "narrow", label: "Sidekick (420px)", icon: <SmartphoneIcon aria-hidden /> },
              { id: "medium", label: "Docked (720px)", icon: <TabletIcon aria-hidden /> },
              { id: "wide", label: "Full width", icon: <MonitorIcon aria-hidden /> },
            ]}
            value={viewport}
            set={(v) => setViewport(v as ViewportSize)}
          />
          <Header.Segments
            label="Preview sidebar side"
            options={[
              { id: "left", label: "Sidebar left", icon: <PanelLeftIcon aria-hidden /> },
              { id: "right", label: "Sidebar right", icon: <PanelRightIcon aria-hidden /> },
            ]}
            value={effectiveSide}
            set={(s) => setSideOverride(s as "left" | "right")}
          />
          <div className="flex items-center gap-0.5 rounded-md border border-border/70 bg-background/70 p-0.5">
            <ZoomInIcon aria-hidden className="mx-1 size-3 text-muted-foreground" />
            {ZOOM_LEVELS.map((z) => (
              <button
                key={z}
                type="button"
                onClick={() => setZoom(z)}
                aria-pressed={zoom === z}
                className={cn(
                  "h-5 cursor-pointer rounded px-1.5 font-mono text-badge tabular-nums transition-colors outline-none",
                  zoom === z ? "bg-foreground/10 font-medium text-foreground" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {Math.round(z * 100)}%
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Toolkit inspector tabs: Structure (live Fiber tree), Surface (handles + facts), Shell (notifications + modals). */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <Sidebar.Tabs
          label="Edit mode inspector tabs"
          value={panelTab}
          onChange={(next) => setPanelTab(next as PanelTab)}
          tabs={[
            { id: "structure", label: "Structure", icon: <LayersIcon aria-hidden />, badge: summary.custom || undefined },
            { id: "surface", label: "Surface", icon: <Code2Icon aria-hidden />, badge: targetHandles.length || undefined },
            { id: "shell", label: "Shell", icon: <BellIcon aria-hidden />, badge: events.length || undefined },
          ]}
        >
          {panelTab === "structure" && (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex shrink-0 flex-col gap-1.5 border-b border-border/70 p-2.5">
                <div className="rounded-md bg-foreground/[0.04] px-2 py-1 font-mono text-badge text-foreground">{formula}</div>
                <div className="flex items-center justify-between gap-1 text-badge text-muted-foreground">
                  <span className="font-mono tabular-nums">
                    {summary.frames} L1 · {summary.slots} L2 · {summary.custom} Custom · {summary.kit} Kit
                  </span>
                  <Button variant="ghost" size="icon-xs" tip="Rescan live component tree" onClick={scanTree}>
                    <RefreshCwIcon />
                  </Button>
                </div>
                <Input value={treeQuery} onChange={(e) => setTreeQuery(e.target.value)} placeholder="Filter components…" className="h-6 text-meta" />
                <Header.Segments
                  label="Component kind filter"
                  options={[
                    { id: "structure", label: "Layout + Custom" },
                    { id: "custom", label: "Custom" },
                    { id: "all", label: "All" },
                  ]}
                  value={treeFilter}
                  set={setTreeFilter}
                />
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto py-1">
                {filteredNodes.length ? (
                  <TreeBranch
                    nodes={filteredNodes}
                    depth={0}
                    selectedId={selectedNodeId}
                    hoveredId={hoveredId}
                    onSelect={setSelectedNodeId}
                    onHover={setHoveredId}
                  />
                ) : (
                  <div className="p-3 text-meta text-muted-foreground">Inspecting {surface}…</div>
                )}
              </div>

              {selectedNode && (
                <div className="shrink-0 border-t border-border bg-background/70 p-2.5 text-meta">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 truncate font-mono font-semibold text-foreground">
                      <BoxIcon aria-hidden className="size-3.5 shrink-0 text-primary" />
                      <span className="truncate">{selectedNode.name}</span>
                    </span>
                    <Badge variant="secondary" className="text-badge">
                      {KIND_BADGE[selectedNode.kind].label}
                    </Badge>
                  </div>
                  {selectedNode.rect && (
                    <div className="mt-1 font-mono text-badge text-muted-foreground tabular-nums">
                      {selectedNode.rect.width} × {selectedNode.rect.height}px at ({selectedNode.rect.x}, {selectedNode.rect.y})
                    </div>
                  )}
                  {Object.keys(selectedNode.props).length > 0 && (
                    <div className="mt-1.5 flex flex-col gap-0.5 border-t border-border/60 pt-1.5 font-mono text-badge">
                      {Object.entries(selectedNode.props).map(([k, v]) => (
                        <div key={k} className="flex items-center justify-between gap-2">
                          <span className="text-muted-foreground">{k}</span>
                          <span className="truncate text-foreground">{String(v)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {panelTab === "surface" && (
            <div className="flex flex-col">
              <Sidebar.Section title="Surface">
                <div className="flex flex-col gap-1 text-meta">
                  <div className="font-mono text-badge text-foreground">
                    {address}
                    {route === "/" ? "" : route}
                  </div>
                  {description && <p className="pt-0.5 leading-relaxed text-muted-foreground">{description}</p>}
                </div>
              </Sidebar.Section>

              <Sidebar.Section
                title={`Offered Handles (${targetHandles.length})`}
                action={
                  <Button variant="ghost" size="icon-xs" tip="Refresh live view" onClick={refreshView}>
                    <RefreshCwIcon />
                  </Button>
                }
              >
                {targetHandles.length ? (
                  <div className="flex flex-col divide-y divide-border/60 text-meta">
                    {targetHandles.map((h, i) => (
                      <div key={`${h.name}-${i}`} className="flex flex-col gap-0.5 py-1.5">
                        <span className="font-mono font-medium text-foreground">
                          {h.name}
                          {h.open.length > 0 && <span className="text-muted-foreground">({h.open.join(", ")})</span>}
                        </span>
                        {h.description && <span className="text-badge text-muted-foreground">{h.description}</span>}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-meta text-muted-foreground">No handles offered at {route}.</p>
                )}
              </Sidebar.Section>

              <Sidebar.Section title="Live Facts" defaultOpen={false}>
                <pre className="max-h-72 overflow-auto rounded-md border bg-background/70 p-2 font-mono text-badge text-foreground">
                  {targetFacts !== undefined ? JSON.stringify(targetFacts, null, 2) : "Loading…"}
                </pre>
              </Sidebar.Section>
            </div>
          )}

          {panelTab === "shell" && (
            <div className="flex flex-col">
              <Sidebar.Section title="Notifications Preview">
                <div className="grid grid-cols-2 gap-1.5">
                  <Button size="xs" variant="outline" onClick={() => triggerToast("info")}>
                    Info toast
                  </Button>
                  <Button size="xs" variant="outline" onClick={() => triggerToast("success", true)}>
                    Success + Link
                  </Button>
                  <Button size="xs" variant="outline" onClick={() => triggerToast("warning")}>
                    Warning
                  </Button>
                  <Button size="xs" variant="destructive" onClick={() => triggerToast("error")}>
                    Refusal / Error
                  </Button>
                </div>
              </Sidebar.Section>

              <Sidebar.Section title="Modal API Preview">
                <div className="flex flex-col gap-1.5">
                  <Button size="xs" variant="outline" onClick={() => void triggerConfirm(false)}>
                    <MessageSquareWarningIcon />
                    Confirm dialog…
                  </Button>
                  <Button size="xs" variant="destructive" onClick={() => void triggerConfirm(true)}>
                    Destructive confirm…
                  </Button>
                  <Button size="xs" variant="secondary" onClick={triggerCustomModal}>
                    Custom shell modal…
                  </Button>
                </div>
              </Sidebar.Section>

              <Sidebar.Section title={`Event Log (${events.length})`}>
                {events.length ? (
                  <div className="flex flex-col divide-y divide-border/60 text-meta">
                    {events.map((ev) => (
                      <div key={ev.id} className="flex flex-col gap-0.5 py-1.5">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono text-badge font-medium text-foreground">
                            {ev.kind} · {ev.source}
                          </span>
                          {ev.outcome && <span className="font-mono text-badge text-muted-foreground">{ev.outcome}</span>}
                        </div>
                        <span className="truncate text-muted-foreground">{ev.detail}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-meta text-muted-foreground">Trigger a notification or modal above to inspect shell behavior.</p>
                )}
              </Sidebar.Section>
            </div>
          )}
        </Sidebar.Tabs>
      </div>
    </aside>
  ) : null

  return (
    <div
      ref={shellRef}
      style={editing ? DOT_MATTE : undefined}
      className={cn("relative flex min-h-0 min-w-0 flex-1 overflow-hidden", editing ? "gap-3 bg-sidebar/70 p-3" : "flex-col")}
    >
      {/* Left island (or full-bleed surface when not in Edit Mode): stable tree position prevents iframe remount. */}
      <div className={cn("relative flex min-h-0 min-w-0 flex-1 overflow-hidden", editing ? "items-center justify-center" : "flex-col")}>
        <div
          style={editing && scaledOuterWidth !== undefined ? { width: `${scaledOuterWidth}px` } : undefined}
          className={cn(
            "relative flex min-h-0 min-w-0 flex-col overflow-hidden",
            editing
              ? cn(
                  "h-full max-w-full rounded-xl border border-border/80 bg-background shadow-md ring-1 ring-foreground/[0.04] transition-[width] duration-150 motion-reduce:transition-none",
                  scaledOuterWidth === undefined && "w-full"
                )
              : "flex-1"
          )}
        >
          <div
            ref={stageHostRef}
            style={
              editing && zoom !== 1
                ? {
                    width: presetPx !== undefined ? `${presetPx}px` : scaleInvPct,
                    height: scaleInvPct,
                    transform: `scale(${zoom})`,
                    transformOrigin: "top left",
                  }
                : undefined
            }
            className={cn("relative flex min-h-0 min-w-0 flex-col", (!editing || zoom === 1) && "flex-1")}
          >
            {children}

            {editing &&
              xray &&
              xrayNodes.map((node) =>
                node.rect ? (
                  <div
                    key={`xray-${node.id}`}
                    aria-hidden
                    className={cn("pointer-events-none absolute z-10 border border-dashed", KIND_BADGE[node.kind].border)}
                    style={{
                      left: node.rect.x,
                      top: node.rect.y,
                      width: node.rect.width,
                      height: node.rect.height,
                    }}
                  >
                    <span className={cn("inline-block rounded-br px-1 py-0 font-mono text-badge leading-4", KIND_BADGE[node.kind].cls)}>
                      {node.name}
                    </span>
                  </div>
                ) : null
              )}

            {editing && pickMode && (
              <div
                className="absolute inset-0 z-30 cursor-crosshair"
                onMouseMove={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect()
                  const hit = pickNodeAtPoint(liveNodes, (e.clientX - rect.left) / zoom, (e.clientY - rect.top) / zoom)

                  setHoveredId(hit?.id)
                }}
                onMouseLeave={() => setHoveredId(undefined)}
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect()
                  const hit = pickNodeAtPoint(liveNodes, (e.clientX - rect.left) / zoom, (e.clientY - rect.top) / zoom)

                  if (hit) {
                    setSelectedNodeId(hit.id)
                    setPanelTab("structure")
                  }
                  setPickMode(false)
                }}
              />
            )}

            {editing && highlighted?.rect && (
              <div
                aria-hidden
                className="pointer-events-none absolute z-20 rounded-xs border-2 border-primary bg-primary/10 transition-all duration-75"
                style={{
                  left: highlighted.rect.x,
                  top: highlighted.rect.y,
                  width: highlighted.rect.width,
                  height: highlighted.rect.height,
                }}
              >
                <span className="absolute -top-5 left-0 rounded-xs bg-primary px-1.5 py-0.5 font-mono text-badge whitespace-nowrap text-primary-foreground shadow-xs">
                  {highlighted.name} · {highlighted.rect.width}×{highlighted.rect.height}
                </span>
              </div>
            )}
          </div>

          {editing && (
            <div className="pointer-events-none absolute bottom-2.5 left-2.5 z-20 flex items-center gap-1.5 rounded-full border border-border/70 bg-popover/85 px-2.5 py-0.5 font-mono text-badge text-muted-foreground shadow-xs backdrop-blur-sm">
              <span className="font-medium text-foreground">
                {address}
                {route === "/" ? "" : route}
              </span>
              <span>·</span>
              <span>{presetPx !== undefined ? `${presetPx}px` : "full"}</span>
              {zoom !== 1 && (
                <>
                  <span>·</span>
                  <span>{Math.round(zoom * 100)}%</span>
                </>
              )}
            </div>
          )}
        </div>

        {editing && !toolkitOpen && (
          <div className="absolute top-0 right-0 z-30 flex items-center gap-1">
            <Toolbar.Floating label="Edit mode controls">
              <Button variant="ghost" size="icon-sm" tip="Show Edit Mode toolkit" onClick={() => setToolkitOpen(true)}>
                <PanelRightOpenIcon />
              </Button>
              <Button variant="ghost" size="icon-sm" tip="Exit edit mode" onClick={onExitEdit}>
                <XIcon />
              </Button>
            </Toolbar.Floating>
          </div>
        )}
      </div>

      {editing && toolkitOpen && !narrowPane && toolkitIsland}
      {editing && toolkitOpen && narrowPane && (
        <div className="absolute inset-0 z-40 flex justify-end bg-black/25 p-3 backdrop-blur-[1px]" onClick={() => setToolkitOpen(false)}>
          <div className="h-full" onClick={(e) => e.stopPropagation()}>
            {toolkitIsland}
          </div>
        </div>
      )}
    </div>
  )
}
