// Built-in Author UI: zoomed-out studio canvas with two detached floating islands and no top header.
// Left island: the live target surface running inside an elevated viewport frame (420px / 720px / full, 75%–100%
// zoom, X-Ray outlines, and click-to-pick component overlay). Right island: resizable, collapsible Author Toolkit
// drawer holding the surface switcher, create/delete lifecycle controls, preview/simulation toolbar, and Structure /
// Surface / Shell inspector tabs.
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react"
import {
  BellIcon,
  BoxIcon,
  Code2Icon,
  CrosshairIcon,
  ExternalLinkIcon,
  LayersIcon,
  MessageSquareWarningIcon,
  MonitorIcon,
  MoonIcon,
  PanelLeftIcon,
  PanelRightCloseIcon,
  PanelRightIcon,
  PanelRightOpenIcon,
  PlusIcon,
  RefreshCwIcon,
  ScanIcon,
  SmartphoneIcon,
  SparklesIcon,
  SunIcon,
  SwatchBookIcon,
  TabletIcon,
  Trash2Icon,
  ZoomInIcon,
} from "lucide-react"
import {
  Badge,
  Button,
  cn,
  Content,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Header,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sidebar,
  Textarea,
  Toolbar,
  usePref,
} from "../../../kit/index.ts"
import { useConventions, useLive, useShell, useTab } from "../../ui/tab.tsx"
import type { Model, PanelTab, PreviewMode, ShellEventEntry, TargetSurface, ViewportSize } from "../src/surface.ts"
import {
  collectXrayNodes,
  deriveLayoutFormula,
  findInspectedNode,
  inspectIframeTree,
  pickNodeAtPoint,
  summarizeTree,
  type ComponentKind,
  type InspectedNode,
} from "./fiber.ts"

export const icon = <SwatchBookIcon aria-hidden />

type RootView = Omit<Model, "shellEvents"> & { title: string; shellEvents?: ShellEventEntry[] }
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

export default function Author() {
  const { view } = useLive<RootView>("/")
  const { address, call } = useTab()
  const { appearance, notify, confirm, modal, open, go } = useShell()
  const conventions = useConventions()

  const shellRef = useRef<HTMLDivElement>(null)
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const [narrowPane, setNarrowPane] = useState(false)
  const [toolkitOpenPref, setToolkitOpenPref] = usePref<string>("author.toolkit.open", "1")
  const [toolkitWidthPref, setToolkitWidthPref] = usePref<string>("author.toolkit.width", String(TOOLKIT_DEFAULT_W))
  const [narrowDrawerOpen, setNarrowDrawerOpen] = useState(false)
  const [dragWidth, setDragWidth] = useState<number>()
  const [zoom, setZoom] = useState<ZoomLevel>(0.85)
  const [reloadSeq, setReloadSeq] = useState(0)
  const [frameReady, setFrameReady] = useState(false)
  const [liveNodes, setLiveNodes] = useState<InspectedNode[]>([])
  const [hoveredId, setHoveredId] = useState<string>()
  const [pickMode, setPickMode] = useState(false)
  const [treeFilter, setTreeFilter] = useState<"all" | "structure" | "custom">("structure")
  const [treeQuery, setTreeQuery] = useState("")
  const [innerRoute, setInnerRoute] = useState("/")
  const [targetSnapshot, setTargetSnapshot] = useState<unknown>()
  const [localEvents, setLocalEvents] = useState<ShellEventEntry[]>([])
  const [createOpen, setCreateOpen] = useState(false)
  const [newName, setNewName] = useState("")
  const [newDesc, setNewDesc] = useState("")
  const [createError, setCreateError] = useState<string>()
  const lastReportRef = useRef("")
  const lastNodesSigRef = useRef("")

  const toolkitOpen = narrowPane ? narrowDrawerOpen : toolkitOpenPref !== "0"
  const setToolkitOpen = (next: boolean) => {
    if (narrowPane) setNarrowDrawerOpen(next)
    else setToolkitOpenPref(next ? "1" : "0")
  }
  const savedWidth = Math.min(TOOLKIT_MAX_W, Math.max(TOOLKIT_MIN_W, Number(toolkitWidthPref) || TOOLKIT_DEFAULT_W))
  const toolkitWidth = dragWidth ?? savedWidth

  // Track container width so the toolkit island switches cleanly to an overlay drawer on narrow sidekick panes.
  useEffect(() => {
    const el = shellRef.current

    if (!el) return
    const measure = () => setNarrowPane(el.clientWidth < NARROW_BREAKPOINT)

    measure()
    const observer = new ResizeObserver(measure)

    observer.observe(el)

    return () => observer.disconnect()
  }, [])

  // Escape closes narrow overlay drawer or cancels active pick mode.
  useEffect(() => {
    if (!pickMode && !(narrowPane && narrowDrawerOpen)) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      if (pickMode) setPickMode(false)
      else if (narrowPane && narrowDrawerOpen) setNarrowDrawerOpen(false)
    }

    window.addEventListener("keydown", onKey)

    return () => window.removeEventListener("keydown", onKey)
  }, [pickMode, narrowPane, narrowDrawerOpen])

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

  const pushShellEvent = useCallback(
    (kind: ShellEventEntry["kind"], source: string, text: string, outcome = "") => {
      setLocalEvents((cur) => [{ id: Date.now() + Math.random(), kind, source, detail: text, ...(outcome && { outcome }) }, ...cur].slice(0, 20))
      void call("/", "record_shell_event", { kind, source, detail: text, outcome }, { quiet: true }).catch(() => {})
    },
    [call]
  )

  const targets: TargetSurface[] = view?.targets ?? []
  const targetInfo = targets.find((t) => t.id === view?.target) ?? targets[0]
  const targetId = targetInfo?.id
  const previewModeResolved = view?.previewMode && view.previewMode !== "inherit" ? view.previewMode : appearance.mode
  const previewSideResolved = view?.side ?? conventions.side

  const syncInnerIframe = useCallback(() => {
    const win = iframeRef.current?.contentWindow

    if (!win || !targetId) return
    win.postMessage(
      {
        babaBridge: 1,
        kind: "sync",
        address: `/${targetId}`,
        surface: targetId,
        route: innerRoute,
        active: true,
        appearance: { ...appearance, mode: previewModeResolved },
        conventions: { ...conventions, mode: previewModeResolved, side: previewSideResolved },
      },
      window.location.origin
    )
  }, [appearance, conventions, innerRoute, previewModeResolved, previewSideResolved, targetId])

  useEffect(() => {
    syncInnerIframe()
  }, [syncInnerIframe])

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || !targetId) return
      const win = iframeRef.current?.contentWindow

      if (!win || event.source !== win || !event.data || typeof event.data !== "object") return
      const msg = event.data as { babaBridge?: number; kind?: string; [key: string]: unknown }

      if (msg.babaBridge !== 1) return
      if (msg.kind === "ready") {
        setFrameReady(true)
        syncInnerIframe()
      } else if (msg.kind === "navigate" && typeof msg.route === "string") {
        setInnerRoute(msg.route)
      } else if (msg.kind === "notify" && msg.input && typeof msg.input === "object") {
        const input = msg.input as { title?: string; text: string; tone?: "info" | "success" | "warning" | "error"; from?: string; at?: string }

        notify(input)
        pushShellEvent("notify", targetId, `${input.title ? `${input.title}: ` : ""}${input.text}`, input.tone ?? "info")
      } else if (msg.kind === "confirm" && typeof msg.requestId === "string" && msg.options && typeof msg.options === "object") {
        const opts = msg.options as { title: string; description?: string; confirmLabel?: string; cancelLabel?: string; destructive?: boolean }

        void confirm(opts).then((confirmed) => {
          pushShellEvent("confirm", targetId, opts.title, confirmed ? "confirmed" : "cancelled")
          iframeRef.current?.contentWindow?.postMessage(
            { babaBridge: 1, kind: "confirm-result", requestId: msg.requestId, confirmed },
            window.location.origin
          )
        })
      } else if (msg.kind === "open" && typeof msg.surface === "string") {
        void open(msg.surface)
      } else if (msg.kind === "go" && typeof msg.at === "string") {
        go(msg.at)
      }
    }

    window.addEventListener("message", onMessage)

    return () => window.removeEventListener("message", onMessage)
  }, [confirm, go, notify, open, pushShellEvent, syncInnerIframe, targetId])

  const refreshTargetView = useCallback(() => {
    if (!targetId) return
    const path = `/_s/${targetId}${innerRoute === "/" ? "/" : innerRoute}`

    void fetch(path, { headers: { accept: "application/json" } })
      .then((res) => (res.ok ? res.json() : undefined))
      .then((data) => {
        if (data !== undefined) setTargetSnapshot(data)
      })
      .catch(() => {})
  }, [innerRoute, targetId])

  useEffect(() => {
    refreshTargetView()
  }, [refreshTargetView, reloadSeq])

  const scanTree = useCallback(() => {
    if (!targetId) return
    const next = inspectIframeTree(iframeRef.current)

    if (!next.length) return
    setFrameReady(true)

    const treeJson = JSON.stringify(next)

    if (treeJson !== lastNodesSigRef.current) {
      lastNodesSigRef.current = treeJson
      setLiveNodes(next)
    }

    const formula = deriveLayoutFormula(next)
    const summary = summarizeTree(next)
    const summaryJson = JSON.stringify(summary)
    const signature = `${targetId}:${view?.viewport ?? "wide"}:${formula}:${summaryJson}:${treeJson.length}`

    if (signature !== lastReportRef.current) {
      lastReportRef.current = signature
      void call("/", "report_tree", { formula, summaryJson, treeJson }, { quiet: true }).catch(() => {})
    }
  }, [call, targetId, view?.viewport])

  const scanTreeRef = useRef(scanTree)

  scanTreeRef.current = scanTree

  useEffect(() => {
    setInnerRoute("/")
    setFrameReady(false)
    setLiveNodes([])
    lastReportRef.current = ""
    lastNodesSigRef.current = ""
    if (!targetId) return

    const timer = window.setInterval(() => scanTreeRef.current(), 750)

    return () => window.clearInterval(timer)
  }, [targetId, reloadSeq])

  const summary = useMemo(() => summarizeTree(liveNodes), [liveNodes])
  const formula = useMemo(() => deriveLayoutFormula(liveNodes), [liveNodes])
  const filteredNodes = useMemo(() => filterTree(liveNodes, treeFilter, treeQuery), [liveNodes, treeFilter, treeQuery])
  const xrayNodes = useMemo(() => (view?.xray ? collectXrayNodes(liveNodes) : []), [liveNodes, view?.xray])
  const targetHandles = useMemo(() => extractHandles(targetSnapshot), [targetSnapshot])
  const targetFacts = useMemo(() => stripHandles(targetSnapshot), [targetSnapshot])

  if (!view) return null

  const selectedNode = findInspectedNode(liveNodes, view.selectedNodeId)
  const hoveredNode = findInspectedNode(liveNodes, hoveredId)
  const highlighted = hoveredNode ?? selectedNode

  const setPreview = (name: string, value: string) => void call("/", "set_preview", { name, value })
  const selectNode = (nodeId: string) => void call("/", "select_node", { nodeId }, { quiet: true })

  const handleCreate = async () => {
    setCreateError(undefined)
    const answer = await call("/", "create", { name: newName.trim(), description: newDesc.trim() }, { quiet: true })

    if (answer.outcome === "refused") {
      setCreateError(answer.reason)

      return
    }
    setCreateOpen(false)
    setNewName("")
    setNewDesc("")
  }

  const handleDelete = async () => {
    if (!targetInfo) return
    const ok = await confirm({
      title: targetInfo.local ? `Delete "${targetInfo.id}"?` : `Unregister "${targetInfo.id}"?`,
      description: targetInfo.local
        ? `Removes "${targetInfo.id}" from baba.json and deletes ${targetInfo.source} from disk.`
        : `Removes "${targetInfo.id}" from baba.json. External files at ${targetInfo.source} are kept.`,
      confirmLabel: targetInfo.local ? "Delete surface" : "Unregister",
      destructive: true,
    })

    if (!ok) return
    await call("/", "delete", { name: targetInfo.id })
  }

  const triggerToast = (tone: "info" | "success" | "warning" | "error", withLink = false) => {
    const label = targetInfo?.id ?? "author"
    const text =
      tone === "error"
        ? `Refused action preview on ${label}`
        : tone === "warning"
          ? `Narrow viewport check on ${label}`
          : tone === "success"
            ? `Verified ${label} (${summary.custom} custom components)`
            : `Live shell toast while inspecting ${label}`

    notify({ title: `Shell ${tone}`, text, tone, from: label, ...(withLink && { at: address }) })
    pushShellEvent("notify", "author", text, tone)
  }

  const triggerConfirm = async (destructive: boolean) => {
    const label = targetInfo?.id ?? "surface"
    const title = destructive ? `Delete ${label} item?` : `Confirm action on ${label}?`
    const ok = await confirm({
      title,
      description: destructive
        ? "Shell-owned destructive confirmation dialog rendered at the Shell root above the iframe."
        : "Shell-owned confirmation dialog rendered at the Shell root; shell shortcuts pause while open.",
      confirmLabel: destructive ? "Delete" : "Confirm",
      destructive,
    })

    pushShellEvent("confirm", "author", title, ok ? "confirmed" : "cancelled")
    notify({ text: `Confirm returned: ${ok ? "true" : "false"}`, tone: ok ? "success" : "info", from: "author" })
  }

  const triggerCustomModal = () => {
    pushShellEvent("modal", "author", "Custom shell modal opened", "open")
    modal({
      title: `${targetInfo?.id ?? "Surface"} · Bird's-Eye Summary`,
      description: "Live shell-owned modal rendered at the Shell root above all tabs.",
      render: (close) => (
        <div className="flex flex-col gap-3">
          <div className="rounded-md border bg-muted/40 p-2.5 font-mono text-meta">
            <div>surface: {targetInfo?.id ?? "none"}</div>
            <div>layout: {formula}</div>
            <div>viewport: {view.viewport}</div>
            <div>custom components: {summary.customNames.join(", ") || "none"}</div>
          </div>
          <div className="flex justify-end">
            <Button size="sm" variant="outline" onClick={close}>
              Close
            </Button>
          </div>
        </div>
      ),
      onClose: () => pushShellEvent("modal", "author", "Custom shell modal closed", "closed"),
    })
  }

  const events = localEvents.length ? localEvents : (view.shellEvents ?? [])
  const presetPx = VIEWPORT_WIDTH_PX[view.viewport]
  const scaledOuterWidth = presetPx !== undefined ? Math.round(presetPx * zoom) : undefined
  const scaleInvPct = `${100 / zoom}%`

  const toolkitIsland = (
    <aside
      aria-label="Author toolkit"
      style={{ width: narrowPane ? "min(88vw, 340px)" : `${toolkitWidth}px` }}
      className={cn(
        "relative flex min-h-0 shrink-0 flex-col overflow-hidden rounded-xl border border-border/80 bg-popover/95 shadow-md ring-1 ring-foreground/[0.04] backdrop-blur-md",
        narrowPane && "h-full shadow-xl"
      )}
    >
      {/* Left-edge drag handle for resizing the floating toolkit island on wide viewports. */}
      {!narrowPane && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize toolkit"
          onPointerDown={startResize}
          className="absolute inset-y-0 left-0 z-20 w-1.5 cursor-col-resize transition-colors hover:bg-primary/30"
        />
      )}

      {/* Toolkit top row: target surface picker + create / delete / copy / collapse. */}
      <div className="flex shrink-0 items-center gap-1 border-b border-border/70 px-2.5 py-2">
        {targets.length > 0 ? (
          <Select value={targetInfo?.id ?? ""} onValueChange={(next) => void call("/", "select_target", { target: next })}>
            <SelectTrigger size="sm" className="min-w-0 flex-1">
              <SelectValue placeholder="Pick surface" />
            </SelectTrigger>
            <SelectContent>
              {targets.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.id}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <span className="min-w-0 flex-1 truncate px-1 text-body font-medium text-foreground">Author</span>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          tip="New surface"
          disabled={Boolean(view.busy)}
          onClick={() => {
            setCreateError(undefined)
            setCreateOpen(true)
          }}
        >
          <PlusIcon />
        </Button>
        {targetInfo && (
          <Button
            variant="ghost"
            size="icon-sm"
            tip={targetInfo.local ? `Delete ${targetInfo.id}` : `Unregister ${targetInfo.id}`}
            disabled={Boolean(view.busy)}
            onClick={() => void handleDelete()}
          >
            <Trash2Icon />
          </Button>
        )}
        <Header.Copy uri={targetInfo ? `/${targetInfo.id}${innerRoute === "/" ? "" : innerRoute}` : address} />
        <Button variant="ghost" size="icon-sm" tip="Hide toolkit" onClick={() => setToolkitOpen(false)}>
          <PanelRightCloseIcon />
        </Button>
      </div>

      {/* Toolkit toolbar: inspection tools, color mode, viewport preset, sidebar side, and zoom scale. */}
      <div className="flex shrink-0 flex-col gap-1.5 border-b border-border/70 bg-foreground/[0.02] px-2.5 py-2">
        <div className="flex items-center justify-between gap-1">
          <div className="flex items-center gap-0.5">
            <Button
              variant={view.xray ? "secondary" : "ghost"}
              size="icon-sm"
              tip={view.xray ? "Hide bird's-eye X-Ray outlines" : "Show bird's-eye X-Ray layout outlines"}
              aria-pressed={view.xray}
              onClick={() => setPreview("xray", String(!view.xray))}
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
            <Button variant="ghost" size="icon-sm" tip="Reload live surface" onClick={() => setReloadSeq((n) => n + 1)}>
              <RefreshCwIcon />
            </Button>
            {targetInfo && (
              <Button variant="ghost" size="icon-sm" tip={`Open ${targetInfo.id} in its own tab`} onClick={() => void open(targetInfo.id)}>
                <ExternalLinkIcon />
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
            value={view.previewMode}
            set={(m) => setPreview("previewMode", m as PreviewMode)}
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
            value={view.viewport}
            set={(v) => setPreview("viewport", v)}
          />
          <Header.Segments
            label="Preview sidebar side"
            options={[
              { id: "left", label: "Sidebar left", icon: <PanelLeftIcon aria-hidden /> },
              { id: "right", label: "Sidebar right", icon: <PanelRightIcon aria-hidden /> },
            ]}
            value={view.side}
            set={(s) => setPreview("side", s)}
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
          label="Author toolkit tabs"
          value={view.panelTab}
          onChange={(next) => setPreview("panelTab", next as PanelTab)}
          tabs={[
            { id: "structure", label: "Structure", icon: <LayersIcon aria-hidden />, badge: summary.custom || undefined },
            { id: "surface", label: "Surface", icon: <Code2Icon aria-hidden />, badge: targetHandles.length || undefined },
            { id: "shell", label: "Shell", icon: <BellIcon aria-hidden />, badge: events.length || undefined },
          ]}
        >
          {view.panelTab === "structure" && (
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
                    selectedId={view.selectedNodeId}
                    hoveredId={hoveredId}
                    onSelect={selectNode}
                    onHover={setHoveredId}
                  />
                ) : (
                  <div className="p-3 text-meta text-muted-foreground">
                    {targetInfo ? `Inspecting ${targetInfo.id}…` : "Create or select a surface to inspect its component tree."}
                  </div>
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

          {view.panelTab === "surface" && (
            <div className="flex flex-col">
              {targetInfo && (
                <Sidebar.Section title="Package">
                  <div className="flex flex-col gap-1 text-meta">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-mono text-badge text-foreground">{targetInfo.source}</span>
                      <Badge variant="outline" className="shrink-0 text-badge">
                        {targetInfo.local ? "local" : "external"}
                      </Badge>
                    </div>
                    <div className="font-mono text-badge text-muted-foreground">route: {innerRoute}</div>
                    {targetInfo.description && <p className="pt-0.5 leading-relaxed text-muted-foreground">{targetInfo.description}</p>}
                  </div>
                </Sidebar.Section>
              )}

              <Sidebar.Section
                title={`Offered Handles (${targetHandles.length})`}
                action={
                  <Button variant="ghost" size="icon-xs" tip="Refresh live view" onClick={refreshTargetView}>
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
                  <p className="text-meta text-muted-foreground">No handles offered at {innerRoute}.</p>
                )}
              </Sidebar.Section>

              <Sidebar.Section title="Live Facts" defaultOpen={false}>
                <pre className="max-h-72 overflow-auto rounded-md border bg-background/70 p-2 font-mono text-badge text-foreground">
                  {targetFacts !== undefined ? JSON.stringify(targetFacts, null, 2) : "Loading…"}
                </pre>
              </Sidebar.Section>
            </div>
          )}

          {view.panelTab === "shell" && (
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
                  <p className="text-meta text-muted-foreground">Trigger a notification or modal above, or interact with the live surface, to inspect shell behavior.</p>
                )}
              </Sidebar.Section>
            </div>
          )}
        </Sidebar.Tabs>
      </div>
    </aside>
  )

  return (
    <div ref={shellRef} style={DOT_MATTE} className="relative flex min-h-0 min-w-0 flex-1 gap-3 overflow-hidden bg-sidebar/70 p-3">
      {/* Left island: zoomed-out live surface viewport stage (no header). */}
      <section aria-label="Surface preview island" className="relative flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-hidden">
        {!targetInfo ? (
          <div className="flex size-full items-center justify-center rounded-xl border border-dashed border-border/80 bg-background/80 shadow-xs">
            <Content.Empty>
              <div className="flex flex-col items-center gap-3">
                <p>
                  No project surfaces declared in <code className="font-mono">baba.json</code> yet.
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setCreateError(undefined)
                    setCreateOpen(true)
                  }}
                >
                  <PlusIcon />
                  New surface
                </Button>
              </div>
            </Content.Empty>
          </div>
        ) : (
          <div
            style={scaledOuterWidth !== undefined ? { width: `${scaledOuterWidth}px` } : undefined}
            className={cn(
              "relative h-full max-w-full overflow-hidden rounded-xl border border-border/80 bg-background shadow-md ring-1 ring-foreground/[0.04] transition-[width] duration-150 motion-reduce:transition-none",
              scaledOuterWidth === undefined && "w-full"
            )}
          >
            {/* Scaled viewport layer: iframe + X-Ray / pick / selection overlays share exact unscaled coordinates. */}
            <div
              style={{
                width: presetPx !== undefined ? `${presetPx}px` : scaleInvPct,
                height: scaleInvPct,
                transform: `scale(${zoom})`,
                transformOrigin: "top left",
              }}
              className="relative"
            >
              <iframe
                key={`${targetInfo.id}:${reloadSeq}`}
                ref={iframeRef}
                src={targetInfo.url}
                title={`Live preview: ${targetInfo.id}`}
                onLoad={() => {
                  syncInnerIframe()
                  window.setTimeout(() => {
                    setFrameReady(true)
                    scanTreeRef.current()
                  }, 120)
                }}
                className={cn(
                  "size-full border-0 bg-background transition-opacity duration-100 motion-reduce:transition-none",
                  frameReady ? "opacity-100" : "opacity-0"
                )}
              />

              {view.xray &&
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

              {pickMode && (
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
                      selectNode(hit.id)
                      setPreview("panelTab", "structure")
                    }
                    setPickMode(false)
                  }}
                />
              )}

              {highlighted?.rect && (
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

            {/* Subtle floating canvas badge showing active target route, viewport width, and zoom. */}
            <div className="pointer-events-none absolute bottom-2.5 left-2.5 z-20 flex items-center gap-1.5 rounded-full border border-border/70 bg-popover/85 px-2.5 py-0.5 font-mono text-badge text-muted-foreground shadow-xs backdrop-blur-sm">
              <span className="font-medium text-foreground">
                /{targetInfo.id}
                {innerRoute === "/" ? "" : innerRoute}
              </span>
              <span>·</span>
              <span>{presetPx !== undefined ? `${presetPx}px` : "full"}</span>
              <span>·</span>
              <span>{Math.round(zoom * 100)}%</span>
            </div>
          </div>
        )}

        {/* Floating reopen trigger when the right toolkit island is hidden. */}
        {!toolkitOpen && (
          <div className="absolute top-0 right-0 z-30">
            <Toolbar.Floating label="Open toolkit">
              <Button variant="ghost" size="icon-sm" tip="Show Author toolkit" onClick={() => setToolkitOpen(true)}>
                <PanelRightOpenIcon />
              </Button>
            </Toolbar.Floating>
          </div>
        )}
      </section>

      {/* Right island: docked floating toolkit on wide panes, overlay drawer on narrow panes. */}
      {toolkitOpen && !narrowPane && toolkitIsland}
      {toolkitOpen && narrowPane && (
        <div className="absolute inset-0 z-40 flex justify-end bg-black/25 p-3 backdrop-blur-[1px]" onClick={() => setToolkitOpen(false)}>
          <div className="h-full" onClick={(e) => e.stopPropagation()}>
            {toolkitIsland}
          </div>
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>New surface</DialogTitle>
            <DialogDescription>Scaffolds a standalone surface package under .baba/surfaces/ and registers it in baba.json.</DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault()
              void handleCreate()
            }}
          >
            <label className="flex flex-col gap-1">
              <span className="text-meta font-medium text-foreground">Name (kebab-case)</span>
              <Input
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. review-queue"
                className="font-mono"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-meta font-medium text-foreground">Description</span>
              <Textarea
                rows={2}
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="What it does. Use when ..."
              />
            </label>
            {createError && (
              <p role="alert" className="text-meta text-destructive">
                {createError}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!newName.trim() || Boolean(view.busy)}>
                Create surface
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
