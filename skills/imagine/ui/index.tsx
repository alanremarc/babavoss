// Phase 2 Imagine UI built with Baba Voss UI kit (Frame.Canvas, pan/zoom spatial stage, SVG edges, nested board crumbs)

import "./styles.css"
import { useRef, useState, type PointerEvent } from "react"
import {
  ArrowLeftIcon,
  ArrowUpRightIcon,
  GitMergeIcon,
  LayersIcon,
  Maximize2Icon,
  MinusIcon,
  PlusIcon,
  RefreshCwIcon,
  SaveIcon,
  ShapesIcon,
  Trash2Icon,
} from "lucide-react"
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  cn,
  Frame,
  Header,
  Input,
  mountBabaUi,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sidebar,
  Textarea,
  Toolbar,
  useSurface,
} from "babavoss/ui"
import type { BoardSource, EdgeLink, LayoutAudit, PlacementSide, Salience, WidgetKind, WidgetNode } from "../spatial.ts"

interface BoardSummary {
  readonly key: string
  readonly source: BoardSource
  readonly slug: string
  readonly title: string
  readonly subtitle: string
  readonly file: string
  readonly widgets: number
  readonly edges: number
  readonly outgoing: readonly string[]
  readonly incoming: readonly string[]
}

interface ActiveBoardFact {
  readonly key: string
  readonly source: BoardSource
  readonly slug: string
  readonly title: string
  readonly subtitle: string
  readonly file: string
  readonly widgets: readonly WidgetNode[]
  readonly edges: readonly EdgeLink[]
  readonly layout: LayoutAudit
  readonly links: { readonly outgoing: readonly string[]; readonly incoming: readonly string[] }
}

function edgeStroke(tone: EdgeLink["tone"]): string {
  if (tone === "accent") {
    return "var(--primary)"
  }
  if (tone === "warn") {
    return "var(--warning)"
  }
  if (tone === "danger") {
    return "var(--destructive)"
  }

  return "var(--muted-foreground)"
}

function ImagineApp() {
  const { view, gen, role, offered, error, act, stealLease } = useSurface("/")
  const [pan, setPan] = useState({ x: 40, y: 40 })
  const [zoom, setZoom] = useState(1)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [boardSlug, setBoardSlug] = useState("")
  const [boardTitle, setBoardTitle] = useState("")
  const [boardSource, setBoardSource] = useState<BoardSource>("local")
  const [widgetTitle, setWidgetTitle] = useState("")
  const [widgetKind, setWidgetKind] = useState<WidgetKind>("note")
  const [widgetSalience, setWidgetSalience] = useState<Salience>("normal")
  const [widgetSide, setWidgetSide] = useState<PlacementSide>("right")
  const [widgetBody, setWidgetBody] = useState("")
  const [connectTo, setConnectTo] = useState("")
  const [connectLabel, setConnectLabel] = useState("")

  const panDragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null)
  const nodeDragRef = useRef<{ id: string; startX: number; startY: number; origX: number; origY: number } | null>(null)
  const [dragOverrides, setDragOverrides] = useState<Record<string, { x: number; y: number }>>({})

  const facts = view?.facts ?? {}
  const boards = (Array.isArray(facts.boards) ? facts.boards : []) as BoardSummary[]
  const active = (facts.active ?? null) as ActiveBoardFact | null
  const history = (Array.isArray(facts.history) ? facts.history : []) as string[]

  const widgetPos = (w: WidgetNode) => dragOverrides[w.id] ?? { x: w.x, y: w.y }

  const onStagePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("[data-widget-card]")) {
      return
    }
    setSelectedId(null)
    e.currentTarget.setPointerCapture(e.pointerId)
    panDragRef.current = { startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y }
  }

  const onStagePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (nodeDragRef.current) {
      const drag = nodeDragRef.current
      const nx = Math.round(drag.origX + (e.clientX - drag.startX) / zoom)
      const ny = Math.round(drag.origY + (e.clientY - drag.startY) / zoom)
      setDragOverrides((cur) => ({ ...cur, [drag.id]: { x: nx, y: ny } }))

      return
    }
    if (panDragRef.current) {
      const drag = panDragRef.current
      setPan({ x: drag.origX + (e.clientX - drag.startX), y: drag.origY + (e.clientY - drag.startY) })
    }
  }

  const onStagePointerUp = () => {
    if (nodeDragRef.current) {
      const drag = nodeDragRef.current
      const pos = dragOverrides[drag.id]
      nodeDragRef.current = null
      if (pos) {
        setDragOverrides((cur) => {
          const next = { ...cur }
          delete next[drag.id]

          return next
        })
        void act("move_widget", { id: drag.id, x: pos.x, y: pos.y })
      }
    }
    panDragRef.current = null
  }

  const panel = (
    <div className="flex flex-col gap-3 p-2.5">
      <form
        className="flex flex-col gap-1.5 rounded-lg border border-border/70 bg-background/70 p-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (!boardSlug.trim() || !boardTitle.trim()) {
            return
          }
          void act("create_board", { source: boardSource, name: boardSlug, title: boardTitle }).then((res) => {
            if (res.result.ok) {
              setBoardSlug("")
              setBoardTitle("")
            }
          })
        }}
      >
        <div className="flex gap-1.5">
          <Input value={boardSlug} onChange={(e) => setBoardSlug(e.target.value)} placeholder="slug" className="h-7 flex-1 font-mono text-badge" />
          <Select value={boardSource} onValueChange={(v) => setBoardSource(v as BoardSource)}>
            <SelectTrigger className="h-7 w-24 text-badge">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="local">local</SelectItem>
              <SelectItem value="tracked">tracked</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Input value={boardTitle} onChange={(e) => setBoardTitle(e.target.value)} placeholder="Board question / title…" className="h-7 text-meta" />
        <Button size="xs" type="submit">
          <PlusIcon className="size-3" aria-hidden />
          Create board
        </Button>
      </form>

      <Sidebar.Section title={`Boards (${boards.length})`}>
        {boards.length === 0 ? (
          <p className="px-1.5 py-1 text-meta text-muted-foreground">Create a board or sync from canvases/.</p>
        ) : (
          <Sidebar.List>
            {boards.map((b) => (
              <Sidebar.Item
                key={b.key}
                label={b.title}
                active={active?.key === b.key}
                meta={String(b.widgets)}
                onClick={() => void act("select_board", { board: b.key })}
              />
            ))}
          </Sidebar.List>
        )}
      </Sidebar.Section>

      {active && (
        <form
          className="flex flex-col gap-1.5 rounded-lg border border-border/70 bg-background/70 p-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (!widgetTitle.trim()) {
              return
            }
            void act("place_near", {
              title: widgetTitle,
              kind: widgetKind,
              body: widgetBody,
              salience: widgetSalience,
              anchor: selectedId ?? active.widgets[active.widgets.length - 1]?.id ?? "",
              side: widgetSide,
              w: 0,
              h: 0,
            }).then((res) => {
              if (res.result.ok) {
                setWidgetTitle("")
                setWidgetBody("")
              }
            })
          }}
        >
          <span className="text-badge font-medium tracking-wide text-muted-foreground uppercase">
            Place widget {selectedId ? `near ${selectedId}` : ""}
          </span>
          <Input value={widgetTitle} onChange={(e) => setWidgetTitle(e.target.value)} placeholder="Widget title…" className="h-7 text-meta" />
          <div className="grid grid-cols-3 gap-1">
            <Select value={widgetKind} onValueChange={(v) => setWidgetKind(v as WidgetKind)}>
              <SelectTrigger className="h-7 text-badge"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="note">note</SelectItem>
                <SelectItem value="metric">metric</SelectItem>
                <SelectItem value="stack">stack</SelectItem>
                <SelectItem value="table">table</SelectItem>
                <SelectItem value="barlist">barlist</SelectItem>
              </SelectContent>
            </Select>
            <Select value={widgetSalience} onValueChange={(v) => setWidgetSalience(v as Salience)}>
              <SelectTrigger className="h-7 text-badge"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="foreground">foreground</SelectItem>
                <SelectItem value="normal">normal</SelectItem>
                <SelectItem value="background">background</SelectItem>
              </SelectContent>
            </Select>
            <Select value={widgetSide} onValueChange={(v) => setWidgetSide(v as PlacementSide)}>
              <SelectTrigger className="h-7 text-badge"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="right">right</SelectItem>
                <SelectItem value="below">below</SelectItem>
                <SelectItem value="left">left</SelectItem>
                <SelectItem value="above">above</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Textarea rows={2} value={widgetBody} onChange={(e) => setWidgetBody(e.target.value)} placeholder="Concise lines…" className="text-badge" />
          <Button size="xs" type="submit">
            <LayersIcon className="size-3" aria-hidden />
            Place near
          </Button>
        </form>
      )}

      {active && selectedId && (
        <div className="flex flex-col gap-1.5 rounded-lg border border-primary/30 bg-background/80 p-2">
          <div className="flex items-center justify-between">
            <span className="font-mono text-badge font-medium text-foreground">{selectedId}</span>
            <Button
              size="xs"
              variant="ghost"
              className="text-destructive"
              onClick={() => {
                void act("remove_widget", { id: selectedId })
                setSelectedId(null)
              }}
            >
              <Trash2Icon className="size-3" aria-hidden />
            </Button>
          </div>
          <div className="flex gap-1">
            <Select value={connectTo} onValueChange={setConnectTo}>
              <SelectTrigger className="h-7 flex-1 text-badge">
                <SelectValue placeholder="Connect to…" />
              </SelectTrigger>
              <SelectContent>
                {active.widgets
                  .filter((w) => w.id !== selectedId)
                  .map((w) => (
                    <SelectItem key={w.id} value={w.id}>
                      {w.title}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
            <Button
              size="xs"
              variant="outline"
              disabled={!connectTo}
              onClick={() => {
                if (!connectTo) {
                  return
                }
                void act("connect", { from: selectedId, to: connectTo, label: connectLabel, tone: "accent" }).then((r) => {
                  if (r.result.ok) {
                    setConnectLabel("")
                  }
                })
              }}
            >
              <GitMergeIcon className="size-3" aria-hidden />
            </Button>
          </div>
          <Input value={connectLabel} onChange={(e) => setConnectLabel(e.target.value)} placeholder="Edge label…" className="h-7 text-badge" />
        </div>
      )}
    </div>
  )

  return (
    <Frame.Canvas
      id="imagine"
      panelTitle="Imagine"
      panel={panel}
      identity={
        <div className="flex items-center gap-1.5">
          <ShapesIcon className="size-3.5 text-muted-foreground" aria-hidden />
          {active ? (
            <>
              <Header.Crumb label="Boards" onClick={() => void act("select_board", { board: "" })} />
              {history.length > 0 && (
                <Button
                  size="icon-xs"
                  variant="ghost"
                  tip={`Back to ${history[history.length - 1]}`}
                  onClick={() => void act("select_board", { board: history[history.length - 1] })}
                >
                  <ArrowLeftIcon className="size-3" />
                </Button>
              )}
              <Header.Title>{active.title}</Header.Title>
              <Badge variant={active.layout.overlaps.length > 0 ? "destructive" : "secondary"} className="font-mono text-badge">
                {active.layout.overlaps.length} overlaps
              </Badge>
            </>
          ) : (
            <Header.Title>Imagine</Header.Title>
          )}
        </div>
      }
      headerExtra={
        <div className="flex items-center gap-1">
          {active && active.layout.overlaps.length > 0 && (
            <Button size="xs" variant="outline" onClick={() => void act("resolve_overlaps")}>
              Resolve
            </Button>
          )}
          <Button size="xs" variant="ghost" onClick={() => void act("sync_boards")}>
            <RefreshCwIcon className="size-3" aria-hidden />
            Sync
          </Button>
          {active && offered.has("save_board") && (
            <Button size="xs" variant="ghost" onClick={() => void act("save_board")}>
              <SaveIcon className="size-3" aria-hidden />
              Save
            </Button>
          )}
          {role === "follower" && (
            <Button size="xs" variant="outline" onClick={stealLease}>
              Take control
            </Button>
          )}
        </div>
      }
      toolbar={
        <Toolbar.Floating label="Canvas controls">
          <Button size="icon-xs" variant="ghost" tip="Zoom out" onClick={() => setZoom((z) => Math.max(0.4, Number((z - 0.15).toFixed(2))))}>
            <MinusIcon className="size-3.5" />
          </Button>
          <span className="px-1 font-mono text-badge text-muted-foreground tabular-nums">{Math.round(zoom * 100)}%</span>
          <Button size="icon-xs" variant="ghost" tip="Zoom in" onClick={() => setZoom((z) => Math.min(2, Number((z + 0.15).toFixed(2))))}>
            <PlusIcon className="size-3.5" />
          </Button>
          <Button
            size="icon-xs"
            variant="ghost"
            tip="Reset viewport"
            onClick={() => {
              setPan({ x: 40, y: 40 })
              setZoom(1)
            }}
          >
            <Maximize2Icon className="size-3.5" />
          </Button>
        </Toolbar.Floating>
      }
      hud={<span>gen {gen}</span>}
    >
      <div
        className="relative h-full w-full cursor-grab overflow-hidden bg-background select-none active:cursor-grabbing"
        style={{
          backgroundImage: "radial-gradient(color-mix(in oklch, var(--foreground) 12%, transparent) 1px, transparent 1px)",
          backgroundSize: `${Math.round(24 * zoom)}px ${Math.round(24 * zoom)}px`,
          backgroundPosition: `${pan.x}px ${pan.y}px`,
        }}
        onPointerDown={onStagePointerDown}
        onPointerMove={onStagePointerMove}
        onPointerUp={onStagePointerUp}
        onWheel={(e) => {
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault()
            setZoom((z) => Math.min(2, Math.max(0.4, Number((z - e.deltaY * 0.002).toFixed(2)))))
          } else {
            setPan((p) => ({ x: p.x - e.deltaX, y: p.y - e.deltaY }))
          }
        }}
      >
        {error && (
          <div className="pointer-events-auto absolute top-14 left-1/2 z-40 w-full max-w-md -translate-x-1/2 px-3">
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          </div>
        )}

        {!active ? (
          <div className="flex h-full w-full items-center justify-center p-8">
            <div className="grid w-full max-w-2xl grid-cols-1 gap-3 sm:grid-cols-2">
              {boards.length === 0 ? (
                <div className="col-span-full flex flex-col items-center gap-2 rounded-xl border border-dashed border-border bg-card/70 p-8 text-center">
                  <ShapesIcon className="size-6 text-muted-foreground/70" aria-hidden />
                  <p className="text-body font-medium text-foreground">No spatial boards yet</p>
                  <p className="text-meta text-muted-foreground">
                    Create a board in the left panel or click Sync to load canvases/*.canvas.json.
                  </p>
                </div>
              ) : (
                boards.map((b) => (
                  <button
                    key={b.key}
                    type="button"
                    className="flex cursor-pointer flex-col gap-1.5 rounded-xl border border-border bg-card p-4 text-left shadow-xs transition-colors hover:border-primary/50"
                    onClick={() => void act("select_board", { board: b.key })}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-foreground">{b.title}</span>
                      <Badge variant="outline" className="text-badge">{b.source}</Badge>
                    </div>
                    <span className="font-mono text-badge text-muted-foreground">{b.file}</span>
                    <span className="text-meta text-muted-foreground">
                      {b.widgets} widgets · {b.edges} edges
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        ) : (
          <div
            className="absolute top-0 left-0 origin-top-left"
            style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
          >
            {/* Directed SVG edges */}
            <svg className="pointer-events-none absolute top-0 left-0 overflow-visible" width={1} height={1}>
              {active.edges.map((edge) => {
                const from = active.widgets.find((w) => w.id === edge.from)
                const to = active.widgets.find((w) => w.id === edge.to)

                if (!from || !to) {
                  return null
                }
                const fp = widgetPos(from)
                const tp = widgetPos(to)
                const x1 = fp.x + from.w / 2
                const y1 = fp.y + from.h / 2
                const x2 = tp.x + to.w / 2
                const y2 = tp.y + to.h / 2
                const mx = (x1 + x2) / 2
                const my = (y1 + y2) / 2
                const stroke = edgeStroke(edge.tone)

                return (
                  <g key={edge.id}>
                    <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={stroke} strokeWidth={1.75} strokeOpacity={0.75} />
                    <circle cx={x2} cy={y2} r={3.5} fill={stroke} />
                    {edge.label && (
                      <text
                        x={mx}
                        y={my - 6}
                        textAnchor="middle"
                        fill="var(--muted-foreground)"
                        fontSize={11}
                        fontFamily="var(--font-mono)"
                      >
                        {edge.label}
                      </text>
                    )}
                  </g>
                )
              })}
            </svg>

            {/* Draggable spatial widget cards */}
            {active.widgets.map((w) => {
              const pos = widgetPos(w)
              const selected = selectedId === w.id

              return (
                <div
                  key={w.id}
                  data-widget-card={w.id}
                  style={{ left: pos.x, top: pos.y, width: w.w, minHeight: w.h }}
                  onPointerDown={(e) => {
                    e.stopPropagation()
                    setSelectedId(w.id)
                    nodeDragRef.current = { id: w.id, startX: e.clientX, startY: e.clientY, origX: pos.x, origY: pos.y }
                  }}
                  className={cn(
                    "absolute flex cursor-move flex-col gap-1.5 rounded-xl border p-3 shadow-xs transition-shadow",
                    w.salience === "foreground"
                      ? "border-primary/70 bg-card shadow-md ring-1 ring-primary/25"
                      : w.salience === "background"
                        ? "border-border/60 bg-muted/50 opacity-80"
                        : "border-border bg-card",
                    selected && "ring-2 ring-ring",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className={cn("text-body font-semibold text-foreground", w.salience === "background" && "font-medium text-muted-foreground")}>
                      {w.title}
                    </span>
                    <Badge variant="outline" className="shrink-0 font-mono text-badge text-muted-foreground">
                      {w.kind}
                    </Badge>
                  </div>
                  {w.body && (
                    <p
                      className={cn(
                        "whitespace-pre-wrap text-meta text-muted-foreground",
                        w.kind === "metric" && "font-mono text-title font-semibold text-foreground",
                      )}
                    >
                      {w.body}
                    </p>
                  )}
                  {w.link && (
                    <button
                      type="button"
                      className="mt-auto inline-flex cursor-pointer items-center gap-1 self-start rounded-md bg-primary/10 px-2 py-0.5 font-mono text-badge text-primary hover:bg-primary/20"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => void act("select_board", { board: `${w.link!.source}/${w.link!.slug}` })}
                    >
                      <span>{w.link.source}/{w.link.slug}</span>
                      <ArrowUpRightIcon className="size-3" aria-hidden />
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </Frame.Canvas>
  )
}

export function mountImagineUi(): void {
  mountBabaUi(ImagineApp)
}

if (typeof window !== "undefined" && !window.__SURFACE_HEADLESS) {
  mountImagineUi()
}
