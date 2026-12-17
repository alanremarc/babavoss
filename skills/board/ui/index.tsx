// Phase 2 Board UI built with the default Baba Voss UI kit (Frame.Canvas, shadcn, Tailwind v4 tokens) + live themed Canvas stage

import "./styles.css"
import { useCallback, useEffect, useRef, useState } from "react"
import { PlusIcon, Trash2Icon } from "lucide-react"
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Content,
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
  Toolbar,
  useSurface,
} from "babavoss/ui"

interface CardFact {
  readonly id: number
  readonly title: string
  readonly column: "todo" | "doing" | "done"
  readonly x: number
  readonly y: number
}

const COLUMNS: readonly ("todo" | "doing" | "done")[] = ["todo", "doing", "done"]
const FILTERS: readonly ("all" | "todo" | "doing" | "done")[] = ["all", "todo", "doing", "done"]
const CARD_W = 224
const CARD_H = 68

function columnFromX(x: number): "todo" | "doing" | "done" {
  if (x < 300) {
    return "todo"
  }
  if (x < 580) {
    return "doing"
  }

  return "done"
}

function readThemePalette() {
  const styles = getComputedStyle(document.documentElement)
  const get = (name: string, fallback: string) => styles.getPropertyValue(name).trim() || fallback

  return {
    bg: get("--background", "#141414"),
    lane: get("--sidebar", "#1c1c1c"),
    card: get("--card", "#222222"),
    border: get("--border", "#333333"),
    fg: get("--foreground", "#fafafa"),
    muted: get("--muted-foreground", "#888888"),
    primary: get("--primary", "#e5e5e5"),
  }
}

function BoardPage() {
  const { view, gen, role, pageId, offered, error, act, stealLease } = useSurface("/")
  const [title, setTitle] = useState("")
  const [column, setColumn] = useState<"todo" | "doing" | "done">("todo")
  const [themeTick, setThemeTick] = useState(0)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const dragRef = useRef<{ id: number; offsetX: number; offsetY: number; x: number; y: number } | null>(null)

  const cards: CardFact[] = Array.isArray(view?.facts.cards) ? (view.facts.cards as CardFact[]) : []
  const activeFilter = typeof view?.facts.filter === "string" ? view.facts.filter : "all"

  useEffect(() => {
    const onTheme = () => setThemeTick((n) => n + 1)
    window.addEventListener("babashell:appearance", onTheme)

    return () => window.removeEventListener("babashell:appearance", onTheme)
  }, [])

  const drawCanvas = useCallback(() => {
    const canvas = canvasRef.current

    if (!canvas) {
      return
    }
    const ctx = canvas.getContext("2d")

    if (!ctx) {
      return
    }

    const palette = readThemePalette()
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = palette.bg
    ctx.fillRect(0, 0, canvas.width, canvas.height)

    COLUMNS.forEach((col, i) => {
      const laneX = 20 + i * 284
      ctx.fillStyle = palette.lane
      ctx.strokeStyle = palette.border
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.roundRect(laneX, 20, 264, canvas.height - 40, 10)
      ctx.fill()
      ctx.stroke()

      ctx.fillStyle = palette.muted
      ctx.font = "600 11px Inter Variable, system-ui, sans-serif"
      ctx.fillText(col.toUpperCase(), laneX + 14, 44)
    })

    for (const card of cards) {
      const dragging = dragRef.current
      const x = dragging && dragging.id === card.id ? dragging.x : card.x
      const y = dragging && dragging.id === card.id ? dragging.y : card.y
      const isDragged = Boolean(dragging && dragging.id === card.id)

      ctx.fillStyle = palette.card
      ctx.strokeStyle = isDragged ? palette.primary : palette.border
      ctx.lineWidth = isDragged ? 1.75 : 1
      ctx.beginPath()
      ctx.roundRect(x, y, CARD_W, CARD_H, 8)
      ctx.fill()
      ctx.stroke()

      ctx.fillStyle = palette.fg
      ctx.font = "500 12.5px Inter Variable, system-ui, sans-serif"
      ctx.fillText(`#${card.id} ${card.title}`, x + 12, y + 28, CARD_W - 24)

      ctx.fillStyle = palette.muted
      ctx.font = "11px ui-monospace, SFMono-Regular, monospace"
      ctx.fillText(card.column, x + 12, y + 48)
    }
  }, [cards, themeTick])

  useEffect(() => {
    drawCanvas()
  }, [drawCanvas])

  function canvasPoint(ev: React.PointerEvent<HTMLCanvasElement>): { x: number; y: number } {
    const canvas = canvasRef.current!
    const rect = canvas.getBoundingClientRect()

    return {
      x: (ev.clientX - rect.left) * (canvas.width / rect.width),
      y: (ev.clientY - rect.top) * (canvas.height / rect.height),
    }
  }

  const onPointerDown = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    if (!offered.has("move_card")) {
      return
    }
    const pt = canvasPoint(ev)
    const hit = [...cards].reverse().find(
      (c) => pt.x >= c.x && pt.x <= c.x + CARD_W && pt.y >= c.y && pt.y <= c.y + CARD_H,
    )

    if (hit) {
      dragRef.current = { id: hit.id, offsetX: pt.x - hit.x, offsetY: pt.y - hit.y, x: hit.x, y: hit.y }
      ev.currentTarget.setPointerCapture(ev.pointerId)
      drawCanvas()
    }
  }

  const onPointerMove = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current) {
      return
    }
    const pt = canvasPoint(ev)
    dragRef.current.x = pt.x - dragRef.current.offsetX
    dragRef.current.y = pt.y - dragRef.current.offsetY
    drawCanvas()
  }

  const onPointerUp = async () => {
    const dropped = dragRef.current

    if (!dropped) {
      return
    }
    dragRef.current = null
    drawCanvas()
    await act("move_card", {
      id: dropped.id,
      column: columnFromX(dropped.x + CARD_W / 2),
      x: Math.round(dropped.x),
      y: Math.round(dropped.y),
    })
  }

  const handleAdd = async (ev: React.FormEvent) => {
    ev.preventDefault()
    const res = await act("add_card", { title, column })

    if (res.result.ok) {
      setTitle("")
    }
  }

  return (
    <Frame.Canvas
      id="board"
      defaultOpen
      panelTitle="Board Controls"
      identity={
        <div className="flex items-center gap-2">
          <Header.Title
            status={role === "leader" ? "ok" : "warn"}
            meta={pageId ? `${pageId} · gen ${gen}` : `gen ${gen}`}
          >
            {view?.title ?? "Board"}
          </Header.Title>
          {role === "follower" && (
            <Button size="xs" variant="secondary" onClick={stealLease}>
              Take control
            </Button>
          )}
        </div>
      }
      panel={
        <div className="flex flex-col gap-3 p-3">
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <form onSubmit={(e) => void handleAdd(e)} className="flex flex-col gap-2">
            <Sidebar.Section title="New card">
              <Sidebar.Field label="Title" stacked>
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Card title…"
                  disabled={!offered.has("add_card")}
                />
              </Sidebar.Field>
              <Sidebar.Field label="Column" stacked>
                <Select value={column} onValueChange={(v) => setColumn(v as "todo" | "doing" | "done")}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todo">todo</SelectItem>
                    <SelectItem value="doing">doing</SelectItem>
                    <SelectItem value="done">done</SelectItem>
                  </SelectContent>
                </Select>
              </Sidebar.Field>
              <Button type="submit" size="sm" disabled={!offered.has("add_card") || title.trim().length === 0}>
                <PlusIcon className="size-3.5" />
                Add card
              </Button>
            </Sidebar.Section>
          </form>

          <Sidebar.Section title={`Cards (${cards.length})`}>
            {cards.length === 0 ? (
              <p className="px-1 text-meta text-muted-foreground">No cards yet. Add one above or ask the agent.</p>
            ) : (
              <div className="flex flex-col gap-1">
                {cards.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between gap-2 rounded-md border border-border bg-background/60 px-2 py-1.5"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-body font-medium text-foreground">
                        #{c.id} {c.title}
                      </div>
                      <Badge variant="secondary" className="mt-0.5 font-mono text-badge">
                        {c.column}
                      </Badge>
                    </div>
                    {offered.has("delete_card") && (
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        aria-label={`Delete card #${c.id}`}
                        onClick={() => void act("delete_card", { id: c.id })}
                      >
                        <Trash2Icon className="size-3.5 text-muted-foreground" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Sidebar.Section>
        </div>
      }
      toolbar={
        <Toolbar.Floating label="Filter columns">
          {FILTERS.map((f) => (
            <Button
              key={f}
              type="button"
              size="xs"
              variant={activeFilter === f ? "secondary" : "ghost"}
              disabled={!offered.has("focus_column")}
              onClick={() => void act("focus_column", { column: f })}
            >
              {f}
            </Button>
          ))}
        </Toolbar.Floating>
      }
    >
      <Content.Stage className="flex items-center justify-center bg-background p-4">
        <canvas
          ref={canvasRef}
          width={892}
          height={500}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={() => void onPointerUp()}
          className="max-h-full max-w-full cursor-grab rounded-lg border border-border active:cursor-grabbing"
        />
      </Content.Stage>
    </Frame.Canvas>
  )
}

export function mountBoardUi(): void {
  mountBabaUi(BoardPage)
}
