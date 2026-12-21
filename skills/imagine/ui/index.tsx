// Phase 2 Imagine UI — minimal Instrument aesthetic on achromatic bg-stage with floating Boards menu, + Widget popover, and selection-scoped PropertyRow/ScrubInput inspector

import "./styles.css"
import { useRef, useState, type PointerEvent } from "react"
import {
  ArrowLeftIcon,
  ArrowUpRightIcon,
  ChevronsUpDownIcon,
  GitMergeIcon,
  Maximize2Icon,
  MinusIcon,
  PlusIcon,
  RefreshCwIcon,
  SaveIcon,
  ShapesIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react"
import {
  Alert,
  AlertDescription,
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Frame,
  Header,
  Input,
  mountBabaUi,
  Popover,
  PopoverContent,
  PopoverTrigger,
  PropertyRow,
  ScrubInput,
  Segmented,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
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
  const { view, role, offered, error, act, stealLease } = useSurface("/")
  const [pan, setPan] = useState({ x: 40, y: 40 })
  const [zoom, setZoom] = useState(1)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [createBoardOpen, setCreateBoardOpen] = useState(false)
  const [boardSlug, setBoardSlug] = useState("")
  const [boardTitle, setBoardTitle] = useState("")
  const [boardSource, setBoardSource] = useState<BoardSource>("local")
  const [placeOpen, setPlaceOpen] = useState(false)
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
  const selectedWidget = active && selectedId ? active.widgets.find((w) => w.id === selectedId) ?? null : null
  const selectedPos = selectedWidget ? widgetPos(selectedWidget) : null

  const clearOverride = (id: string) => {
    setDragOverrides((cur) => {
      if (!(id in cur)) {
        return cur
      }
      const next = { ...cur }
      delete next[id]
      return next
    })
  }

  // The widget stays where it was dropped until the answer arrives, unless it is dragged again meanwhile.
  const moveWidget = (id: string, pos: { x: number; y: number }) => {
    setDragOverrides((cur) => ({ ...cur, [id]: pos }))
    void act("move_widget", { id, x: pos.x, y: pos.y }).finally(() => {
      setDragOverrides((cur) => {
        if (cur[id] !== pos) {
          return cur
        }
        const next = { ...cur }
        delete next[id]
        return next
      })
    })
  }

  const onStagePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (
      (e.target as HTMLElement).closest("[data-widget-card]") ||
      (e.target as HTMLElement).closest("[data-canvas-overlay]")
    ) {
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
        moveWidget(drag.id, pos)
      }
    }
    panDragRef.current = null
  }

  return (
    <>
      <Frame.Canvas
        id="imagine"
        identity={
          <div className="flex min-w-0 items-center gap-1.5">
            <ShapesIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Select board"
                  className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-1.5 text-meta font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground outline-none"
                >
                  <span>Boards</span>
                  <ChevronsUpDownIcon className="size-3 opacity-70" aria-hidden />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="min-w-52">
                {boards.length === 0 ? (
                  <DropdownMenuItem disabled>No boards yet</DropdownMenuItem>
                ) : (
                  boards.map((b) => (
                    <DropdownMenuItem
                      key={b.key}
                      onSelect={() => {
                        setSelectedId(null)
                        void act("select_board", { board: b.key })
                      }}
                      className="gap-2"
                    >
                      <span className="min-w-0 flex-1 truncate">{b.title}</span>
                      <span className="shrink-0 font-mono text-badge text-subtle-foreground tabular-nums">
                        {b.widgets}
                      </span>
                    </DropdownMenuItem>
                  ))
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setCreateBoardOpen(true)} className="gap-2 text-muted-foreground">
                  <PlusIcon className="size-3.5" aria-hidden />
                  <span>New board…</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            {active && (
              <>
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
                {active.layout.overlaps.length > 0 && (
                  <span className="ml-1 inline-flex items-center gap-1 font-mono text-badge text-destructive tabular-nums">
                    <span>{active.layout.overlaps.length} overlap{active.layout.overlaps.length === 1 ? "" : "s"}</span>
                    <button
                      type="button"
                      onClick={() => void act("resolve_overlaps")}
                      className="cursor-pointer underline hover:text-foreground"
                    >
                      resolve
                    </button>
                  </span>
                )}
              </>
            )}
          </div>
        }
        headerExtra={
          <div className="flex items-center gap-0.5">
            <Button size="icon-xs" variant="ghost" tip="Sync boards" onClick={() => void act("sync_boards")}>
              <RefreshCwIcon className="size-3.5" aria-hidden />
            </Button>
            {active && offered.has("save_board") && (
              <Button size="icon-xs" variant="ghost" tip="Save board" onClick={() => void act("save_board")}>
                <SaveIcon className="size-3.5" aria-hidden />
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
            {active && (
              <>
                <Popover open={placeOpen} onOpenChange={setPlaceOpen}>
                  <PopoverTrigger asChild>
                    <Button size="xs" variant="ghost" className="gap-1">
                      <PlusIcon className="size-3" aria-hidden />
                      <span>Widget</span>
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent side="top" align="center" sideOffset={10} className="w-68 p-3">
                    <form
                      className="flex flex-col gap-2"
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
                            setPlaceOpen(false)
                          }
                        })
                      }}
                    >
                      <Input
                        autoFocus
                        value={widgetTitle}
                        onChange={(e) => setWidgetTitle(e.target.value)}
                        placeholder={selectedId ? `Widget near ${selectedId}…` : "Widget title…"}
                        className="h-7 text-meta"
                      />
                      <Segmented
                        label="Salience"
                        size="xs"
                        value={widgetSalience}
                        options={[
                          { value: "foreground", label: "Fore" },
                          { value: "normal", label: "Norm" },
                          { value: "background", label: "Back" },
                        ]}
                        onChange={setWidgetSalience}
                      />
                      <div className="grid grid-cols-2 gap-1.5">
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
                      <Textarea
                        rows={2}
                        value={widgetBody}
                        onChange={(e) => setWidgetBody(e.target.value)}
                        placeholder="Concise lines…"
                        className="text-badge"
                      />
                      <Button size="xs" type="submit">
                        Place widget
                      </Button>
                    </form>
                  </PopoverContent>
                </Popover>
                <span aria-hidden className="mx-0.5 h-3.5 w-px bg-border-subtle" />
              </>
            )}
            <Button
              size="icon-xs"
              variant="ghost"
              tip="Zoom out"
              onClick={() => setZoom((z) => Math.max(0.4, Number((z - 0.15).toFixed(2))))}
            >
              <MinusIcon className="size-3.5" />
            </Button>
            <button
              type="button"
              title="Reset viewport"
              onClick={() => {
                setPan({ x: 40, y: 40 })
                setZoom(1)
              }}
              className="min-w-[4.5ch] cursor-pointer rounded px-1 py-0.5 text-center font-mono text-badge text-muted-foreground tabular-nums hover:bg-foreground/[0.06] hover:text-foreground"
            >
              {Math.round(zoom * 100)}%
            </button>
            <Button
              size="icon-xs"
              variant="ghost"
              tip="Zoom in"
              onClick={() => setZoom((z) => Math.min(2, Number((z + 0.15).toFixed(2))))}
            >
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
      >
        <div
          className="relative h-full w-full cursor-grab overflow-hidden bg-stage select-none active:cursor-grabbing"
          style={{
            backgroundImage: "radial-gradient(color-mix(in oklch, var(--foreground) 9%, transparent) 1px, transparent 1px)",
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
            <div data-canvas-overlay className="pointer-events-auto absolute top-14 left-1/2 z-40 w-full max-w-md -translate-x-1/2 px-3">
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            </div>
          )}

          {/* Context-sensitive inspector (visible only when a widget is selected) */}
          {selectedWidget && selectedPos && active && (
            <aside
              data-canvas-overlay
              aria-label="Widget inspector"
              className="absolute top-13 right-3 z-30 flex w-64 flex-col gap-2.5 rounded-lg border border-border bg-popover/95 p-3 shadow-popover backdrop-blur-xs"
            >
              <div className="flex items-center justify-between gap-2 border-b border-border-subtle pb-2">
                <span className="truncate font-mono text-badge font-medium text-foreground">
                  {selectedWidget.id}
                </span>
                <div className="flex shrink-0 items-center gap-0.5">
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    tip="Delete widget"
                    className="text-muted-foreground hover:text-destructive"
                    onClick={() => {
                      void act("remove_widget", { id: selectedWidget.id })
                      setSelectedId(null)
                    }}
                  >
                    <Trash2Icon className="size-3" />
                  </Button>
                  <Button size="icon-xs" variant="ghost" tip="Close inspector" onClick={() => setSelectedId(null)}>
                    <XIcon className="size-3" />
                  </Button>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <PropertyRow layout="inspector" label="X">
                  <ScrubInput
                    label="X position"
                    value={selectedPos.x}
                    step={8}
                    unit="px"
                    onPreview={(nx) =>
                      setDragOverrides((cur) => ({ ...cur, [selectedWidget.id]: { x: Math.round(nx), y: selectedPos.y } }))
                    }
                    onCommit={(nx) => {
                      moveWidget(selectedWidget.id, { x: Math.round(nx), y: selectedPos.y })
                    }}
                    onCancel={() => clearOverride(selectedWidget.id)}
                  />
                </PropertyRow>
                <PropertyRow layout="inspector" label="Y">
                  <ScrubInput
                    label="Y position"
                    value={selectedPos.y}
                    step={8}
                    unit="px"
                    onPreview={(ny) =>
                      setDragOverrides((cur) => ({ ...cur, [selectedWidget.id]: { x: selectedPos.x, y: Math.round(ny) } }))
                    }
                    onCommit={(ny) => {
                      moveWidget(selectedWidget.id, { x: selectedPos.x, y: Math.round(ny) })
                    }}
                    onCancel={() => clearOverride(selectedWidget.id)}
                  />
                </PropertyRow>
              </div>

              {active.widgets.length > 1 && (
                <div className="flex flex-col gap-1.5 border-t border-border-subtle pt-2">
                  <span className="text-badge font-medium text-subtle-foreground">Connect</span>
                  <div className="flex gap-1">
                    <Select value={connectTo} onValueChange={setConnectTo}>
                      <SelectTrigger className="h-7 flex-1 text-badge">
                        <SelectValue placeholder="Target…" />
                      </SelectTrigger>
                      <SelectContent>
                        {active.widgets
                          .filter((w) => w.id !== selectedWidget.id)
                          .map((w) => (
                            <SelectItem key={w.id} value={w.id}>
                              {w.title}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                    <Button
                      size="icon-sm"
                      variant="outline"
                      disabled={!connectTo}
                      tip="Connect edge"
                      onClick={() => {
                        if (!connectTo) {
                          return
                        }
                        void act("connect", {
                          from: selectedWidget.id,
                          to: connectTo,
                          label: connectLabel,
                          tone: "accent",
                        }).then((r) => {
                          if (r.result.ok) {
                            setConnectLabel("")
                          }
                        })
                      }}
                    >
                      <GitMergeIcon className="size-3" aria-hidden />
                    </Button>
                  </div>
                  <Input
                    value={connectLabel}
                    onChange={(e) => setConnectLabel(e.target.value)}
                    placeholder="Edge label…"
                    className="h-7 text-badge"
                  />
                </div>
              )}
            </aside>
          )}

          {!active ? (
            <div data-canvas-overlay className="flex h-full w-full items-center justify-center p-8">
              {boards.length === 0 ? (
                <div className="flex max-w-sm flex-col items-center gap-3 text-center">
                  <ShapesIcon className="size-6 text-subtle-foreground" aria-hidden />
                  <p className="text-body font-medium text-foreground">No spatial boards yet</p>
                  <p className="text-meta text-muted-foreground">
                    Create a board or sync <code className="font-mono">canvases/*.canvas.json</code>.
                  </p>
                  <div className="flex items-center gap-2">
                    <Button size="xs" onClick={() => setCreateBoardOpen(true)}>
                      <PlusIcon className="size-3" aria-hidden />
                      New board
                    </Button>
                    <Button size="xs" variant="outline" onClick={() => void act("sync_boards")}>
                      <RefreshCwIcon className="size-3" aria-hidden />
                      Sync
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="grid w-full max-w-2xl grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {boards.map((b) => (
                    <button
                      key={b.key}
                      type="button"
                      className="flex cursor-pointer flex-col gap-1 rounded-lg border border-border bg-card p-3.5 text-left transition-colors hover:border-input hover:bg-accent/40"
                      onClick={() => void act("select_board", { board: b.key })}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium text-foreground">{b.title}</span>
                        <span className="shrink-0 font-mono text-badge text-subtle-foreground">{b.source}</span>
                      </div>
                      <span className="truncate font-mono text-badge text-muted-foreground">{b.file}</span>
                      <span className="font-mono text-badge text-subtle-foreground tabular-nums">
                        {b.widgets} widgets · {b.edges} edges
                      </span>
                    </button>
                  ))}
                </div>
              )}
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
                      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={stroke} strokeWidth={1.5} strokeOpacity={0.75} />
                      <circle cx={x2} cy={y2} r={3} fill={stroke} />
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

              {/* Draggable spatial widget nodes */}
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
                      "absolute flex cursor-move flex-col gap-1.5 rounded-lg border p-3 transition-shadow",
                      w.salience === "foreground"
                        ? "border-primary/60 bg-card shadow-sm"
                        : w.salience === "background"
                          ? "border-border-subtle bg-well/75 opacity-80"
                          : "border-border bg-card",
                      selected && "ring-2 ring-selection",
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={cn(
                          "text-body font-semibold text-foreground",
                          w.salience === "background" && "font-medium text-muted-foreground",
                        )}
                      >
                        {w.title}
                      </span>
                      <span className="shrink-0 font-mono text-badge text-subtle-foreground">{w.kind}</span>
                    </div>
                    {w.body && (
                      <p
                        className={cn(
                          "whitespace-pre-wrap text-meta text-muted-foreground",
                          w.kind === "metric" && "font-mono text-title font-semibold text-foreground tabular-nums",
                        )}
                      >
                        {w.body}
                      </p>
                    )}
                    {w.link && (
                      <button
                        type="button"
                        className="mt-auto inline-flex cursor-pointer items-center gap-1 self-start rounded-sm bg-primary/10 px-1.5 py-0.5 font-mono text-badge text-primary hover:bg-primary/20"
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

      <Dialog open={createBoardOpen} onOpenChange={setCreateBoardOpen}>
        <DialogContent className="max-w-sm p-4">
          <DialogHeader>
            <DialogTitle className="text-body font-semibold">New board</DialogTitle>
          </DialogHeader>
          <form
            className="flex flex-col gap-2.5"
            onSubmit={(e) => {
              e.preventDefault()
              if (!boardSlug.trim() || !boardTitle.trim()) {
                return
              }
              void act("create_board", { source: boardSource, name: boardSlug, title: boardTitle }).then((res) => {
                if (res.result.ok) {
                  setBoardSlug("")
                  setBoardTitle("")
                  setCreateBoardOpen(false)
                }
              })
            }}
          >
            <div className="flex gap-1.5">
              <Input
                autoFocus
                value={boardSlug}
                onChange={(e) => setBoardSlug(e.target.value)}
                placeholder="slug"
                className="h-7 flex-1 font-mono text-badge"
              />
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
            <Input
              value={boardTitle}
              onChange={(e) => setBoardTitle(e.target.value)}
              placeholder="Board question / title…"
              className="h-7 text-meta"
            />
            <DialogFooter>
              <Button type="button" size="xs" variant="ghost" onClick={() => setCreateBoardOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="xs">
                Create board
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}

export function mountImagineUi(): void {
  mountBabaUi(ImagineApp)
}

if (typeof window !== "undefined" && !window.__SURFACE_HEADLESS) {
  mountImagineUi()
}
