// One level of a baba: an object, what identifies it, and rows that open the next level.
import { Children, createContext, useContext, useLayoutEffect, useRef } from "react"
import type { KeyboardEvent, ReactNode } from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { Button } from "./button.tsx"
import { ActionMenu } from "./menu.tsx"
import type { Icon, MenuAction } from "./menu.tsx"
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

/** Inside the side of a view the rows are denser and lead to what stands beside them. */
const Beside = createContext(false)

/** Shows one object. `place` tells one screen from another. */
export function Screen({
  id,
  place,
  title,
  detail,
  back,
  lead,
  actions,
  toolbar,
  fill = false,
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
  /** What stands in place of Back when another part already leads up. */
  lead?: ReactNode
  actions?: ReactNode
  /** Controls for the content, in a line that stays above it. */
  toolbar?: ReactNode
  /** Gives the content the whole width and height below the bar, such as for a player, a diff or an editor. */
  fill?: boolean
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
      // What was chosen beside this screen keeps the focus, so the arrows go on there.
      if (!first && !document.activeElement?.closest("aside")) heading.current!.focus({ preventScroll: true })
    }
    // Rows can arrive later than the screen, so the place waits for them.
    const at = returning.current
    if (!at) return
    root.scrollTop = at.top
    const row = root.querySelector<HTMLElement>(`[data-object="${CSS.escape(at.row)}"]`)
    row?.focus({ preventScroll: true })
    if (row) returning.current = undefined
  })
  const first = lead ?? (back ? <Back {...back} /> : <Mark id={id} className="ml-2.5 size-5 shrink-0" />)
  const notes = (
    <>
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
    </>
  )
  const end = (
    <div className="ml-auto flex shrink-0 items-center gap-1">
      {actions}
      {!!all.length && (
        <Refresh busy={all.some((r) => r.busy)} onClick={() => all.forEach((r) => !r.busy && r.refresh())} />
      )}
    </div>
  )
  const remember = (row: string) => left.set(place, { top: pane.current!.scrollTop, row })
  if (fill)
    return (
      <main ref={pane} className="flex h-full min-h-0 min-w-0 flex-col px-1" onKeyDown={moveRows}>
        <div className="flex h-11 shrink-0 items-center gap-1">
          {first}
          <h1
            ref={heading}
            tabIndex={-1}
            title={title}
            className="min-w-0 shrink truncate px-1.5 text-base font-semibold outline-none"
          >
            {title}
          </h1>
          {detail && (
            <div className="min-w-0 flex-1 shrink-[9999] truncate text-sm text-muted-foreground tabular-nums">
              {detail}
            </div>
          )}
          {end}
        </div>
        {toolbar}
        {notes}
        <Leave value={remember}>
          <div className="flex min-h-0 flex-1 flex-col">
            <Safe key={place}>{children}</Safe>
          </div>
        </Leave>
      </main>
    )
  return (
    <main ref={pane} className="pane h-full [scrollbar-gutter:stable_both-edges]" onKeyDown={moveRows}>
      <div className="avatar-room mx-auto max-w-xl px-1">
        <div className="sticky top-0 z-10 bg-background">
          <div className="flex h-11 items-center gap-1">
            {first}
            {end}
          </div>
          {toolbar}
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
        {notes}
        <Leave value={remember}>
          <div className="grid gap-4">
            <Safe key={place}>{children}</Safe>
          </div>
        </Leave>
      </div>
    </main>
  )
}

/** The arrows walk through the rows of the part around them. */
function moveRows(e: KeyboardEvent<HTMLElement>) {
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
  if (!step || e.defaultPrevented || !(e.target instanceof HTMLElement) || !e.target.matches("[data-object]")) return
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-object]")]
  e.preventDefault()
  rows[rows.indexOf(e.target) + step]?.focus()
}

function Back({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button
      variant="ghost"
      className="-ml-0.5 h-8 min-w-0 shrink pr-3 pl-1.5 text-muted-foreground pointer-coarse:h-10"
      aria-label={"Back to " + label}
      onClick={onClick}
    >
      <ChevronLeft />
      <span className="truncate">{label}</span>
    </Button>
  )
}

/** Stands beside a screen and leads to what it shows. */
export function Side({
  id,
  title,
  back,
  onTitle,
  end,
  top,
  children,
}: {
  id: string
  title: string
  back?: { label: string; onClick: () => void }
  /** Leads to the object that the side belongs to. */
  onTitle?: () => void
  end?: ReactNode
  top?: ReactNode
  children?: ReactNode
}) {
  return (
    <aside aria-label={title} className="flex h-full min-h-0 min-w-0 flex-col px-1" onKeyDown={moveRows}>
      <div className="flex h-11 shrink-0 items-center gap-1">
        {back ? <Back {...back} /> : <Mark id={id} className="ml-2.5 size-5 shrink-0" />}
        <div className="ml-auto flex shrink-0 items-center gap-1">{end}</div>
      </div>
      <button
        type="button"
        aria-current={onTitle ? undefined : "page"}
        onClick={onTitle}
        title={title}
        className="mb-1 flex h-7.5 shrink-0 items-center rounded-full px-2.5 text-left text-base font-semibold outline-offset-[-2px] enabled:hover:bg-muted"
      >
        <span className="truncate">{title}</span>
      </button>
      {top && <div className="shrink-0 pb-2">{top}</div>}
      <div className="pane avatar-room flex-1">
        <Beside value={true}>
          <div className="grid gap-3">
            <Safe>{children}</Safe>
          </div>
        </Beside>
      </div>
    </aside>
  )
}

/** Related objects of one kind. `more` counts those not shown yet and opens them in place. */
export function Rows({
  title,
  action,
  empty,
  more = 0,
  onMore,
  menu,
  children,
}: {
  title?: string
  /** A control for the group, such as a small button that adds to it. */
  action?: ReactNode
  /** Said in place of the rows when there are none. */
  empty?: string
  more?: number
  onMore?: () => void
  /** Secondary actions on a row, by its `id`. */
  menu?: (id: string) => readonly MenuAction[]
  children?: ReactNode
}) {
  const none = !Children.toArray(children).length
  const section = useRef<HTMLElement>(null)
  const next = useRef<number>(undefined)
  const rows = () => [...section.current!.closest("main, aside")!.querySelectorAll<HTMLElement>("[data-object]")]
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
      {none ? (
        <p className="px-2.5 py-1.5 text-base text-muted-foreground">{empty}</p>
      ) : menu ? (
        <ActionMenu
          actions={(target) => {
            const id = target.closest<HTMLElement>("[data-object]")?.dataset.object
            return id === undefined ? [] : menu(id)
          }}
        >
          <div>{children}</div>
        </ActionMenu>
      ) : (
        children
      )}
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
  icon: Icon,
  detail,
  value,
  selected,
  onOpen,
}: {
  id: string
  title: string
  icon?: Icon
  /** Tells apart objects with similar names. */
  detail?: string
  value?: ReactNode
  /** Whether it is the one that stands beside the list. */
  selected?: boolean
  onOpen?: () => void
}) {
  const leave = useContext(Leave)
  const beside = useContext(Beside)
  const text = (
    <>
      {Icon && <Icon className="size-3.5 shrink-0 text-muted-foreground" />}
      <span className="grid min-w-0 flex-1">
        {/* A name is often a sentence, and its end tells it from the next one. */}
        <span
          className={cn(
            beside ? "truncate" : "[overflow-wrap:anywhere]",
            onOpen && !beside && "line-clamp-2 font-medium",
            selected && "font-medium"
          )}
          title={title}
        >
          {title}
        </span>
        {detail && <span className="truncate text-xs text-muted-foreground">{detail}</span>}
      </span>
    </>
  )
  const fact = value !== undefined && (
    <span className={cn("shrink-0 text-muted-foreground tabular-nums", beside ? "text-xs" : "text-sm")}>{value}</span>
  )
  const size = detail ? "min-h-11 py-1" : beside ? "min-h-7.5 py-1" : "min-h-8.5 py-1.5"
  if (!onOpen)
    return (
      <div className={cn("flex items-center gap-2 px-2.5 text-base select-text", size)}>
        {text}
        {fact}
      </div>
    )
  return (
    <button
      type="button"
      data-object={id}
      aria-current={selected || undefined}
      onClick={() => {
        leave(id)
        onOpen()
      }}
      className={cn(
        "flex w-full items-center gap-2 rounded-2xl pr-1.5 pl-2.5 text-left text-base outline-offset-[-2px] hover:bg-muted aria-current:bg-accent pointer-coarse:min-h-11",
        size
      )}
    >
      {text}
      {fact}
      {!beside && <ChevronRight aria-hidden className="size-3.5 shrink-0 text-subtle-foreground" />}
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
