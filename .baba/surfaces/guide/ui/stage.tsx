// Live composed mock stage for the Design Guide's 2-level Layout Composer: mounts the chosen Level 1 Frame
// (`Frame.Split`, `Frame.Canvas`, or `Frame.Sheet`) filled dynamically with the chosen Level 2 Slot Layouts
// (`sidebar/{tree,inspector,list}`, `content/{prose,list,split,stage,grid}`, `header/bar`, `toolbar/floating`).
import { useRef, useState, type PointerEvent, type WheelEvent } from "react"
import {
  CheckCircle2Icon,
  ChevronRightIcon,
  Code2Icon,
  CopyIcon,
  CopyPlusIcon,
  EyeIcon,
  FileCode2Icon,
  FileTextIcon,
  FilterIcon,
  Grid3x3Icon,
  HandIcon,
  ListIcon,
  Maximize2Icon,
  MousePointer2Icon,
  Trash2Icon,
} from "lucide-react"
import {
  Button,
  cn,
  Content,
  Frame,
  Header,
  Sidebar,
  Toolbar,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useSidebar,
} from "babavoss/kit/index.ts"
import type { ContentId, FrameId, SidebarId } from "../src/recipes.ts"
import { GraphInspector, STATUS_DOT, type CanvasPrefs, type GraphEdge, type GraphNode } from "./recipes/inspector.tsx"

const INITIAL_NODES: readonly GraphNode[] = [
  { id: "gateway", group: "edge", title: "Gateway", kind: "http", status: "live", x: 36, y: 112, w: 132, timeoutMs: 1500, retries: 2, concurrency: 8, batchMs: 0, optional: { rateLimit: "240" } },
  { id: "auth", group: "edge", title: "Auth", kind: "token", status: "live", x: 208, y: 44, w: 132, timeoutMs: 800, retries: 1, concurrency: 8, batchMs: 0, optional: {} },
  { id: "runtime", group: "core", title: "Runtime", kind: "actor", status: "live", x: 208, y: 176, w: 144, timeoutMs: 1000, retries: 0, concurrency: 16, batchMs: 15, optional: { note: "Generation CAS" } },
  { id: "store", group: "core", title: "Prefs Store", kind: "disk", status: "idle", x: 396, y: 112, w: 140, timeoutMs: 500, retries: 0, concurrency: 4, batchMs: 150, optional: {} },
]

const INITIAL_EDGES: readonly GraphEdge[] = [
  { from: "gateway", to: "auth" },
  { from: "gateway", to: "runtime" },
  { from: "auth", to: "runtime" },
  { from: "runtime", to: "store" },
]

const CHECKS = [
  { id: "typecheck", title: "Typecheck", subtitle: "161 files checked", status: "pass" as const, time: "54ms" },
  { id: "cas", title: "Per-tab generation CAS", subtitle: "framework/core/runtime/door.ts", status: "pass" as const, time: "42ms" },
  { id: "prefs", title: "Main worktree prefs cache", subtitle: "framework/shell/src/prefs.ts", status: "pass" as const, time: "9ms" },
  { id: "bundle", title: "Virtual UI bundle size", subtitle: "framework/shell/src/hosting.ts", status: "warn" as const, time: "310ms" },
]

const VARIANTS = [
  { id: "aurora", name: "Aurora", tag: "16ms", tint: "from-primary/20 via-chart-2/15 to-transparent" },
  { id: "metaballs", name: "Metaballs", tag: "12ms", tint: "from-chart-3/25 via-primary/10 to-transparent" },
  { id: "plasma", name: "Warped Plasma", tag: "19ms", tint: "from-chart-4/25 via-chart-1/10 to-transparent" },
  { id: "caustics", name: "Caustics", tag: "14ms", tint: "from-chart-2/25 via-chart-5/10 to-transparent" },
]

const NODE_H = 52
const cloneNodes = () => INITIAL_NODES.map((n) => ({ ...n, optional: { ...n.optional } }))

export function ComposedStage({
  frame,
  sidebar,
  content,
  viewport,
  side,
  headerDrill,
  toolbarSelected,
  onHeaderDrill,
}: {
  frame: FrameId
  sidebar: SidebarId
  content: ContentId
  viewport: "wide" | "narrow"
  side: "left" | "right"
  headerDrill: boolean
  toolbarSelected: boolean
  onHeaderDrill: (next: boolean) => void
}) {
  const mockSidebar = useSidebar(undefined, 640, true)
  const [nodes, setNodes] = useState<GraphNode[]>(cloneNodes)
  const [edges, setEdges] = useState<GraphEdge[]>(() => INITIAL_EDGES.map((e) => ({ ...e })))
  const [selectedIds, setSelectedIds] = useState<string[]>(["runtime"])
  const [canvasPrefs, setCanvasPrefs] = useState<CanvasPrefs>({ grid: true, snap: false, gridSize: 20 })
  const [tool, setTool] = useState<"select" | "pan">("select")
  const [pan, setPan] = useState({ x: 20, y: 28 })
  const [zoom, setZoom] = useState(1)
  const [listQuery, setListQuery] = useState("")
  const [activeItem, setActiveItem] = useState("runtime")
  const [listFilter, setListFilter] = useState<"all" | "warn">("all")
  const [pickedVariant, setPickedVariant] = useState("aurora")
  const dragRef = useRef<
    | { kind: "pan"; startX: number; startY: number; originX: number; originY: number }
    | { kind: "nodes"; startX: number; startY: number; origins: { id: string; x: number; y: number }[] }
    | null
  >(null)

  const single = selectedIds.length === 1 ? nodes.find((n) => n.id === selectedIds[0]) : undefined
  const activeNode = nodes.find((n) => n.id === activeItem) ?? nodes[0]!
  const snapCoord = (v: number) => (canvasPrefs.snap ? Math.round(v / canvasPrefs.gridSize) * canvasPrefs.gridSize : Math.round(v))

  const resetView = () => {
    setPan({ x: 20, y: 28 })
    setZoom(1)
  }

  const resetLayout = () => {
    setNodes(cloneNodes())
    setEdges(INITIAL_EDGES.map((e) => ({ ...e })))
    setSelectedIds(["runtime"])
    resetView()
  }

  const updateNodes = (ids: readonly string[], updater: (node: GraphNode) => GraphNode) => {
    setNodes((list) => list.map((n) => (ids.includes(n.id) ? updater(n) : n)))
  }

  const focusNode = (id: string) => {
    const node = nodes.find((n) => n.id === id)

    if (!node) return
    setActiveItem(node.id)
    setSelectedIds([node.id])
    setPan({ x: Math.round(140 - node.x * zoom), y: Math.round(110 - node.y * zoom) })
    mockSidebar.close()
  }

  const alignSelected = (mode: "left" | "centerX" | "top" | "distributeX") => {
    const picked = nodes.filter((n) => selectedIds.includes(n.id))

    if (picked.length < 2) return
    if (mode === "left") {
      const minX = Math.min(...picked.map((n) => n.x))

      updateNodes(selectedIds, (n) => ({ ...n, x: minX }))
    } else if (mode === "centerX") {
      const avg = Math.round(picked.reduce((sum, n) => sum + n.x + n.w / 2, 0) / picked.length)

      updateNodes(selectedIds, (n) => ({ ...n, x: Math.round(avg - n.w / 2) }))
    } else if (mode === "top") {
      const minY = Math.min(...picked.map((n) => n.y))

      updateNodes(selectedIds, (n) => ({ ...n, y: minY }))
    } else {
      const sorted = [...picked].sort((a, b) => a.x - b.x)
      const first = sorted[0]!.x
      const last = sorted.at(-1)!.x
      const step = sorted.length > 2 ? (last - first) / (sorted.length - 1) : 170
      const targets = new Map(sorted.map((n, i) => [n.id, Math.round(first + i * step)]))

      updateNodes(selectedIds, (n) => ({ ...n, x: targets.get(n.id) ?? n.x }))
    }
  }

  const duplicateSelected = () => {
    const picked = nodes.filter((n) => selectedIds.includes(n.id))

    if (!picked.length) return

    const copies = picked.map((n) => ({
      ...n,
      id: `${n.id}-${Date.now().toString(36).slice(-3)}`,
      title: `${n.title} copy`,
      x: n.x + 24,
      y: n.y + 24,
      optional: { ...n.optional },
    }))

    setNodes((list) => [...list, ...copies])
    setSelectedIds(copies.map((c) => c.id))
  }

  const deleteSelected = () => {
    if (!selectedIds.length) return
    setNodes((list) => list.filter((n) => !selectedIds.includes(n.id)))
    setEdges((list) => list.filter((e) => !selectedIds.includes(e.from) && !selectedIds.includes(e.to)))
    setSelectedIds([])
  }

  const onStageDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = { kind: "pan", startX: event.clientX, startY: event.clientY, originX: pan.x, originY: pan.y }
    if (tool === "select" && !event.shiftKey) setSelectedIds([])
  }

  const onNodeDown = (node: GraphNode) => (event: PointerEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    if (event.button !== 0) return

    const nextSelected = event.shiftKey
      ? selectedIds.includes(node.id)
        ? selectedIds.filter((id) => id !== node.id)
        : [...selectedIds, node.id]
      : selectedIds.includes(node.id)
        ? selectedIds
        : [node.id]

    setSelectedIds(nextSelected)
    setActiveItem(node.id)

    if (tool === "pan") {
      event.currentTarget.setPointerCapture(event.pointerId)
      dragRef.current = { kind: "pan", startX: event.clientX, startY: event.clientY, originX: pan.x, originY: pan.y }
      return
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      kind: "nodes",
      startX: event.clientX,
      startY: event.clientY,
      origins: nodes.filter((n) => nextSelected.includes(n.id)).map((n) => ({ id: n.id, x: n.x, y: n.y })),
    }
  }

  const onMove = (event: PointerEvent<HTMLElement>) => {
    const drag = dragRef.current

    if (!drag) return

    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY

    if (drag.kind === "pan") {
      setPan({ x: Math.round(drag.originX + dx), y: Math.round(drag.originY + dy) })
    } else {
      const originById = new Map(drag.origins.map((o) => [o.id, o]))

      setNodes((list) =>
        list.map((n) => {
          const origin = originById.get(n.id)

          return origin ? { ...n, x: snapCoord(origin.x + dx / zoom), y: snapCoord(origin.y + dy / zoom) } : n
        }),
      )
    }
  }

  const onUp = () => {
    dragRef.current = null
  }

  const onWheel = (event: WheelEvent<HTMLDivElement>) => {
    event.preventDefault()
    setZoom((z) => Math.min(2, Math.max(0.5, Number((z - event.deltaY * 0.001).toFixed(2)))))
  }

  // Layer 2: sidebar/*
  const renderSidebar = () => {
    if (sidebar === "inspector") {
      return (
        <GraphInspector
          nodes={nodes}
          defaults={INITIAL_NODES}
          edges={edges}
          selectedIds={selectedIds}
          canvasPrefs={canvasPrefs}
          onUpdateCanvas={(patch) => setCanvasPrefs((p) => ({ ...p, ...patch }))}
          onResetLayout={resetLayout}
          onUpdateNodes={updateNodes}
          onAlign={alignSelected}
          onFocusNode={focusNode}
        />
      )
    }
    if (sidebar === "list") {
      const filtered = nodes.filter((n) => n.title.toLowerCase().includes(listQuery.trim().toLowerCase()))

      return (
        <Sidebar.List query={listQuery} onQuery={setListQuery} placeholder="Filter items…">
          {filtered.map((n) => (
            <Sidebar.Item
              key={n.id}
              label={n.title}
              meta={n.kind}
              status={n.status === "live" ? "ok" : "neutral"}
              active={selectedIds.includes(n.id)}
              onClick={() => focusNode(n.id)}
            />
          ))}
        </Sidebar.List>
      )
    }

    return (
      <Sidebar.Tree label="Mock tree">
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
                  active={selectedIds.includes(n.id)}
                  icon={
                    n.group === "edge" ? (
                      <FileCode2Icon aria-hidden className="size-glyph shrink-0 opacity-70" />
                    ) : (
                      <FileTextIcon aria-hidden className="size-glyph shrink-0 opacity-70" />
                    )
                  }
                  onClick={() => focusNode(n.id)}
                />
              ))}
            </Sidebar.Group>
          )
        })}
      </Sidebar.Tree>
    )
  }

  // Interactive pan/zoom graph stage (used by both content/stage and frame/canvas)
  const renderGraphStage = () => (
    <Content.Stage label="Interactive stage">
      <div
        onPointerDown={onStageDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onWheel={onWheel}
        className={cn("relative h-full w-full touch-none overflow-hidden select-none", tool === "pan" ? "cursor-grab active:cursor-grabbing" : "cursor-default")}
        style={
          canvasPrefs.grid
            ? {
                backgroundImage: "radial-gradient(circle, var(--border) 1px, transparent 1px)",
                backgroundSize: `${Math.round(canvasPrefs.gridSize * zoom)}px ${Math.round(canvasPrefs.gridSize * zoom)}px`,
                backgroundPosition: `${pan.x}px ${pan.y}px`,
              }
            : undefined
        }
      >
        <div className="absolute top-0 left-0 origin-top-left" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}>
          <svg aria-hidden className="pointer-events-none overflow-visible" width="1" height="1">
            {edges.map((edge) => {
              const from = nodes.find((n) => n.id === edge.from)
              const to = nodes.find((n) => n.id === edge.to)

              if (!from || !to) return null

              const x1 = from.x + from.w
              const y1 = from.y + NODE_H / 2
              const x2 = to.x
              const y2 = to.y + NODE_H / 2
              const mid = (x1 + x2) / 2
              const hot = selectedIds.includes(from.id) || selectedIds.includes(to.id)

              return (
                <path
                  key={`${edge.from}-${edge.to}`}
                  d={`M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`}
                  fill="none"
                  className={hot ? "stroke-primary/80" : "stroke-border"}
                  strokeWidth={hot ? 1.75 : 1.25}
                />
              )
            })}
          </svg>
          {nodes.map((node) => {
            const active = selectedIds.includes(node.id)

            return (
              <button
                key={node.id}
                type="button"
                onPointerDown={onNodeDown(node)}
                onPointerMove={onMove}
                onPointerUp={onUp}
                style={{ left: node.x, top: node.y, width: node.w, height: NODE_H }}
                className={cn(
                  "absolute flex flex-col justify-center gap-0.5 rounded-lg border px-3 text-start transition-colors outline-none",
                  active ? "border-primary bg-popover text-foreground shadow-sm ring-2 ring-primary/20" : "border-border bg-popover/95 text-foreground hover:border-foreground/30",
                )}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-body font-medium">{node.title}</span>
                  <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", STATUS_DOT[node.status])} />
                </span>
                <span className="flex items-center justify-between gap-2 font-mono text-meta text-muted-foreground tabular-nums">
                  <span>{node.kind}</span>
                  <span>{node.group === "edge" ? `${node.timeoutMs}ms` : `${node.concurrency}w`}</span>
                </span>
              </button>
            )
          })}
        </div>
      </div>
    </Content.Stage>
  )

  // Layer 2: content/*
  const renderContent = () => {
    if (content === "stage") return renderGraphStage()
    if (content === "list") {
      const visible = listFilter === "warn" ? CHECKS.filter((c) => c.status === "warn") : CHECKS

      return (
        <Content.List>
          {visible.map((row) => (
            <Content.Row
              key={row.id}
              active={row.id === activeItem}
              leading={<CheckCircle2Icon aria-hidden className={cn("size-glyph", row.status === "pass" ? "text-success" : "text-warning")} />}
              title={row.title}
              subtitle={row.subtitle}
              meta={row.time}
              drill
              onClick={() => {
                setActiveItem(row.id)
                onHeaderDrill(true)
              }}
              actions={
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label="Copy"
                      onClick={(e) => {
                        e.stopPropagation()
                        void navigator.clipboard?.writeText(row.subtitle).catch(() => {})
                      }}
                    >
                      <CopyIcon />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Copy path</TooltipContent>
                </Tooltip>
              }
            />
          ))}
        </Content.List>
      )
    }
    if (content === "split") {
      return (
        <Content.Split
          below={640}
          primaryLabel="Source"
          secondaryLabel="Preview"
          primaryIcon={<Code2Icon aria-hidden />}
          secondaryIcon={<EyeIcon aria-hidden />}
          primary={
            <pre className="min-h-0 flex-1 overflow-auto bg-background p-4 font-mono text-meta leading-relaxed text-foreground">
              {[
                `// ${activeNode.title} (${activeNode.kind})`,
                `export const config = {`,
                `  status: "${activeNode.status}",`,
                `  timeoutMs: ${activeNode.timeoutMs},`,
                `  concurrency: ${activeNode.concurrency},`,
                `}`,
              ].join("\n")}
            </pre>
          }
          secondary={
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center bg-sidebar p-6 text-center">
              <span className="text-body font-medium text-foreground">{activeNode.title}</span>
              <span className="mt-1 text-meta text-muted-foreground">Live preview · switches to icon segments below 640px</span>
            </div>
          }
        />
      )
    }
    if (content === "grid") {
      return (
        <Content.Grid minItemWidth="10.5rem">
          {VARIANTS.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => setPickedVariant(v.id)}
              className={cn(
                "flex flex-col overflow-hidden rounded-lg border text-start transition-colors outline-none",
                v.id === pickedVariant ? "border-primary ring-2 ring-primary/20" : "border-border hover:border-foreground/30",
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

    if (content === "table") {
      return (
        <Content.Table
          rows={nodes}
          rowKey={(n) => n.id}
          activeKey={activeItem}
          onSelect={(n) => {
            setActiveItem(n.id)
            setSelectedIds([n.id])
          }}
          defaultSort={{ id: "timeout", dir: "desc" }}
          columns={[
            {
              id: "node",
              header: "Node",
              priority: "primary",
              sortValue: (n) => n.title,
              cell: (n) => (
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span aria-hidden className={cn("size-1.5 rounded-full", STATUS_DOT[n.status])} />
                  {n.title}
                </span>
              ),
            },
            { id: "kind", header: "Kind", priority: "secondary", mono: true, sortValue: (n) => n.kind, cell: (n) => n.kind },
            { id: "concurrency", header: "Workers", priority: "secondary", align: "right", mono: true, sortValue: (n) => n.concurrency, cell: (n) => n.concurrency },
            { id: "timeout", header: "Timeout", priority: "primary", align: "right", mono: true, sortValue: (n) => n.timeoutMs, cell: (n) => `${n.timeoutMs}ms` },
          ]}
        />
      )
    }

    // Default: content/prose
    return (
      <Content.Prose
        title={headerDrill ? `${activeNode.title} details` : activeNode.title}
        aside={activeNode.kind}
        meta={headerDrill ? "Sub-page view — click the parent breadcrumb in the header to return." : "Single measured column with flat 1px hairline dividers."}
      >
        <div className="divide-y divide-border/60 border-t border-b">
          {[
            ["Status", activeNode.status],
            ["Timeout", `${activeNode.timeoutMs}ms`],
            ["Concurrency", `${activeNode.concurrency} workers`],
          ].map(([k, v]) => (
            <div key={k} className="flex items-center justify-between gap-4 py-2 text-body">
              <span className="text-muted-foreground">{k}</span>
              <span className="font-mono text-meta text-foreground tabular-nums">{v}</span>
            </div>
          ))}
          {!headerDrill && (
            <button
              type="button"
              onClick={() => onHeaderDrill(true)}
              className="flex w-full items-center justify-between gap-4 py-2 text-start text-body hover:text-foreground"
            >
              <span className="text-muted-foreground">Sub-page</span>
              <span className="inline-flex items-center gap-1 font-mono text-meta text-foreground">
                Inspect details
                <ChevronRightIcon aria-hidden className="size-glyph text-muted-foreground" />
              </span>
            </button>
          )}
        </div>
      </Content.Prose>
    )
  }

  const headerNav = headerDrill ? (
    <>
      <Header.Crumb label={activeNode.title} onClick={() => onHeaderDrill(false)} />
      <Header.Title>Details</Header.Title>
    </>
  ) : (
    <Header.Title>{activeNode.title}</Header.Title>
  )

  const headerTools = (
    <>
      {content === "list" && !headerDrill && (
        <Header.Segments
          label="Filter rows"
          options={[
            { id: "all", label: "All rows", icon: <ListIcon aria-hidden /> },
            { id: "warn", label: "Warnings only", icon: <FilterIcon aria-hidden /> },
          ]}
          value={listFilter}
          set={setListFilter}
        />
      )}
      <Header.Copy uri={`/demo/${activeNode.id}${headerDrill ? "/details" : ""}`} />
    </>
  )

  const sidebarTitle = sidebar === "inspector" ? "Inspector" : sidebar === "list" ? "Items" : "Workspace"

  return (
    <div className="flex min-h-0 flex-1 items-stretch justify-center overflow-hidden bg-foreground/[0.02] p-3 sm:p-4">
      <div
        className={cn(
          "flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-background shadow-xs transition-[max-width] duration-150 motion-reduce:transition-none",
          viewport === "narrow" ? "max-w-[420px]" : "max-w-full",
        )}
      >
        {frame === "split" && (
          <Frame.Split
            containerRef={mockSidebar.ref}
            narrow={mockSidebar.narrow}
            open={mockSidebar.open}
            onToggle={mockSidebar.toggle}
            onClose={mockSidebar.close}
            side={side}
            defaultSize="32%"
            minSize="22%"
            maxSize="48%"
            sidebarLabel="Mock sidebar"
            sidebarTitle={sidebarTitle}
            sidebar={renderSidebar()}
            headerLabel="Mock header"
            headerNav={headerNav}
            headerTools={headerTools}
          >
            {renderContent()}
          </Frame.Split>
        )}

        {frame === "canvas" && (
          <Frame.Canvas
            containerRef={mockSidebar.ref}
            narrow={mockSidebar.narrow}
            open={mockSidebar.open}
            onToggle={mockSidebar.toggle}
            onClose={mockSidebar.close}
            side={side}
            identity={
              <>
                {single ? (
                  <>
                    <Header.Crumb label="System Graph" onClick={() => setSelectedIds([])} />
                    <span className="min-w-0 truncate px-1 text-body font-semibold">{single.title}</span>
                  </>
                ) : (
                  <span className="min-w-0 truncate px-1 text-body font-semibold">
                    System Graph{selectedIds.length > 1 ? ` (${selectedIds.length})` : ""}
                  </span>
                )}
                <Header.Copy uri={single ? `/graph/nodes/${single.id}` : "/graph"} />
              </>
            }
            panelTitle={sidebarTitle}
            panelLabel="Mock floating panel"
            panel={renderSidebar()}
            toolbar={
              <>
                <Header.Segments
                  label="Canvas tool"
                  options={[
                    { id: "select", label: "Select & move (Shift+Click for multi)", icon: <MousePointer2Icon aria-hidden /> },
                    { id: "pan", label: "Pan canvas", icon: <HandIcon aria-hidden /> },
                  ]}
                  value={tool}
                  set={setTool}
                />
                <Toolbar.Divider />
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant={canvasPrefs.grid ? "secondary" : "ghost"}
                      size="icon-sm"
                      aria-pressed={canvasPrefs.grid}
                      aria-label="Toggle grid"
                      onClick={() => setCanvasPrefs((p) => ({ ...p, grid: !p.grid }))}
                    >
                      <Grid3x3Icon />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{canvasPrefs.grid ? "Hide grid" : "Show grid"}</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label="Fit view" onClick={resetView}>
                      <Maximize2Icon />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Fit / reset view</TooltipContent>
                </Tooltip>
                {toolbarSelected && selectedIds.length > 0 && (
                  <>
                    <Toolbar.Divider />
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label="Duplicate selected" onClick={duplicateSelected}>
                          <CopyPlusIcon />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Duplicate selected</TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label="Delete selected" onClick={deleteSelected}>
                          <Trash2Icon />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Delete selected</TooltipContent>
                    </Tooltip>
                  </>
                )}
              </>
            }
            hud={
              <button type="button" onClick={resetView} className="hover:text-foreground" aria-label="Reset zoom">
                {Math.round(zoom * 100)}%
              </button>
            }
          >
            {renderGraphStage()}
          </Frame.Canvas>
        )}

        {frame === "sheet" && (
          <Frame.Sheet headerLabel="Mock sheet" headerNav={headerNav} headerTools={headerTools}>
            {renderContent()}
          </Frame.Sheet>
        )}
      </div>
    </div>
  )
}
