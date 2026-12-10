// Shell-owned per-tab Edit Mode: wraps any live open surface tab in place (zero iframe remount, zero state loss).
// Left island: the live surface shrinking naturally to fit (100% default, optional 75%/85% zoom, 420px/720px/full
// presets, X-Ray outlines, and click-to-pick overlay). Right island: unified, bird's-eye inspector drawer showing
// the layout formula, one concise summary card per mounted custom widget via its `useInspector()` port (plus a quiet
// fallback for undeclared custom components), and offered surface handles.
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react"
import {
  CheckCircle2Icon,
  CircleMinusIcon,
  CrosshairIcon,
  LayoutGridIcon,
  LayersIcon,
  MonitorIcon,
  MoonIcon,
  PanelLeftIcon,
  PanelRightCloseIcon,
  PanelRightIcon,
  PanelRightOpenIcon,
  PencilIcon,
  PlayIcon,
  RefreshCwIcon,
  ScanIcon,
  SmartphoneIcon,
  SparklesIcon,
  SunIcon,
  TabletIcon,
  Trash2Icon,
  XCircleIcon,
  XIcon,
  ZoomInIcon,
} from "lucide-react"
import {
  Badge,
  Button,
  cn,
  Header,
  Input,
  Sidebar,
  Switch,
  usePref,
  type InspectorControl,
  type InspectorRect,
  type InspectorSnapshot,
  type InspectorStatus,
} from "../../kit/index.ts"
import { invokeInspectorControl, snapshotInspectors, subscribeInspectors } from "../../kit/inspector.ts"
import type { CheckSuite, SurfaceChecks } from "../src/checks.ts"
import { BRIDGE_VERSION, type ParentMessage } from "./bridge.ts"
import { useConventions } from "./tab.tsx"
import {
  collectXrayNodes,
  deriveLayoutFormula,
  inspectContainerTree,
  inspectIframeTree,
  pickNodeAtPoint,
  type ComponentKind,
  type InspectedNode,
} from "./fiber.ts"
import {
  extractLayoutHierarchy,
  LAYOUT_CATALOG,
  LayoutCatalogList,
  LayoutHierarchyTree,
  LayoutMockModal,
  type LayoutCatalogItem,
} from "./layout-catalog.tsx"

export type PreviewOverrides = {
  mode?: "light" | "dark"
  side?: "left" | "right"
}

type InspectorTab = "overview" | "layouts" | "checks"
type ViewportSize = "narrow" | "medium" | "wide"
type PreviewMode = "inherit" | "light" | "dark"
type ZoomLevel = 0.75 | 0.85 | 1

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

function suiteCounts(suite: CheckSuite): { passed: number; total: number } {
  let passed = 0
  let total = 0

  for (const c of suite.cases) {
    total++
    if (c.status === "passed") passed++
  }
  for (const child of suite.suites) {
    const sub = suiteCounts(child)

    passed += sub.passed
    total += sub.total
  }

  return { passed, total }
}

function ScenarioBranch({ suites, depth = 0 }: { suites: readonly CheckSuite[]; depth?: number }) {
  return (
    <div className={cn("flex flex-col", depth === 0 ? "gap-3" : "mt-1.5 gap-2 border-l border-border/60 pl-2.5")}>
      {suites.map((suite, i) => {
        const { passed, total } = suiteCounts(suite)
        const allPass = total > 0 && passed === total

        return (
          <div key={`${suite.name}-${i}`} className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-badge font-medium tracking-wide text-muted-foreground uppercase">{suite.name}</span>
              {total > 0 && (
                <span className={cn("shrink-0 font-mono text-badge tabular-nums", allPass ? "text-muted-foreground" : "text-destructive")}>
                  {passed}/{total}
                </span>
              )}
            </div>
            {suite.cases.length > 0 && (
              <ul className="flex flex-col gap-1">
                {suite.cases.map((c, j) => (
                  <li
                    key={`${c.name}-${j}`}
                    className={cn(
                      "flex flex-col gap-1 rounded-md border px-2 py-1.5",
                      c.status === "failed" ? "border-destructive/40 bg-destructive/5" : "border-border/60 bg-background/60"
                    )}
                  >
                    <div className="flex items-start gap-1.5">
                      {c.status === "passed" ? (
                        <CheckCircle2Icon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-success" />
                      ) : c.status === "failed" ? (
                        <XCircleIcon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-destructive" />
                      ) : (
                        <CircleMinusIcon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                      )}
                      <span className="min-w-0 flex-1 text-meta leading-snug text-foreground">{c.name}</span>
                    </div>
                    <div className="flex items-center gap-2 pl-5 font-mono text-badge text-muted-foreground/75 tabular-nums">
                      {c.assertions > 0 && <span>{c.assertions} expect</span>}
                      <span>{c.durationMs < 1 ? "<1ms" : `${Math.round(c.durationMs)}ms`}</span>
                    </div>
                    {c.failure && (
                      <pre className="mt-0.5 ml-5 max-h-32 overflow-auto rounded bg-destructive/10 p-1.5 font-mono text-badge whitespace-pre-wrap text-destructive">
                        {c.failure}
                      </pre>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {suite.suites.length > 0 && <ScenarioBranch suites={suite.suites} depth={depth + 1} />}
          </div>
        )
      })}
    </div>
  )
}

const STATUS_DOT: Record<InspectorStatus, string> = {
  ok: "bg-success",
  warn: "bg-warning",
  error: "bg-destructive",
}

function PortSettingRow({
  control,
  onInvoke,
}: {
  control: Extract<InspectorControl, { kind: "toggle" | "select" }>
  onInvoke: (controlId: string, value?: string | boolean) => void
}) {
  if (control.kind === "toggle") {
    return (
      <label
        className={cn(
          "flex min-h-6 w-full items-center justify-between gap-3 text-meta",
          control.disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"
        )}
      >
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-foreground/85">{control.label}</span>
          {control.hint && <span className="truncate text-badge text-muted-foreground">{control.hint}</span>}
        </span>
        <Switch checked={control.value} disabled={control.disabled} onCheckedChange={(checked) => onInvoke(control.id, checked)} />
      </label>
    )
  }

  return (
    <div className={cn("flex min-h-6 w-full items-center justify-between gap-3 text-meta", control.disabled && "pointer-events-none opacity-50")}>
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-foreground/85">{control.label}</span>
        {control.hint && <span className="truncate text-badge text-muted-foreground">{control.hint}</span>}
      </span>
      <Header.Segments
        label={control.label}
        options={control.options.map((o) => ({ id: o.value, label: o.label }))}
        value={control.value}
        set={(v) => onInvoke(control.id, v)}
      />
    </div>
  )
}

function InspectorItem({
  widget,
  onHover,
  onInvoke,
}: {
  widget: InspectorSnapshot
  onHover: (target: { name: string; rect: InspectorRect } | undefined) => void
  onInvoke: (controlId: string, value?: string | boolean) => void
}) {
  const factEntries = Object.entries(widget.facts ?? {})
  const controls = widget.controls ?? []
  const settings = controls.filter((c): c is Extract<InspectorControl, { kind: "toggle" | "select" }> => c.kind !== "action")
  const actions = controls.filter((c): c is Extract<InspectorControl, { kind: "action" }> => c.kind === "action")
  const rect = widget.rect

  return (
    <section
      aria-label={widget.name}
      onMouseEnter={() => rect && onHover({ name: widget.name, rect })}
      onMouseLeave={() => onHover(undefined)}
      className="flex flex-col gap-2 px-3 py-2.5 transition-colors hover:bg-foreground/[0.025]"
    >
      {/* Tier 1: Widget identity, optional status dot, and quiet slot locator */}
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 text-body font-medium text-foreground">
          {widget.status && <span aria-label={`Status: ${widget.status}`} className={cn("size-1.5 shrink-0 rounded-full", STATUS_DOT[widget.status])} />}
          <span className="truncate">{widget.name}</span>
        </span>
        {widget.slot && <span className="shrink-0 font-mono text-badge text-muted-foreground/65">{widget.slot}</span>}
      </div>

      {/* Tier 2: Concise live state summary */}
      {widget.summary && <p className="text-meta leading-snug text-muted-foreground">{widget.summary}</p>}

      {/* Tier 3: Compact inline metrics strip */}
      {factEntries.length > 0 && (
        <dl className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          {factEntries.map(([k, v]) => (
            <div key={k} className="flex items-baseline gap-1.5">
              <dt className="text-badge text-muted-foreground/80">{k}</dt>
              <dd className="font-mono text-badge font-medium text-foreground tabular-nums">{String(v)}</dd>
            </div>
          ))}
        </dl>
      )}

      {/* Tier 4a: Settings (toggles & segmented selects) */}
      {settings.length > 0 && (
        <div className="flex flex-col gap-1.5 pt-0.5">
          {settings.map((ctrl) => (
            <PortSettingRow key={ctrl.id} control={ctrl} onInvoke={onInvoke} />
          ))}
        </div>
      )}

      {/* Tier 4b: Actions grouped cleanly on one bar */}
      {actions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {actions.map((ctrl) => (
            <Button
              key={ctrl.id}
              size="xs"
              variant={ctrl.tone === "destructive" ? "destructive" : "outline"}
              disabled={ctrl.disabled}
              onClick={() => onInvoke(ctrl.id)}
            >
              {ctrl.label}
            </Button>
          ))}
        </div>
      )}

      {/* Quiet handle note only when a widget explicitly scopes handles */}
      {widget.handles && widget.handles.length > 0 && (
        <div className="truncate font-mono text-badge text-muted-foreground/65" title={widget.handles.join(", ")}>
          {widget.handles.join(" · ")}
        </div>
      )}
    </section>
  )
}

export function EditModeShell({
  editing,
  surface,
  label,
  address,
  route,
  isSupervised,
  iframeEl,
  inspectors: bridgedInspectors,
  onExitEdit,
  onReload,
  onRenameSurface,
  onDeleteSurface,
  onOverridesChange,
  children,
}: {
  editing: boolean
  surface: string
  label: string
  address: string
  route: string
  isSupervised: boolean
  iframeEl: HTMLIFrameElement | null
  inspectors?: InspectorSnapshot[]
  onExitEdit: () => void
  onReload?: () => void
  onRenameSurface?: (to: string) => Promise<boolean>
  onDeleteSurface?: () => void
  onOverridesChange?: (overrides: PreviewOverrides) => void
  children: ReactNode
}) {
  const conventions = useConventions()

  const shellRef = useRef<HTMLDivElement>(null)
  const stageHostRef = useRef<HTMLDivElement>(null)
  const [narrowPane, setNarrowPane] = useState(false)
  const [toolkitOpenPref, setToolkitOpenPref] = usePref<string>("author.toolkit.open", "1")
  const [toolkitWidthPref, setToolkitWidthPref] = usePref<string>("author.toolkit.width", String(TOOLKIT_DEFAULT_W))
  const [narrowDrawerOpen, setNarrowDrawerOpen] = useState(false)
  const [dragWidth, setDragWidth] = useState<number>()

  const [panelTab, setPanelTab] = useState<InspectorTab>(() => {
    try {
      const saved = window.sessionStorage.getItem(`babavoss.editTab.${address}`)

      return saved === "checks" || saved === "layouts" ? saved : "overview"
    } catch {
      return "overview"
    }
  })
  const [mockLayout, setMockLayout] = useState<LayoutCatalogItem>()

  useEffect(() => {
    try {
      window.sessionStorage.setItem(`babavoss.editTab.${address}`, panelTab)
    } catch {}
  }, [address, panelTab])
  const [viewport, setViewport] = useState<ViewportSize>("wide")
  const [sideOverride, setSideOverride] = useState<"left" | "right">()
  const [previewMode, setPreviewMode] = useState<PreviewMode>("inherit")
  const [zoom, setZoom] = useState<ZoomLevel>(1)
  const [xray, setXray] = useState(false)
  const [pickMode, setPickMode] = useState(false)
  const [highlight, setHighlight] = useState<{ name: string; rect: InspectorRect }>()
  const [liveNodes, setLiveNodes] = useState<InspectedNode[]>([])
  const [localInspectors, setLocalInspectors] = useState<InspectorSnapshot[]>([])
  const [snapshot, setSnapshot] = useState<unknown>()
  const [checks, setChecks] = useState<SurfaceChecks>()
  const [checksLoading, setChecksLoading] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [nameDraft, setNameDraft] = useState(surface)
  const lastNodesSigRef = useRef("")

  useEffect(() => {
    setRenaming(false)
    setNameDraft(surface)
    setChecks(undefined)
  }, [surface])

  const commitRename = async () => {
    const next = nameDraft.trim()

    setRenaming(false)
    if (!next || next === surface || !onRenameSurface) {
      setNameDraft(surface)

      return
    }
    const ok = await onRenameSurface(next)

    if (!ok) setNameDraft(surface)
  }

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

        if (res.ok) setChecks(data)
        else {
          setChecks({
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
            error: data.error ?? `HTTP ${res.status}`,
          })
        }
      } catch (e) {
        setChecks({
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
          error: e instanceof Error ? e.message : String(e),
        })
      } finally {
        setChecksLoading(false)
      }
    },
    [surface]
  )

  useEffect(() => {
    if (editing && panelTab === "checks" && !checks && !checksLoading) {
      void loadChecks(false)
    }
  }, [editing, panelTab, checks, checksLoading, loadChecks])

  const requestInspectors = useCallback(() => {
    if (isSupervised) {
      const msg: ParentMessage = { babaBridge: BRIDGE_VERSION, kind: "inspect-request" }

      iframeEl?.contentWindow?.postMessage(msg, window.location.origin)
    } else {
      setLocalInspectors(snapshotInspectors())
    }
  }, [iframeEl, isSupervised])

  const invokePortControl = useCallback(
    (widgetId: string, controlId: string, value?: string | boolean) => {
      if (isSupervised) {
        const msg: ParentMessage = {
          babaBridge: BRIDGE_VERSION,
          kind: "inspector-control",
          widgetId,
          controlId,
          ...(value !== undefined && { value }),
        }

        iframeEl?.contentWindow?.postMessage(msg, window.location.origin)
      } else {
        invokeInspectorControl(widgetId, controlId, value)
      }
    },
    [iframeEl, isSupervised]
  )

  // For in-process (non-iframe) surfaces, subscribe directly to the local inspector port registry.
  useEffect(() => {
    if (!editing || isSupervised) return
    const sync = () => setLocalInspectors(snapshotInspectors())

    sync()

    return subscribeInspectors(sync)
  }, [editing, isSupervised])

  useEffect(() => {
    if (!editing) return
    refreshView()
    requestInspectors()
  }, [editing, refreshView, requestInspectors, viewport, zoom])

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
      setHighlight(undefined)

      return
    }
    lastNodesSigRef.current = ""
    scanTreeRef.current()
    const timer = window.setInterval(() => scanTreeRef.current(), 750)

    return () => window.clearInterval(timer)
  }, [editing, iframeEl, route])

  const formula = useMemo(() => deriveLayoutFormula(liveNodes), [liveNodes])
  const layoutInfo = useMemo(() => extractLayoutHierarchy(liveNodes), [liveNodes])
  const xrayNodes = useMemo(() => (editing && xray ? collectXrayNodes(liveNodes) : []), [editing, liveNodes, xray])
  const targetHandles = useMemo(() => extractHandles(snapshot), [snapshot])
  const targetFacts = useMemo(() => stripHandles(snapshot), [snapshot])

  const portWidgets = isSupervised ? (bridgedInspectors ?? []) : localInspectors
  const totalWidgets = portWidgets.length
  const presetPx = VIEWPORT_WIDTH_PX[viewport]
  const scaledOuterWidth = presetPx !== undefined ? Math.round(presetPx * zoom) : undefined
  const scaleInvPct = `${100 / zoom}%`

  const toolbarIsland = editing ? (
    <div
      role="toolbar"
      aria-label="Edit mode preview controls"
      className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 rounded-md border border-border/80 bg-popover/95 px-2 py-1.5 shadow-xs ring-1 ring-foreground/[0.04]"
    >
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

      <div className="flex flex-wrap items-center gap-1.5">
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
      className={cn(
        "relative flex min-h-0 shrink-0 flex-col overflow-hidden rounded-md border border-border/80 bg-popover/95 shadow-xs ring-1 ring-foreground/[0.04]",
        narrowPane && "h-full shadow-xl"
      )}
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

      {/* Top row: surface identity (inline rename) + copy URI + delete surface + collapse + exit edit mode. */}
      <div className="flex shrink-0 items-center gap-1 border-b border-border/70 px-2.5 py-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 pl-0.5">
          {renaming && onRenameSurface ? (
            <Input
              autoFocus
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={() => void commitRename()}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault()
                  void commitRename()
                } else if (e.key === "Escape") {
                  e.preventDefault()
                  setRenaming(false)
                  setNameDraft(surface)
                }
              }}
              aria-label="Rename surface"
              className="h-6 min-w-0 flex-1 px-1.5 font-mono text-meta"
            />
          ) : onRenameSurface ? (
            <button
              type="button"
              title="Click to rename surface"
              onClick={() => {
                setNameDraft(surface)
                setRenaming(true)
              }}
              className="group flex min-w-0 cursor-pointer items-center gap-1 rounded px-1 py-0.5 text-left transition-colors hover:bg-foreground/6"
            >
              <span className="truncate text-body font-medium text-foreground">{label}</span>
              <PencilIcon aria-hidden className="size-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
            </button>
          ) : (
            <span className="truncate text-body font-medium text-foreground">{label}</span>
          )}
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
        <Button variant="ghost" size="icon-sm" tip="Hide inspector" onClick={() => setToolkitOpen(false)}>
          <PanelRightCloseIcon />
        </Button>
        <Button variant="ghost" size="icon-sm" tip="Exit edit mode" onClick={onExitEdit}>
          <XIcon />
        </Button>
      </div>

      {/* Three focused inspector tabs: Overview (inspectors), Layouts (hierarchy & mock catalog), and Checks (stories). */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <Sidebar.Tabs
          label="Edit mode inspector tabs"
          value={panelTab}
          onChange={(next) => setPanelTab(next as InspectorTab)}
          tabs={[
            { id: "overview", label: "Overview", icon: <LayersIcon aria-hidden />, badge: totalWidgets || undefined },
            { id: "layouts", label: "Layouts", icon: <LayoutGridIcon aria-hidden />, badge: layoutInfo.used.size || undefined },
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
              {/* Compact route & layout formula strip */}
              <div className="flex items-center justify-between gap-2 border-b border-border/70 px-3 py-2">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate font-mono text-badge text-foreground/85">{formula}</span>
                  <span className="truncate font-mono text-badge text-muted-foreground/70">
                    {address}
                    {route === "/" ? "" : route}
                  </span>
                </div>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  tip="Refresh inspector"
                  onClick={() => {
                    scanTree()
                    requestInspectors()
                    refreshView()
                  }}
                >
                  <RefreshCwIcon />
                </Button>
              </div>

              {/* Hairline-divided inspector sections — zero nested card boxes */}
              {portWidgets.length > 0 ? (
                <div className="flex flex-col divide-y divide-border/70 border-b border-border/70">
                  {portWidgets.map((widget) => (
                    <InspectorItem
                      key={widget.id}
                      widget={widget}
                      onHover={setHighlight}
                      onInvoke={(controlId, value) => invokePortControl(widget.id, controlId, value)}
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

              {/* Surface contract: offered handles collapsed when inspectors are present so widgets stay the focus */}
              <Sidebar.Section title={`Handles (${targetHandles.length})`} defaultOpen={totalWidgets === 0 && targetHandles.length > 0}>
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
                <pre className="max-h-64 overflow-auto rounded-md border bg-background/70 p-2 font-mono text-badge text-foreground">
                  {targetFacts !== undefined ? JSON.stringify(targetFacts, null, 2) : "Loading…"}
                </pre>
              </Sidebar.Section>
            </div>
          )}

          {panelTab === "layouts" && (
            <div className="flex flex-col">
              {/* Minimal live layout hierarchy chosen by this surface */}
              <div className="flex flex-col border-b border-border/70 py-2">
                <div className="flex items-center justify-between px-3 pb-1">
                  <span className="text-badge font-medium tracking-wide text-muted-foreground/80 uppercase">Chosen here</span>
                  <span className="font-mono text-badge text-muted-foreground/70">{formula}</span>
                </div>
                {layoutInfo.tree.length > 0 ? (
                  <LayoutHierarchyTree
                    nodes={layoutInfo.tree}
                    onHover={setHighlight}
                    onSelectCatalog={(id) => {
                      const found = LAYOUT_CATALOG.find((c) => c.id === id)

                      if (found) setMockLayout(found)
                    }}
                  />
                ) : (
                  <p className="px-3 py-1.5 text-meta text-muted-foreground">No kit Frame or Slot mounted at {route}.</p>
                )}
              </div>

              {/* All available kit layouts — click any to open a live interactive mock in a modal */}
              <div className="flex flex-col">
                <div className="flex items-center justify-between border-b border-border/50 px-3 py-2">
                  <span className="text-badge font-medium tracking-wide text-muted-foreground/80 uppercase">All kit layouts</span>
                  <span className="text-badge text-muted-foreground/70">Click to preview</span>
                </div>
                <LayoutCatalogList used={layoutInfo.used} onPreview={setMockLayout} />
              </div>
            </div>
          )}

          {panelTab === "checks" && (
            <div className="flex flex-col gap-3 p-3">
              {/* High-level behavioral narrative summary + live Run trigger */}
              <div className="flex flex-col gap-2 rounded-lg border border-border/70 bg-background/70 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {checks?.status === "passed" ? (
                      <Badge variant="secondary" className="bg-success/15 text-badge text-success">
                        Passing
                      </Badge>
                    ) : checks?.status === "failed" || checks?.status === "error" ? (
                      <Badge variant="destructive" className="text-badge">
                        {checks.status === "failed" ? "Failing" : "Error"}
                      </Badge>
                    ) : (
                      <Badge variant="secondary" className="text-badge">
                        {checksLoading ? "Running…" : "No specs"}
                      </Badge>
                    )}
                    {checks && checks.total > 0 && (
                      <span className="font-mono text-badge text-muted-foreground tabular-nums">
                        {checks.passed}/{checks.total} · {checks.assertions} expect · {checks.durationMs}ms
                      </span>
                    )}
                  </div>
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={checksLoading}
                    onClick={() => void loadChecks(true)}
                  >
                    {checksLoading ? <RefreshCwIcon className="animate-spin" /> : <PlayIcon />}
                    Run
                  </Button>
                </div>

                <p className="text-body leading-snug text-foreground">
                  {checksLoading && !checks ? `Running ${surface} stories…` : (checks?.narrative ?? `Run checks to inspect ${surface}'s behavioral stories.`)}
                </p>

                {checks?.error && (
                  <pre className="max-h-36 overflow-auto rounded bg-destructive/10 p-2 font-mono text-badge whitespace-pre-wrap text-destructive">
                    {checks.error}
                  </pre>
                )}
              </div>

              {/* Scenario story tree */}
              {checks && checks.suites.length > 0 && <ScenarioBranch suites={checks.suites} />}
            </div>
          )}
        </Sidebar.Tabs>
      </div>
    </aside>
  ) : null

  return (
    <div
      ref={shellRef}
      className={cn("relative flex min-h-0 min-w-0 flex-1 overflow-hidden", editing ? "gap-1.5 bg-sidebar/70 p-1.5" : "flex-col")}
    >
      {/* Left column: top toolbar island (when editing) + preview island (stable tree position prevents iframe remount). */}
      <div className={cn("relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden", editing && "gap-1.5")}>
        {toolbarIsland}
        <div className={cn("relative flex min-h-0 min-w-0 flex-1 overflow-hidden", editing ? "items-center justify-center" : "flex-col")}>
          <div
            style={editing && scaledOuterWidth !== undefined ? { width: `${scaledOuterWidth}px` } : undefined}
            className={cn(
              "relative flex min-h-0 min-w-0 flex-col overflow-hidden",
              editing
                ? cn(
                    "h-full max-w-full rounded-md border border-border/80 bg-background shadow-xs ring-1 ring-foreground/[0.04] transition-[width] duration-150 motion-reduce:transition-none",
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

                  setHighlight(hit?.rect ? { name: hit.name, rect: hit.rect } : undefined)
                }}
                onMouseLeave={() => setHighlight(undefined)}
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect()
                  const hit = pickNodeAtPoint(liveNodes, (e.clientX - rect.left) / zoom, (e.clientY - rect.top) / zoom)

                  if (hit?.rect) setHighlight({ name: hit.name, rect: hit.rect })
                  setPickMode(false)
                }}
              />
            )}

            {editing && highlight && (
              <div
                aria-hidden
                className="pointer-events-none absolute z-20 rounded-xs border-2 border-primary bg-primary/10 transition-all duration-75"
                style={{
                  left: highlight.rect.x,
                  top: highlight.rect.y,
                  width: highlight.rect.width,
                  height: highlight.rect.height,
                }}
              >
                <span className="absolute -top-5 left-0 rounded-xs bg-primary px-1.5 py-0.5 font-mono text-badge whitespace-nowrap text-primary-foreground shadow-xs">
                  {highlight.name} · {highlight.rect.width}×{highlight.rect.height}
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

      <LayoutMockModal
        item={mockLayout}
        used={layoutInfo.used}
        onSelect={setMockLayout}
        onClose={() => setMockLayout(undefined)}
      />
    </div>
  )
}
