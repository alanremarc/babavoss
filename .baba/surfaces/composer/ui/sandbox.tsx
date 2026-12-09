// Non-recursive live self-preview surface (`/sandbox`) hosted by Composer itself so you can exercise every Level 1
// Frame, Level 2 Slot, and Advanced Layout Pattern (multi-tab sidebar, file/view menus, nested contextual toolbars,
// right-click context menus, real Shell confirm/modal/notify API calls, and surface-specific custom components) as a
// real running surface — inspected live by the outer Composer's React Fiber tree inspector.
import { useState, type ReactNode } from "react"
import {
  BellIcon,
  CheckCircle2Icon,
  ChevronRightIcon,
  Code2Icon,
  CopyIcon,
  CopyPlusIcon,
  EyeIcon,
  FileCode2Icon,
  FileTextIcon,
  FolderTreeIcon,
  Grid3x3Icon,
  HandIcon,
  ListIcon,
  Maximize2Icon,
  MousePointer2Icon,
  PlusIcon,
  RotateCcwIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
  Trash2Icon,
} from "lucide-react"
import {
  Button,
  Checkbox,
  cn,
  Content,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
  createStore,
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  Frame,
  Header,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sidebar,
  Slider,
  Switch,
  Toolbar,
} from "babavoss/kit/index.ts"
import { useConventions, useLive, useShell, useTab } from "babavoss/shell/ui/index.tsx"
import type { AdvancedFeatureId, ContentId, FrameId, SidebarId } from "../src/recipes.ts"

type SandboxView = {
  title: string
  frame: FrameId
  sidebar: SidebarId
  content: ContentId
  features: Record<AdvancedFeatureId, boolean>
  headerDrill: boolean
  toolbarSelected: boolean
  side: "left" | "right"
}

type PipelineNode = {
  id: string
  group: "edge" | "core"
  title: string
  kind: "http" | "token" | "actor" | "disk"
  status: "ok" | "warn" | "neutral"
  timeoutMs: number
  workers: number
  retries: number
  enabled: boolean
  x: number
  y: number
}

const INITIAL_NODES: PipelineNode[] = [
  { id: "gateway", group: "edge", title: "Gateway", kind: "http", status: "ok", timeoutMs: 1500, workers: 8, retries: 2, enabled: true, x: 28, y: 88 },
  { id: "auth", group: "edge", title: "Auth", kind: "token", status: "ok", timeoutMs: 800, workers: 8, retries: 1, enabled: true, x: 196, y: 36 },
  { id: "runtime", group: "core", title: "Runtime", kind: "actor", status: "ok", timeoutMs: 1000, workers: 16, retries: 0, enabled: true, x: 196, y: 152 },
  { id: "store", group: "core", title: "Prefs Store", kind: "disk", status: "warn", timeoutMs: 500, workers: 4, retries: 0, enabled: true, x: 376, y: 88 },
]

const EDGES: readonly { from: string; to: string }[] = [
  { from: "gateway", to: "auth" },
  { from: "gateway", to: "runtime" },
  { from: "auth", to: "runtime" },
  { from: "runtime", to: "store" },
]

const VARIANTS = [
  { id: "aurora", name: "Aurora", tag: "16ms", tint: "from-primary/20 via-chart-2/15 to-transparent" },
  { id: "metaballs", name: "Metaballs", tag: "12ms", tint: "from-chart-3/25 via-primary/10 to-transparent" },
  { id: "plasma", name: "Warped Plasma", tag: "19ms", tint: "from-chart-4/25 via-chart-1/10 to-transparent" },
  { id: "caustics", name: "Caustics", tag: "14ms", tint: "from-chart-2/25 via-chart-5/10 to-transparent" },
]

const useSandboxStore = createStore({
  nodes: INITIAL_NODES,
  selectedId: "runtime",
  sidebarTab: "tree" as "tree" | "list" | "inspector",
  query: "",
  tool: "select" as "select" | "pan",
  showGrid: true,
  snapGrid: false,
  zoom: 100,
  pickedVariant: "aurora",
})

/** Wraps an element with a real right-click ContextMenu when `enabled` is true. */
function NodeContextMenu({
  node,
  enabled,
  onDuplicate,
  onDelete,
  children,
}: {
  node: PipelineNode
  enabled: boolean
  onDuplicate: () => void
  onDelete: () => void
  children: ReactNode
}) {
  const { notify } = useShell()
  const { address } = useTab()

  if (!enabled) return <>{children}</>

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem onSelect={() => useSandboxStore.set({ selectedId: node.id, sidebarTab: "inspector" })}>
          <SlidersHorizontalIcon />
          Inspect {node.title}
        </ContextMenuItem>
        <ContextMenuItem onSelect={onDuplicate}>
          <CopyPlusIcon />
          Duplicate
          <ContextMenuShortcut>⌘D</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem
          onSelect={() => {
            void navigator.clipboard?.writeText(`${address}/nodes/${node.id}`).catch(() => {})
            notify({ title: "Copied URI", text: `${address}/nodes/${node.id}`, tone: "info" })
          }}
        >
          <CopyIcon />
          Copy resource URI
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => notify({ title: node.title, text: `${node.kind} · ${node.workers} workers · ${node.timeoutMs}ms`, tone: "success" })}>
          <BellIcon />
          Send test notification
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem variant="destructive" onSelect={onDelete}>
          <Trash2Icon />
          Delete node…
          <ContextMenuShortcut>⌫</ContextMenuShortcut>
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}

/** Custom component: contextual property inspector slotted into Sidebar. */
function NodeInspector({
  node,
  onUpdate,
}: {
  node: PipelineNode
  onUpdate: (patch: Partial<PipelineNode>) => void
}) {
  const { notify, confirm } = useShell()
  const [draftTimeout, setDraftTimeout] = useState(node.timeoutMs)

  return (
    <div className="flex flex-col">
      <Sidebar.Section title="Identity">
        <Sidebar.Field label="Active">
          <Switch checked={node.enabled} onCheckedChange={(enabled) => onUpdate({ enabled })} />
        </Sidebar.Field>
        <Sidebar.Field label="Kind">
          <Select value={node.kind} onValueChange={(kind) => onUpdate({ kind: kind as PipelineNode["kind"] })}>
            <SelectTrigger size="sm" className="w-24">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="http">http</SelectItem>
              <SelectItem value="token">token</SelectItem>
              <SelectItem value="actor">actor</SelectItem>
              <SelectItem value="disk">disk</SelectItem>
            </SelectContent>
          </Select>
        </Sidebar.Field>
      </Sidebar.Section>
      <Sidebar.Section title="Execution">
        <div className="grid grid-cols-2 gap-1.5">
          <Sidebar.Scrub
            label="W"
            tip="Worker count"
            value={node.workers}
            min={1}
            max={64}
            onChange={(workers) => onUpdate({ workers })}
            onCommit={(workers) => notify({ text: `${node.title}: ${workers} workers`, tone: "info" })}
          />
          <Sidebar.Scrub
            label="R"
            tip="Max retries"
            value={node.retries}
            min={0}
            max={10}
            onChange={(retries) => onUpdate({ retries })}
            onCommit={(retries) => notify({ text: `${node.title}: ${retries} retries`, tone: "info" })}
          />
        </div>
        <Sidebar.Field label={`Timeout (${draftTimeout}ms)`} stacked modified={node.timeoutMs !== 1000} onReset={() => { setDraftTimeout(1000); onUpdate({ timeoutMs: 1000 }) }}>
          <Slider
            min={100}
            max={3000}
            step={50}
            value={[draftTimeout]}
            onValueChange={([v]) => setDraftTimeout(v ?? node.timeoutMs)}
            onValueCommit={([v]) => {
              const next = v ?? node.timeoutMs

              onUpdate({ timeoutMs: next })
              notify({ text: `${node.title} timeout set to ${next}ms`, tone: "success" })
            }}
          />
        </Sidebar.Field>
      </Sidebar.Section>
      <Sidebar.Section title="Shell Actions">
        <div className="flex flex-wrap gap-1.5">
          <Button
            size="xs"
            variant="outline"
            onClick={() => notify({ title: node.title, text: `Healthy (${node.workers} workers)`, tone: "success" })}
          >
            Notify
          </Button>
          <Button
            size="xs"
            variant="destructive"
            onClick={async () => {
              const ok = await confirm({
                title: `Reset ${node.title}?`,
                description: "Restores default execution parameters for this node.",
                confirmLabel: "Reset",
                destructive: true,
              })

              if (ok) {
                setDraftTimeout(1000)
                onUpdate({ timeoutMs: 1000, workers: 8, retries: 1 })
                notify({ text: `Reset ${node.title}`, tone: "info" })
              }
            }}
          >
            Confirm modal
          </Button>
        </div>
      </Sidebar.Section>
    </div>
  )
}

/** Custom component: interactive node graph stage with nested contextual floating toolbar and context menus. */
function PipelineStage({
  nodes,
  selectedId,
  contextMenuEnabled,
  nestedToolbarEnabled,
  onSelect,
  onDuplicate,
  onDelete,
}: {
  nodes: readonly PipelineNode[]
  selectedId: string
  contextMenuEnabled: boolean
  nestedToolbarEnabled: boolean
  onSelect: (id: string) => void
  onDuplicate: (node: PipelineNode) => void
  onDelete: (node: PipelineNode) => void
}) {
  const tool = useSandboxStore((s) => s.tool)
  const showGrid = useSandboxStore((s) => s.showGrid)
  const zoom = useSandboxStore((s) => s.zoom)

  return (
    <Content.Stage label="Pipeline stage">
      <div
        className="relative h-full w-full overflow-hidden select-none"
        style={
          showGrid
            ? {
                backgroundImage: "radial-gradient(circle, var(--border) 1px, transparent 1px)",
                backgroundSize: `${Math.round(20 * (zoom / 100))}px ${Math.round(20 * (zoom / 100))}px`,
              }
            : undefined
        }
      >
        <div className="relative h-full w-full origin-top-left" style={{ transform: `scale(${zoom / 100})` }}>
          <svg aria-hidden className="pointer-events-none absolute inset-0 size-full overflow-visible">
            {EDGES.map((edge) => {
              const from = nodes.find((n) => n.id === edge.from)
              const to = nodes.find((n) => n.id === edge.to)

              if (!from || !to) return null
              const x1 = from.x + 128
              const y1 = from.y + 24
              const x2 = to.x
              const y2 = to.y + 24
              const mid = (x1 + x2) / 2
              const hot = from.id === selectedId || to.id === selectedId

              return (
                <path
                  key={`${edge.from}-${edge.to}`}
                  d={`M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`}
                  fill="none"
                  stroke={hot ? "var(--primary)" : "var(--border)"}
                  strokeWidth={hot ? 1.5 : 1}
                />
              )
            })}
          </svg>
          {nodes.map((node) => {
            const selected = node.id === selectedId

            return (
              <NodeContextMenu
                key={node.id}
                node={node}
                enabled={contextMenuEnabled}
                onDuplicate={() => onDuplicate(node)}
                onDelete={() => onDelete(node)}
              >
                <button
                  type="button"
                  onClick={() => onSelect(node.id)}
                  style={{ left: node.x, top: node.y }}
                  className={cn(
                    "absolute flex h-12 w-32 flex-col justify-center rounded-lg border px-2.5 text-start transition-colors outline-none",
                    selected ? "border-primary bg-popover shadow-sm ring-1 ring-primary/30" : "border-border bg-background/95 hover:border-foreground/30",
                    !node.enabled && "opacity-55",
                  )}
                >
                  <span className="flex items-center gap-1.5 text-body font-medium text-foreground">
                    <span
                      aria-hidden
                      className={cn("size-1.5 shrink-0 rounded-full", node.status === "ok" ? "bg-success" : node.status === "warn" ? "bg-warning" : "bg-muted-foreground/45")}
                    />
                    <span className="truncate">{node.title}</span>
                  </span>
                  <span className="font-mono text-badge text-muted-foreground tabular-nums">
                    {node.kind} · {node.timeoutMs}ms
                  </span>
                </button>
              </NodeContextMenu>
            )
          })}
        </div>

        {/* Nested pane-scoped contextual toolbar (inside Content.Stage, never a stacked full-width bar). */}
        {nestedToolbarEnabled && (
          <div className="pointer-events-none absolute inset-x-3 bottom-3 z-20 flex justify-center">
            <Toolbar.Floating label="Stage tools" className="pointer-events-auto">
              <Button
                variant={tool === "select" ? "secondary" : "ghost"}
                size="icon-sm"
                tip="Select tool"
                onClick={() => useSandboxStore.set({ tool: "select" })}
              >
                <MousePointer2Icon />
              </Button>
              <Button
                variant={tool === "pan" ? "secondary" : "ghost"}
                size="icon-sm"
                tip="Pan tool"
                onClick={() => useSandboxStore.set({ tool: "pan" })}
              >
                <HandIcon />
              </Button>
              <Toolbar.Divider />
              <Button
                variant={showGrid ? "secondary" : "ghost"}
                size="icon-sm"
                tip="Toggle dot grid"
                onClick={() => useSandboxStore.set({ showGrid: !showGrid })}
              >
                <Grid3x3Icon />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                tip="Reset zoom (100%)"
                onClick={() => useSandboxStore.set({ zoom: 100 })}
              >
                <Maximize2Icon />
              </Button>
              <span className="px-1 font-mono text-meta text-muted-foreground tabular-nums">{zoom}%</span>
            </Toolbar.Floating>
          </div>
        )}
      </div>
    </Content.Stage>
  )
}

/** Custom component: narrow-safe sortable multi-column table. */
function MetricsTable({
  nodes,
  selectedId,
  onSelect,
}: {
  nodes: readonly PipelineNode[]
  selectedId: string
  onSelect: (id: string) => void
}) {
  return (
    <Content.Table
      rows={nodes}
      rowKey={(n) => n.id}
      activeKey={selectedId}
      onSelect={(n) => onSelect(n.id)}
      defaultSort={{ id: "timeout", dir: "desc" }}
      columns={[
        {
          id: "title",
          header: "Node",
          priority: "primary",
          sortValue: (n) => n.title,
          cell: (n) => (
            <span className="inline-flex items-center gap-1.5 font-medium">
              <span aria-hidden className={cn("size-1.5 rounded-full", n.status === "ok" ? "bg-success" : "bg-warning")} />
              {n.title}
            </span>
          ),
        },
        { id: "kind", header: "Kind", priority: "secondary", mono: true, sortValue: (n) => n.kind, cell: (n) => n.kind },
        { id: "workers", header: "Workers", priority: "secondary", align: "right", mono: true, sortValue: (n) => n.workers, cell: (n) => n.workers },
        { id: "timeout", header: "Timeout", priority: "primary", align: "right", mono: true, sortValue: (n) => n.timeoutMs, cell: (n) => `${n.timeoutMs}ms` },
      ]}
    />
  )
}

/** Custom component: hairline list feed with right-click context menu. */
function CheckFeed({
  nodes,
  selectedId,
  contextMenuEnabled,
  onSelect,
  onDuplicate,
  onDelete,
}: {
  nodes: readonly PipelineNode[]
  selectedId: string
  contextMenuEnabled: boolean
  onSelect: (id: string) => void
  onDuplicate: (node: PipelineNode) => void
  onDelete: (node: PipelineNode) => void
}) {
  return (
    <Content.List>
      {nodes.map((node) => (
        <NodeContextMenu
          key={node.id}
          node={node}
          enabled={contextMenuEnabled}
          onDuplicate={() => onDuplicate(node)}
          onDelete={() => onDelete(node)}
        >
          <div>
            <Content.Row
              leading={<CheckCircle2Icon aria-hidden className={cn("size-glyph", node.status === "ok" ? "text-success" : "text-warning")} />}
              title={node.title}
              subtitle={`${node.kind} · ${node.workers} workers · ${node.retries} retries`}
              meta={`${node.timeoutMs}ms`}
              active={node.id === selectedId}
              drill
              onClick={() => onSelect(node.id)}
            />
          </div>
        </NodeContextMenu>
      ))}
    </Content.List>
  )
}

/** Custom component: measured prose view for a selected node. */
function ArtifactProse({ node, drilled, onDrill }: { node: PipelineNode; drilled: boolean; onDrill: (next: boolean) => void }) {
  const { notify } = useShell()

  return (
    <Content.Prose
      title={drilled ? `${node.title} · Runtime trace` : node.title}
      aside={node.kind}
      meta={drilled ? "Sub-page view — click parent breadcrumb in the header to return." : "Right-click nodes or use File menu to test shell modals and notifications."}
    >
      <div className="divide-y divide-border/60 border-t border-b">
        {[
          ["Status", node.enabled ? node.status : "paused"],
          ["Timeout", `${node.timeoutMs}ms`],
          ["Concurrency", `${node.workers} workers`],
          ["Retries", String(node.retries)],
        ].map(([k, v]) => (
          <div key={k} className="flex items-center justify-between gap-4 py-2 text-body">
            <span className="text-muted-foreground">{k}</span>
            <span className="font-mono text-meta text-foreground tabular-nums">{v}</span>
          </div>
        ))}
        {!drilled && (
          <button
            type="button"
            onClick={() => onDrill(true)}
            className="flex w-full items-center justify-between gap-4 py-2 text-start text-body hover:text-foreground"
          >
            <span className="text-muted-foreground">Sub-page</span>
            <span className="inline-flex items-center gap-1 font-mono text-meta text-foreground">
              Open trace details
              <ChevronRightIcon aria-hidden className="size-glyph text-muted-foreground" />
            </span>
          </button>
        )}
      </div>
      <div className="flex flex-wrap gap-2 pt-1">
        <Button size="sm" variant="outline" onClick={() => notify({ title: node.title, text: "Saved configuration snapshot", tone: "success" })}>
          Trigger toast
        </Button>
      </div>
    </Content.Prose>
  )
}

/** Custom component: responsive visual variant grid. */
function VariantGallery() {
  const picked = useSandboxStore((s) => s.pickedVariant)

  return (
    <Content.Grid minItemWidth="11rem">
      {VARIANTS.map((v) => (
        <button
          key={v.id}
          type="button"
          onClick={() => useSandboxStore.set({ pickedVariant: v.id })}
          className={cn(
            "flex flex-col overflow-hidden rounded-lg border text-start transition-colors outline-none",
            picked === v.id ? "border-primary ring-1 ring-primary/30" : "border-border hover:border-foreground/30",
          )}
        >
          <div className={cn("h-20 w-full bg-gradient-to-br bg-sidebar", v.tint)} />
          <div className="flex items-center justify-between gap-2 border-t bg-background px-2.5 py-1.5">
            <span className="truncate text-body font-medium text-foreground">{v.name}</span>
            <span className="font-mono text-meta text-muted-foreground tabular-nums">{v.tag}</span>
          </div>
        </button>
      ))}
    </Content.Grid>
  )
}

/** Non-recursive live surface rendered inside `/_s/composer/sandbox`. */
export function SandboxSurface() {
  const { view } = useLive<SandboxView>("/sandbox")
  const { address, call } = useTab()
  const { side: conventionSide } = useConventions()
  const { notify, confirm, modal } = useShell()
  const nodes = useSandboxStore((s) => s.nodes)
  const selectedId = useSandboxStore((s) => s.selectedId)
  const sidebarTab = useSandboxStore((s) => s.sidebarTab)
  const query = useSandboxStore((s) => s.query)
  const showGrid = useSandboxStore((s) => s.showGrid)
  const snapGrid = useSandboxStore((s) => s.snapGrid)

  if (!view) return null

  const activeNode = nodes.find((n) => n.id === selectedId) ?? nodes[0]!
  const side = conventionSide

  const updateNode = (id: string, patch: Partial<PipelineNode>) => {
    useSandboxStore.set((s) => ({ nodes: s.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)) }))
  }

  const duplicateNode = (node: PipelineNode) => {
    const nextId = `${node.id}-${nodes.length + 1}`
    const copy: PipelineNode = { ...node, id: nextId, title: `${node.title} copy`, x: node.x + 24, y: node.y + 24 }

    useSandboxStore.set((s) => ({ nodes: [...s.nodes, copy], selectedId: nextId }))
    notify({ title: "Duplicated", text: `Created ${copy.title}`, tone: "info" })
  }

  const deleteNode = async (node: PipelineNode) => {
    if (nodes.length <= 1) {
      notify({ text: "Keep at least one node in the sandbox", tone: "warning" })

      return
    }
    const ok = await confirm({
      title: `Delete ${node.title}?`,
      description: `Removes ${node.title} (${node.kind}) from the live sandbox pipeline.`,
      confirmLabel: "Delete",
      destructive: true,
    })

    if (!ok) return
    useSandboxStore.set((s) => {
      const rest = s.nodes.filter((n) => n.id !== node.id)

      return { nodes: rest, selectedId: rest[0]?.id ?? "" }
    })
    notify({ title: "Deleted", text: `${node.title} removed`, tone: "info" })
  }

  const renderSidebarPane = (kind: SidebarId) => {
    if (kind === "inspector") {
      return <NodeInspector node={activeNode} onUpdate={(patch) => updateNode(activeNode.id, patch)} />
    }
    if (kind === "list") {
      const filtered = nodes.filter((n) => n.title.toLowerCase().includes(query.trim().toLowerCase()))

      return (
        <Sidebar.List query={query} onQuery={(next) => useSandboxStore.set({ query: next })} placeholder="Filter nodes…">
          {filtered.map((n) => (
            <Sidebar.Item
              key={n.id}
              label={n.title}
              meta={n.kind}
              status={n.status}
              active={n.id === activeNode.id}
              onClick={() => useSandboxStore.set({ selectedId: n.id })}
            />
          ))}
        </Sidebar.List>
      )
    }

    return (
      <Sidebar.Tree label="Pipeline tree">
        {(["edge", "core"] as const).map((group) => {
          const items = nodes.filter((n) => n.group === group)

          return (
            <Sidebar.Group key={group} label={group} count={items.length}>
              {items.map((n) => (
                <Sidebar.Item
                  key={n.id}
                  depth={1}
                  label={n.title}
                  meta={n.kind}
                  active={n.id === activeNode.id}
                  icon={
                    n.group === "edge" ? (
                      <FileCode2Icon aria-hidden className="size-glyph shrink-0 opacity-70" />
                    ) : (
                      <FileTextIcon aria-hidden className="size-glyph shrink-0 opacity-70" />
                    )
                  }
                  onClick={() => useSandboxStore.set({ selectedId: n.id })}
                />
              ))}
            </Sidebar.Group>
          )
        })}
      </Sidebar.Tree>
    )
  }

  const sidebarContent = view.features.sidebarTabs ? (
    <Sidebar.Tabs
      label="Sandbox sidebar tabs"
      value={sidebarTab}
      onChange={(next) => useSandboxStore.set({ sidebarTab: next })}
      tabs={[
        { id: "tree", label: "Tree", icon: <FolderTreeIcon aria-hidden />, badge: nodes.length },
        { id: "list", label: "Feed", icon: <ListIcon aria-hidden /> },
        { id: "inspector", label: "Inspect", icon: <SlidersHorizontalIcon aria-hidden /> },
      ]}
    >
      {renderSidebarPane(sidebarTab)}
    </Sidebar.Tabs>
  ) : (
    renderSidebarPane(view.sidebar)
  )

  const renderContent = (kind: ContentId) => {
    if (kind === "stage") {
      return (
        <PipelineStage
          nodes={nodes}
          selectedId={activeNode.id}
          contextMenuEnabled={view.features.contextMenu}
          nestedToolbarEnabled={view.features.nestedToolbar && view.frame !== "canvas"}
          onSelect={(id) => useSandboxStore.set({ selectedId: id })}
          onDuplicate={duplicateNode}
          onDelete={(n) => void deleteNode(n)}
        />
      )
    }
    if (kind === "table") return <MetricsTable nodes={nodes} selectedId={activeNode.id} onSelect={(id) => useSandboxStore.set({ selectedId: id })} />
    if (kind === "list") {
      return (
        <CheckFeed
          nodes={nodes}
          selectedId={activeNode.id}
          contextMenuEnabled={view.features.contextMenu}
          onSelect={(id) => useSandboxStore.set({ selectedId: id })}
          onDuplicate={duplicateNode}
          onDelete={(n) => void deleteNode(n)}
        />
      )
    }
    if (kind === "split") {
      return (
        <Content.Split
          primaryLabel="Config"
          secondaryLabel="Preview"
          primaryIcon={<Code2Icon aria-hidden />}
          secondaryIcon={<EyeIcon aria-hidden />}
          primary={
            <div className="flex h-full min-h-0 flex-col">
              {view.features.nestedToolbar && (
                <div className="flex h-7 shrink-0 items-center justify-between border-b bg-sidebar/50 px-2 text-meta">
                  <span className="font-mono text-muted-foreground">{activeNode.id}.json</span>
                  <Button size="xs" variant="ghost" onClick={() => notify({ text: `Formatted ${activeNode.id}.json`, tone: "info" })}>
                    Format
                  </Button>
                </div>
              )}
              <pre className="min-h-0 flex-1 overflow-auto p-3 font-mono text-meta leading-relaxed text-foreground">
                {JSON.stringify(activeNode, null, 2)}
              </pre>
            </div>
          }
          secondary={<ArtifactProse node={activeNode} drilled={view.headerDrill} onDrill={(next) => void call("/", "set_option", { name: "headerDrill", value: String(next) })} />}
        />
      )
    }
    if (kind === "grid") return <VariantGallery />

    return <ArtifactProse node={activeNode} drilled={view.headerDrill} onDrill={(next) => void call("/", "set_option", { name: "headerDrill", value: String(next) })} />
  }

  const fileMenus = view.features.fileMenu && (
    <div className="flex items-center gap-0.5">
      <Header.Menu label="File">
        <DropdownMenuItem onSelect={() => duplicateNode(activeNode)}>
          <PlusIcon />
          New node from {activeNode.title}
          <DropdownMenuShortcut>⌘N</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() =>
            modal({
              title: "Export pipeline blueprint",
              description: "Live JSON snapshot rendered inside a shell-owned modal.",
              render: (close) => (
                <div className="flex flex-col gap-3">
                  <pre className="max-h-48 overflow-auto rounded-md border bg-muted/40 p-2 font-mono text-meta">{JSON.stringify(nodes, null, 2)}</pre>
                  <div className="flex justify-end gap-2">
                    <Button size="sm" variant="outline" onClick={close}>
                      Close
                    </Button>
                  </div>
                </div>
              ),
            })
          }
        >
          <SparklesIcon />
          Export blueprint modal…
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => { useSandboxStore.reset(); notify({ text: "Sandbox reset", tone: "info" }) }}>
          <RotateCcwIcon />
          Reset sandbox
        </DropdownMenuItem>
        <DropdownMenuItem variant="destructive" onSelect={() => void deleteNode(activeNode)}>
          <Trash2Icon />
          Delete {activeNode.title}…
        </DropdownMenuItem>
      </Header.Menu>
      <Header.Menu label="View">
        <DropdownMenuCheckboxItem checked={showGrid} onCheckedChange={(v) => useSandboxStore.set({ showGrid: Boolean(v) })}>
          Dot grid
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem checked={snapGrid} onCheckedChange={(v) => useSandboxStore.set({ snapGrid: Boolean(v) })}>
          Snap to grid
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem
          checked={view.features.nestedToolbar}
          onCheckedChange={(v) => void call("/", "set_feature", { feature: "nestedToolbar", enabled: Boolean(v) })}
        >
          Nested toolbar
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem
          checked={view.features.contextMenu}
          onCheckedChange={(v) => void call("/", "set_feature", { feature: "contextMenu", enabled: Boolean(v) })}
        >
          Context menus
        </DropdownMenuCheckboxItem>
      </Header.Menu>
    </div>
  )

  const headerNav = (
    <>
      {view.headerDrill ? (
        <>
          <Header.Crumb label={activeNode.title} onClick={() => void call("/", "set_option", { name: "headerDrill", value: "false" })} />
          <Header.Title>Trace</Header.Title>
        </>
      ) : (
        <Header.Title status={activeNode.status}>{activeNode.title}</Header.Title>
      )}
      {fileMenus && (
        <>
          <Toolbar.Divider />
          {fileMenus}
        </>
      )}
    </>
  )

  const headerTools = (
    <>
      <label className="hidden items-center gap-1.5 px-1 text-meta text-muted-foreground sm:inline-flex">
        <Checkbox checked={activeNode.enabled} onCheckedChange={(v) => updateNode(activeNode.id, { enabled: Boolean(v) })} />
        <span>Live</span>
      </label>
      <Header.Copy uri={`${address}/nodes/${activeNode.id}`} />
    </>
  )

  if (view.frame === "canvas") {
    return (
      <Frame.Canvas
        id="composer-sandbox-canvas"
        side={side}
        panelTitle={view.features.sidebarTabs ? "Workbench" : view.sidebar === "inspector" ? "Inspector" : "Nodes"}
        panel={sidebarContent}
        identity={
          <>
            <Header.Title status={activeNode.status}>{activeNode.title}</Header.Title>
            {fileMenus}
            <Header.Copy uri={`${address}/nodes/${activeNode.id}`} />
          </>
        }
        toolbar={
          <>
            <Button variant="ghost" size="icon-sm" tip="Select" onClick={() => useSandboxStore.set({ tool: "select" })}>
              <MousePointer2Icon />
            </Button>
            <Button variant="ghost" size="icon-sm" tip="Pan" onClick={() => useSandboxStore.set({ tool: "pan" })}>
              <HandIcon />
            </Button>
            <Toolbar.Divider />
            <Button variant="ghost" size="icon-sm" tip="Toggle grid" onClick={() => useSandboxStore.set({ showGrid: !showGrid })}>
              <Grid3x3Icon />
            </Button>
            {view.toolbarSelected && (
              <>
                <Toolbar.Divider />
                <Button variant="ghost" size="icon-sm" tip={`Duplicate ${activeNode.title}`} onClick={() => duplicateNode(activeNode)}>
                  <CopyPlusIcon />
                </Button>
                <Button variant="ghost" size="icon-sm" tip={`Delete ${activeNode.title}`} onClick={() => void deleteNode(activeNode)}>
                  <Trash2Icon />
                </Button>
              </>
            )}
          </>
        }
        hud={<span>{nodes.length} nodes</span>}
      >
        <PipelineStage
          nodes={nodes}
          selectedId={activeNode.id}
          contextMenuEnabled={view.features.contextMenu}
          nestedToolbarEnabled={false}
          onSelect={(id) => useSandboxStore.set({ selectedId: id })}
          onDuplicate={duplicateNode}
          onDelete={(n) => void deleteNode(n)}
        />
      </Frame.Canvas>
    )
  }

  if (view.frame === "sheet") {
    return (
      <Frame.Sheet headerLabel="Sandbox" headerNav={headerNav} headerTools={headerTools}>
        {renderContent(view.content)}
      </Frame.Sheet>
    )
  }

  return (
    <Frame.Split
      id="composer-sandbox-split"
      side={side}
      defaultSize="28%"
      minSize="20%"
      maxSize="42%"
      sidebarLabel="Sandbox sidebar"
      sidebarTitle={view.features.sidebarTabs ? "Workbench" : view.sidebar === "inspector" ? "Inspector" : "Pipeline"}
      sidebar={sidebarContent}
      headerLabel="Sandbox"
      headerNav={headerNav}
      headerTools={headerTools}
    >
      {renderContent(view.content)}
    </Frame.Split>
  )
}
