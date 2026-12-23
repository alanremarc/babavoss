// The stage of a canvas: cards where the view puts them, the links between them, an outline around each group, and a camera that belongs to this tab alone

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react"
import { cn, Content } from "babavoss/ui"
import { CARD_WIDTH, type CanvasFacts, type CardFact, type LinkFact } from "../facts.ts"
import type { Picked } from "./panel.tsx"

interface Camera {
  readonly x: number
  readonly y: number
  /** How large the canvas is drawn: 1 is its own size. */
  readonly k: number
}

interface Point {
  readonly x: number
  readonly y: number
}

const GRID = 20
const MIN_ZOOM = 0.2
const MAX_ZOOM = 2
/** A press that moves less than this is a click. */
const SLACK = 3
const GROUP_PAD = 16
/** The height the title above and the tools below take from the stage. */
const CHROME = 56
/** The room left around the cards when all of them are shown. */
const MARGIN = 32

const snap = (n: number): number => Math.round(n / GRID) * GRID + 0
const clamp = (n: number, low: number, high: number): number => Math.min(high, Math.max(low, n))
const centerOf = (card: CardFact): Point => ({ x: card.x + CARD_WIDTH / 2, y: card.y + card.h / 2 })

/** Where the line from a card's middle toward a point leaves the card. */
function edgeToward(card: CardFact, toward: Point): Point {
  const from = centerOf(card)
  const dx = toward.x - from.x
  const dy = toward.y - from.y

  if (dx === 0 && dy === 0) {
    return from
  }
  const reach = Math.min(dx === 0 ? Infinity : CARD_WIDTH / 2 / Math.abs(dx), dy === 0 ? Infinity : card.h / 2 / Math.abs(dy))

  return { x: from.x + dx * reach, y: from.y + dy * reach }
}

export function Board({
  facts,
  picked,
  linking,
  fit,
  onPickCard,
  onPickLink,
  onPickNothing,
  onMove,
  onAddAt,
}: {
  facts: CanvasFacts
  picked: Picked
  /** The card a new link starts from, while the person chooses where it points. */
  linking: string | null
  /** Changes when the person asks to see all cards. */
  fit: number
  onPickCard: (id: string) => void
  onPickLink: (from: string, to: string) => void
  onPickNothing: () => void
  /** Left out while the view does not offer `move`. */
  onMove?: (id: string, x: number, y: number) => Promise<unknown>
  /** Left out while the view does not offer `add`. */
  onAddAt?: (x: number, y: number) => void
}) {
  const stage = useRef<HTMLDivElement | null>(null)
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, k: 1 })
  const cameraNow = useRef(camera)
  const fitted = useRef(false)
  /** A card on its way: under the pointer, or dropped and not yet in the view. */
  const [carried, setCarried] = useState<{ id: string; x: number; y: number } | null>(null)
  const press = useRef<{ start: Point; camera: Camera; card?: CardFact; moved: boolean } | null>(null)

  cameraNow.current = camera

  const cards = facts.cards.map((card) => (carried?.id === card.id ? { ...card, x: carried.x, y: carried.y } : card))
  const byId = new Map(cards.map((card) => [card.id, card]))

  const showAll = () => {
    const el = stage.current

    if (!el || cards.length === 0) {
      return
    }
    const left = Math.min(...cards.map((card) => card.x))
    const top = Math.min(...cards.map((card) => card.y))
    const right = Math.max(...cards.map((card) => card.x + CARD_WIDTH))
    const bottom = Math.max(...cards.map((card) => card.y + card.h))
    // The cards go into what the panel, the title and the tools leave free.
    const box = el.getBoundingClientRect()
    const panel = el.closest('[data-baba-layout="Frame.Canvas"]')?.querySelector("aside")?.getBoundingClientRect()
    const free = { left: 0, right: box.width, top: CHROME, bottom: box.height - CHROME }

    if (panel && panel.width < box.width / 2) {
      if (box.right - panel.right >= panel.left - box.left) {
        free.left = panel.right - box.left
      } else {
        free.right = panel.left - box.left
      }
    }
    const room = { w: Math.max(200, free.right - free.left - MARGIN * 2), h: Math.max(200, free.bottom - free.top - MARGIN * 2) }
    const k = clamp(Math.min(room.w / (right - left), room.h / (bottom - top)), MIN_ZOOM, 1)

    setCamera({ k, x: (free.left + free.right) / 2 - ((left + right) / 2) * k, y: (free.top + free.bottom) / 2 - ((top + bottom) / 2) * k })
  }

  useLayoutEffect(() => {
    if (!fitted.current && cards.length > 0) {
      fitted.current = true
      showAll()
    }
  })

  useEffect(() => {
    if (fit > 0) {
      showAll()
    }
  }, [fit])

  // The wheel pans, and with Ctrl (or a pinch) it zooms around the pointer. React's own wheel listener cannot stop the page from zooming.
  useEffect(() => {
    const el = stage.current

    if (!el) {
      return
    }
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const now = cameraNow.current

      if (!event.ctrlKey) {
        setCamera({ ...now, x: now.x - event.deltaX, y: now.y - event.deltaY })

        return
      }
      const box = el.getBoundingClientRect()
      const at = { x: event.clientX - box.left, y: event.clientY - box.top }
      const k = clamp(now.k * Math.exp(-event.deltaY * 0.01), MIN_ZOOM, MAX_ZOOM)

      setCamera({ k, x: at.x - ((at.x - now.x) * k) / now.k, y: at.y - ((at.y - now.y) * k) / now.k })
    }

    el.addEventListener("wheel", onWheel, { passive: false })

    return () => el.removeEventListener("wheel", onWheel)
  }, [])

  const pointOnCanvas = (event: { clientX: number; clientY: number }): Point => {
    const box = stage.current!.getBoundingClientRect()

    return { x: (event.clientX - box.left - camera.x) / camera.k, y: (event.clientY - box.top - camera.y) / camera.k }
  }

  const pressDown = (event: ReactPointerEvent<HTMLElement>, card?: CardFact) => {
    if (event.button !== 0) {
      return
    }
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    press.current = { start: { x: event.clientX, y: event.clientY }, camera, ...(card ? { card } : {}), moved: false }
  }

  const pressMove = (event: ReactPointerEvent<HTMLElement>) => {
    const held = press.current

    if (!held) {
      return
    }
    const dx = event.clientX - held.start.x
    const dy = event.clientY - held.start.y

    held.moved ||= Math.abs(dx) > SLACK || Math.abs(dy) > SLACK
    if (!held.moved) {
      return
    }
    if (!held.card) {
      setCamera({ ...held.camera, x: held.camera.x + dx, y: held.camera.y + dy })
    } else if (onMove && !linking) {
      setCarried({ id: held.card.id, x: held.card.x + dx / camera.k, y: held.card.y + dy / camera.k })
    }
  }

  const pressUp = () => {
    const held = press.current

    press.current = null
    if (!held) {
      return
    }
    if (!held.moved) {
      if (held.card) {
        onPickCard(held.card.id)
      } else {
        onPickNothing()
      }

      return
    }
    if (held.card && carried && onMove) {
      const dropped = { id: carried.id, x: snap(carried.x), y: snap(carried.y) }

      // The card stays where it was dropped until the view says where it is.
      setCarried(dropped)
      void onMove(dropped.id, dropped.x, dropped.y).finally(() => setCarried(null))
    }
  }

  const dots = GRID * camera.k * (camera.k < 0.6 ? 5 : 1)

  return (
    <Content.Stage label="Canvas">
      <div
        ref={stage}
        className="absolute inset-0 touch-none overflow-hidden select-none"
        style={{
          backgroundImage: "radial-gradient(var(--border) 1px, transparent 1px)",
          backgroundSize: `${dots}px ${dots}px`,
          backgroundPosition: `${camera.x}px ${camera.y}px`,
        }}
        onPointerDown={(event) => pressDown(event)}
        onPointerMove={pressMove}
        onPointerUp={pressUp}
        onPointerCancel={pressUp}
        onDoubleClick={(event) => {
          if (onAddAt && event.target === event.currentTarget) {
            const at = pointOnCanvas(event)

            onAddAt(snap(at.x - CARD_WIDTH / 2), snap(at.y - GRID))
          }
        }}
      >
        <div className="pointer-events-none absolute top-0 left-0 origin-top-left" style={{ transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.k})` }}>
          {facts.groups
            .filter((group) => group.length > 1)
            .map((group) => {
              const members = group.map((id) => byId.get(id)!).filter(Boolean)
              const left = Math.min(...members.map((card) => card.x)) - GROUP_PAD
              const top = Math.min(...members.map((card) => card.y)) - GROUP_PAD
              const right = Math.max(...members.map((card) => card.x + CARD_WIDTH)) + GROUP_PAD
              const bottom = Math.max(...members.map((card) => card.y + card.h)) + GROUP_PAD

              return (
                <div
                  key={group.join(" ")}
                  data-group={group.join(" ")}
                  className="absolute rounded-2xl border border-dashed border-border bg-muted/40"
                  style={{ left, top, width: right - left, height: bottom - top }}
                />
              )
            })}

          <svg className="absolute top-0 left-0 overflow-visible" width="1" height="1">
            {facts.links.map((link) => {
              const from = byId.get(link.from)
              const to = byId.get(link.to)

              return from && to ? (
                <LinkLine
                  key={`${link.from} ${link.to}`}
                  link={link}
                  from={from}
                  to={to}
                  both={facts.links.some((other) => other.from === link.to && other.to === link.from)}
                  picked={picked?.kind === "link" && picked.from === link.from && picked.to === link.to}
                  onPick={() => onPickLink(link.from, link.to)}
                />
              ) : null
            })}
          </svg>

          {cards.map((card) => (
            <article
              key={card.id}
              data-card={card.id}
              className={cn(
                "pointer-events-auto absolute overflow-hidden rounded-lg border bg-card px-3 py-[11px] shadow-xs",
                linking ? (linking === card.id ? "border-primary" : "cursor-crosshair hover:border-primary") : onMove ? "cursor-grab" : "",
                picked?.kind === "card" && picked.id === card.id && "border-ring ring-2 ring-ring/40",
                carried?.id === card.id && "z-10 shadow-md",
              )}
              style={{ left: card.x, top: card.y, width: CARD_WIDTH, height: card.h }}
              onPointerDown={(event) => pressDown(event, card)}
            >
              <div className="flex h-5 items-center gap-1.5">
                <h2 className="min-w-0 flex-1 truncate text-body font-semibold text-foreground">{card.title}</h2>
                <span className="shrink-0 font-mono text-badge text-subtle-foreground tabular-nums">{card.id}</span>
              </div>
              {card.text && <p className="mt-3 line-clamp-6 text-body/[18px] whitespace-pre-wrap text-muted-foreground">{card.text}</p>}
            </article>
          ))}
        </div>

        {cards.length === 0 && (
          <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-body text-muted-foreground">
            {onAddAt ? "Double-click to put down the first card" : "No card yet"}
          </p>
        )}
      </div>
    </Content.Stage>
  )
}

function LinkLine({
  link,
  from,
  to,
  both,
  picked,
  onPick,
}: {
  link: LinkFact
  from: CardFact
  to: CardFact
  /** A link runs the other way too, so each keeps to its own side. */
  both: boolean
  picked: boolean
  onPick: () => void
}) {
  const a = edgeToward(from, centerOf(to))
  const b = edgeToward(to, centerOf(from))
  const length = Math.hypot(b.x - a.x, b.y - a.y)

  if (length < 1) {
    return null
  }
  const along = { x: (b.x - a.x) / length, y: (b.y - a.y) / length }
  const across = { x: -along.y, y: along.x }
  const shift = both ? 7 : 0
  const start = { x: a.x + across.x * shift, y: a.y + across.y * shift }
  const end = { x: b.x + across.x * shift, y: b.y + across.y * shift }
  const neck = { x: end.x - along.x * 8, y: end.y - along.y * 8 }
  const head = `${end.x},${end.y} ${neck.x + across.x * 4},${neck.y + across.y * 4} ${neck.x - across.x * 4},${neck.y - across.y * 4}`
  const middle = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }
  // The label stands beside the line, never on it: above a line that runs across, right of one that runs down.
  const level = Math.abs(along.x) >= Math.abs(along.y)

  return (
    <g data-link={`${link.from} ${link.to}`} className={picked ? "text-primary" : "text-muted-foreground"}>
      <line x1={start.x} y1={start.y} x2={neck.x} y2={neck.y} stroke="currentColor" strokeWidth={picked ? 2 : 1.25} />
      <polygon points={head} fill="currentColor" />
      {link.label && (
        <text
          x={level ? middle.x : middle.x + 8}
          y={level ? middle.y - 9 : middle.y}
          textAnchor={level ? "middle" : "start"}
          dominantBaseline="middle"
          className="text-meta"
          fill="currentColor"
          stroke="var(--background)"
          strokeWidth={5}
          strokeLinejoin="round"
          paintOrder="stroke"
        >
          {link.label}
        </text>
      )}
      <line
        x1={start.x}
        y1={start.y}
        x2={end.x}
        y2={end.y}
        stroke="transparent"
        strokeWidth={14}
        className="pointer-events-auto cursor-pointer"
        onPointerDown={(event) => event.stopPropagation()}
        onClick={onPick}
      />
    </g>
  )
}
