// Short messages in the corner of the work: a long job, a lasting problem, a way back. They move nothing.
import { Children, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react"
import type { FocusEvent, ReactNode } from "react"
import { createPortal } from "react-dom"
import { X } from "lucide-react"
import { Action } from "./action.tsx"
import { Bias } from "./bias.ts"
import { Button } from "./button.tsx"
import { cn } from "./cn.ts"
import { Dot } from "./dot.tsx"
import type { DotMark } from "./dot.tsx"
import type { MenuAction } from "./menu.tsx"
import { Progress } from "./progress.tsx"
import { surface } from "./surface.ts"

export interface Told {
  text: string
  /** `danger` stays until the person closes it. */
  tone?: "danger"
  /** Takes it back. Give it to everything that is done at once and can be undone. */
  undo?: () => unknown
}
interface Item extends Told {
  id: number
}
const LEAVES = 8000
const MOST = 3
const words: Record<DotMark["tone"], string> = {
  busy: "Running",
  success: "Done",
  warning: "Needs attention",
  danger: "Failed",
  muted: "Note",
}

function store<T>(start: T) {
  let now = start
  const drawn = new Set<() => void>()
  return {
    get: () => now,
    set(next: T) {
      now = next
      drawn.forEach((draw) => draw())
    },
    subscribe: (draw: () => void) => (drawn.add(draw), () => void drawn.delete(draw)),
  }
}
const items = store<readonly Item[]>([])
/** The corners on the page. That of a layout comes before that of the page itself. */
const corners = store<readonly HTMLElement[]>([])
let count = 0
const drop = (id: number) => items.set(items.get().filter((item) => item.id !== id))

/** Says once what cannot be seen otherwise. With `undo` the person can take it back for some seconds, also with Ctrl+Z. */
export function notify(told: Told) {
  // The same words twice are one message, and only the newest can be taken back by its words.
  const others = items.get().filter((item) => item.text !== told.text)
  items.set([...others, { ...told, id: ++count }].slice(-MOST))
}
async function takeBack({ id, undo }: Item) {
  drop(id)
  try {
    await undo!()
  } catch (error) {
    notify({ text: error instanceof Error ? error.message : String(error), tone: "danger" })
  }
}

/** Where the notices of a page stand. */
export function Corner({
  className,
  area,
}: {
  className?: string
  /** The part of the grid around it. */ area?: string
}) {
  const own = useRef<HTMLDivElement>(null)
  const all = useSyncExternalStore(corners.subscribe, corners.get)
  const told = useSyncExternalStore(items.subscribe, items.get)
  useLayoutEffect(() => {
    const element = own.current!
    corners.set(area ? [...corners.get(), element] : [element, ...corners.get()])
    return () => corners.set(corners.get().filter((e) => e !== element))
  }, [!area])
  const here = all.at(-1) === own.current && !!own.current
  useEffect(() => {
    if (!here) return
    function press(e: KeyboardEvent) {
      const last = items.get().findLast((item) => item.undo)
      if (!last || e.defaultPrevented || e.key.toLowerCase() !== "z" || !(e.ctrlKey || e.metaKey) || e.shiftKey) return
      // In a field the key takes back what was typed.
      if (e.target instanceof Element && e.target.matches("input, textarea, [contenteditable=true]")) return
      e.preventDefault()
      void takeBack(last)
    }
    window.addEventListener("keydown", press)
    return () => window.removeEventListener("keydown", press)
  }, [here])
  return (
    <div style={{ gridArea: area }} className={cn("@container/work pointer-events-none z-40 min-w-0", className)}>
      {/* All of them are as wide as the widest. */}
      <div ref={own} className="ml-auto flex max-w-96 flex-col gap-1.5 *:pointer-events-auto @md/work:w-fit">
        {here && told.map((item) => <Passing key={item.id} {...item} />)}
      </div>
    </div>
  )
}

function Passing(item: Item) {
  const { id, text, tone, undo } = item
  const [held, setHeld] = useState(false)
  useEffect(() => {
    if (held || tone === "danger") return
    const timer = setTimeout(() => drop(id), LEAVES)
    return () => clearTimeout(timer)
  }, [held, id, tone])
  return (
    <Slip
      text={text}
      tone={tone}
      onHold={setHeld}
      onClose={() => drop(id)}
      end={
        undo && (
          <Button size="sm" variant="ghost" hint="Undo" shortcut="mod+z" onClick={() => void takeBack(item)}>
            Undo
          </Button>
        )
      }
    />
  )
}

/** Stands in the corner as long as it is rendered. For a job that takes a while and a problem that lasts. */
export function Notice({
  text,
  note,
  tone,
  share,
  actions = [],
  onClose,
  children,
}: {
  text: string
  /** One quiet fact after it, such as how long it runs. */
  note?: string
  /** `busy` turns. The others can be closed, and come back when their text changes. */
  tone?: DotMark["tone"]
  /** How much of it is done, between 0 and 1. */
  share?: number
  /** One or two things to do about it. */
  actions?: readonly MenuAction[]
  /** Called when the person closes it, such as to forget the job. */
  onClose?: () => void
  /** More of it, such as the last lines of a program that failed. */
  children?: ReactNode
}) {
  const [closed, setClosed] = useState("")
  const corner = useSyncExternalStore(corners.subscribe, corners.get).at(-1)
  if (!corner || (closed === text && tone !== "busy")) return null
  return createPortal(
    <Slip
      text={text}
      note={note}
      tone={tone}
      share={share}
      onClose={
        tone === "busy"
          ? undefined
          : () => {
              setClosed(text)
              onClose?.()
            }
      }
      end={actions.map((action) => (
        <Action key={action.label} size="sm" variant="ghost" {...action} />
      ))}
    >
      {children}
    </Slip>,
    corner
  )
}

function Slip({
  text,
  note,
  tone,
  share,
  end,
  onHold,
  onClose,
  children,
}: {
  text: string
  note?: string
  tone?: DotMark["tone"]
  share?: number
  end?: ReactNode
  onHold?: (held: boolean) => void
  onClose?: () => void
  children?: ReactNode
}) {
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      data-slot="notice"
      onPointerEnter={() => onHold?.(true)}
      onPointerLeave={() => onHold?.(false)}
      onFocus={() => onHold?.(true)}
      onBlur={(e: FocusEvent<HTMLElement>) => !e.currentTarget.contains(e.relatedTarget) && onHold?.(false)}
      className={cn(surface, "grid gap-1.5 py-1.5 pr-1.5 pl-3.5")}
    >
      <div className="flex min-h-6 items-center gap-2.5">
        {tone && <Dot tone={tone} label={words[tone]} />}
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere] select-text">{text}</span>
        {note && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{note}</span>}
        <Bias value={{}}>
          <span className="flex shrink-0 items-center">
            {end}
            {onClose && (
              <Button size="icon-sm" icon={X} hint="Close" onClick={onClose} className="text-muted-foreground" />
            )}
          </span>
        </Bias>
      </div>
      {share !== undefined && (
        <div className="pr-2 pb-1">
          <Progress label={text} value={share} />
        </div>
      )}
      {Children.toArray(children).length > 0 && (
        <div className="scroll-fade max-h-40 min-w-0 overflow-auto pr-2 pb-1">{children}</div>
      )}
    </div>
  )
}
