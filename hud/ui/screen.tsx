// One level of a baba: an object, what identifies it, and rows that open the next level.
import { Children, createContext, useContext, useLayoutEffect, useRef } from "react"
import type { KeyboardEvent, ReactNode } from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { Button } from "./button.tsx"
import { cn } from "./cn.ts"
import { Refresh } from "./collection.tsx"
import { Heading } from "./heading.tsx"
import { Safe } from "./layout.tsx"
import { Mark } from "./mark.tsx"

/** What `useResource` returns, as far as a screen shows it. */
export interface Read {
  data?: unknown
  error?: string
  busy: boolean
  waiting: boolean
  refresh: () => void
}

type Place = { top: number; row: string }
/** Where the person left each screen, so that coming back finds the same rows. */
const left = new Map<string, Place>()
const Leave = createContext<(row: string) => void>(() => {})

/** Shows one object in one column at every width. `place` tells one screen from another. */
export function Screen({
  id,
  place,
  title,
  detail,
  back,
  actions,
  reads,
  children,
}: {
  /** The baba as `project/<package>/<name>`, for its mark on the first screen. */
  id: string
  place: string
  title: string
  detail?: ReactNode
  /** The level above, by its name. The first screen has none. */
  back?: { label: string; onClick: () => void }
  actions?: ReactNode
  /** What the screen reads. It gets the refresh button, the progress and the errors. */
  reads?: Read | readonly Read[]
  children?: ReactNode
}) {
  const all = reads ? ([reads].flat() as readonly Read[]) : []
  // Two reads that fail for one reason say it once.
  const errors = [...new Set(all.map((r) => r.error).filter(Boolean))]
  const pane = useRef<HTMLElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const shown = useRef<string>(undefined)
  const returning = useRef<Place>(undefined)
  useLayoutEffect(() => {
    const root = pane.current!
    if (shown.current !== place) {
      const first = shown.current === undefined
      shown.current = place
      returning.current = left.get(place)
      left.delete(place)
      root.scrollTop = 0
      if (!first) heading.current!.focus({ preventScroll: true })
    }
    // Rows can arrive later than the screen, so the place waits for them.
    const at = returning.current
    if (!at) return
    root.scrollTop = at.top
    const row = root.querySelector<HTMLElement>(`[data-object="${CSS.escape(at.row)}"]`)
    row?.focus({ preventScroll: true })
    if (row) returning.current = undefined
  })
  function move(e: KeyboardEvent) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (!step || e.defaultPrevented || !(e.target instanceof HTMLElement) || !e.target.matches("[data-object]")) return
    const rows = [...pane.current!.querySelectorAll<HTMLElement>("[data-object]")]
    e.preventDefault()
    rows[rows.indexOf(e.target) + step]?.focus()
  }
  return (
    <main ref={pane} className="pane h-full [scrollbar-gutter:stable_both-edges]" onKeyDown={move}>
      <div className="avatar-room mx-auto max-w-xl px-1">
        <div className="sticky top-0 z-10 flex h-11 items-center gap-1 bg-background">
          {back ? (
            <Button
              variant="ghost"
              className="-ml-0.5 h-8 min-w-0 shrink pr-3 pl-1.5 text-muted-foreground pointer-coarse:h-10"
              aria-label={"Back to " + back.label}
              onClick={back.onClick}
            >
              <ChevronLeft />
              <span className="truncate">{back.label}</span>
            </Button>
          ) : (
            <Mark id={id} className="ml-2.5 size-5" />
          )}
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {actions}
            {!!all.length && (
              <Refresh busy={all.some((r) => r.busy)} onClick={() => all.forEach((r) => !r.busy && r.refresh())} />
            )}
          </div>
        </div>
        <header className="px-2.5 pt-1 pb-3">
          <h1
            ref={heading}
            tabIndex={-1}
            className="text-lg font-semibold tracking-normal outline-none [overflow-wrap:anywhere]"
          >
            {title}
          </h1>
          {detail && <div className="text-base text-muted-foreground tabular-nums">{detail}</div>}
        </header>
        {errors.map((error) => (
          <p key={error} role="alert" className="px-2.5 pb-3 text-base text-destructive">
            {error}
          </p>
        ))}
        {all.some((r) => r.waiting) && all.every((r) => r.data === undefined) && (
          <p role="status" className="px-2.5 pb-3 text-base text-muted-foreground">
            Reading…
          </p>
        )}
        <Leave value={(row) => left.set(place, { top: pane.current!.scrollTop, row })}>
          <div className="grid gap-4">
            <Safe key={place}>{children}</Safe>
          </div>
        </Leave>
      </div>
    </main>
  )
}

/** Related objects of one kind. `more` counts those not shown yet and opens them in place. */
export function Rows({
  title,
  action,
  empty,
  more = 0,
  onMore,
  children,
}: {
  title?: string
  /** A control for the group, such as a small button that adds to it. */
  action?: ReactNode
  /** Said in place of the rows when there are none. */
  empty?: string
  more?: number
  onMore?: () => void
  children?: ReactNode
}) {
  const none = !Children.toArray(children).length
  const section = useRef<HTMLElement>(null)
  const next = useRef<number>(undefined)
  const rows = () => [...section.current!.closest("main")!.querySelectorAll<HTMLElement>("[data-object]")]
  // The button leaves with the rows it opened, so the first of them takes over the focus.
  useLayoutEffect(() => {
    if (next.current === undefined || !section.current) return
    const row = rows()[next.current]
    if (!row) return
    next.current = undefined
    row.focus({ preventScroll: true })
  })
  if (none && !empty && !action) return null
  return (
    <section ref={section} aria-label={title} className="min-w-0">
      {title && <Heading title={title} action={action} className="px-2.5 pb-1" />}
      {none ? <p className="px-2.5 py-1.5 text-base text-muted-foreground">{empty}</p> : children}
      {more > 0 && (
        <Button
          variant="ghost"
          className="h-8 px-2.5 text-base font-normal text-muted-foreground pointer-coarse:h-11"
          onClick={() => {
            const own = section.current!.querySelectorAll<HTMLElement>("[data-object]")
            next.current = own.length ? rows().indexOf(own[own.length - 1]!) + 1 : 0
            onMore?.()
          }}
        >
          {more.toLocaleString()} more
        </Button>
      )}
    </section>
  )
}

/** One object by its name and the fact that decides whether to open it. Without `onOpen` it only tells, such as a step. */
export function Row({
  id,
  title,
  detail,
  value,
  onOpen,
}: {
  id: string
  title: string
  /** Tells apart objects with similar names. */
  detail?: string
  value?: ReactNode
  onOpen?: () => void
}) {
  const leave = useContext(Leave)
  const text = (
    <span className="grid min-w-0 flex-1">
      {/* A name is often a sentence, and its end tells it from the next one. */}
      <span className={cn("[overflow-wrap:anywhere]", onOpen && "line-clamp-2 font-medium")} title={title}>
        {title}
      </span>
      {detail && <span className="truncate text-xs text-muted-foreground">{detail}</span>}
    </span>
  )
  const fact = value !== undefined && (
    <span className="shrink-0 text-sm text-muted-foreground tabular-nums">{value}</span>
  )
  if (!onOpen)
    return (
      <div
        className={cn(
          "flex items-center gap-4 px-2.5 text-base select-text",
          detail ? "min-h-11 py-1" : "min-h-8.5 py-1.5"
        )}
      >
        {text}
        {fact}
      </div>
    )
  return (
    <button
      type="button"
      data-object={id}
      onClick={() => {
        leave(id)
        onOpen()
      }}
      className={cn(
        "flex w-full items-center gap-2 rounded-2xl pr-1.5 pl-2.5 text-left text-base outline-offset-[-2px] hover:bg-muted pointer-coarse:min-h-11",
        detail ? "min-h-11 py-1" : "min-h-8.5 py-1.5"
      )}
    >
      {text}
      {fact}
      <ChevronRight aria-hidden className="size-3.5 shrink-0 text-subtle-foreground" />
    </button>
  )
}

/** The attributes of the object on the screen. A quiet `Select` among them reads like the other values. */
export function Facts({ rows }: { rows: Readonly<Record<string, ReactNode>> }) {
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-1.5 px-2.5 text-base">
      {Object.entries(rows).map(([name, value]) => (
        <div key={name} className="contents">
          <dt className="text-muted-foreground">{name}</dt>
          <dd className="tabular-nums select-text [overflow-wrap:anywhere] [&_[data-slot=select-trigger]]:h-5 [&_[data-slot=select-trigger]]:text-foreground pointer-coarse:[&_[data-slot=select-trigger]]:h-10">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  )
}
