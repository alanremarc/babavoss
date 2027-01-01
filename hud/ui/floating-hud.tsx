// The current view’s floating avatar expands into the open stack without reserving any of the baba's viewport.
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react"
import { LocateFixed, X } from "lucide-react"
import { ActionMenu, type MenuAction } from "./menu.tsx"
import { Button } from "./button.tsx"
import { HOME_ID, type Baba } from "../contracts/library.ts"
import { isModifiedClick } from "../core/keys.ts"
import type { View } from "../core/library.ts"
import { arrange, opensLeft, placeStack } from "../core/stack-place.ts"
import { Mark } from "./mark.tsx"
import { runNames } from "./run-names.ts"
import { cn } from "./cn.ts"

// The corner under a baba's leading column, which ends with room for it.
const initial = { x: 0, y: 1 }
export type Position = typeof initial
const fraction = (n: unknown): n is number => typeof n === "number" && n >= 0 && n <= 1

/** Where the avatar was left. Voss keeps it, so that every page draws it there at once. */
export function positionOf(point: unknown): Position {
  if (point && typeof point === "object" && "x" in point && "y" in point && fraction(point.x) && fraction(point.y))
    return { x: point.x, y: point.y }
  return initial
}

const clamp = (n: number) => Math.min(1, Math.max(0, n))

/** As long as a long press takes on Android. A shorter one leaves no time to start a drag. */
const holdDelay = 400
/** A pointer that travels this far before the hold drags the avatar. A finger trembles more. */
const dragStart = { mouse: 3, touch: 8 }
const padding = 4
const gap = 1
/** A pointer this close to the stack still points at its nearest entry. */
const slack = 24

// A damped spring sampled once. It passes its target by about 3% and settles.
const spring = (() => {
  const damping = 0.74
  const speed = 7.6
  const wave = speed * Math.sqrt(1 - damping ** 2)
  const at = (t: number) =>
    1 - Math.exp(-damping * speed * t) * (Math.cos(wave * t) + ((damping * speed) / wave) * Math.sin(wave * t))
  const points = Array.from({ length: 29 }, (_, i) => at(i / 28).toFixed(4))
  return `linear(${["0", ...points.slice(1, -1), "1"].join(", ")})`
})()
const opening = { duration: 260, easing: spring, fill: "both" } as const
const closing = { duration: 130, easing: "cubic-bezier(0.3, 0, 0.1, 1)", fill: "both" } as const

interface Size {
  width: number
  height: number
  handle: number
  row: number
  stack: number
}

interface Props {
  current: Baba
  title: string
  url: string
  entries: View[]
  attention: boolean
  expanded: boolean
  expand: (open: boolean) => void
  dismiss: (entry: View) => void
  actions: (entry?: View) => MenuAction[]
  place: Position
  onPlace: (position: Position) => void
}

function placeOf(app: Baba, url: string) {
  // Home has no project of its own. Its address names the one it shows.
  if (app.id === HOME_ID) return /^\/(?!settings\b)([^@?/]+)/.exec(url)?.[1] ?? ""
  return app.worktree ? app.project + " / " + app.worktree.name : app.project || "Personal"
}

interface StackProps extends Props {
  position: Position
  size: Size
  /** The entry under a held pointer. */
  aimed?: string
  held: boolean
}

// A collapsing stack keeps showing what it held, whatever the chosen entry changes.
const Stack = memo(
  function Stack(props: StackProps) {
    const { current, title, url, entries, attention, expand, dismiss, actions, position, size, aimed, held } = props
    const list = useRef<HTMLDivElement>(null)
    const isActive = (entry: View) => (entry.app!.id === HOME_ID ? current.id === HOME_ID : entry.url === url)
    const index = Math.max(0, entries.findIndex(isActive))
    const place = placeStack({
      count: entries.length,
      index,
      center: position.y * (size.height - size.handle) + size.handle / 2,
      room: size.height,
      row: size.row,
      gap,
      padding,
    })
    const rows = arrange(entries, index, place.index)
    // A stack that opens to the left keeps its marks in the avatar's column, at the end of each row.
    const leftward = opensLeft({
      start: position.x * (size.width - size.handle),
      handle: size.handle,
      room: size.width,
      stack: size.stack,
    })
    useLayoutEffect(() => {
      list.current!.scrollTop = place.scroll
    }, [url, place.scroll])
    useEffect(() => {
      if (held) return
      list.current?.querySelector<HTMLElement>("[aria-current]")?.focus({ preventScroll: true })
    }, [held, url])
    useLayoutEffect(() => {
      list.current?.querySelector("[data-aimed]")?.scrollIntoView({ block: "nearest" })
    }, [aimed])
    const here = placeOf(current, url)
    return (
      <nav
        aria-label="Open babas"
        className="absolute w-(--stack) max-w-full text-popover-foreground"
        style={{
          [leftward ? "right" : "left"]:
            `clamp(0px, ${(leftward ? 1 - position.x : position.x) * 100}% - ${leftward ? 1 - position.x : position.x} * var(--handle), max(0px, 100% - var(--stack)))`,
          top: place.top,
          height: place.height,
        }}
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return
          e.preventDefault()
          const links = Array.from(e.currentTarget.querySelectorAll("a"))
          const from = links.indexOf(document.activeElement as HTMLAnchorElement)
          links[(from + (e.key === "ArrowDown" ? 1 : -1) + links.length) % links.length]?.focus()
        }}
      >
        {/* The panel stretches past its size and back. Its content stays where it is. */}
        <div data-panel className="absolute inset-0 rounded-[1.125rem] bg-popover shadow-popover ring-1 ring-border" />
        <div data-content className="absolute inset-0 rounded-[1.125rem] p-1">
          <div
            ref={list}
            className="scroll-fade h-full space-y-px overflow-y-auto overscroll-contain rounded-[0.875rem]"
          >
            {rows.map((entry, at) => {
              const app = entry.app!
              const home = app.id === HOME_ID
              const active = isActive(entry)
              const name = home ? "Home" : active ? title : entry.title
              const place = placeOf(app, entry.url)
              const label = [...new Set([name, home ? "" : app.title, place])].filter(Boolean).join(" · ")
              return (
                <ActionMenu key={home ? app.id : entry.url} actions={() => actions(active ? undefined : entry)}>
                  <div
                    data-row={held ? undefined : ""}
                    data-aimed={entry.url === aimed || undefined}
                    className={cn(
                      "group/row relative flex h-(--row) items-center rounded-md ring-inset has-[a:focus-visible]:ring-1 has-[a:focus-visible]:ring-ring",
                      (held && aimed ? entry.url === aimed : active) ? "bg-accent" : !held && "hover:bg-muted",
                      // Only the ends of the list follow the panel’s corners.
                      at === 0 && "rounded-t-[0.875rem]",
                      at === rows.length - 1 && "rounded-b-[0.875rem]"
                    )}
                  >
                    <a
                      href={entry.url}
                      aria-current={active ? "page" : undefined}
                      aria-label={label}
                      title={held ? undefined : label}
                      className={cn(
                        "flex h-full min-w-0 flex-1 items-center gap-2 text-sm font-medium outline-none",
                        leftward ? "px-1.5 pointer-coarse:px-2.5" : "pl-1.5 pointer-coarse:pl-2.5"
                      )}
                      onClick={(e) => {
                        if (entry.url === location.pathname + location.search && !isModifiedClick(e)) e.preventDefault()
                        expand(false)
                      }}
                    >
                      <span data-mark className={cn("relative", leftward && "order-last")}>
                        <Mark id={app.id} className="size-4" />
                        {active && attention && (
                          <span className="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-warning" />
                        )}
                      </span>
                      <span className={cn("truncate", place !== here && "max-w-[65%] shrink-0")}>{name}</span>
                      {/* The mark names the baba. A place matters only when it is not this one. */}
                      {place !== here && (
                        <span
                          className={cn(
                            "truncate text-xs font-normal text-subtle-foreground",
                            home && !leftward && "pr-2.5"
                          )}
                        >
                          {place.split(" / ").at(-1)}
                        </span>
                      )}
                      {/* The close button lies here, between the title and the mark. */}
                      {leftward && <span className={cn("grow", !home && "min-w-3 pointer-coarse:min-w-6")} />}
                    </a>
                    {!home && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className={cn(
                          "mx-0.5 text-subtle-foreground opacity-0 transition-none focus-visible:opacity-100 pointer-coarse:size-9 pointer-coarse:opacity-100",
                          !held && "group-hover/row:opacity-100",
                          leftward && "absolute right-6 pointer-coarse:right-7"
                        )}
                        aria-label={"Close " + name}
                        onClick={() => dismiss(entry)}
                      >
                        <X />
                      </Button>
                    )}
                  </div>
                </ActionMenu>
              )
            })}
          </div>
        </div>
      </nav>
    )
  },
  (_, next) => !next.expanded
)

/** The entry nearest to a point on or beside the stack. */
function aim(root: HTMLElement, x: number, y: number) {
  const box = root.querySelector("[data-panel]")?.parentElement?.getBoundingClientRect()
  if (!box || x < box.left - slack || x > box.right + slack || y < box.top - slack || y > box.bottom + slack) return
  const inside = Math.min(box.bottom - padding - 1, Math.max(box.top + padding, y))
  return Array.from(root.querySelectorAll<HTMLAnchorElement>("nav a")).find(
    (link) => link.getBoundingClientRect().bottom + gap > inside
  )
}

export function FloatingHUD(props: Props) {
  const { current, title, url, attention, expanded, expand, actions, place, onPlace } = props
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const avatar = useRef<HTMLSpanElement>(null)
  const [position, setPosition] = useState(place)
  const [size, setSize] = useState<Size>()
  const [dragging, setDragging] = useState(false)
  // The stack stays on screen while it collapses.
  const [present, setPresent] = useState(false)
  if (expanded && !present) setPresent(true)

  useLayoutEffect(() => {
    const measure = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize)
      const length = (name: string) => parseFloat(getComputedStyle(root.current!).getPropertyValue(name)) * rem
      setSize({
        width: root.current!.clientWidth,
        height: root.current!.clientHeight,
        handle: button.current!.offsetHeight,
        row: length("--row"),
        stack: length("--stack"),
      })
    }
    const observer = new ResizeObserver(measure)
    observer.observe(root.current!)
    observer.observe(button.current!)
    measure()
    return () => observer.disconnect()
  }, [])

  // The avatar and the active entry are one object: its mark travels while the panel grows out of it.
  const running = useRef<Animation[]>([])
  useLayoutEffect(() => {
    const panel = root.current!.querySelector<HTMLElement>("[data-panel]")
    const content = root.current!.querySelector<HTMLElement>("[data-content]")
    if (!panel || !content || !avatar.current) return
    const from = { panel: panel.getBoundingClientRect(), avatar: avatar.current.getBoundingClientRect() }
    const interrupted = running.current.length > 0
    for (const animation of running.current) animation.cancel()
    const rest = avatar.current.getBoundingClientRect()
    const full = panel.getBoundingClientRect()
    const links = Array.from(root.current!.querySelectorAll<HTMLAnchorElement>("nav a"))
    const active = links.find((link) => link.ariaCurrent)
    const entry = (!expanded && links.find((link) => link.getAttribute("href") === url)) || active
    const own = entry!.querySelector("[data-mark]")!
    const mark = own.getBoundingClientRect()
    const inset = (box: DOMRect) =>
      [box.top - full.top, full.right - box.right, full.bottom - box.bottom, box.left - full.left]
        .map((n) => n + "px")
        .join(" ")
    const over = (box: DOMRect) =>
      `translate(${box.left + box.width / 2 - rest.left - rest.width / 2}px, ${box.top + box.height / 2 - rest.top - rest.height / 2}px) scale(${box.width / rest.width})`
    const round = { small: rest.height / 2 + "px", full: getComputedStyle(panel).borderRadius }
    const start = expanded ? (interrupted ? from.panel : rest) : from.panel
    const end = expanded ? full : rest
    const radius = expanded ? [round.small, round.full] : [round.full, round.small]
    const quiet = matchMedia("(prefers-reduced-motion: reduce)").matches
    const timing = { ...(expanded ? opening : closing), ...(quiet && { duration: 1 }) }
    const halo = getComputedStyle(avatar.current).boxShadow
    const travels =
      expanded || (entry === active && interrupted)
        ? [over(interrupted ? from.avatar : rest), over(expanded ? mark : rest)]
        : [over(mark), over(rest)]
    running.current = [
      panel.animate({ inset: [inset(start), inset(end)], borderRadius: radius }, timing),
      content.animate(
        {
          clipPath: [`inset(${inset(start)} round ${radius[0]})`, `inset(${inset(end)} round ${radius[1]})`],
          opacity: expanded ? [1, 1] : [1, 0],
        },
        timing
      ),
      avatar.current.animate(
        { transform: travels, boxShadow: expanded ? [halo, "0 0 0 0 #0000"] : ["0 0 0 0 #0000", halo] },
        timing
      ),
    ]
    if (expanded) {
      // The entry’s own mark lies exactly below by then, and scrolls with the list.
      running.current.push(
        avatar.current.animate({ opacity: [1, 0] }, { delay: timing.duration, duration: 1, fill: "forwards" })
      )
      return
    }
    // The chosen mark leaves its row for the avatar.
    running.current.push(own.animate({ opacity: [0, 0] }, timing))
    let latest = true
    void Promise.all(running.current.map((animation) => animation.finished)).then(
      () => {
        if (latest) setPresent(false)
      },
      () => {}
    )
    return () => {
      latest = false
    }
  }, [expanded])
  // The final frame holds until the stack has left the document.
  useLayoutEffect(() => {
    if (present) return
    for (const animation of running.current) animation.cancel()
    running.current = []
  }, [present])

  useEffect(() => {
    if (!expanded) return
    const hide = () => expand(false)
    // The HUD may have a root of its own, which hides from the document what was touched in it.
    const menu = () => (root.current!.getRootNode() as ParentNode).querySelector('[role="menu"]')
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || menu()) return
      hide()
      button.current?.focus({ preventScroll: true })
    }
    function outside(event: Event) {
      const [target] = event.composedPath()
      if (target instanceof Node && !root.current?.contains(target) && !menu()) hide()
    }
    window.addEventListener("keydown", escape, true)
    window.addEventListener("blur", hide)
    document.addEventListener("pointerdown", outside)
    document.addEventListener("focusin", outside)
    return () => {
      window.removeEventListener("keydown", escape, true)
      window.removeEventListener("blur", hide)
      document.removeEventListener("pointerdown", outside)
      document.removeEventListener("focusin", outside)
    }
  }, [expanded, expand])

  const [held, setHeld] = useState(false)
  const [aimed, setAimed] = useState<string>()
  const hold = useRef<{
    id: number
    timer: number
    /** The hold is over and the stack opens, though it may not be drawn yet. */
    opened: boolean
    x: number
    y: number
    left: boolean
    /** Set once the pointer drags the avatar: where both started. */
    drag?: { x: number; y: number; position: Position }
  } | null>(null)
  useEffect(() => () => window.clearTimeout(hold.current?.timer), [])
  useEffect(() => runNames(root.current!.getRootNode() as Document | ShadowRoot), [])
  function point(x: number, y: number) {
    const link = aim(root.current!, x, y)
    if (link?.ariaCurrent !== "page") hold.current!.left = true
    setAimed(link?.getAttribute("href") ?? undefined)
    return link
  }
  // The stack opens under a pointer that may already have moved on.
  useLayoutEffect(() => {
    if (expanded && hold.current) point(hold.current.x, hold.current.y)
  }, [expanded])
  function release() {
    window.clearTimeout(hold.current?.timer)
    hold.current = null
    setHeld(false)
    setDragging(false)
    setAimed(undefined)
  }

  function save(next: Position) {
    setPosition(next)
    onPlace(next)
  }
  const nudge = (dx: number, dy: number, from = position) => ({
    x: clamp(from.x + dx / Math.max(1, size!.width - size!.handle)),
    y: clamp(from.y + dy / Math.max(1, size!.height - size!.handle)),
  })
  useEffect(() => {
    if (!dragging) return
    function cancel(event: KeyboardEvent) {
      if (event.key !== "Escape") return
      const from = hold.current?.drag?.position
      release()
      if (from) setPosition(from)
    }
    window.addEventListener("keydown", cancel, true)
    return () => window.removeEventListener("keydown", cancel, true)
  }, [dragging])

  const own = (): MenuAction[] => [
    ...actions(),
    { label: "Reset position", icon: LocateFixed, divider: true, run: () => save(initial) },
  ]
  const identity = [current.worktree?.name, current.title, title !== current.title && title].filter(Boolean).join(" · ")
  return (
    <div
      ref={root}
      className="pointer-events-none fixed inset-5 bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-30 [--handle:2.25rem] [--row:1.75rem] [--stack:15rem] pointer-coarse:[--handle:2.75rem] pointer-coarse:[--row:2.5rem] pointer-coarse:[--stack:18rem]"
    >
      {/* Keep the baba from taking the pointer. */}
      {held && <div className={cn("pointer-events-auto fixed inset-0", dragging && "cursor-grabbing")} />}
      {present && size && (
        <div className="pointer-events-auto contents" inert={!expanded}>
          <Stack
            {...props}
            actions={(entry) => (entry ? actions(entry) : own())}
            position={position}
            size={size}
            aimed={aimed}
            held={held}
          />
        </div>
      )}
      <ActionMenu actions={own}>
        <Button
          ref={button}
          id="switch"
          variant="ghost"
          className={cn(
            "absolute size-(--handle) touch-none rounded-full border-0 p-0 hover:bg-transparent active:not-aria-[haspopup]:translate-y-0 aria-expanded:bg-transparent dark:hover:bg-transparent",
            (!expanded || held) && "pointer-events-auto",
            dragging && "cursor-grabbing"
          )}
          style={{
            left: position.x * 100 + "%",
            top: position.y * 100 + "%",
            transform: `translate(${-position.x * 100}%, ${-position.y * 100}%)`,
          }}
          onContextMenu={() => expand(false)}
          aria-label={"Switch view · " + identity + (attention ? " · Needs attention" : "")}
          aria-keyshortcuts="Control+k Meta+k"
          aria-description="Use arrow keys to move. Shift+F10 for view actions."
          aria-expanded={expanded}
          onKeyDown={(e) => {
            if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
            const dx = Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft")
            const dy = Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp")
            if (!dx && !dy) return
            e.preventDefault()
            save(nudge(dx * 24, dy * 24))
          }}
          onPointerDown={(e) => {
            if (!e.isPrimary || e.button !== 0) return
            // A held finger opens the stack, not the menu.
            if (e.pointerType !== "mouse") e.preventDefault()
            hold.current = {
              id: e.pointerId,
              timer: window.setTimeout(() => {
                hold.current!.opened = true
                expand(true)
              }, holdDelay),
              opened: false,
              x: e.clientX,
              y: e.clientY,
              left: false,
            }
            setHeld(true)
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onPointerMove={(e) => {
            const now = hold.current
            if (now?.id !== e.pointerId) return
            if (now.opened) {
              now.x = e.clientX
              now.y = e.clientY
              if (expanded) point(e.clientX, e.clientY)
              return
            }
            if (!now.drag) {
              const reach = e.pointerType === "touch" ? dragStart.touch : dragStart.mouse
              if (Math.hypot(e.clientX - now.x, e.clientY - now.y) < reach) return
              window.clearTimeout(now.timer)
              now.drag = { x: now.x, y: now.y, position }
              setDragging(true)
            }
            setPosition(nudge(e.clientX - now.drag.x, e.clientY - now.drag.y, now.drag.position))
          }}
          onPointerUp={(e) => {
            if (hold.current?.id !== e.pointerId) return
            const { drag } = hold.current
            if (drag) {
              release()
              save(nudge(e.clientX - drag.x, e.clientY - drag.y, drag.position))
              return
            }
            const link = expanded ? point(e.clientX, e.clientY) : undefined
            const { left } = hold.current
            release()
            if (link && !link.ariaCurrent) link.click()
            else expand(!left)
          }}
          onLostPointerCapture={(e) => {
            if (hold.current?.id !== e.pointerId) return
            if (hold.current.drag) setPosition(hold.current.drag.position)
            release()
            expand(false)
          }}
          // The click that follows a tap would land on the entry drawn under the finger.
          onTouchEnd={(e) => e.cancelable && e.preventDefault()}
          onClick={(e) => {
            // A pointer already decided on release.
            if (!e.detail) expand(true)
          }}
        >
          <span
            ref={avatar}
            className="relative rounded-full bg-background shadow-[0_0_0_2px_var(--background),0_2px_8px_2px_#0002] group-hover/button:shadow-[0_0_0_2px_var(--background),0_0_0_3px_var(--input),0_2px_8px_2px_#0002]"
          >
            <Mark id={current.id} className="size-7" />
            {attention && (
              <span className="absolute top-0 right-0 size-2 rounded-full bg-warning ring-2 ring-background" />
            )}
          </span>
        </Button>
      </ActionMenu>
    </div>
  )
}
