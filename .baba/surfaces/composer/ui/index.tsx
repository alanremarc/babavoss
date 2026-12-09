// Surface Composer — real surface runner, live React Fiber component tree inspector (frames, slots, kit primitives,
// and custom surface components), advanced layout pattern composer, and live Shell API (modals + notifications) tester.
// When loaded at `/sandbox`, renders `SandboxSurface` directly with zero outer composer chrome (no recursion).
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react"
import {
  BellIcon,
  BoxIcon,
  Columns2Icon,
  CrosshairIcon,
  FileTextIcon,
  FolderTreeIcon,
  FrameIcon,
  LayersIcon,
  LayoutGridIcon,
  LayoutPanelLeftIcon,
  ListIcon,
  MessageSquareWarningIcon,
  MonitorIcon,
  MoonIcon,
  PanelLeftIcon,
  PanelRightIcon,
  RefreshCwIcon,
  SlidersHorizontalIcon,
  SmartphoneIcon,
  SparklesIcon,
  SunIcon,
  SwatchBookIcon,
  TableIcon,
  WorkflowIcon,
} from "lucide-react"
import {
  Badge,
  Button,
  cn,
  Frame,
  Header,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sidebar,
  Switch,
  Toolbar,
} from "babavoss/kit/index.ts"
import { useConventions, useLive, useShell, useTab } from "babavoss/shell/ui/index.tsx"
import {
  ADVANCED_FEATURES,
  CONTENT_LAYOUTS,
  contentOf,
  frameOf,
  FRAMES,
  HEADER_SPEC,
  SIDEBAR_LAYOUTS,
  sidebarOf,
  SLOT_LABELS,
  TOOLBAR_SPEC,
  type AdvancedFeatureId,
  type ContentId,
  type FrameId,
  type LayoutSpec,
  type SidebarId,
  type SlotId,
} from "../src/recipes.ts"
import type { Model, PanelTab, PreviewMode, ShellEventEntry } from "../src/surface.ts"
import { findInspectedNode, inspectIframeTree, pickNodeAtPoint, summarizeTree, type ComponentKind, type InspectedNode } from "./fiber.ts"
import { SandboxSurface } from "./sandbox.tsx"

export const icon = <SwatchBookIcon aria-hidden />

type TargetInfo = { id: string; label: string; url: string; kind: "self" | "surface" }
type RootView = Omit<Model, "targets" | "shellEvents"> & { title: string; formula: string; slots: Record<string, string>; targets: TargetInfo[]; shellEvents?: ShellEventEntry[] }

const FRAME_ICONS: Record<FrameId, ComponentType<{ className?: string }>> = {
  split: LayoutPanelLeftIcon,
  canvas: WorkflowIcon,
  sheet: FileTextIcon,
}

const SIDEBAR_ICONS: Record<SidebarId, ComponentType<{ className?: string }>> = {
  tree: FolderTreeIcon,
  inspector: SlidersHorizontalIcon,
  list: ListIcon,
}

const CONTENT_ICONS: Record<ContentId, ComponentType<{ className?: string }>> = {
  prose: FileTextIcon,
  list: ListIcon,
  table: TableIcon,
  split: Columns2Icon,
  stage: FrameIcon,
  grid: LayoutGridIcon,
}

const KIND_BADGE: Record<ComponentKind, { label: string; cls: string }> = {
  frame: { label: "L1", cls: "bg-primary/15 text-primary" },
  slot: { label: "L2", cls: "bg-chart-2/15 text-foreground" },
  kit: { label: "Kit", cls: "bg-foreground/8 text-muted-foreground" },
  custom: { label: "Custom", cls: "bg-chart-3/20 text-foreground font-semibold" },
}

function focusedSpecOf(view: RootView): LayoutSpec {
  if (view.focusedSlot === "frame") return frameOf(view.frame)
  if (view.focusedSlot === "sidebar" || view.focusedSlot === "panel") return sidebarOf(view.sidebar)
  if (view.focusedSlot === "content") return contentOf(view.content)
  if (view.focusedSlot === "stage") return contentOf("stage")
  if (view.focusedSlot === "header") return HEADER_SPEC

  return TOOLBAR_SPEC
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
                    : "text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground",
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

function ComposerWorkbench() {
  const { view } = useLive<RootView>("/")
  const { address, call } = useTab()
  const { appearance, notify, confirm, modal, open, go } = useShell()
  const conventions = useConventions()

  const iframeRef = useRef<HTMLIFrameElement>(null)
  const [reloadSeq, setReloadSeq] = useState(0)
  const [liveNodes, setLiveNodes] = useState<InspectedNode[]>([])
  const [hoveredId, setHoveredId] = useState<string>()
  const [pickMode, setPickMode] = useState(false)
  const [treeFilter, setTreeFilter] = useState<"all" | "structure" | "custom">("structure")
  const [treeQuery, setTreeQuery] = useState("")
  const [innerRoute, setInnerRoute] = useState("/")
  const [localEvents, setLocalEvents] = useState<ShellEventEntry[]>([])
  const lastReportRef = useRef("")

  const pushShellEvent = useCallback(
    (kind: ShellEventEntry["kind"], source: string, text: string, outcome = "") => {
      setLocalEvents((cur) => [{ id: Date.now() + Math.random(), kind, source, detail: text, ...(outcome && { outcome }) }, ...cur].slice(0, 20))
      void call("/", "record_shell_event", { kind, source, detail: text, outcome }, { quiet: true }).catch(() => {})
    },
    [call],
  )

  const targetInfo = useMemo(() => {
    const list = view?.targets ?? []

    return list.find((t) => t.id === view?.target) ?? list[0] ?? { id: "sandbox", label: "Self (Advanced Sandbox)", url: "/_s/composer/sandbox", kind: "self" as const }
  }, [view?.target, view?.targets])

  const previewModeResolved = view?.previewMode && view.previewMode !== "inherit" ? view.previewMode : appearance.mode
  const previewSideResolved = view?.side ?? conventions.side

  // Push live preview appearance & conventions downward into the real running inner surface iframe.
  const syncInnerIframe = useCallback(() => {
    const win = iframeRef.current?.contentWindow

    if (!win) return
    win.postMessage(
      {
        babaBridge: 1,
        kind: "sync",
        address: targetInfo.kind === "self" ? "/composer/sandbox" : `/${targetInfo.id}`,
        surface: targetInfo.id,
        route: targetInfo.kind === "self" ? "/sandbox" : innerRoute,
        active: true,
        appearance: { ...appearance, mode: previewModeResolved },
        conventions: { ...conventions, mode: previewModeResolved, side: previewSideResolved },
      },
      window.location.origin,
    )
  }, [appearance, conventions, innerRoute, previewModeResolved, previewSideResolved, targetInfo])

  useEffect(() => {
    syncInnerIframe()
  }, [syncInnerIframe])

  // Bridge child messages from the previewed surface iframe up to the real Shell (modals, notifications, navigation).
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return
      const win = iframeRef.current?.contentWindow

      if (!win || event.source !== win || !event.data || typeof event.data !== "object") return
      const msg = event.data as { babaBridge?: number; kind?: string; [key: string]: unknown }

      if (msg.babaBridge !== 1) return
      if (msg.kind === "ready") {
        syncInnerIframe()
      } else if (msg.kind === "navigate" && typeof msg.route === "string") {
        setInnerRoute(msg.route)
      } else if (msg.kind === "notify" && msg.input && typeof msg.input === "object") {
        const input = msg.input as { title?: string; text: string; tone?: "info" | "success" | "warning" | "error"; from?: string; at?: string }

        notify(input)
        pushShellEvent("notify", targetInfo.id, `${input.title ? `${input.title}: ` : ""}${input.text}`, input.tone ?? "info")
      } else if (msg.kind === "confirm" && typeof msg.requestId === "string" && msg.options && typeof msg.options === "object") {
        const opts = msg.options as { title: string; description?: string; confirmLabel?: string; cancelLabel?: string; destructive?: boolean }

        void confirm(opts).then((confirmed) => {
          pushShellEvent("confirm", targetInfo.id, opts.title, confirmed ? "confirmed" : "cancelled")
          iframeRef.current?.contentWindow?.postMessage(
            { babaBridge: 1, kind: "confirm-result", requestId: msg.requestId, confirmed },
            window.location.origin,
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
  }, [confirm, go, notify, open, pushShellEvent, syncInnerIframe, targetInfo.id])

  // Continuously inspect the REAL mounted React Fiber tree inside the live preview iframe and publish quiet telemetry.
  const scanTree = useCallback(() => {
    const next = inspectIframeTree(iframeRef.current)

    if (!next.length) return
    setLiveNodes(next)

    const summary = summarizeTree(next)
    const summaryJson = JSON.stringify(summary)
    const treeJson = JSON.stringify(next)
    const signature = `${targetInfo.id}:${view?.viewport ?? "wide"}:${summaryJson}:${treeJson.length}`

    if (signature !== lastReportRef.current) {
      lastReportRef.current = signature
      void call("/", "report_tree", { summaryJson, treeJson }, { quiet: true }).catch(() => {})
    }
  }, [call, targetInfo.id, view?.viewport])

  useEffect(() => {
    setInnerRoute("/")
    lastReportRef.current = ""
    const timer = window.setInterval(scanTree, 750)

    return () => window.clearInterval(timer)
  }, [scanTree, targetInfo.id, reloadSeq])

  if (!view) return null

  const summary = useMemo(() => summarizeTree(liveNodes), [liveNodes])
  const filteredNodes = useMemo(() => filterTree(liveNodes, treeFilter, treeQuery), [liveNodes, treeFilter, treeQuery])
  const selectedNode = findInspectedNode(liveNodes, view.selectedNodeId)
  const hoveredNode = findInspectedNode(liveNodes, hoveredId)
  const highlighted = hoveredNode ?? selectedNode
  const frameSpec = frameOf(view.frame)
  const activeSpec = focusedSpecOf(view)

  const setFrame = (frame: FrameId) => void call("/", "set_frame", { frame })
  const setSlot = (slot: SlotId, layout: string) => void call("/", "set_slot", { slot, layout })
  const setFeature = (feature: AdvancedFeatureId, enabled: boolean) => void call("/", "set_feature", { feature, enabled })
  const setOption = (name: string, value: string) => void call("/", "set_option", { name, value })
  const selectNode = (nodeId: string) => void call("/", "select_node", { nodeId }, { quiet: true })

  const triggerToast = (tone: "info" | "success" | "warning" | "error", withLink = false) => {
    const text =
      tone === "error"
        ? "Action refused: speed must be 0..300"
        : tone === "warning"
          ? "Surface bundle took 310ms to rebuild"
          : tone === "success"
            ? `Verified ${targetInfo.id} at ${view.viewport} viewport`
            : `Live shell toast from ${targetInfo.id}`

    notify({
      title: `Shell ${tone}`,
      text,
      tone,
      from: targetInfo.id,
      ...(withLink && { at: address }),
    })
    pushShellEvent("notify", "composer", text, tone)
  }

  const triggerConfirm = async (destructive: boolean) => {
    const title = destructive ? `Delete ${targetInfo.id} draft?` : `Apply blueprint to ${targetInfo.id}?`
    const ok = await confirm({
      title,
      description: destructive
        ? "Shell-owned destructive confirmation modal. Notice shell shortcuts pause while open."
        : "Shell-owned confirmation dialog rendered at the Shell root so it escapes iframe clipping.",
      confirmLabel: destructive ? "Delete" : "Apply",
      destructive,
    })

    pushShellEvent("confirm", "composer", title, ok ? "confirmed" : "cancelled")
    notify({ text: `Confirm returned: ${ok ? "true" : "false"}`, tone: ok ? "success" : "info", from: "composer" })
  }

  const triggerCustomModal = () => {
    pushShellEvent("modal", "composer", "Custom shell modal opened", "open")
    modal({
      title: "Custom Shell Modal",
      description: "Rendered once at the Shell root above all tabs and iframes.",
      render: (close) => (
        <div className="flex flex-col gap-3">
          <div className="rounded-md border bg-muted/40 p-2.5 font-mono text-meta">
            <div>target: {targetInfo.id}</div>
            <div>viewport: {view.viewport}</div>
            <div>mounted components: {summary.total} ({summary.custom} custom)</div>
          </div>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="outline" onClick={close}>
              Dismiss
            </Button>
          </div>
        </div>
      ),
      onClose: () => pushShellEvent("modal", "composer", "Custom shell modal closed", "closed"),
    })
  }

  const events = localEvents.length ? localEvents : (view.shellEvents ?? [])

  const composerPanel = (
    <Sidebar.Tabs
      label="Composer inspector tabs"
      value={view.panelTab}
      onChange={(next) => setOption("panelTab", next as PanelTab)}
      tabs={[
        { id: "tree", label: "Tree", icon: <LayersIcon aria-hidden />, badge: summary.custom || undefined },
        { id: "compose", label: "Compose", icon: <SlidersHorizontalIcon aria-hidden /> },
        { id: "shell", label: "Shell", icon: <BellIcon aria-hidden />, badge: events.length || undefined },
      ]}
    >
      {view.panelTab === "tree" && (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 flex-col gap-1.5 border-b border-border/70 p-2">
            <div className="flex items-center justify-between gap-1 text-badge text-muted-foreground">
              <span className="font-mono tabular-nums">
                {summary.frames} L1 · {summary.slots} L2 · {summary.custom} Custom · {summary.kit} Kit
              </span>
              <Button variant="ghost" size="icon-xs" tip="Rescan live component tree" onClick={scanTree}>
                <RefreshCwIcon />
              </Button>
            </div>
            <Input
              value={treeQuery}
              onChange={(e) => setTreeQuery(e.target.value)}
              placeholder="Filter components…"
              className="h-6 text-meta"
            />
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
              <div className="p-3 text-meta text-muted-foreground">Waiting for live surface mount…</div>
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

      {view.panelTab === "compose" && (
        <div className="flex flex-col">
          {targetInfo.kind !== "self" && (
            <div className="border-b border-border/70 bg-foreground/[0.03] px-2.5 py-2 text-meta text-muted-foreground">
              Blueprint controls drive <strong className="text-foreground">Self (Advanced Sandbox)</strong>.{" "}
              <button type="button" className="font-medium text-primary hover:underline" onClick={() => void call("/", "select_target", { target: "sandbox" })}>
                Switch to Sandbox
              </button>
            </div>
          )}

          <Sidebar.Section title="Level 1 · Frame" storageKey="composer.level1">
            <div className="grid grid-cols-3 gap-1">
              {FRAMES.map((f) => {
                const Icon = FRAME_ICONS[f.id]
                const active = view.frame === f.id

                return (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setFrame(f.id)
                      setOption("focusedSlot", "frame")
                    }}
                    className={cn(
                      "flex flex-col items-center gap-1 rounded-md border px-2 py-1.5 text-meta transition-colors outline-none",
                      active
                        ? "border-primary/40 bg-primary/10 font-medium text-foreground"
                        : "border-transparent bg-foreground/[0.04] text-muted-foreground hover:bg-foreground/[0.08] hover:text-foreground",
                    )}
                  >
                    <Icon aria-hidden className="size-3.5" />
                    <span>{f.title}</span>
                  </button>
                )
              })}
            </div>
          </Sidebar.Section>

          <Sidebar.Section title="Level 2 · Slots" storageKey="composer.level2">
            <div className="flex flex-col gap-1">
              {frameSpec.slots.map((slot) => {
                const selected = view.focusedSlot === slot

                return (
                  <button
                    key={slot}
                    type="button"
                    aria-current={selected ? "true" : undefined}
                    onClick={() => setOption("focusedSlot", slot)}
                    className={cn(
                      "flex h-7 items-center justify-between gap-2 rounded-md px-2 text-start text-meta transition-colors outline-none",
                      selected ? "bg-foreground/[0.08] font-medium text-foreground" : "text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground",
                    )}
                  >
                    <span className="font-mono">{SLOT_LABELS[slot]}</span>
                    <span className="truncate font-mono text-badge text-muted-foreground">{view.slots[slot]}</span>
                  </button>
                )
              })}
            </div>

            {(view.focusedSlot === "sidebar" || view.focusedSlot === "panel") && (
              <div className="mt-1 grid grid-cols-3 gap-1 border-t border-border/60 pt-2">
                {SIDEBAR_LAYOUTS.map((s) => {
                  const Icon = SIDEBAR_ICONS[s.id]
                  const active = view.sidebar === s.id

                  return (
                    <button
                      key={s.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSlot(view.focusedSlot as SlotId, s.id)}
                      className={cn(
                        "flex flex-col items-center gap-1 rounded-md border px-1.5 py-1.5 text-meta transition-colors outline-none",
                        active
                          ? "border-primary/40 bg-primary/10 font-medium text-foreground"
                          : "border-transparent bg-foreground/[0.04] text-muted-foreground hover:bg-foreground/[0.08] hover:text-foreground",
                      )}
                    >
                      <Icon aria-hidden className="size-3.5" />
                      <span>{s.title}</span>
                    </button>
                  )
                })}
              </div>
            )}

            {view.focusedSlot === "content" && (
              <div className="mt-1 grid grid-cols-2 gap-1 border-t border-border/60 pt-2">
                {CONTENT_LAYOUTS.map((c) => {
                  const Icon = CONTENT_ICONS[c.id]
                  const active = view.content === c.id

                  return (
                    <button
                      key={c.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSlot("content", c.id)}
                      className={cn(
                        "flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-meta transition-colors outline-none",
                        active
                          ? "border-primary/40 bg-primary/10 font-medium text-foreground"
                          : "border-transparent bg-foreground/[0.04] text-muted-foreground hover:bg-foreground/[0.08] hover:text-foreground",
                      )}
                    >
                      <Icon aria-hidden className="size-glyph shrink-0" />
                      <span className="truncate">{c.title}</span>
                    </button>
                  )
                })}
              </div>
            )}

            {view.focusedSlot === "header" && (
              <div className="mt-1 border-t border-border/60 pt-2">
                <Sidebar.Field label="Sub-page breadcrumb">
                  <Switch checked={view.headerDrill} onCheckedChange={(next) => setOption("headerDrill", String(next))} />
                </Sidebar.Field>
              </div>
            )}

            {view.focusedSlot === "toolbar" && (
              <div className="mt-1 border-t border-border/60 pt-2">
                <Sidebar.Field label="Selection actions">
                  <Switch checked={view.toolbarSelected} onCheckedChange={(next) => setOption("toolbarSelected", String(next))} />
                </Sidebar.Field>
              </div>
            )}

            {view.focusedSlot === "stage" && (
              <div className="mt-1 flex items-center gap-1.5 border-t border-border/60 pt-2 text-meta text-muted-foreground">
                <SparklesIcon aria-hidden className="size-glyph shrink-0 text-primary" />
                <span>Fixed to <code className="font-mono text-foreground">content/stage</code>.</span>
              </div>
            )}
          </Sidebar.Section>

          <Sidebar.Section title="Advanced Patterns" storageKey="composer.advanced">
            {ADVANCED_FEATURES.map((feat) => (
              <Sidebar.Field key={feat.id} label={feat.title} tip={feat.summary}>
                <Switch checked={view.features[feat.id]} onCheckedChange={(next) => setFeature(feat.id, next)} />
              </Sidebar.Field>
            ))}
          </Sidebar.Section>

          <Sidebar.Section title={activeSpec.key} storageKey="composer.contract" defaultOpen={false}>
            <div className="flex flex-col gap-2 text-meta">
              <div className="font-mono text-badge text-primary">{activeSpec.symbol}</div>
              <p className="leading-relaxed text-muted-foreground">
                <strong className="text-foreground">Good at:</strong> {activeSpec.goodAt}
              </p>
              <p className="leading-relaxed text-muted-foreground">
                <strong className="text-foreground">Contract:</strong> {activeSpec.contract}
              </p>
            </div>
          </Sidebar.Section>
        </div>
      )}

      {view.panelTab === "shell" && (
        <div className="flex flex-col">
          <Sidebar.Section title="Shell Notifications">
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

          <Sidebar.Section title="Shell Modals">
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

          <Sidebar.Section title={`Live Event Log (${events.length})`}>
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
              <p className="text-meta text-muted-foreground">Trigger a notification or modal here or inside the running surface to inspect shell behavior.</p>
            )}
          </Sidebar.Section>
        </div>
      )}
    </Sidebar.Tabs>
  )

  return (
    <Frame.Split
      id="composer"
      below={720}
      side="right"
      defaultSize="30%"
      minSize="22%"
      maxSize="44%"
      sidebarLabel="Surface Composer Inspector"
      sidebarTitle="Composer"
      sidebar={composerPanel}
      headerLabel="Surface Composer"
      headerNav={
        <div className="flex min-w-0 items-center gap-1.5">
          <Select value={targetInfo.id} onValueChange={(next) => void call("/", "select_target", { target: next })}>
            <SelectTrigger size="sm" className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(view.targets ?? []).map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="hidden truncate font-mono text-badge text-muted-foreground md:inline">
            {targetInfo.kind === "self" ? view.formula : innerRoute}
          </span>
        </div>
      }
      headerTools={
        <>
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
              { id: "wide", label: "Wide viewport", icon: <MonitorIcon aria-hidden /> },
              { id: "narrow", label: "Narrow sidekick (420px)", icon: <SmartphoneIcon aria-hidden /> },
            ]}
            value={view.viewport}
            set={(v) => setOption("viewport", v)}
          />
          <Header.Segments
            label="Preview sidebar side"
            options={[
              { id: "left", label: "Sidebar left", icon: <PanelLeftIcon aria-hidden /> },
              { id: "right", label: "Sidebar right", icon: <PanelRightIcon aria-hidden /> },
            ]}
            value={view.side}
            set={(s) => setOption("side", s)}
          />
          <Header.Segments
            label="Preview color mode"
            options={[
              { id: "inherit", label: "Inherit shell mode", icon: <SparklesIcon aria-hidden /> },
              { id: "light", label: "Light mode", icon: <SunIcon aria-hidden /> },
              { id: "dark", label: "Dark mode", icon: <MoonIcon aria-hidden /> },
            ]}
            value={view.previewMode}
            set={(m) => setOption("previewMode", m as PreviewMode)}
          />
          <Toolbar.Divider />
          <Header.Copy uri={targetInfo.kind === "self" ? address : `${address}/tree`} />
        </>
      }
    >
      <div className="flex min-h-0 flex-1 items-stretch justify-center overflow-hidden bg-foreground/[0.02] p-3 sm:p-4">
        <div
          className={cn(
            "relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-background shadow-xs transition-[max-width] duration-150 motion-reduce:transition-none",
            view.viewport === "narrow" ? "max-w-[420px]" : "max-w-full",
          )}
        >
          <iframe
            key={`${targetInfo.id}:${reloadSeq}`}
            ref={iframeRef}
            src={targetInfo.url}
            title={`Live preview: ${targetInfo.label}`}
            onLoad={() => {
              syncInnerIframe()
              window.setTimeout(scanTree, 120)
            }}
            className="size-full min-h-0 flex-1 border-0 bg-background"
          />

          {/* Interactive pick-mode overlay captures clicks on the live running surface to select any component. */}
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
                  setOption("panelTab", "tree")
                }
                setPickMode(false)
              }}
            />
          )}

          {/* Figma/DevTools-style live component bounding-box highlight overlay. */}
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
    </Frame.Split>
  )
}

export default function Composer() {
  const { route } = useTab()
  const isSandbox = route === "/sandbox" || (typeof location !== "undefined" && location.pathname.endsWith("/sandbox"))

  return isSandbox ? <SandboxSurface /> : <ComposerWorkbench />
}
