// The way from the first screen of a baba down to one object, and back up, as the address tells it.
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import type { PointerEvent, ReactNode, RefObject } from "react"
import { PanelLeft } from "lucide-react"
import { update, useDescription, useFrame } from "../adapters/baba.ts"
import type { Patch } from "../contracts/sdk.ts"
import { Button } from "../ui/button.tsx"
import { Screen, Side } from "../ui/screen.tsx"
import type { Read } from "../ui/screen.tsx"
import { keepSide, SIDE_MAX, SIDE_MIN, sideState } from "./side.ts"

export interface Level {
  /** The fields of the address that name this object. The first level has none. */
  fields?: readonly string[]
  /** Whether it is on the way. By default it is when all its fields are filled. */
  open?: boolean
  /** Other fields that end with it, such as a search. */
  leave?: Patch
  /** The list it belongs to. Back leads there when the object was opened by its address alone. */
  list?: { title: string; at: Patch }
  /** Called for the screen, and for the title that Back names. */
  show: () => Shown
}
export interface Shown {
  title: string
  /** A fuller name for the HUD and pins, where nothing around it says what it belongs to. */
  name?: string
  /** A shorter name for Back, such as `#16`, when the title is a sentence. */
  short?: string
  detail?: ReactNode
  actions?: ReactNode
  /** A `Toolbar` for the content. It stays above it. */
  toolbar?: ReactNode
  /** What this screen reads. It gets the refresh button, the progress and the errors. */
  reads?: Read | readonly Read[]
  /** Gives the body the whole place below the bar, for the work itself: a player, a diff, a picture, an editor. */
  fill?: boolean
  body?: ReactNode
  /**
   * What leads to the levels below, such as a `Tree` or `Rows`. On a wide screen it stays beside them. On a narrow one it
   * follows the body.
   */
  side?: ReactNode
  /** What stays above the side while it scrolls, such as a `SearchField` or a `Segmented`. */
  sideTop?: ReactNode
}

const WIDE = 720
/** Follows the place and not the window, because a view can stand inside another one. */
function useRoomy(ref: RefObject<HTMLElement | null>) {
  const [roomy, setRoomy] = useState(innerWidth >= WIDE)
  useLayoutEffect(() => {
    const measure = () => setRoomy(ref.current!.clientWidth >= WIDE)
    measure()
    const sizes = new ResizeObserver(measure)
    sizes.observe(ref.current!)
    return () => sizes.disconnect()
  }, [ref])
  return roomy
}

/**
 * One screen per object. The last open level is on the screen, Back names the one above and takes this one out of the
 * address. A level with a `side` keeps it beside the levels below where the screen is wide enough.
 */
export function Levels({ id, levels }: { id: string; levels: readonly Level[] }) {
  const frame = useFrame()
  const root = useRef<HTMLDivElement>(null)
  const roomy = useRoomy(root)
  const [side, setSide] = useState(sideState)
  const path = levels.filter(({ open, fields = [] }) => open ?? fields.every((field) => !!frame[field]?.length))
  const last = path.length - 1
  const shown = path.map((level) => level.show())
  const now = shown[last]!
  const top = shown[0] ?? levels[0]!.show()
  // Before the object is read, its screen goes by the name of the baba.
  useDescription(frame, { title: now.name || now.title || top.title })

  /** The way from one level to the one above. */
  function backFrom(at: number) {
    if (at <= 0) return undefined
    const level = path[at]!
    // An object that was opened by its address alone still has a list around it.
    const list = path[at - 1] === levels[0] ? level.list : undefined
    const up = shown[at - 1]!
    return {
      label: list?.title || up.short || up.title || top.title,
      onClick: () => update({ ...leave(at), ...list?.at }),
    }
  }
  /** Takes a level and all below it out of the address. */
  function leave(at: number): Patch {
    return Object.assign(
      {},
      ...path.slice(at).map(({ fields = [], leave }) => ({
        ...Object.fromEntries(fields.map((field) => [field, null])),
        ...leave,
      }))
    )
  }
  const host = roomy ? shown.findLastIndex((s) => s.side) : -1
  const beside = host >= 0
  function hide(hidden: boolean) {
    const next = { ...side, hidden }
    keepSide(next)
    setSide(next)
  }
  useEffect(() => {
    if (!beside) return
    function press(e: KeyboardEvent) {
      if (e.key !== "b" || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return
      e.preventDefault()
      hide(!side.hidden)
    }
    window.addEventListener("keydown", press)
    return () => window.removeEventListener("keydown", press)
  })

  const toggle = (
    <Button
      variant="ghost"
      size="icon"
      hint={side.hidden ? "Show the side" : "Hide the side"}
      shortcut="Ctrl B"
      onClick={() => hide(!side.hidden)}
    >
      <PanelLeft />
    </Button>
  )
  const up = beside && last <= host + 1 && !side.hidden ? undefined : backFrom(last)
  const open = beside && !side.hidden
  const screen = (
    <Screen
      id={id}
      place={JSON.stringify(path.flatMap(({ fields = [] }) => fields.map((field) => [field, frame[field]])))}
      title={now.title}
      detail={now.detail}
      back={beside ? undefined : up}
      lead={
        beside ? (
          <>
            {side.hidden && toggle}
            {up && (
              <Button variant="ghost" className="min-w-0 shrink text-muted-foreground" onClick={up.onClick}>
                <span className="truncate">{up.label}</span>
              </Button>
            )}
          </>
        ) : undefined
      }
      actions={now.actions}
      toolbar={now.toolbar}
      fill={now.fill && (beside || !now.side)}
      reads={now.reads}
    >
      {now.body}
      {!beside && now.side && (
        <>
          {now.sideTop}
          {now.side}
        </>
      )}
    </Screen>
  )
  const of = shown[host]
  return (
    <div
      ref={root}
      className="grid h-full min-h-0 min-w-0 grid-rows-1"
      style={{ gridTemplateColumns: open ? `${side.width}px minmax(0, 1fr)` : "minmax(0, 1fr)" }}
    >
      {open && of && (
        <div className="relative min-w-0 bg-well">
          <Side
            id={id}
            title={of.title}
            back={backFrom(host)}
            onTitle={last > host ? () => update(leave(host + 1)) : undefined}
            end={toggle}
            top={of.sideTop}
          >
            {of.side}
          </Side>
          <Edge
            width={side.width}
            onWidth={(width) => setSide({ ...side, width })}
            onEnd={(width) => keepSide({ ...side, width })}
          />
        </div>
      )}
      {/* A side with nothing open beside it leaves the place empty. */}
      <div className="min-h-0 min-w-0">{(!open || last > host || now.body) && screen}</div>
    </div>
  )
}

/** The edge of the side. It drags, and the arrows move it. */
function Edge({
  width,
  onWidth,
  onEnd,
}: {
  width: number
  onWidth: (width: number) => void
  onEnd: (width: number) => void
}) {
  const from = useRef<{ x: number; width: number }>(undefined)
  const within = (width: number) => Math.round(Math.min(Math.max(width, SIDE_MIN), SIDE_MAX, innerWidth - 320))
  const at = (e: PointerEvent) => within(from.current!.width + e.clientX - from.current!.x)
  return (
    <div
      role="separator"
      aria-label="Width of the side"
      aria-orientation="vertical"
      aria-valuenow={width}
      aria-valuemin={SIDE_MIN}
      aria-valuemax={SIDE_MAX}
      tabIndex={0}
      className="absolute inset-y-0 -right-1 z-20 w-2 cursor-col-resize touch-none after:absolute after:inset-y-0 after:left-[3px] after:w-0.5 hover:after:bg-border active:after:bg-ring"
      onPointerDown={(e) => {
        if (e.button) return
        e.currentTarget.setPointerCapture(e.pointerId)
        from.current = { x: e.clientX, width }
      }}
      onPointerMove={(e) => from.current && onWidth(at(e))}
      onPointerUp={(e) => {
        if (!from.current) return
        onEnd(at(e))
        from.current = undefined
      }}
      onLostPointerCapture={() => (from.current = undefined)}
      onKeyDown={(e) => {
        const step = { ArrowLeft: -16, ArrowRight: 16 }[e.key]
        if (!step) return
        e.preventDefault()
        onWidth(within(width + step))
        onEnd(within(width + step))
      }}
    />
  )
}
