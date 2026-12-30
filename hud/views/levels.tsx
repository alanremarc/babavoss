// The way from the first screen of a baba down to one object, and back up, as the address tells it.
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import type { ReactNode, RefObject } from "react"
import { PanelLeft } from "lucide-react"
import { Button } from "../ui/button.tsx"
import { Screen, Side } from "../ui/screen.tsx"
import type { Read } from "../ui/screen.tsx"
import { Edge } from "./edge.tsx"
import { keepPanel, panelState } from "./panels.ts"
import type { PanelState } from "./panels.ts"
import { usePath } from "./path.ts"
import type { Named, Step } from "./path.ts"

export type Level = Step<Shown>
export interface Shown extends Named {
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
export function Levels({ levels }: { levels: readonly Level[] }) {
  const root = useRef<HTMLDivElement>(null)
  const roomy = useRoomy(root)
  const [side, setSide] = useState(panelState("side"))
  const { shown, now, last, end, backFrom, place } = usePath(levels)
  const host = roomy ? shown.findLastIndex((s) => s.side) : -1
  const beside = host >= 0
  function keep(next: PanelState) {
    keepPanel("side", next)
    setSide(next)
  }
  useEffect(() => {
    if (!beside) return
    function press(e: KeyboardEvent) {
      if (e.defaultPrevented || e.key !== "b" || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return
      e.preventDefault()
      keep({ ...side, hidden: !side.hidden })
    }
    window.addEventListener("keydown", press)
    return () => window.removeEventListener("keydown", press)
  })

  const toggle = (
    <Button
      variant="ghost"
      size="icon"
      // It stays here while the side comes and goes.
      className="absolute top-1.5 left-1.5 z-20"
      hint={side.hidden ? "Show the side" : "Hide the side"}
      shortcut="mod+b"
      onClick={() => keep({ ...side, hidden: !side.hidden })}
    >
      <PanelLeft />
    </Button>
  )
  const up = beside && last <= host + 1 && !side.hidden ? undefined : backFrom(last)
  const open = beside && !side.hidden
  const screen = (
    <Screen
      place={place(last)}
      title={now.title}
      detail={now.detail}
      back={beside ? undefined : up}
      lead={
        beside ? (
          <>
            {side.hidden && now.fill && <span className="size-8 shrink-0" />}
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
      className="relative grid h-full min-h-0 min-w-0 grid-rows-1"
      style={{ gridTemplateColumns: open ? `${side.width}px minmax(0, 1fr)` : "minmax(0, 1fr)" }}
    >
      {beside && toggle}
      {open && of && (
        <div className="min-w-0 bg-well">
          <Side
            title={of.title}
            back={backFrom(host)}
            onTitle={last > host ? () => end(host + 1) : undefined}
            top={of.sideTop}
          >
            {of.side}
          </Side>
        </div>
      )}
      {beside && (
        <Edge
          label="Width of the side"
          at="right"
          className="inset-y-0"
          style={{ left: open ? side.width - 4 : -2 }}
          state={side}
          onMove={setSide}
          onEnd={keep}
        />
      )}
      {/* A side with nothing open beside it leaves the place empty. */}
      <div className="min-h-0 min-w-0">{(!open || last > host || now.body) && screen}</div>
    </div>
  )
}
