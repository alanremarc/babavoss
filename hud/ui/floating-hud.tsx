// The current view’s floating avatar keeps navigation reachable without reserving any of the baba's viewport.
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { LocateFixed, X } from "lucide-react"
import { ActionMenu, type MenuAction } from "./controls.tsx"
import { Button } from "./button.tsx"
import { HOME_ID, type Baba } from "../contracts/library.ts"
import { isModifiedClick } from "../core/keys.ts"
import type { View } from "../core/library.ts"
import { useScrollFade } from "./scroll-fade.ts"
import { Mark } from "./mark.tsx"
import { cn } from "./cn.ts"

const storageKey = "voss.hud.position"
// The corner under a baba's leading column, which ends with room for it.
const initial = { x: 0, y: 1 }
type Position = typeof initial
const fraction = (n: unknown): n is number => typeof n === "number" && n >= 0 && n <= 1

function restore(): Position {
  try {
    const point: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "null")
    if (point && typeof point === "object" && "x" in point && "y" in point && fraction(point.x) && fraction(point.y))
      return { x: point.x, y: point.y }
  } catch {
    // Storage can be disabled or contain an obsolete preference.
  }
  return initial
}

// Fractions describe the available travel of the whole button, including its touch target.
function move(button: HTMLElement, from: Position, dx: number, dy: number) {
  const box = button.parentElement!
  const clamp = (n: number) => Math.min(1, Math.max(0, n))
  return {
    x: clamp(from.x + dx / Math.max(1, box.clientWidth - button.offsetWidth)),
    y: clamp(from.y + dy / Math.max(1, box.clientHeight - button.offsetHeight)),
  }
}

interface Props {
  current: Baba
  title: string
  url: string
  entries: View[]
  attention: boolean
  expanded: "hover" | "focus" | false
  expand: (mode: Props["expanded"]) => void
  dismiss: (entry: View) => void
  toggle: () => void
  actions: (entry?: View) => MenuAction[]
}

function placeOf(app: Baba, url: string) {
  // Home has no project of its own. Its address names the one it shows.
  if (app.id === HOME_ID) return /^\/(?!settings\b)([^@?/]+)/.exec(url)?.[1] ?? ""
  return app.worktree ? app.project + " / " + app.worktree.name : app.project || "Personal"
}

function Stack({ current, title, url, entries, expanded, expand, dismiss, actions }: Props) {
  const panel = useRef<HTMLElement>(null)
  const list = useRef<HTMLDivElement>(null)
  useScrollFade(list)
  useLayoutEffect(() => {
    const active = panel.current?.querySelector<HTMLAnchorElement>("[aria-current]")
    active?.scrollIntoView({ block: "nearest" })
    if (expanded === "focus") active?.focus({ preventScroll: true })
  }, [expanded, url])
  const here = placeOf(current, url)
  function row(entry: View) {
    const app = entry.app!
    const home = app.id === HOME_ID
    const active = home ? current.id === HOME_ID : entry.url === url
    const name = home ? "Home" : active ? title : entry.title
    const place = placeOf(app, entry.url)
    return (
      <ActionMenu key={home ? app.id : entry.url} actions={() => actions(entry)}>
        <div
          className={cn(
            "group/row flex h-7 items-center rounded-md ring-inset has-[a:focus-visible]:ring-1 has-[a:focus-visible]:ring-ring pointer-coarse:h-10",
            active ? "bg-accent" : "hover:bg-muted",
            // Only the ends of the list follow the panel’s corners.
            entry === entries[0] && "rounded-t-[0.875rem]",
            entry === entries.at(-1) && "rounded-b-[0.875rem]"
          )}
        >
          <a
            href={entry.url}
            aria-current={active ? "page" : undefined}
            aria-label={[...new Set([name, home ? "" : app.title, place])].filter(Boolean).join(" · ")}
            title={[...new Set([name, home ? "" : app.title, place])].filter(Boolean).join(" · ")}
            className="flex h-full min-w-0 flex-1 items-center gap-2 pl-1.5 text-sm font-medium outline-none pointer-coarse:pl-2.5"
            onClick={(e) => {
              if (entry.url === location.pathname + location.search && !isModifiedClick(e)) e.preventDefault()
              expand(false)
            }}
          >
            <Mark id={app.id} className="size-4" />
            <span className={cn("truncate", place !== here && "max-w-[65%] shrink-0")}>{name}</span>
            {/* The mark names the baba. A place matters only when it is not this one. */}
            {place !== here && (
              <span
                className={cn(
                  "truncate text-xs font-normal text-subtle-foreground",
                  home && "pr-2.5"
                )}
              >
                {place.split(" / ").at(-1)}
              </span>
            )}
          </a>
          {!home && (
            <Button
              variant="ghost"
              size="icon-sm"
              className="mx-0.5 text-subtle-foreground opacity-0 transition-none group-hover/row:opacity-100 focus-visible:opacity-100 pointer-coarse:size-9 pointer-coarse:opacity-100"
              aria-label={"Close " + name}
              onClick={() => dismiss(entry)}
            >
              <X />
            </Button>
          )}
        </div>
      </ActionMenu>
    )
  }
  return (
    <nav
      ref={panel}
      aria-label="Open babas"
      className="flex min-h-0 flex-col overflow-hidden rounded-[1.125rem] bg-popover p-1 text-popover-foreground shadow-popover ring-1 ring-border"
      onKeyDown={(e) => {
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return
        e.preventDefault()
        const links = Array.from(e.currentTarget.querySelectorAll("a"))
        const index = links.indexOf(document.activeElement as HTMLAnchorElement)
        links[(index + (e.key === "ArrowDown" ? 1 : -1) + links.length) % links.length]?.focus()
      }}
    >
      <div className="mb-px shrink-0">{row(entries[0]!)}</div>
      <div className="scroll-fade min-h-0 overflow-y-auto overscroll-contain" ref={list}>
        <div className="space-y-px">{entries.slice(1).map(row)}</div>
      </div>
    </nav>
  )
}

export function FloatingHUD(props: Props) {
  const { current, title, attention, expanded, expand, toggle, actions } = props
  const root = useRef<HTMLDivElement>(null)
  const timer = useRef<number>(undefined)
  const cancel = () => window.clearTimeout(timer.current)
  useEffect(() => () => cancel(), [])
  useEffect(() => {
    if (!expanded) return
    const hide = () => expand(false)
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || document.querySelector('[role="menu"]')) return
      hide()
      document.getElementById("switch")?.focus({ preventScroll: true })
    }
    function outside(event: Event) {
      if (
        event.target instanceof Node &&
        !root.current?.contains(event.target) &&
        !document.querySelector('[role="menu"]')
      )
        hide()
    }
    window.addEventListener("keydown", escape)
    window.addEventListener("blur", hide)
    document.addEventListener("pointerdown", outside)
    document.addEventListener("focusin", outside)
    return () => {
      window.removeEventListener("keydown", escape)
      window.removeEventListener("blur", hide)
      document.removeEventListener("pointerdown", outside)
      document.removeEventListener("focusin", outside)
    }
  }, [expanded, expand])
  const identity = [current.worktree?.name, current.title, title !== current.title && title].filter(Boolean).join(" · ")
  const [position, setPosition] = useState(restore)
  const [holding, setHolding] = useState(false)
  const drag = useRef<{ id: number; x: number; y: number; from: Position } | null>(null)
  const moved = useRef(false)
  const space = Math.max(position.y, 1 - position.y)
  const label = "Switch view · " + identity + (attention ? " · Needs attention" : "")
  function save(next: Position) {
    setPosition(next)
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
    } catch {
      // The position still works for the lifetime of this tab.
    }
  }
  return (
    <div
      ref={root}
      onPointerEnter={cancel}
      onPointerLeave={() => {
        cancel()
        if (expanded === "hover")
          timer.current = window.setTimeout(() => {
            if (!document.querySelector('[role="menu"]')) expand(false)
          }, 180)
      }}
      className="pointer-events-none fixed inset-5 bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-30 [--handle:2.25rem] [--stack:15rem] pointer-coarse:[--handle:2.75rem] pointer-coarse:[--stack:18rem]"
    >
      {/* Keep the isolated document from taking the pointer mid-drag. */}
      {holding && <div className="pointer-events-auto fixed inset-0 cursor-grabbing" />}
      {expanded && !holding && (
        <div
          className="pointer-events-auto absolute flex w-(--stack) max-w-full flex-col"
          style={{
            // Center on the handle, clamped to its travel area. In the left corner every mark lines up with it.
            left: `clamp(0px, ${position.x * 100}% + ${0.5 - position.x} * var(--handle) - var(--stack) / 2, max(0px, 100% - var(--stack)))`,
            [position.y >= 0.5 ? "bottom" : "top"]: `calc(${(1 - space) * 100}% + ${space} * var(--handle) + 4px)`,
            maxHeight: `calc(${space * 100}% - ${space} * var(--handle) - 4px)`,
          }}
        >
          <Stack {...props} />
        </div>
      )}
      <ActionMenu
        actions={() => [
          ...actions(),
          { label: "Reset position", icon: LocateFixed, divider: true, run: () => save(initial) },
        ]}
      >
        <Button
          id="switch"
          variant="ghost"
          className="pointer-events-auto absolute size-(--handle) touch-none rounded-full border-0 p-0 hover:bg-transparent active:cursor-grabbing active:not-aria-[haspopup]:translate-y-0 aria-expanded:bg-transparent dark:hover:bg-transparent"
          style={{
            left: position.x * 100 + "%",
            top: position.y * 100 + "%",
            transform: `translate(${-position.x * 100}%, ${-position.y * 100}%)`,
          }}
          onPointerEnter={(event) => {
            cancel()
            if (event.pointerType === "mouse" && !expanded && !drag.current)
              timer.current = window.setTimeout(() => expand("hover"), 180)
          }}
          onContextMenu={() => {
            cancel()
            expand(false)
          }}
          aria-label={label}
          aria-keyshortcuts="Control+k Meta+k"
          aria-description="Drag or use arrow keys to move. Shift+F10 for view actions."
          aria-expanded={!!expanded}
          onKeyDown={(e) => {
            if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
            const dx = Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft")
            const dy = Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp")
            if (!dx && !dy) return
            e.preventDefault()
            save(move(e.currentTarget, position, dx * 24, dy * 24))
          }}
          onPointerDown={(e) => {
            if (!e.isPrimary || e.button !== 0) return
            cancel()
            expand(false)
            setHolding(true)
            moved.current = false
            drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, from: position }
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onPointerMove={(e) => {
            const start = drag.current
            if (start?.id !== e.pointerId) return
            const dx = e.clientX - start.x
            const dy = e.clientY - start.y
            if (!moved.current && Math.hypot(dx, dy) < 5) return
            moved.current = true
            setPosition(move(e.currentTarget, start.from, dx, dy))
          }}
          onPointerUp={(e) => {
            const start = drag.current
            if (start?.id !== e.pointerId) return
            setHolding(false)
            drag.current = null
            if (moved.current) save(move(e.currentTarget, start.from, e.clientX - start.x, e.clientY - start.y))
          }}
          onLostPointerCapture={(e) => {
            if (drag.current?.id !== e.pointerId) return
            setPosition(drag.current.from)
            setHolding(false)
            drag.current = null
          }}
          onClick={(e) => {
            cancel()
            if (e.detail && moved.current) return
            if (e.nativeEvent instanceof PointerEvent && e.nativeEvent.pointerType === "touch") expand("focus")
            else if (!e.detail && e.currentTarget.matches(":focus-visible")) expand("focus")
            else toggle()
          }}
        >
          <span className="relative rounded-full bg-background shadow-[0_0_0_2px_var(--background),0_2px_8px_2px_#0002] group-hover/button:shadow-[0_0_0_2px_var(--background),0_0_0_3px_var(--input),0_2px_8px_2px_#0002] group-aria-expanded/button:shadow-[0_0_0_2px_var(--background),0_0_0_3px_var(--input),0_2px_8px_2px_#0002]">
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
