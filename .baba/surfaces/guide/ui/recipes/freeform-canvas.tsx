// Interactive live specimen of the Freeform Canvas screen recipe: pan/zoom node graph on a 100% full-bleed stage,
// bottom-center floating icon toolbar, top identity pill with dynamic node-URI 2-click copy, and a collapsible
// floating Outline / Inspector card respecting left/right placement.
import { useRef, useState, type PointerEvent, type WheelEvent } from "react"
import {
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

type NodeItem = {
  id: string
  group: "edge" | "core"
  title: string
  kind: string
  x: number
  y: number
  status: "live" | "idle"
  note: string
}

const INITIAL_NODES: readonly NodeItem[] = [
  { id: "gateway", group: "edge", title: "Gateway", kind: "http", x: 60, y: 120, status: "live", note: "Routes incoming requests and enforces rate limits." },
  { id: "auth", group: "edge", title: "Auth", kind: "token", x: 240, y: 56, status: "live", note: "Verifies session tokens before handing off to runtime." },
  { id: "runtime", group: "core", title: "Runtime", kind: "actor", x: 240, y: 184, status: "live", note: "Serializes surface updates and generation CAS." },
  { id: "store", group: "core", title: "Prefs Store", kind: "disk", x: 430, y: 120, status: "idle", note: "Atomic JSON cache shared across git worktrees." },
]

const EDGES: readonly { from: string; to: string }[] = [
  { from: "gateway", to: "auth" },
  { from: "gateway", to: "runtime" },
  { from: "auth", to: "runtime" },
  { from: "runtime", to: "store" },
]

const NODE_W = 136
const NODE_H = 54

export function FreeformCanvasRecipe() {
  const { side: preferredSide } = useConventions()
  const [viewport, setViewport] = useState<"wide" | "narrow">("wide")
  const [side, setSide] = useState<"left" | "right">(preferredSide)
  const [tool, setTool] = useState<"select" | "pan">("select")
  const [grid, setGrid] = useState(true)
  const [panelTab, setPanelTab] = useState<"outline" | "inspector">("outline")
  const [nodes, setNodes] = useState<NodeItem[]>(() => INITIAL_NODES.map((n) => ({ ...n })))
  const [selectedId, setSelectedId] = useState<string | undefined>("runtime")
  const [pan, setPan] = useState({ x: 32, y: 36 })
  const [zoom, setZoom] = useState(1)
  const panel = useSidebar(undefined, 640, true)
  const dragRef = useRef<
    | { kind: "pan"; startX: number; startY: number; originX: number; originY: number }
    | { kind: "node"; id: string; startX: number; startY: number; originX: number; originY: number }
    | null
  >(null)

  const selected = nodes.find((n) => n.id === selectedId)
  const activeUri = selected ? `/graph/nodes/${selected.id}` : "/graph"
  const resetView = () => {
    setPan({ x: 32, y: 36 })
    setZoom(1)
  }
  const focusNode = (node: NodeItem) => {
    setSelectedId(node.id)
    setPan({ x: Math.round(160 - node.x * zoom), y: Math.round(120 - node.y * zoom) })
    panel.close()
  }

  const onStageDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = { kind: "pan", startX: event.clientX, startY: event.clientY, originX: pan.x, originY: pan.y }
    if (tool === "select") setSelectedId(undefined)
  }

  const onNodeDown = (node: NodeItem) => (event: PointerEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    if (event.button !== 0) return
    setSelectedId(node.id)
    setPanelTab("inspector")
    if (tool === "pan") {
      event.currentTarget.setPointerCapture(event.pointerId)
      dragRef.current = { kind: "pan", startX: event.clientX, startY: event.clientY, originX: pan.x, originY: pan.y }
      return
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = { kind: "node", id: node.id, startX: event.clientX, startY: event.clientY, originX: node.x, originY: node.y }
  }

  const onMove = (event: PointerEvent<HTMLElement>) => {
    const drag = dragRef.current

    if (!drag) return

    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY

    if (drag.kind === "pan") {
      setPan({ x: Math.round(drag.originX + dx), y: Math.round(drag.originY + dy) })
    } else {
      setNodes((list) =>
        list.map((n) => (n.id === drag.id ? { ...n, x: Math.round(drag.originX + dx / zoom), y: Math.round(drag.originY + dy / zoom) } : n)),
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
                  active={node.id === selectedId}
                  onClick={() => focusNode(node)}
                />
              ))}
            </WorkbenchTreeGroup>
          )
        })}
      </WorkbenchTree>
    ) : selected ? (
      <div className="flex flex-col gap-3 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-body font-semibold text-foreground">{selected.title}</span>
          <span className="font-mono text-meta text-muted-foreground">{selected.kind}</span>
        </div>
        <p className="text-meta text-muted-foreground">{selected.note}</p>
        <div className="divide-y divide-border/60 border-t border-b text-meta">
          <div className="flex items-center justify-between py-1.5">
            <span className="text-muted-foreground">Status</span>
            <span className="font-mono text-foreground">{selected.status}</span>
          </div>
          <div className="flex items-center justify-between py-1.5">
            <span className="text-muted-foreground">Position</span>
            <span className="font-mono text-foreground tabular-nums">
              {selected.x}, {selected.y}
            </span>
          </div>
          <div className="flex items-center justify-between py-1.5">
            <span className="text-muted-foreground">Links</span>
            <span className="font-mono text-foreground tabular-nums">
              {EDGES.filter((e) => e.from === selected.id || e.to === selected.id).length}
            </span>
          </div>
        </div>
      </div>
    ) : (
      <p className="p-3 text-meta text-muted-foreground">Select a node on the canvas to inspect it, or switch to Outline to jump to one.</p>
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
                {selected ? (
                  <>
                    <button
                      type="button"
                      className="min-w-0 truncate rounded-sm px-1 text-meta text-muted-foreground hover:text-foreground"
                      onClick={() => setSelectedId(undefined)}
                    >
                      System Graph
                    </button>
                    <span aria-hidden className="text-meta text-muted-foreground/50">/</span>
                    <span className="min-w-0 truncate px-1 text-body font-semibold">{selected.title}</span>
                  </>
                ) : (
                  <span className="min-w-0 truncate px-1 text-body font-semibold">System Graph</span>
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
                  { id: "outline", label: "Outline", icon: <LayersIcon aria-hidden /> },
                  { id: "inspector", label: "Inspector", icon: <SlidersHorizontalIcon aria-hidden /> },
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
                    { id: "select", label: "Select & move nodes", icon: <MousePointer2Icon aria-hidden /> },
                    { id: "pan", label: "Pan canvas", icon: <HandIcon aria-hidden /> },
                  ]}
                  value={tool}
                  set={setTool}
                />
                <span aria-hidden className="h-3.5 w-px bg-border" />
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button variant={grid ? "secondary" : "ghost"} size="icon-sm" aria-pressed={grid} aria-label="Toggle grid" onClick={() => setGrid((v) => !v)}>
                      <Grid3x3Icon />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{grid ? "Hide dot grid" : "Show dot grid"}</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label="Reset view" onClick={resetView}>
                      <Maximize2Icon />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Fit / reset view</TooltipContent>
                </Tooltip>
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
                grid
                  ? {
                      backgroundImage: "radial-gradient(circle, var(--border) 1px, transparent 1px)",
                      backgroundSize: `${Math.round(20 * zoom)}px ${Math.round(20 * zoom)}px`,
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
                  {EDGES.map((edge) => {
                    const from = nodes.find((n) => n.id === edge.from)
                    const to = nodes.find((n) => n.id === edge.to)

                    if (!from || !to) return null

                    const x1 = from.x + NODE_W
                    const y1 = from.y + NODE_H / 2
                    const x2 = to.x
                    const y2 = to.y + NODE_H / 2
                    const mid = (x1 + x2) / 2
                    const hot = selectedId === from.id || selectedId === to.id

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
                  const active = node.id === selectedId

                  return (
                    <button
                      key={node.id}
                      type="button"
                      onPointerDown={onNodeDown(node)}
                      onPointerMove={onMove}
                      onPointerUp={onUp}
                      style={{ left: node.x, top: node.y, width: NODE_W, height: NODE_H }}
                      className={cn(
                        "absolute flex flex-col justify-center gap-0.5 rounded-lg border px-3 text-start transition-colors outline-none",
                        active
                          ? "border-primary bg-popover text-foreground shadow-sm ring-2 ring-primary/20"
                          : "border-border bg-popover/95 text-foreground hover:border-foreground/30",
                      )}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-body font-medium">{node.title}</span>
                        <span
                          aria-hidden
                          className={cn("size-1.5 shrink-0 rounded-full", node.status === "live" ? "bg-success" : "bg-muted-foreground/40")}
                        />
                      </span>
                      <span className="font-mono text-meta text-muted-foreground">{node.kind}</span>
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
