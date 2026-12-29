// The board of a canvas: cards where the view puts them, the links between them, an outline around each group, and a camera that belongs to this screen alone

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import type { PointerEvent as ReactPointerEvent } from "react"
import { CARD_WIDTH, GRID, snap } from "../facts.ts"
import type { CanvasFacts, CardFact, LinkFact } from "../facts.ts"
import type { Picked } from "./panel.tsx"

interface Point {
  readonly x: number
  readonly y: number
}

interface Camera extends Point {
  /** How large the canvas is drawn: 1 is its own size. */
  readonly k: number
}

const MIN_ZOOM = 0.2
const MAX_ZOOM = 2
/** A press that moves less than this is a click. */
const SLACK = 3
const GROUP_PAD = 16
/** The height the title above and the buttons below take from the board. */
const CHROME = 56
/** The room left around the cards when all of them are shown. */
const MARGIN = 32

const clamp = (n: number, low: number, high: number): number => Math.min(high, Math.max(low, n))
const centerOf = (card: CardFact): Point => ({ x: card.x + CARD_WIDTH / 2, y: card.y + card.h / 2 })

/** The box around some cards. */
function boundsOf(cards: readonly CardFact[]) {
  return {
    left: Math.min(...cards.map((card) => card.x)),
    top: Math.min(...cards.map((card) => card.y)),
    right: Math.max(...cards.map((card) => card.x + CARD_WIDTH)),
    bottom: Math.max(...cards.map((card) => card.y + card.h)),
  }
}

/** Where the line from a card's middle toward a point leaves the card. */
function edgeToward(card: CardFact, toward: Point): Point {
  const from = centerOf(card)
  const dx = toward.x - from.x
  const dy = toward.y - from.y

  if (dx === 0 && dy === 0) {
    return from
  }
  const reach = Math.min(
    dx === 0 ? Infinity : CARD_WIDTH / 2 / Math.abs(dx),
    dy === 0 ? Infinity : card.h / 2 / Math.abs(dy)
  )

  return { x: from.x + dx * reach, y: from.y + dy * reach }
}

/** The camera that shows all cards in what the panel, the title and the buttons leave free. */
function cameraOnAll(board: HTMLElement, cards: readonly CardFact[]): Camera {
  if (cards.length === 0) {
    return { x: MARGIN, y: CHROME + MARGIN, k: 1 }
  }
  const box = board.getBoundingClientRect()
  const panel = document.querySelector("[data-panel]")?.getBoundingClientRect()
  const beside = panel !== undefined && panel.width < box.width / 2
  const free = {
    left: MARGIN,
    top: CHROME + MARGIN,
    right: (panel && beside ? panel.left : box.width) - MARGIN,
    bottom: (panel && !beside ? panel.top : box.height - CHROME) - MARGIN,
  }
  const { left, top, right, bottom } = boundsOf(cards)
  const k = clamp(
    Math.min(
      Math.max(200, free.right - free.left) / (right - left),
      Math.max(120, free.bottom - free.top) / (bottom - top)
    ),
    MIN_ZOOM,
    1
  )

  return {
    k,
    x: (free.left + free.right) / 2 - ((left + right) / 2) * k,
    y: (free.top + free.bottom) / 2 - ((top + bottom) / 2) * k,
  }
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
  const board = useRef<HTMLDivElement | null>(null)
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, k: 1 })
  /** A card on its way: under the pointer, or dropped and not yet in the view. */
  const [carried, setCarried] = useState<{ readonly id: string; readonly x: number; readonly y: number } | null>(null)
  const press = useRef<{
    readonly start: Point
    readonly camera: Camera
    readonly card?: CardFact
    moved: boolean
  } | null>(null)

  const cards = facts.cards.map((card) => (carried?.id === card.id ? { ...card, x: carried.x, y: carried.y } : card))
  const byId = new Map(cards.map((card) => [card.id, card]))

  // Only on opening and when asked: a camera that moved whenever a card did would take the person's place away.
  useLayoutEffect(() => {
    setCamera(cameraOnAll(board.current!, facts.cards))
  }, [fit])

  // The wheel pans, and with Ctrl (or a pinch) it zooms around the pointer. React's own wheel listener cannot stop the page from zooming.
  useEffect(() => {
    const el = board.current!
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const box = el.getBoundingClientRect()
      const at = { x: event.clientX - box.left, y: event.clientY - box.top }

      setCamera((now) => {
        if (!event.ctrlKey) {
          return { ...now, x: now.x - event.deltaX, y: now.y - event.deltaY }
        }
        const k = clamp(now.k * Math.exp(-event.deltaY * 0.01), MIN_ZOOM, MAX_ZOOM)

        return { k, x: at.x - ((at.x - now.x) * k) / now.k, y: at.y - ((at.y - now.y) * k) / now.k }
      })
    }

    el.addEventListener("wheel", onWheel, { passive: false })

    return () => el.removeEventListener("wheel", onWheel)
  }, [])

  const pressDown = (event: ReactPointerEvent<HTMLElement>, card?: CardFact) => {
    if (event.button !== 0) {
      return
    }
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    press.current = { start: { x: event.clientX, y: event.clientY }, camera, ...(card ? { card } : {}), moved: false }
  }

  /** Where the pointer has taken what is held, or null while the press can still be a click. */
  const pulled = (event: ReactPointerEvent<HTMLElement>): Point | null => {
    const held = press.current

    if (!held) {
      return null
    }
    const by = { x: event.clientX - held.start.x, y: event.clientY - held.start.y }

    held.moved ||= Math.abs(by.x) > SLACK || Math.abs(by.y) > SLACK

    return held.moved ? by : null
  }

  const pressMove = (event: ReactPointerEvent<HTMLElement>) => {
    const by = pulled(event)
    const held = press.current

    if (!held || !by) {
      return
    }
    if (!held.card) {
      setCamera({ ...held.camera, x: held.camera.x + by.x, y: held.camera.y + by.y })
    } else if (onMove && !linking) {
      setCarried({ id: held.card.id, x: held.card.x + by.x / camera.k, y: held.card.y + by.y / camera.k })
    }
  }

  // The drop is worked out from the event: what was last drawn can lag behind the pointer.
  const pressUp = (event: ReactPointerEvent<HTMLElement>) => {
    const by = pulled(event)
    const held = press.current

    press.current = null
    if (!held) {
      return
    }
    if (!by) {
      if (held.card) {
        onPickCard(held.card.id)
      } else {
        onPickNothing()
      }
    } else if (held.card && onMove && !linking) {
      const dropped = {
        id: held.card.id,
        x: snap(held.card.x + by.x / camera.k),
        y: snap(held.card.y + by.y / camera.k),
      }

      // The card stays where it was dropped until the view says where it is.
      setCarried(dropped)
      void onMove(dropped.id, dropped.x, dropped.y).finally(() => setCarried(null))
    }
  }

  const dots = GRID * camera.k * (camera.k < 0.6 ? 5 : 1)

  return (
    <div
      ref={board}
      role="group"
      aria-label="Cards"
      className="absolute inset-0 touch-none overflow-hidden select-none"
      style={{
        backgroundImage: "radial-gradient(var(--color-dot) 1px, transparent 1px)",
        backgroundSize: `${dots}px ${dots}px`,
        backgroundPosition: `${camera.x}px ${camera.y}px`,
      }}
      onPointerDown={(event) => pressDown(event)}
      onPointerMove={pressMove}
      onPointerUp={pressUp}
      onPointerCancel={() => {
        press.current = null
        setCarried(null)
      }}
      onDoubleClick={(event) => {
        if (onAddAt && event.target === event.currentTarget) {
          const box = event.currentTarget.getBoundingClientRect()

          onAddAt(
            snap((event.clientX - box.left - camera.x) / camera.k - CARD_WIDTH / 2),
            snap((event.clientY - box.top - camera.y) / camera.k - GRID)
          )
        }
      }}
    >
      <div
        className="pointer-events-none absolute top-0 left-0 origin-top-left"
        style={{ transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.k})` }}
      >
        {facts.groups
          .filter((group) => group.length > 1)
          .map((group) => {
            const { left, top, right, bottom } = boundsOf(group.map((id) => byId.get(id)!))

            return (
              <div
                key={group.join(" ")}
                data-group={group.join(" ")}
                className="absolute rounded-2xl border border-dashed border-line bg-group"
                style={{
                  left: left - GROUP_PAD,
                  top: top - GROUP_PAD,
                  width: right - left + GROUP_PAD * 2,
                  height: bottom - top + GROUP_PAD * 2,
                }}
              />
            )
          })}

        <svg className="absolute top-0 left-0 overflow-visible" width="1" height="1">
          {facts.links.map((link) => (
            <LinkLine
              key={`${link.from} ${link.to}`}
              link={link}
              from={byId.get(link.from)!}
              to={byId.get(link.to)!}
              both={facts.links.some((other) => other.from === link.to && other.to === link.from)}
              picked={picked?.kind === "link" && picked.from === link.from && picked.to === link.to}
              onPick={() => onPickLink(link.from, link.to)}
            />
          ))}
        </svg>

        {cards.map((card) => (
          <article
            key={card.id}
            data-card={card.id}
            role="button"
            tabIndex={0}
            aria-label={`${card.id} ${card.title}`}
            className={[
              "pointer-events-auto absolute overflow-hidden rounded-lg border bg-card px-3 py-[11px]",
              carried?.id === card.id ? "z-10 shadow-float" : "shadow-card",
              picked?.kind === "card" && picked.id === card.id
                ? "border-accent ring-2 ring-accent/30"
                : linking
                  ? "border-line hover:border-accent"
                  : "border-line",
              linking ? "cursor-crosshair" : onMove ? "cursor-grab" : "",
            ].join(" ")}
            style={{ left: card.x, top: card.y, width: CARD_WIDTH, height: card.h }}
            onPointerDown={(event) => pressDown(event, card)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault()
                onPickCard(card.id)
              }
            }}
          >
            <div className="flex h-5 items-center gap-1.5">
              <h2 className="min-w-0 flex-1 truncate font-semibold">{card.title}</h2>
              <span className="shrink-0 font-mono text-badge text-faint">{card.id}</span>
            </div>
            {card.text && <p className="mt-3 line-clamp-6 whitespace-pre-wrap text-soft">{card.text}</p>}
          </article>
        ))}
      </div>

      {cards.length === 0 && (
        <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-soft">
          {onAddAt ? "Double-click to put down the first card" : "No card yet"}
        </p>
      )}
    </div>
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
    <g data-link={`${link.from} ${link.to}`} className={picked ? "text-accent" : "text-faint"}>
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
          stroke="var(--color-ground)"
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
