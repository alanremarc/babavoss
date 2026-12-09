// Built-in Author UI: create or delete project surfaces, preview any real surface in the project at 420px / 720px /
// full width with optional X-Ray layout outlines, inspect its live mounted React component tree (L1 Frames, L2 Slots,
// Kit primitives, and Custom components), view its live actions/facts JSON, and test Shell notifications & modals.
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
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
  PanelRightIcon,
  PlusIcon,
  RefreshCwIcon,
  ScanIcon,
  SmartphoneIcon,
  SparklesIcon,
  SunIcon,
  SwatchBookIcon,
  TabletIcon,
  Trash2Icon,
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
  Frame,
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

const KIND_BADGE: Record<ComponentKind, { label: string; cls: string; border: string }> = {
  frame: { label: "L1", cls: "bg-primary/15 text-primary", border: "border-primary/70" },
  slot: { label: "L2", cls: "bg-chart-2/15 text-foreground", border: "border-chart-2/70" },
  kit: { label: "Kit", cls: "bg-foreground/8 text-muted-foreground", border: "border-muted-foreground/40" },
  custom: { label: "Custom", cls: "bg-chart-3/20 text-foreground font-semibold", border: "border-chart-3/80" },
}

const VIEWPORT_MAX_W: Record<ViewportSize, string> = {
  narrow: "max-w-[420px]",
  medium: "max-w-[720px]",
  wide: "max-w-full",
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
                "flex h-6 w-full items-center gap-1.5 pr-2 text-start text-meta transition-colors outline-none",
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

  const iframeRef = useRef<HTMLIFrameElement>(null)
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

  const inspectorPanel = (
    <Sidebar.Tabs
      label="Surface Inspector tabs"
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
          <div className="flex shrink-0 flex-col gap-1.5 border-b border-border/70 p-2">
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
                {targetInfo ? `Mounting ${targetInfo.id}…` : "Create or select a surface to inspect its component tree."}
              </div>
            )}
          </div>

          {selectedNode && (
            <div className="shrink-0 border-t border-border bg-background/60 p-2.5 text-meta">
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
                <div className="font-mono text-badge text-foreground">{targetInfo.source}</div>
                <div className="font-mono text-badge text-muted-foreground">route: {innerRoute}</div>
                {targetInfo.description && <p className="pt-0.5 leading-relaxed text-muted-foreground">{targetInfo.description}</p>}
              </div>
            </Sidebar.Section>
          )}

          <Sidebar.Section title={`Offered Handles (${targetHandles.length})`}>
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
  )

  return (
    <>
      <Frame.Split
        id="author"
        below={720}
        side="right"
        defaultSize="30%"
        minSize="22%"
        maxSize="44%"
        sidebarLabel="Surface Inspector"
        sidebarTitle="Inspector"
        sidebar={inspectorPanel}
        headerLabel="Surface Author"
        headerNav={
          <div className="flex min-w-0 items-center gap-1.5">
            {targets.length > 0 ? (
              <Select value={targetInfo?.id ?? ""} onValueChange={(next) => void call("/", "select_target", { target: next })}>
                <SelectTrigger size="sm" className="w-40">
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
              <Header.Title>Author</Header.Title>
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
            {targetInfo && (
              <span className="hidden truncate font-mono text-badge text-muted-foreground md:inline">
                {targetInfo.id}
                {innerRoute === "/" ? "" : innerRoute}
              </span>
            )}
          </div>
        }
        headerTools={
          <>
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
              tip={pickMode ? "Cancel component picker" : "Pick component in live surface"}
              aria-pressed={pickMode}
              onClick={() => setPickMode((was) => !was)}
            >
              <CrosshairIcon />
            </Button>
            <Button variant="ghost" size="icon-sm" tip="Reload live surface" onClick={() => setReloadSeq((n) => n + 1)}>
              <RefreshCwIcon />
            </Button>
            <Toolbar.Divider />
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
            <Toolbar.Divider />
            <Header.Copy uri={targetInfo ? `/${targetInfo.id}${innerRoute === "/" ? "" : innerRoute}` : address} />
          </>
        }
      >
        {!targetInfo ? (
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
        ) : (
          <div className="flex min-h-0 flex-1 items-stretch justify-center overflow-hidden bg-foreground/[0.02] p-3 sm:p-4">
            <div
              className={cn(
                "relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-background shadow-xs transition-[max-width] duration-150 motion-reduce:transition-none",
                VIEWPORT_MAX_W[view.viewport]
              )}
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
                    scanTree()
                  }, 120)
                }}
                className={cn(
                  "size-full min-h-0 flex-1 border-0 bg-background transition-opacity duration-100 motion-reduce:transition-none",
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
                    const hit = pickNodeAtPoint(liveNodes, e.clientX - rect.left, e.clientY - rect.top)

                    setHoveredId(hit?.id)
                  }}
                  onMouseLeave={() => setHoveredId(undefined)}
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect()
                    const hit = pickNodeAtPoint(liveNodes, e.clientX - rect.left, e.clientY - rect.top)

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
          </div>
        )}
      </Frame.Split>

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
    </>
  )
}
