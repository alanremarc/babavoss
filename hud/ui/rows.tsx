// Objects as rows, and the facts of one object. Both take their look from the layout around them.
import { Children, useContext, useLayoutEffect, useRef } from "react"
import type { KeyboardEvent, ReactNode, RefObject } from "react"
import { ChevronRight } from "lucide-react"
import { useBias } from "./bias.ts"
import { Button } from "./button.tsx"
import { cn } from "./cn.ts"
import { Dot } from "./dot.tsx"
import type { DotMark } from "./dot.tsx"
import { Heading } from "./heading.tsx"
import { ActionMenu } from "./menu.tsx"
import type { Icon, MenuAction } from "./menu.tsx"
import { Leave } from "./return.ts"

/** The arrows walk through the rows of the part around them. */
export function moveRows(e: KeyboardEvent<HTMLElement>) {
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
  if (!step || e.defaultPrevented || !(e.target instanceof HTMLElement) || !e.target.matches("[data-object]")) return
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-object]")]
  e.preventDefault()
  rows[rows.indexOf(e.target) + step]?.focus()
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
  const { layout } = useBias()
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
  const line = layout === "Strip" ? "flex gap-1.5" : undefined
  return (
    <section ref={section} aria-label={title} className={cn("min-w-0", line && "shrink-0")}>
      {title && !line && <Heading title={title} action={action} className="px-2.5 pb-1" />}
      {none ? (
        <p className="px-2.5 py-1.5 text-base text-muted-foreground">{empty}</p>
      ) : menu ? (
        <ActionMenu
          actions={(target) => {
            const id = target.closest<HTMLElement>("[data-object]")?.dataset.object
            return id === undefined ? [] : menu(id)
          }}
        >
          <div className={line}>{children}</div>
        </ActionMenu>
      ) : line ? (
        <div className={line}>{children}</div>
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

export interface RowProps {
  id: string
  title: string
  icon?: Icon
  /** What it looks like. A `Strip` shows it, the other layouts leave it out. */
  picture?: string
  /** A dot that says how things stand with it. */
  mark?: DotMark
  /** Tells apart objects with similar names. In a `Transcript` it is a second text, such as a translation. */
  detail?: string
  value?: ReactNode
  /** Whether it is the one that stands beside the list. */
  selected?: boolean
  onOpen?: () => void
}
/** One object by its name and the fact that decides whether to open it. Without `onOpen` it only tells, such as a step. */
export function Row(props: RowProps) {
  const { layout, dense, follow } = useBias()
  const leave = useContext(Leave)
  const place = useRef<HTMLElement>(null)
  const { id, selected, onOpen } = props
  useLayoutEffect(() => {
    if (selected && follow?.current) bringIntoView(place.current!, layout === "Transcript")
  }, [selected, follow, layout])
  const content =
    layout === "Strip" ? (
      <PictureRow {...props} />
    ) : layout === "Transcript" ? (
      <PassageRow {...props} />
    ) : (
      <LineRow {...props} dense={!!dense} />
    )
  const look =
    layout === "Strip"
      ? "relative grid h-16 w-[calc(4rem*var(--ratio))] shrink-0 place-items-center overflow-hidden rounded-lg bg-muted aria-current:outline-2 aria-current:outline-offset-1 aria-current:outline-foreground"
      : layout === "Transcript"
        ? "flex w-full items-baseline gap-2 rounded-lg px-2.5 py-1.5 text-left text-base text-muted-foreground aria-current:bg-accent aria-current:text-foreground"
        : cn(
            "flex w-full items-center gap-2 px-2.5 text-left text-base",
            onOpen && !dense && "pr-1.5",
            dense ? "rounded-lg" : "rounded-2xl",
            props.detail ? "min-h-11 py-1" : dense ? "min-h-7 py-1" : "min-h-8.5 py-1.5"
          )
  if (!onOpen)
    return (
      <div
        ref={place as RefObject<HTMLDivElement>}
        aria-current={selected || undefined}
        className={cn(look, "select-text")}
      >
        {content}
      </div>
    )
  return (
    <button
      ref={place as RefObject<HTMLButtonElement>}
      type="button"
      data-object={id}
      title={layout === "Strip" ? props.title : undefined}
      aria-current={selected || undefined}
      onClick={() => {
        leave(id)
        onOpen()
      }}
      className={cn(
        look,
        "outline-offset-[-2px] pointer-coarse:min-h-11",
        layout !== "Strip" && "hover:bg-muted aria-current:bg-accent"
      )}
    >
      {content}
    </button>
  )
}

function LineRow({ title, icon: Icon, mark, detail, value, selected, onOpen, dense }: RowProps & { dense: boolean }) {
  return (
    <>
      {Icon ? <Icon className="size-3.5 shrink-0 text-muted-foreground" /> : mark && <Dot {...mark} />}
      <span className="grid min-w-0 flex-1">
        {/* A name is often a sentence, and its end tells it from the next one. */}
        <span
          className={cn(
            dense ? "truncate" : "[overflow-wrap:anywhere]",
            onOpen && !dense && "line-clamp-2 font-medium",
            selected && "font-medium"
          )}
          title={title}
        >
          {title}
        </span>
        {detail && <span className="truncate text-xs text-muted-foreground">{detail}</span>}
      </span>
      {Icon && mark && <Dot {...mark} />}
      {value !== undefined && (
        <span className={cn("shrink-0 text-muted-foreground tabular-nums", dense ? "text-xs" : "text-sm")}>
          {value}
        </span>
      )}
      {onOpen && !dense && <ChevronRight aria-hidden className="size-3.5 shrink-0 text-subtle-foreground" />}
    </>
  )
}
function PictureRow({ title, icon: Icon, picture, mark, value }: RowProps) {
  return (
    <>
      {picture ? (
        <img alt="" src={picture} loading="lazy" className="absolute inset-0 size-full object-cover" />
      ) : (
        Icon && <Icon className="size-4 text-muted-foreground" />
      )}
      <span className="sr-only">{title}</span>
      {value !== undefined && (
        <span
          className={cn(
            "absolute bottom-0.5 left-1 text-2xs tabular-nums",
            picture ? "text-white [text-shadow:0_0_3px_#000,0_0_1px_#000]" : "text-muted-foreground"
          )}
        >
          {value}
        </span>
      )}
      {mark && <Dot {...mark} className="absolute top-1 right-1" />}
    </>
  )
}
function PassageRow({ title, mark, detail, value }: RowProps) {
  return (
    <>
      <span className="grid min-w-0 flex-1">
        <span className="[overflow-wrap:anywhere]">{title}</span>
        {detail && <span className="text-sm text-subtle-foreground [overflow-wrap:anywhere]">{detail}</span>}
      </span>
      {mark && <Dot {...mark} className="self-center" />}
      {value !== undefined && <span className="shrink-0 text-xs text-subtle-foreground tabular-nums">{value}</span>}
    </>
  )
}
/** Moves only the part that scrolls, and only when it has to. */
function bringIntoView(row: HTMLElement, middle: boolean) {
  const pane = row.closest<HTMLElement>(".pane")
  if (!pane) return
  const [box, own] = [pane.getBoundingClientRect(), row.getBoundingClientRect()]
  const past = (start: number, end: number, from: number, to: number) =>
    start < from ? start - from : Math.max(0, end - to)
  if (middle) pane.scrollTop += own.top + own.height / 2 - (box.top + box.height / 2)
  else pane.scrollTop += past(own.top, own.bottom, box.top, box.bottom)
  pane.scrollLeft += past(own.left - 8, own.right + 8, box.left, box.right)
}

/** The attributes of the object on the screen. A quiet `Select` among them reads like the other values. */
export function Facts({ rows }: { rows: Readonly<Record<string, ReactNode>> }) {
  const { layout } = useBias()
  return (
    <dl
      className={cn(
        "grid gap-y-1.5 px-2.5",
        layout === "Properties"
          ? "grid-cols-[5.25rem_minmax(0,1fr)] gap-x-2 text-sm/5"
          : "grid-cols-[auto_minmax(0,1fr)] gap-x-5 text-base"
      )}
    >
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
