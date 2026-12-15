// Shell-owned per-tab Edit Mode workbench: wraps any live surface iframe in place (zero remount, zero state loss).
// Left island: preview toolbar (UI or Promptware, the skill's text its agent reads; X-Ray, picker, viewport presets,
// sidebar side, color mode, zoom) over the live iframe.
// Right island: two-tab inspector — Overview (DOM `data-baba-layout` X-Ray, mounted `useInspector()` ports, live route
// map, live handles & facts) and Checks (live `story()` narrative and scenario tree).
import { useCallback, useContext, useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react"
import {
  CheckCircle2Icon,
  CrosshairIcon,
  LayersIcon,
  MonitorIcon,
  MoonIcon,
  PanelLeftIcon,
  PanelRightCloseIcon,
  PanelRightIcon,
  PanelRightOpenIcon,
  RefreshCwIcon,
  RouteIcon,
  ScanIcon,
  SmartphoneIcon,
  SparklesIcon,
  SunIcon,
  TabletIcon,
  XIcon,
  ZoomInIcon,
} from "lucide-react"
import type { SupervisedStatus } from "../../core/runtime/supervisor.ts"
import type { View } from "../../core/surface/view.ts"
import { ACT_MARK } from "../../kit/act.ts"
import { Badge, Button, cn, Header, Sidebar, usePref, type InspectorRect, type InspectorSnapshot } from "../../kit/index.ts"
import { BRIDGE_VERSION, type ParentMessage } from "../../ui/bridge.ts"
import { ChangesContext, useConventions } from "../../ui/tab.tsx"
import type { SurfaceChecks } from "../src/checks.ts"
import { ChecksPanel, InspectorCard } from "./edit-panels.tsx"
import { Promptware } from "./promptware.tsx"
import {
  deriveLayoutFormula,
  extractHandles,
  extractRouteMap,
  markFlag,
  pickTargetAtPoint,
  scanActMarks,
  scanLayoutNodes,
  stripHandles,
  type LayoutLevel,
  type LayoutNode,
  type MarkedControl,
} from "./layout-xray.ts"

export type PreviewOverrides = { mode?: "light" | "dark"; side?: "left" | "right" }

type InspectorTab = "overview" | "checks"
/** What the stage shows: the live page, or the skill's text its agent reads. */
type Stage = "ui" | "promptware"
type ViewportSize = "narrow" | "medium" | "wide"
type PreviewMode = "inherit" | "light" | "dark"
type ZoomLevel = 0.75 | 0.85 | 1

const LEVEL_STYLE: Record<LayoutLevel, { badge: string; border: string }> = {
  L1: { badge: "bg-primary/15 text-primary", border: "border-primary/70" },
  L2: { badge: "bg-chart-2/15 text-foreground", border: "border-chart-2/70" },
}
const VIEWPORT_WIDTH_PX: Record<ViewportSize, number | undefined> = { narrow: 420, medium: 720, wide: undefined }
const ZOOM_LEVELS: readonly ZoomLevel[] = [0.75, 0.85, 1]
const TOOLKIT_MIN_W = 272
const TOOLKIT_MAX_W = 460
const TOOLKIT_DEFAULT_W = 328
const NARROW_BREAKPOINT = 760

const checksError = (surface: string, error: string): SurfaceChecks => ({
  surface,
  status: "error",
  ranAt: Date.now(),
  durationMs: 0,
  total: 0,
  passed: 0,
  failed: 0,
  skipped: 0,
  assertions: 0,
  specFiles: [],
  narrative: `Could not run checks for ${surface}.`,
  suites: [],
  error,
})

export function EditModeShell({
  editing,
  surface,
  label,
  address,
  route,
  status,
  iframeEl,
  inspectors,
  onNavigate,
  onExitEdit,
  onReload,
  onOverridesChange,
  children,
}: {
  editing: boolean
  surface: string
  label: string
  address: string
  route: string
  status?: SupervisedStatus
  iframeEl: HTMLIFrameElement | null
  inspectors?: InspectorSnapshot[]
  onNavigate: (route: string) => void
  onExitEdit: () => void
  onReload?: () => void
  onOverridesChange?: (overrides: PreviewOverrides) => void
  children: ReactNode
}) {
  const conventions = useConventions()
  const changes = useContext(ChangesContext)
  const shellRef = useRef<HTMLDivElement>(null)
  const stageHostRef = useRef<HTMLDivElement>(null)
  const [narrowPane, setNarrowPane] = useState(false)
  const [toolkitOpenPref, setToolkitOpenPref] = usePref<string>("author.toolkit.open", "1")
  const [toolkitWidthPref, setToolkitWidthPref] = usePref<string>("author.toolkit.width", String(TOOLKIT_DEFAULT_W))
  const [narrowDrawerOpen, setNarrowDrawerOpen] = useState(false)
  const [dragWidth, setDragWidth] = useState<number>()
  const [panelTab, setPanelTab] = useState<InspectorTab>(() => {
    try {
      return window.sessionStorage.getItem(`babavoss.editTab.${address}`) === "checks" ? "checks" : "overview"
    } catch {
      return "overview"
    }
  })
  const [stage, setStage] = useState<Stage>("ui")
  const [viewport, setViewport] = useState<ViewportSize>("wide")
  const [sideOverride, setSideOverride] = useState<"left" | "right">()
  const [previewMode, setPreviewMode] = useState<PreviewMode>("inherit")
  const [zoom, setZoom] = useState<ZoomLevel>(1)
  const [xray, setXray] = useState(false)
  const [pickMode, setPickMode] = useState(false)
  const [highlight, setHighlight] = useState<{ name: string; rect: InspectorRect }>()
  const [layoutNodes, setLayoutNodes] = useState<LayoutNode[]>([])
  // The controls the page tied to an action, and the view at each of their routes, read again on each change: a mark whose
  // route does not offer its action is flagged on the control.
  const [marks, setMarks] = useState<MarkedControl[]>([])
  const [markViews, setMarkViews] = useState<Record<string, View | null>>({})
  const [viewTick, setViewTick] = useState(0)
  const [snapshot, setSnapshot] = useState<unknown>()
  const [rootSnapshot, setRootSnapshot] = useState<unknown>()
  const [checks, setChecks] = useState<SurfaceChecks>()
  const [checksLoading, setChecksLoading] = useState(false)

  useEffect(() => {
    try {
      window.sessionStorage.setItem(`babavoss.editTab.${address}`, panelTab)
    } catch {}
  }, [address, panelTab])

  useEffect(() => setChecks(undefined), [surface])

  const effectiveSide = sideOverride ?? conventions.side
  const toolkitOpen = narrowPane ? narrowDrawerOpen : toolkitOpenPref !== "0"
  const setToolkitOpen = (next: boolean) => (narrowPane ? setNarrowDrawerOpen(next) : setToolkitOpenPref(next ? "1" : "0"))
  const savedWidth = Math.min(TOOLKIT_MAX_W, Math.max(TOOLKIT_MIN_W, Number(toolkitWidthPref) || TOOLKIT_DEFAULT_W))
  const toolkitWidth = dragWidth ?? savedWidth
  const onOverridesChangeRef = useRef(onOverridesChange)

  onOverridesChangeRef.current = onOverridesChange

  useEffect(() => {
    if (!onOverridesChangeRef.current) return
    onOverridesChangeRef.current(
      editing ? { ...(previewMode !== "inherit" && { mode: previewMode }), ...(sideOverride && { side: sideOverride }) } : {}
    )
  }, [editing, previewMode, sideOverride])

  useEffect(() => {
    if (!editing || !shellRef.current) return
    const el = shellRef.current
    const measure = () => setNarrowPane(el.clientWidth < NARROW_BREAKPOINT)
    const observer = new ResizeObserver(measure)

    measure()
    observer.observe(el)

    return () => observer.disconnect()
  }, [editing])

  useEffect(() => {
    if (!editing || (!pickMode && !(narrowPane && narrowDrawerOpen))) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      if (pickMode) setPickMode(false)
      else setNarrowDrawerOpen(false)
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
    const fetchJson = (path: string, apply: (data: unknown) => void) =>
      void fetch(path, { headers: { accept: "application/json" } })
        .then((res) => (res.ok ? res.json() : undefined))
        .then((data) => data !== undefined && apply(data))
        .catch(() => {})

    fetchJson(`/_s/${surface}${route === "/" ? "/" : route}`, (data) => {
      setSnapshot(data)
      if (route === "/") setRootSnapshot(data)
    })
    if (route !== "/") fetchJson(`/_s/${surface}/`, setRootSnapshot)
  }, [route, surface])

  const scanLayouts = useCallback(() => {
    try {
      setLayoutNodes(scanLayoutNodes(iframeEl?.contentDocument))
      setMarks(scanActMarks(iframeEl?.contentDocument))
    } catch {
      setLayoutNodes([])
      setMarks([])
    }
  }, [iframeEl])

  // One read of each route the marks in view name, per change: what it offers is what the surface would admit at a click.
  // A route read since the last change is not read again, so a scroll reads only the rows it brings into view.
  const markRoutes = useMemo(() => [...new Set(marks.flatMap((m) => (m.acted && m.inView ? [m.acted.route] : [])))].sort().join("\n"), [marks])
  const readRoutes = useRef<{ tick: number; routes: Set<string> }>({ tick: -1, routes: new Set() })

  useEffect(() => {
    if (!editing || !markRoutes) return
    if (readRoutes.current.tick !== viewTick) readRoutes.current = { tick: viewTick, routes: new Set() }

    const { routes } = readRoutes.current

    for (const at of markRoutes.split("\n")) {
      if (routes.has(at)) continue
      routes.add(at)
      void fetch(`/_s/${surface}${at === "/" ? "/" : at}`, { headers: { accept: "application/json" } })
        .then(async (res) => (res.ok ? ((await res.json()) as View) : null))
        // An answer from before a later change says what was offered then: the read made since holds.
        .then((view) => readRoutes.current.tick === viewTick && setMarkViews((prev) => ({ ...prev, [at]: view })))
        .catch(() => routes.delete(at))
    }
  }, [editing, markRoutes, surface, viewTick])

  const postIframe = useCallback(
    (msg: ParentMessage) => iframeEl?.contentWindow?.postMessage(msg, window.location.origin),
    [iframeEl]
  )

  const loadChecks = useCallback(
    async (force: boolean) => {
      setChecksLoading(true)
      try {
        const res = await fetch(`/_/checks/${encodeURIComponent(surface)}`, {
          method: force ? "POST" : "GET",
          headers: { accept: "application/json" },
          signal: AbortSignal.timeout(20_000),
        })
        const data = (await res.json()) as SurfaceChecks & { error?: string }

        setChecks(res.ok ? data : checksError(surface, data.error ?? `HTTP ${res.status}`))
      } catch (e) {
        setChecks(checksError(surface, e instanceof Error ? e.message : String(e)))
      } finally {
        setChecksLoading(false)
      }
    },
    [surface]
  )

  useEffect(() => {
    if (editing && panelTab === "checks" && !checks && !checksLoading) void loadChecks(false)
  }, [editing, panelTab, checks, checksLoading, loadChecks])

  useEffect(() => {
    if (!editing) {
      setPickMode(false)
      setHighlight(undefined)

      return
    }
    refreshView()
    setViewTick((n) => n + 1)
    postIframe({ babaBridge: BRIDGE_VERSION, kind: "inspect-request" })

    const raf = requestAnimationFrame(scanLayouts)
    // A scroll inside the page moves its controls, and the page draws a change some time after the shell hears it: both are
    // scanned again once they have happened, so a flag never stays where its control was.
    let moved: number | undefined
    const rescan = () => {
      if (moved !== undefined) return
      moved = requestAnimationFrame(() => {
        moved = undefined
        scanLayouts()
      })
    }
    const drawn = new MutationObserver(rescan)
    let page = iframeEl?.contentWindow
    const watch = () => {
      const body = iframeEl?.contentDocument?.body

      page = iframeEl?.contentWindow
      page?.addEventListener("scroll", rescan, true)
      drawn.disconnect()
      if (body) drawn.observe(body, { subtree: true, childList: true, attributes: true, attributeFilter: [ACT_MARK] })
    }
    const onLoad = () => {
      page?.removeEventListener("scroll", rescan, true)
      watch()
      requestAnimationFrame(scanLayouts)
    }

    watch()
    iframeEl?.addEventListener("load", onLoad)

    return () => {
      cancelAnimationFrame(raf)
      if (moved !== undefined) cancelAnimationFrame(moved)
      drawn.disconnect()
      page?.removeEventListener("scroll", rescan, true)
      iframeEl?.removeEventListener("load", onLoad)
    }
  }, [editing, iframeEl, postIframe, refreshView, route, scanLayouts, viewport, zoom])

  useEffect(() => {
    if (!editing) return
    let raf: number | undefined
    const unsub = changes.subscribe(() => {
      refreshView()
      // Every change: a flagged mark shows whichever inspector tab is open.
      if (raf !== undefined) cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        raf = undefined
        scanLayouts()
        setViewTick((n) => n + 1)
      })
    })

    return () => {
      unsub()
      if (raf !== undefined) cancelAnimationFrame(raf)
    }
  }, [changes, editing, refreshView, scanLayouts])

  useEffect(() => {
    if (!editing || (!xray && !pickMode)) return
    scanLayouts()
    const host = stageHostRef.current

    if (!host) return
    const observer = new ResizeObserver(scanLayouts)

    observer.observe(host)

    return () => observer.disconnect()
  }, [editing, pickMode, scanLayouts, xray])

  const portWidgets = inspectors ?? []
  const formula = useMemo(() => deriveLayoutFormula(layoutNodes), [layoutNodes])
  const xrayNodes = useMemo(() => (editing && xray ? layoutNodes.filter((n) => n.rect) : []), [editing, layoutNodes, xray])
  const pickTargets = useMemo(
    () => [...layoutNodes.map((n) => ({ name: n.name, rect: n.rect })), ...portWidgets.map((w) => ({ name: w.name, rect: w.rect }))],
    [layoutNodes, portWidgets]
  )
  const declaredRoutes = status?.state === "ready" ? (status as SupervisedStatus & { routes?: string[] }).routes : undefined
  const routeMap = useMemo(() => extractRouteMap(rootSnapshot ?? snapshot, declaredRoutes), [declaredRoutes, rootSnapshot, snapshot])
  const targetHandles = useMemo(() => extractHandles(snapshot), [snapshot])
  const targetFacts = useMemo(() => stripHandles(snapshot), [snapshot])
  const flagged = useMemo(
    () =>
      marks.flatMap((m) => {
        if (!m.inView) return []

        const why = markFlag(m, m.acted ? markViews[m.acted.route] : null)

        return why === undefined ? [] : [{ ...m, why }]
      }),
    [markViews, marks]
  )
  const presetPx = VIEWPORT_WIDTH_PX[viewport]
  const scaledOuterWidth = presetPx !== undefined ? Math.round(presetPx * zoom) : undefined
  const scaleInvPct = `${100 / zoom}%`

  const pickAt = (e: MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()

    return pickTargetAtPoint(pickTargets, (e.clientX - rect.left) / zoom, (e.clientY - rect.top) / zoom)
  }

  const islandCls = "rounded-md border border-border/80 bg-popover/95 shadow-xs ring-1 ring-foreground/[0.04]"

  const toolbarIsland = editing ? (
    <div
      role="toolbar"
      aria-label="Edit mode preview controls"
      className={cn("flex shrink-0 flex-wrap items-center justify-between gap-1.5 px-2 py-1.5", islandCls)}
    >
      <div className="flex items-center gap-1.5">
        <Header.Segments
          label="Stage"
          options={[
            { id: "ui", label: "UI" },
            { id: "promptware", label: "Promptware" },
          ]}
          value={stage}
          set={setStage}
        />
        {stage === "ui" && (
          <div className="flex items-center gap-0.5">
            <Button
              variant={xray ? "secondary" : "ghost"}
              size="icon-sm"
              tip={xray ? "Hide X-Ray layout outlines" : "Show X-Ray layout outlines"}
              aria-pressed={xray}
              onClick={() => setXray((was) => !was)}
            >
              <ScanIcon />
            </Button>
            <Button
              variant={pickMode ? "secondary" : "ghost"}
              size="icon-sm"
              tip={pickMode ? "Cancel picker (Esc)" : "Pick layout or widget on live surface"}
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
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {stage === "ui" && (
          <>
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
          </>
        )}
        {!toolkitOpen && (
          <div className="flex items-center gap-0.5 border-l border-border/70 pl-1">
            <Button variant="ghost" size="icon-sm" tip="Show inspector" onClick={() => setToolkitOpen(true)}>
              <PanelRightOpenIcon />
            </Button>
            <Button variant="ghost" size="icon-sm" tip="Exit edit mode" onClick={onExitEdit}>
              <XIcon />
            </Button>
          </div>
        )}
      </div>
    </div>
  ) : null

  const toolkitIsland = editing ? (
    <aside
      aria-label="Edit mode inspector"
      style={{ width: narrowPane ? "min(88vw, 340px)" : `${toolkitWidth}px` }}
      className={cn("relative flex min-h-0 shrink-0 flex-col overflow-hidden", islandCls, narrowPane && "h-full shadow-xl")}
    >
      {!narrowPane && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize inspector"
          onPointerDown={startResize}
          className="absolute inset-y-0 left-0 z-20 w-1.5 cursor-col-resize transition-colors hover:bg-primary/30"
        />
      )}

      <div className="flex shrink-0 items-center gap-1 border-b border-border/70 px-2.5 py-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 pl-0.5">
          <span className="truncate text-body font-medium text-foreground">{label}</span>
          <Badge variant="secondary" className="shrink-0 text-badge">
            Edit
          </Badge>
        </div>
        <Header.Copy uri={`${address}${route === "/" ? "" : route}`} />
        <Button variant="ghost" size="icon-sm" tip="Hide inspector" onClick={() => setToolkitOpen(false)}>
          <PanelRightCloseIcon />
        </Button>
        <Button variant="ghost" size="icon-sm" tip="Exit edit mode" onClick={onExitEdit}>
          <XIcon />
        </Button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <Sidebar.Tabs
          label="Edit mode inspector tabs"
          value={panelTab}
          onChange={(next) => setPanelTab(next as InspectorTab)}
          tabs={[
            { id: "overview", label: "Overview", icon: <LayersIcon aria-hidden />, badge: portWidgets.length || undefined },
            {
              id: "checks",
              label: "Checks",
              icon: <CheckCircle2Icon aria-hidden />,
              badge: checks && checks.total > 0 ? `${checks.passed}/${checks.total}` : undefined,
            },
          ]}
        >
          {panelTab === "overview" && (
            <div className="flex flex-col">
              <div className="flex flex-col gap-1.5 border-b border-border/70 px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate font-mono text-badge text-foreground/90" title={formula}>
                      {formula}
                    </span>
                    <span className="truncate font-mono text-badge text-muted-foreground/70">
                      {address}
                      {route === "/" ? "" : route}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <Button
                      variant={xray ? "secondary" : "ghost"}
                      size="icon-xs"
                      tip={xray ? "Hide X-Ray outlines" : "Toggle X-Ray outlines"}
                      aria-pressed={xray}
                      onClick={() => setXray((was) => !was)}
                    >
                      <ScanIcon />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      tip="Refresh inspector"
                      onClick={() => {
                        scanLayouts()
                        postIframe({ babaBridge: BRIDGE_VERSION, kind: "inspect-request" })
                        refreshView()
                        setViewTick((n) => n + 1)
                      }}
                    >
                      <RefreshCwIcon />
                    </Button>
                  </div>
                </div>
                {layoutNodes.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {layoutNodes.map((node) => (
                      <button
                        key={node.id}
                        type="button"
                        onMouseEnter={() => node.rect && setHighlight({ name: node.name, rect: node.rect })}
                        onMouseLeave={() => setHighlight(undefined)}
                        onClick={() =>
                          node.rect &&
                          setHighlight((cur) =>
                            cur?.name === node.name && cur.rect.x === node.rect!.x ? undefined : { name: node.name, rect: node.rect! }
                          )
                        }
                        className={cn(
                          "inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 font-mono text-badge",
                          LEVEL_STYLE[node.level].badge
                        )}
                      >
                        <span className="opacity-65">{node.level}</span>
                        <span>{node.name}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {portWidgets.length > 0 ? (
                <div className="flex flex-col divide-y divide-border/70 border-b border-border/70">
                  {portWidgets.map((widget) => (
                    <InspectorCard
                      key={widget.id}
                      widget={widget}
                      onHover={setHighlight}
                      onInvoke={(controlId, value) =>
                        postIframe({
                          babaBridge: BRIDGE_VERSION,
                          kind: "inspector-control",
                          widgetId: widget.id,
                          controlId,
                          ...(value !== undefined && { value }),
                        })
                      }
                    />
                  ))}
                </div>
              ) : (
                <div className="border-b border-border/70 px-3 py-3">
                  <p className="text-meta text-muted-foreground">
                    No inspectors mounted — call <code className="font-mono">useInspector()</code> in focal widgets to surface live state and controls here.
                  </p>
                </div>
              )}

              <Sidebar.Section title={`Routes (${routeMap.length})`} defaultOpen={routeMap.length > 1}>
                <div className="flex flex-col gap-0.5">
                  {routeMap.map((entry) =>
                    entry.kind === "live" ? (
                      <button
                        key={entry.path}
                        type="button"
                        aria-current={route === entry.path ? "page" : undefined}
                        onClick={() => onNavigate(entry.path)}
                        className={cn(
                          "flex h-6 w-full cursor-pointer items-center gap-1.5 rounded px-1.5 text-left font-mono text-badge transition-colors",
                          route === entry.path
                            ? "bg-foreground/10 font-medium text-foreground"
                            : "text-muted-foreground hover:bg-foreground/5 hover:text-foreground"
                        )}
                      >
                        <RouteIcon aria-hidden className="size-3 shrink-0 opacity-60" />
                        <span className="min-w-0 flex-1 truncate">{entry.path}</span>
                      </button>
                    ) : (
                      <div key={entry.path} className="flex h-6 items-center justify-between gap-1.5 px-1.5 font-mono text-badge text-muted-foreground/75">
                        <span className="truncate">{entry.path}</span>
                        <span className="shrink-0 rounded bg-foreground/6 px-1 text-[10px]">pattern</span>
                      </div>
                    )
                  )}
                </div>
              </Sidebar.Section>

              <Sidebar.Section title={`Handles (${targetHandles.length})`} defaultOpen={portWidgets.length === 0 && targetHandles.length > 0}>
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

              {flagged.length > 0 && (
                <Sidebar.Section title={`Marks in view not offered (${flagged.length})`} defaultOpen>
                  <div className="flex flex-col divide-y divide-border/60 text-meta">
                    {flagged.map((m) => (
                      <div
                        key={m.id}
                        className="flex flex-col gap-0.5 py-1.5"
                        onMouseEnter={() => m.rect && setHighlight({ name: m.acted?.handle ?? "mark", rect: m.rect })}
                        onMouseLeave={() => setHighlight(undefined)}
                      >
                        <span className="font-mono text-badge break-all text-foreground">{m.mark}</span>
                        <span className="text-badge text-destructive">{m.why}</span>
                      </div>
                    ))}
                  </div>
                </Sidebar.Section>
              )}

              <Sidebar.Section title="Live Facts" defaultOpen={false}>
                <pre className="max-h-64 overflow-auto rounded-md border bg-background/70 p-2 font-mono text-badge text-foreground">
                  {targetFacts !== undefined ? JSON.stringify(targetFacts, null, 2) : "Loading…"}
                </pre>
              </Sidebar.Section>
            </div>
          )}

          {panelTab === "checks" && <ChecksPanel surface={surface} checks={checks} loading={checksLoading} onRun={() => void loadChecks(true)} />}
        </Sidebar.Tabs>
      </div>
    </aside>
  ) : null

  const zoomStyle =
    editing && zoom !== 1
      ? { width: presetPx !== undefined ? `${presetPx}px` : scaleInvPct, height: scaleInvPct, transform: `scale(${zoom})`, transformOrigin: "top left" }
      : undefined

  return (
    <div ref={shellRef} className={cn("relative flex min-h-0 min-w-0 flex-1 overflow-hidden", editing ? "gap-1.5 bg-sidebar/70 p-1.5" : "flex-col")}>
      <div className={cn("relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden", editing && "gap-1.5")}>
        {toolbarIsland}
        <div className={cn("relative flex min-h-0 min-w-0 flex-1 overflow-hidden", editing ? "items-center justify-center" : "flex-col")}>
          {/* The skill's text over the stage: the page stays mounted beneath it, so turning back to UI loses nothing. */}
          {editing && stage === "promptware" && (
            <div className="absolute inset-0 z-40 flex min-h-0 overflow-hidden rounded-md border border-border/80 bg-background shadow-xs">
              <Promptware surface={surface} />
            </div>
          )}
          <div
            style={editing && scaledOuterWidth !== undefined ? { width: `${scaledOuterWidth}px` } : undefined}
            className={cn(
              "relative flex min-h-0 min-w-0 flex-col overflow-hidden",
              editing
                ? cn(
                    "h-full max-w-full rounded-md border border-border/80 bg-background shadow-xs ring-1 ring-foreground/[0.04]",
                    "transition-[width] duration-150 motion-reduce:transition-none",
                    scaledOuterWidth === undefined && "w-full"
                  )
                : "flex-1"
            )}
          >
            <div ref={stageHostRef} style={zoomStyle} className={cn("relative flex min-h-0 min-w-0 flex-col", (!editing || zoom === 1) && "flex-1")}>
              {children}
              {editing &&
                xray &&
                xrayNodes.map((node) =>
                  node.rect ? (
                    <div
                      key={`xray-${node.id}`}
                      aria-hidden
                      className={cn("pointer-events-none absolute z-10 border border-dashed", LEVEL_STYLE[node.level].border)}
                      style={{ left: node.rect.x, top: node.rect.y, width: node.rect.width, height: node.rect.height }}
                    >
                      <span className={cn("inline-block rounded-br px-1 py-0 font-mono text-badge leading-4", LEVEL_STYLE[node.level].badge)}>
                        {node.name}
                      </span>
                    </div>
                  ) : null
                )}
              {editing &&
                flagged.map((m) =>
                  m.rect ? (
                    <div
                      key={`flag-${m.id}`}
                      aria-hidden
                      data-mark-flag={m.mark}
                      className="pointer-events-none absolute z-10 rounded-xs border border-dashed border-destructive bg-destructive/8"
                      style={{ left: m.rect.x, top: m.rect.y, width: m.rect.width, height: m.rect.height }}
                    >
                      <span className="absolute top-0 right-0 rounded-bl-xs bg-background/90 px-1 font-mono text-badge leading-4 whitespace-nowrap text-destructive">
                        {m.acted ? `${m.acted.handle} not offered` : "bad mark"}
                      </span>
                    </div>
                  ) : null
                )}
              {editing && pickMode && (
                <div
                  className="absolute inset-0 z-30 cursor-crosshair"
                  onMouseMove={(e) => {
                    const hit = pickAt(e)

                    setHighlight(hit ? { name: hit.name, rect: hit.rect } : undefined)
                  }}
                  onMouseLeave={() => setHighlight(undefined)}
                  onClick={(e) => {
                    const hit = pickAt(e)

                    if (hit) setHighlight({ name: hit.name, rect: hit.rect })
                    setPickMode(false)
                  }}
                />
              )}
              {editing && highlight && (
                <div
                  aria-hidden
                  className="pointer-events-none absolute z-20 rounded-xs border-2 border-primary bg-primary/10 transition-all duration-75"
                  style={{ left: highlight.rect.x, top: highlight.rect.y, width: highlight.rect.width, height: highlight.rect.height }}
                >
                  <span
                    className={cn(
                      "absolute -top-5 left-0 rounded-xs bg-primary px-1.5 py-0.5 font-mono text-badge whitespace-nowrap text-primary-foreground shadow-xs"
                    )}
                  >
                    {highlight.name} · {highlight.rect.width}×{highlight.rect.height}
                  </span>
                </div>
              )}
            </div>
            {editing && (
              <div
                className={cn(
                  "pointer-events-none absolute bottom-2.5 left-2.5 z-20 flex items-center gap-1.5 rounded-full border border-border/70",
                  "bg-popover/85 px-2.5 py-0.5 font-mono text-badge text-muted-foreground shadow-xs backdrop-blur-sm"
                )}
              >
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
        </div>
      </div>

      {editing && toolkitOpen && !narrowPane && toolkitIsland}
      {editing && toolkitOpen && narrowPane && (
        <div className="absolute inset-0 z-40 flex justify-end bg-black/25 p-1.5 backdrop-blur-[1px]" onClick={() => setToolkitOpen(false)}>
          <div className="h-full" onClick={(e) => e.stopPropagation()}>
            {toolkitIsland}
          </div>
        </div>
      )}
    </div>
  )
}
