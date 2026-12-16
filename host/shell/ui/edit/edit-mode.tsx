// Shell-owned per-tab Edit Mode workbench: wraps any live baba iframe in place (zero remount, zero state loss).
// Left island: preview toolbar (UI or Promptware, the skill's text its agent reads: the root's /skills at this
// skill; viewport presets, sidebar side, color mode, zoom) over the live iframe.
// Right island: two-tab inspector — Overview, the baba whatever route is shown (its routes, declared handles, `story()`
// tests, and health checks, from `/_/checks/NAME`), and Screen, what is open now (DOM `data-baba-layout` X-Ray, mounted
// `useInspector()` ports, the handles offered at this route, its live facts).
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react"
import {
  AppWindowIcon,
  LayersIcon,
  MonitorIcon,
  MoonIcon,
  PanelLeftIcon,
  PanelRightCloseIcon,
  PanelRightIcon,
  PanelRightOpenIcon,
  SmartphoneIcon,
  SparklesIcon,
  SunIcon,
  TabletIcon,
  XIcon,
  ZoomInIcon,
} from "lucide-react"
import type { SupervisedStatus } from "../../../runtime/supervisor.ts"
// The kit by its files, not its index: a page split into parts keeps in its first part every file its index names.
import { cn } from "../../../../ui/kit/cn.ts"
import { Badge } from "../../../../ui/kit/components/badge.tsx"
import { Button } from "../../../../ui/kit/components/button.tsx"
import type { InspectorRect, InspectorSnapshot } from "../../../../ui/kit/inspector.ts"
import { Header } from "../../../../ui/kit/layouts/bars.tsx"
import { Sidebar } from "../../../../ui/kit/layouts/sidebar.tsx"
import { usePref } from "../../../../ui/kit/prefs.ts"
import { BRIDGE_VERSION, type ParentMessage } from "../../../../ui/bridge.ts"
import { ChangesContext, useConventions } from "../../../../ui/tab.tsx"
import type { BabaReport } from "../../src/tests.ts"
import { OverviewInspector, ScreenInspector } from "./inspector-panel.tsx"
import {
  LEVEL_STYLE,
  deriveLayoutFormula,
  extractHandles,
  extractRouteMap,
  pickTargetAtPoint,
  scanLayoutNodes,
  stripHandles,
  type LayoutNode,
} from "./layout-xray.ts"

export type PreviewOverrides = { mode?: "light" | "dark"; side?: "left" | "right" }

type InspectorTab = "overview" | "screen"
/** What the stage shows: the live page, or the skill's text its agent reads. */
type Stage = "ui" | "promptware"
type ViewportSize = "narrow" | "medium" | "wide"
type PreviewMode = "inherit" | "light" | "dark"
type ZoomLevel = 0.75 | 0.85 | 1

const VIEWPORT_WIDTH_PX: Record<ViewportSize, number | undefined> = { narrow: 420, medium: 720, wide: undefined }
const ZOOM_LEVELS: readonly ZoomLevel[] = [0.75, 0.85, 1]
const TOOLKIT_MIN_W = 272
const TOOLKIT_MAX_W = 460
const TOOLKIT_DEFAULT_W = 328
const NARROW_BREAKPOINT = 760

const reportError = (baba: string, error: string): BabaReport => ({
  tests: {
    baba,
    status: "error",
    ranAt: Date.now(),
    durationMs: 0,
    total: 0,
    passed: 0,
    failed: 0,
    skipped: 0,
    assertions: 0,
    specFiles: [],
    narrative: `Could not run tests or checks for ${baba}.`,
    suites: [],
    error,
  },
  health: [],
})

export function EditModeShell({
  editing,
  baba,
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
  framed,
  children,
}: {
  editing: boolean
  baba: string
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
  /** What the Promptware stage shows: the root's /skills at this tab's skill. */
  framed: ReactNode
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
      return window.sessionStorage.getItem(`babavoss.editTab.${address}`) === "screen" ? "screen" : "overview"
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
  const [snapshot, setSnapshot] = useState<unknown>()
  const [rootSnapshot, setRootSnapshot] = useState<unknown>()
  const [report, setReport] = useState<BabaReport>()
  const [reportLoading, setReportLoading] = useState(false)

  useEffect(() => {
    try {
      window.sessionStorage.setItem(`babavoss.editTab.${address}`, panelTab)
    } catch {}
  }, [address, panelTab])

  useEffect(() => setReport(undefined), [baba])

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

    fetchJson(`/_s/${baba}${route === "/" ? "/" : route}`, (data) => {
      setSnapshot(data)
      if (route === "/") setRootSnapshot(data)
    })
    if (route !== "/") fetchJson(`/_s/${baba}/`, setRootSnapshot)
  }, [route, baba])

  const scanLayouts = useCallback(() => {
    try {
      setLayoutNodes(scanLayoutNodes(iframeEl?.contentDocument))
    } catch {
      setLayoutNodes([])
    }
  }, [iframeEl])

  const postIframe = useCallback(
    (msg: ParentMessage) => iframeEl?.contentWindow?.postMessage(msg, window.location.origin),
    [iframeEl]
  )

  const loadReport = useCallback(
    async (force: boolean) => {
      setReportLoading(true)
      try {
        const res = await fetch(`/_/checks/${encodeURIComponent(baba)}`, {
          method: force ? "POST" : "GET",
          headers: { accept: "application/json" },
          signal: AbortSignal.timeout(45_000),
        })
        const data = (await res.json()) as BabaReport & { error?: string }

        setReport(res.ok ? data : reportError(baba, data.error ?? `HTTP ${res.status}`))
      } catch (e) {
        setReport(reportError(baba, e instanceof Error ? e.message : String(e)))
      } finally {
        setReportLoading(false)
      }
    },
    [baba]
  )

  useEffect(() => {
    if (editing && panelTab === "overview" && !report && !reportLoading) void loadReport(false)
  }, [editing, panelTab, report, reportLoading, loadReport])

  useEffect(() => {
    if (!editing) {
      setPickMode(false)
      setHighlight(undefined)

      return
    }
    refreshView()
    postIframe({ babaBridge: BRIDGE_VERSION, kind: "inspect-request" })

    let raf = requestAnimationFrame(scanLayouts)
    let watcher: MutationObserver | undefined
    // A page draws after its document loads, so its layout is scanned again whenever its tree changes, once a frame.
    const rescan = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(scanLayouts)
    }
    const watch = () => {
      const body = iframeEl?.contentDocument?.body

      watcher?.disconnect()
      if (!body) return
      watcher = new MutationObserver(rescan)
      watcher.observe(body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-baba-layout"] })
      rescan()
    }

    watch()
    iframeEl?.addEventListener("load", watch)

    return () => {
      cancelAnimationFrame(raf)
      watcher?.disconnect()
      iframeEl?.removeEventListener("load", watch)
    }
  }, [editing, iframeEl, postIframe, refreshView, route, scanLayouts, viewport, zoom])

  useEffect(() => {
    if (!editing) return
    let raf: number | undefined
    const unsub = changes.subscribe(() => {
      refreshView()
      if (panelTab === "screen" || xray || pickMode) {
        if (raf !== undefined) cancelAnimationFrame(raf)
        raf = requestAnimationFrame(() => {
          raf = undefined
          scanLayouts()
        })
      }
    })

    return () => {
      unsub()
      if (raf !== undefined) cancelAnimationFrame(raf)
    }
  }, [changes, editing, panelTab, pickMode, refreshView, scanLayouts, xray])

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
  const declaredRoutes = status?.state === "ready" ? status.routes : undefined
  const declaredActions = status?.state === "ready" ? status.actions : undefined
  const routeMap = useMemo(() => extractRouteMap(rootSnapshot ?? snapshot, declaredRoutes), [declaredRoutes, rootSnapshot, snapshot])
  const targetHandles = useMemo(() => extractHandles(snapshot), [snapshot])
  const rootHandles = useMemo(() => extractHandles(rootSnapshot), [rootSnapshot])
  const targetFacts = useMemo(() => stripHandles(snapshot), [snapshot])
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
            {
              id: "overview",
              label: "Overview",
              icon: <LayersIcon aria-hidden />,
              badge: report && report.tests.total > 0 ? `${report.tests.passed}/${report.tests.total}` : undefined,
            },
            { id: "screen", label: "Screen", icon: <AppWindowIcon aria-hidden />, badge: portWidgets.length || undefined },
          ]}
        >
          {panelTab === "overview" && (
            <OverviewInspector
              baba={baba}
              route={route}
              routeMap={routeMap}
              declared={declaredActions}
              rootHandles={rootHandles}
              report={report}
              loading={reportLoading}
              onRun={() => void loadReport(true)}
              onNavigate={onNavigate}
            />
          )}

          {panelTab === "screen" && (
            <ScreenInspector
              formula={formula}
              address={address}
              route={route}
              xray={xray}
              onToggleXray={() => setXray((was) => !was)}
              pickMode={pickMode}
              onTogglePick={() => {
                // Where the panel is a drawer over the preview, it gets out of the way of what is to be picked.
                if (!pickMode && narrowPane) setNarrowDrawerOpen(false)
                setPickMode(!pickMode)
              }}
              onReload={onReload}
              onRefresh={() => {
                scanLayouts()
                postIframe({ babaBridge: BRIDGE_VERSION, kind: "inspect-request" })
                refreshView()
              }}
              layoutNodes={layoutNodes}
              portWidgets={portWidgets}
              targetHandles={targetHandles}
              targetFacts={targetFacts}
              onHover={setHighlight}
              onToggleHighlight={(target) =>
                setHighlight((cur) => (cur?.name === target.name && cur.rect.x === target.rect.x ? undefined : target))
              }
              onInvokeControl={(widgetId, controlId, value) =>
                postIframe({
                  babaBridge: BRIDGE_VERSION,
                  kind: "inspector-control",
                  widgetId,
                  controlId,
                  ...(value !== undefined && { value }),
                })
              }
            />
          )}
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
            <div className="absolute inset-0 z-40 flex min-h-0 overflow-hidden rounded-md border border-primary/45 bg-background shadow-xs">
              {framed}
            </div>
          )}
          <div
            style={editing && scaledOuterWidth !== undefined ? { width: `${scaledOuterWidth}px` } : undefined}
            className={cn(
              "relative flex min-h-0 min-w-0 flex-col overflow-hidden",
              editing
                ? cn(
                    "h-full max-w-full rounded-md border border-primary/45 bg-background shadow-xs",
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
