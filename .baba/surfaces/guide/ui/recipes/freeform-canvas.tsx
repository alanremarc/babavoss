// Interactive live specimen of the Freeform Canvas screen recipe: pan/zoom node graph on a 100% full-bleed stage,
// selection-aware bottom-center floating icon toolbar, top identity pill with dynamic node-URI 2-click copy, and a
// pro-grade collapsible floating Inspector / Outline panel demonstrating 3-state adaptation (canvas / single /
// Shift+Click multi-select with Mixed states), scrubbable numeric fields, and + optional properties.
import { useRef, useState, type PointerEvent, type WheelEvent } from "react"
import {
  CopyPlusIcon,
  Grid3x3Icon,
  HandIcon,
  LayersIcon,
  Maximize2Icon,
  MonitorIcon,
  MousePointer2Icon,
  PanelLeftIcon,
  PanelRightIcon,
  SlidersHorizontalIcon,
  SmartphoneIcon,
  Trash2Icon,
} from "lucide-react"
import {
  Button,
  cn,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  WorkbenchAddress,
  WorkbenchCanvas,
  WorkbenchSegments,
  WorkbenchTree,
  WorkbenchTreeGroup,
  WorkbenchTreeItem,
  useSidebar,
} from "babavoss/kit/index.ts"
import { useConventions } from "babavoss/shell/ui/index.tsx"
import { GraphInspector, STATUS_DOT, type CanvasPrefs, type GraphEdge, type GraphNode } from "./inspector.tsx"

const INITIAL_NODES: readonly GraphNode[] = [
  {
    id: "gateway",
    group: "edge",
    title: "Gateway",
    kind: "http",
    status: "live",
    x: 40,
    y: 120,
    w: 136,
    timeoutMs: 1500,
    retries: 2,
    concurrency: 8,
    batchMs: 0,
    optional: { rateLimit: "240" },
  },
  {
    id: "auth",
    group: "edge",
    title: "Auth",
    kind: "token",
    status: "live",
    x: 220,
    y: 48,
    w: 136,
    timeoutMs: 800,
    retries: 1,
    concurrency: 8,
    batchMs: 0,
    optional: {},
  },
  {
    id: "runtime",
    group: "core",
    title: "Runtime",
    kind: "actor",
    status: "live",
    x: 220,
    y: 184,
    w: 148,
    timeoutMs: 1000,
    retries: 0,
    concurrency: 16,
    batchMs: 15,
    optional: { note: "Serializes writes via generation CAS" },
  },
  {
    id: "store",
    group: "core",
    title: "Prefs Store",
    kind: "disk",
    status: "idle",
    x: 420,
    y: 120,
    w: 144,
    timeoutMs: 500,
    retries: 0,
    concurrency: 4,
    batchMs: 150,
    optional: {},
  },
]

const INITIAL_EDGES: readonly GraphEdge[] = [
  { from: "gateway", to: "auth" },
  { from: "gateway", to: "runtime" },
  { from: "auth", to: "runtime" },
  { from: "runtime", to: "store" },
]

const NODE_H = 54

const cloneNodes = () => INITIAL_NODES.map((n) => ({ ...n, optional: { ...n.optional } }))

export function FreeformCanvasRecipe() {
  const { side: preferredSide } = useConventions()
  const [viewport, setViewport] = useState<"wide" | "narrow">("wide")
  const [side, setSide] = useState<"left" | "right">(preferredSide)
  const [tool, setTool] = useState<"select" | "pan">("select")
  const [canvasPrefs, setCanvasPrefs] = useState<CanvasPrefs>({ grid: true, snap: false, gridSize: 20 })
  const [panelTab, setPanelTab] = useState<"outline" | "inspector">("inspector")
  const [nodes, setNodes] = useState<GraphNode[]>(cloneNodes)
  const [edges, setEdges] = useState<GraphEdge[]>(() => INITIAL_EDGES.map((e) => ({ ...e })))
  const [selectedIds, setSelectedIds] = useState<string[]>(["runtime"])
  const [pan, setPan] = useState({ x: 24, y: 36 })
  const [zoom, setZoom] = useState(1)
  const panel = useSidebar(undefined, 640, true)
  const dragRef = useRef<
    | { kind: "pan"; startX: number; startY: number; originX: number; originY: number }
    | { kind: "nodes"; startX: number; startY: number; origins: { id: string; x: number; y: number }[] }
    | null
  >(null)

  const single = selectedIds.length === 1 ? nodes.find((n) => n.id === selectedIds[0]) : undefined
  const activeUri = single ? `/graph/nodes/${single.id}` : "/graph"
  const snapCoord = (v: number) => (canvasPrefs.snap ? Math.round(v / canvasPrefs.gridSize) * canvasPrefs.gridSize : Math.round(v))

  const resetView = () => {
    setPan({ x: 24, y: 36 })
    setZoom(1)
  }

  const resetLayout = () => {
    setNodes(cloneNodes())
    setEdges(INITIAL_EDGES.map((e) => ({ ...e })))
    setSelectedIds(["runtime"])
    resetView()
  }

  const focusNode = (id: string) => {
    const node = nodes.find((n) => n.id === id)

    if (!node) return
    setSelectedIds([node.id])
    setPanelTab("inspector")
    setPan({ x: Math.round(160 - node.x * zoom), y: Math.round(120 - node.y * zoom) })
    panel.close()
  }

  const updateNodes = (ids: readonly string[], updater: (node: GraphNode) => GraphNode) => {
    setNodes((list) => list.map((n) => (ids.includes(n.id) ? updater(n) : n)))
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
      const step = sorted.length > 2 ? (last - first) / (sorted.length - 1) : 180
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
      x: n.x + 28,
      y: n.y + 28,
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

    let nextSelected: string[]

    if (event.shiftKey) {
      nextSelected = selectedIds.includes(node.id) ? selectedIds.filter((id) => id !== node.id) : [...selectedIds, node.id]
      setSelectedIds(nextSelected)
    } else {
      nextSelected = selectedIds.includes(node.id) ? selectedIds : [node.id]
      setSelectedIds(nextSelected)
    }
    setPanelTab("inspector")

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

  const floatingPanel =
    panelTab === "outline" ? (
      <WorkbenchTree label="Graph outline">
        {(["edge", "core"] as const).map((group) => {
          const items = nodes.filter((n) => n.group === group)

          return (
            <WorkbenchTreeGroup key={group} label={group} count={items.length}>
              {items.map((node) => (
                <WorkbenchTreeItem
                  key={node.id}
                  depth={1}
                  label={node.title}
                  meta={node.kind}
                  active={selectedIds.includes(node.id)}
                  onClick={() => focusNode(node.id)}
                />
              ))}
            </WorkbenchTreeGroup>
          )
        })}
      </WorkbenchTree>
    ) : (
      <GraphInspector
        nodes={nodes}
        defaults={INITIAL_NODES}
        edges={edges}
        selectedIds={selectedIds}
        canvasPrefs={canvasPrefs}
        onUpdateCanvas={(patch) => setCanvasPrefs((prev) => ({ ...prev, ...patch }))}
        onResetLayout={resetLayout}
        onUpdateNodes={updateNodes}
        onAlign={alignSelected}
        onFocusNode={focusNode}
      />
    )

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-foreground/[0.02]">
      <div className="pointer-events-none flex shrink-0 justify-center px-4 pt-3">
        <div
          role="toolbar"
          aria-label="Preview controls"
          className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border bg-popover/95 px-2 py-1 shadow-xs backdrop-blur-xs"
        >
          <WorkbenchSegments
            label="Preview width"
            options={[
              { id: "wide", label: "Wide viewport", icon: <MonitorIcon aria-hidden /> },
              { id: "narrow", label: "Narrow sidekick", icon: <SmartphoneIcon aria-hidden /> },
            ]}
            value={viewport}
            set={setViewport}
          />
          <span aria-hidden className="h-3.5 w-px bg-border" />
          <WorkbenchSegments
            label="Preview panel side"
            options={[
              { id: "left", label: "Floating panel on left", icon: <PanelLeftIcon aria-hidden /> },
              { id: "right", label: "Floating panel on right", icon: <PanelRightIcon aria-hidden /> },
            ]}
            value={side}
            set={setSide}
          />
        </div>
      </div>
      <div className="flex min-h-0 flex-1 items-stretch justify-center overflow-hidden p-3 sm:p-4">
        <div
          className={cn(
            "flex min-h-0 flex-1 overflow-hidden rounded-lg border bg-background shadow-xs transition-[max-width] duration-150 motion-reduce:transition-none",
            viewport === "narrow" ? "max-w-[420px]" : "max-w-full",
          )}
        >
          <WorkbenchCanvas
            containerRef={panel.ref}
            narrow={panel.narrow}
            open={panel.open}
            onToggle={panel.toggle}
            onClose={panel.close}
            side={side}
            identity={
              <>
                {single ? (
                  <>
                    <button
                      type="button"
                      className="min-w-0 truncate rounded-sm px-1 text-meta text-muted-foreground hover:text-foreground"
                      onClick={() => setSelectedIds([])}
                    >
                      System Graph
                    </button>
                    <span aria-hidden className="text-meta text-muted-foreground/50">/</span>
                    <span className="min-w-0 truncate px-1 text-body font-semibold">{single.title}</span>
                  </>
                ) : (
                  <span className="min-w-0 truncate px-1 text-body font-semibold">
                    System Graph{selectedIds.length > 1 ? ` (${selectedIds.length})` : ""}
                  </span>
                )}
                <WorkbenchAddress uri={activeUri} />
              </>
            }
            panelTitle={panelTab === "outline" ? "Outline" : "Inspector"}
            panelLabel="Graph panel"
            panelHeaderTools={
              <WorkbenchSegments
                label="Panel view"
                options={[
                  { id: "inspector", label: "Inspector", icon: <SlidersHorizontalIcon aria-hidden /> },
                  { id: "outline", label: "Outline", icon: <LayersIcon aria-hidden /> },
                ]}
                value={panelTab}
                set={setPanelTab}
              />
            }
            panel={floatingPanel}
            toolbar={
              <>
                <WorkbenchSegments
                  label="Canvas tool"
                  options={[
                    { id: "select", label: "Select & move (Shift+Click for multi)", icon: <MousePointer2Icon aria-hidden /> },
                    { id: "pan", label: "Pan canvas", icon: <HandIcon aria-hidden /> },
                  ]}
                  value={tool}
                  set={setTool}
                />
                <span aria-hidden className="h-3.5 w-px bg-border" />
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
                  <TooltipContent>{canvasPrefs.grid ? "Hide dot grid" : "Show dot grid"}</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label="Reset view" onClick={resetView}>
                      <Maximize2Icon />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Fit / reset view</TooltipContent>
                </Tooltip>
                {selectedIds.length > 0 && (
                  <>
                    <span aria-hidden className="h-3.5 w-px bg-border" />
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
            <div
              onPointerDown={onStageDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onWheel={onWheel}
              className={cn(
                "relative h-full w-full touch-none overflow-hidden select-none",
                tool === "pan" ? "cursor-grab active:cursor-grabbing" : "cursor-default",
              )}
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
              <div
                className="absolute top-0 left-0 origin-top-left"
                style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
              >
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
                        active
                          ? "border-primary bg-popover text-foreground shadow-sm ring-2 ring-primary/20"
                          : "border-border bg-popover/95 text-foreground hover:border-foreground/30",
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
          </WorkbenchCanvas>
        </div>
      </div>
    </div>
  )
}
