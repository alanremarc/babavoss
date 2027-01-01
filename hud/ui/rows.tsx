// Objects as rows, and the facts of one object. Both take their look from the layout around them.
import { Children, useContext, useLayoutEffect, useRef } from "react"
import type { CSSProperties, KeyboardEvent, ReactNode, RefObject } from "react"
import { ArrowDown, ArrowUp, ChevronRight } from "lucide-react"
import { nextSort, sortOf } from "../core/columns.ts"
import type { RowColumn } from "../core/columns.ts"
import { Bias, useBias } from "./bias.ts"
import { Button } from "./button.tsx"
import { cn } from "./cn.ts"
import { Dot } from "./dot.tsx"
import type { DotMark } from "./dot.tsx"
import { Heading } from "./heading.tsx"
import { RowsMenu } from "./menu.tsx"
import type { Icon, MenuAction } from "./menu.tsx"
import { Leave } from "./return.ts"
import { bring, inSight, past } from "./scroll-fade.ts"
import { besideRun } from "./run-names.ts"
import { besideName, nameFirst } from "./surface.ts"

/** The arrows walk through the rows of the part around them. */
export function moveRows(e: KeyboardEvent<HTMLElement>) {
  walk(e, { ArrowDown: 1, ArrowUp: -1 }[e.key])
}
/** The same for rows that stand beside each other. */
export function moveAcross(e: KeyboardEvent<HTMLElement>) {
  walk(e, { ArrowRight: 1, ArrowLeft: -1 }[e.key])
}
function walk(e: KeyboardEvent<HTMLElement>, step?: number) {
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
  long,
  pictures,
  columns,
  sort,
  onSort,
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
  /** Gives names room, for names that are sentences: two lines beside the work, and all of it in the work. */
  long?: boolean
  /**
   * Stands the rows beside each other as pictures, for what is chosen by its look. It is the width of a picture divided
   * by its height. A `Strip` does it by itself.
   */
  pictures?: number
  /** Heads over the rows, for objects that are compared. The first one names the rows, the others their `cells`. */
  columns?: readonly RowColumn[]
  /** The `id` of the column they are sorted by. With `-` before it the largest comes first. */
  sort?: string
  /** Called with the next `sort` when the person clicks a head. Sort the rows by it, and keep it in the address. */
  onSort?: (sort: string) => void
  children?: ReactNode
}) {
  const none = !Children.toArray(children).length
  const bias = useBias()
  const strip = bias.layout === "Strip"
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
  const line = strip
    ? "flex gap-1.5"
    : pictures && cn("flex flex-wrap px-2.5 py-0.5", bias.dense ? "gap-1.5" : "gap-x-3 gap-y-3.5")
  let shown = long || columns ? <Bias value={{ ...bias, long, columns }}>{children}</Bias> : children
  if (line)
    shown = (
      <div
        className={line}
        style={strip ? undefined : ({ "--ratio": pictures } as CSSProperties)}
        onKeyDown={strip ? undefined : moveAcross}
      >
        <Bias value={{ ...bias, pictures: true }}>{children}</Bias>
      </div>
    )
  return (
    <section
      ref={section}
      data-slot="rows"
      aria-label={title}
      // Two facts far from their name are hard to follow.
      data-wide={(!!pictures || (columns?.length ?? 0) > 3) && !bias.dense ? "" : undefined}
      className={cn("min-w-0", strip && "shrink-0", columns && "@container")}
    >
      {title && !strip && <Heading title={title} action={action} className="px-2.5 pb-1" />}
      {columns && !none && <Heads columns={columns} sort={sort} onSort={onSort} />}
      {none ? (
        <p className="px-2.5 py-1.5 text-base text-muted-foreground">{empty}</p>
      ) : menu ? (
        <RowsMenu menu={menu} button={!strip}>
          {shown}
        </RowsMenu>
      ) : (
        shown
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

/** They stay in view while the rows go. */
function Heads({
  columns,
  sort,
  onSort,
}: {
  columns: readonly RowColumn[]
  sort?: string
  onSort?: (sort: string) => void
}) {
  const now = sortOf(sort)
  return (
    <div
      data-sticky
      className="sticky top-(--stick) z-1 flex h-8 items-center gap-4 bg-background px-2.5 text-xs font-medium text-subtle-foreground"
    >
      {columns.map((column, i) => {
        const { title } = column
        const chosen = now.by === column.id
        const Arrow = now.down ? ArrowDown : ArrowUp
        const place = i ? cellPlace(column) : { className: "min-w-0 flex-1" }
        return (
          <div key={column.id} {...place}>
            {onSort && !column.unsorted ? (
              <button
                type="button"
                aria-label={`Sort by ${title}` + (chosen ? (now.down ? ", largest first" : ", smallest first") : "")}
                aria-pressed={chosen}
                onClick={() => onSort(nextSort(columns, sort, column.id))}
                className={cn(
                  "-mx-1.5 inline-flex h-6 max-w-[calc(100%+0.75rem)] items-center gap-1 rounded-md px-1.5 hover:text-foreground pointer-coarse:h-8",
                  i > 0 && column.align !== "start" && "flex-row-reverse",
                  chosen && "text-foreground"
                )}
              >
                <span className="truncate">{title}</span>
                {chosen && <Arrow aria-hidden className="size-3 shrink-0" />}
              </button>
            ) : (
              <span className="block truncate">{title}</span>
            )}
          </div>
        )
      })}
    </div>
  )
}
const cellPlace = ({ width = "5rem", align, keep }: RowColumn) => ({
  className: cn("shrink-0 truncate", align !== "start" && "text-right", !keep && "hidden @lg:block"),
  style: { width },
})

export interface RowProps {
  id: string
  title: string
  icon?: Icon
  /** What it looks like. It is small in place of the icon, and large in a `Strip` and in `Rows` with `pictures`. A `Transcript` leaves it out. */
  picture?: string
  /** A dot that says how things stand with it. */
  mark?: DotMark
  /** Tells apart objects with similar names. In a `Transcript` it is a second text, such as a translation. */
  detail?: string
  value?: ReactNode
  /** Its facts by the `id` of the columns around it. */
  cells?: Readonly<Record<string, ReactNode>>
  /** Whether it is the one that stands beside the list. */
  selected?: boolean
  /** Makes it one of several that are on or off, such as the people in a picture. `onOpen` turns it. */
  pressed?: boolean
  onOpen?: () => void
  /** Makes it open in place, and says whether it is. `onOpen` turns it. */
  open?: boolean
  /** What stands under it while it is `open`. */
  children?: ReactNode
}
/** One object by its name and the fact that decides whether to open it. Without `onOpen` it only tells, such as a step. */
export function Row(props: RowProps) {
  const { layout, dense, long, columns, follow, pictures = layout === "Strip" } = useBias()
  const leave = useContext(Leave)
  const place = useRef<HTMLElement>(null)
  const { id, selected, pressed, onOpen, open, children } = props
  useLayoutEffect(() => {
    if (selected && follow?.current) bringIntoView(place.current!, layout === "Transcript")
  }, [selected, follow, layout])
  const named = !dense && layout !== "Strip"
  const content = pictures ? (
    <PictureRow {...props} named={named} />
  ) : layout === "Transcript" ? (
    <PassageRow {...props} />
  ) : (
    <LineRow {...props} dense={!!dense} long={!!long} columns={columns} />
  )
  const look = pictures
    ? "group/picture grid shrink-0 gap-1 rounded-lg text-left"
    : layout === "Transcript"
      ? "flex w-full items-baseline gap-2 rounded-lg px-2.5 py-1.5 text-left text-base text-muted-foreground aria-current:bg-accent aria-current:text-foreground"
      : cn(
          "flex w-full items-center gap-2 px-2.5 text-left text-base",
          onOpen && !dense && !columns && "pr-1.5",
          long && !dense && "items-start [&>svg]:mt-[3px]",
          dense ? "rounded-lg" : "rounded-2xl",
          props.detail ? "min-h-11 py-1" : dense ? "min-h-7 py-1" : "min-h-8.5 py-1.5"
        )
  if (!onOpen)
    return (
      <div
        ref={place as RefObject<HTMLDivElement>}
        data-row=""
        aria-current={selected || undefined}
        className={cn(look, "select-text")}
      >
        {content}
      </div>
    )
  const row = (
    <button
      ref={place as RefObject<HTMLButtonElement>}
      type="button"
      data-object={id}
      title={
        !pictures
          ? undefined
          : named
            ? besideRun(props.title, props.detail)
            : [props.title, props.detail].filter(Boolean).join("\n")
      }
      aria-current={selected || undefined}
      aria-pressed={pressed}
      aria-expanded={open}
      onClick={() => {
        leave(id)
        onOpen()
      }}
      className={cn(
        look,
        "pointer-coarse:min-h-11",
        !pictures &&
          "outline-offset-[-2px] not-aria-[current=true]:not-aria-pressed:data-over:bg-muted hover:bg-muted aria-current:bg-accent aria-pressed:bg-accent"
      )}
    >
      {content}
    </button>
  )
  if (open === undefined) return row
  return (
    <div>
      {row}
      {open && (
        <div className={cn("pt-1 pr-2.5 pb-3", props.icon || props.picture || props.mark ? "pl-8" : "pl-2.5")}>
          {children}
        </div>
      )}
    </div>
  )
}

function LineRow({
  title,
  icon: Icon,
  picture,
  mark,
  detail,
  value,
  cells,
  selected,
  onOpen,
  open,
  dense,
  long,
  columns,
}: RowProps & { dense: boolean; long: boolean; columns?: readonly RowColumn[] }) {
  const facts = (
    <>
      {(picture || Icon) && mark && <Dot {...mark} />}
      {value !== undefined && (
        <span
          className={cn(
            "shrink-0 text-muted-foreground tabular-nums in-data-over:invisible",
            dense ? "text-xs" : "text-sm",
            long && !dense && "self-baseline"
          )}
        >
          {value}
        </span>
      )}
    </>
  )
  const single = dense && !long && !detail
  return (
    <>
      {picture ? (
        <img
          alt=""
          src={picture}
          loading="lazy"
          className={cn("shrink-0 rounded-md bg-muted object-cover", dense ? "size-5" : "size-7")}
        />
      ) : Icon ? (
        <Icon className="size-3.5 shrink-0 text-muted-foreground" />
      ) : (
        mark && <Dot {...mark} className={long && !dense ? "mt-[7px]" : undefined} />
      )}
      {single ? (
        <span className={besideName}>
          <span
            className={cn(nameFirst, selected && "font-medium", value === undefined && "in-data-over:pr-5")}
            title={besideRun(title)}
          >
            {title}
          </span>
          {facts}
        </span>
      ) : (
        <span className={cn("grid min-w-0 flex-1", long && !dense && "self-baseline")}>
          {/* A name is often a sentence, and its end tells it from the next one. */}
          <span
            className={cn(
              dense && !long ? "truncate" : "[overflow-wrap:anywhere]",
              onOpen && dense === long && "truncate-2",
              onOpen && !dense && "font-medium",
              selected && "font-medium",
              value === undefined && dense && "in-data-over:pr-5"
            )}
            title={dense && !long ? besideRun(title) : title}
          >
            {title}
          </span>
          {detail && <span className="truncate text-xs text-muted-foreground">{detail}</span>}
        </span>
      )}
      {!single && facts}
      {columns && (
        <span
          className={cn(
            "flex shrink-0 gap-4 pl-2 text-sm text-muted-foreground tabular-nums",
            long && !dense && "self-baseline"
          )}
        >
          {columns.slice(1).map((column) => (
            <span key={column.id} {...cellPlace(column)}>
              {cells?.[column.id]}
            </span>
          ))}
        </span>
      )}
      {onOpen && !dense && !columns && (
        <ChevronRight
          aria-hidden
          className={cn("size-3.5 shrink-0 text-subtle-foreground in-data-over:invisible", open && "rotate-90")}
        />
      )}
    </>
  )
}
/** `named` puts the name under the picture, where there is room for it. */
function PictureRow({ title, icon: Icon, picture, mark, value, named }: RowProps & { named: boolean }) {
  return (
    <>
      <span
        data-picture=""
        className={cn(
          "relative grid place-items-center overflow-hidden rounded-lg bg-muted outline-offset-1 outline-foreground group-aria-current/picture:outline-2 group-aria-pressed/picture:outline-2",
          named ? "h-28 w-[calc(7rem*var(--ratio))]" : "h-16 w-[calc(4rem*var(--ratio))]"
        )}
      >
        {picture ? (
          <img alt="" src={picture} loading="lazy" className="absolute inset-0 size-full object-cover" />
        ) : (
          Icon && <Icon className="size-4 text-muted-foreground" />
        )}
        {value !== undefined && (
          <span
            className={cn(
              "absolute inset-x-1 bottom-0.5 truncate text-2xs tabular-nums",
              picture ? "text-white [text-shadow:0_0_3px_#000,0_0_1px_#000]" : "text-muted-foreground"
            )}
          >
            {value}
          </span>
        )}
        {mark && (
          <Dot
            {...mark}
            className={cn(
              "absolute top-1 right-1",
              picture && mark.tone === "busy" && "border-white border-t-transparent drop-shadow-[0_0_2px_#000]"
            )}
          />
        )}
      </span>
      <span className={named ? "w-0 min-w-full truncate text-xs text-muted-foreground" : "sr-only"}>{title}</span>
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
      {value !== undefined && (
        <span className="shrink-0 text-xs text-subtle-foreground tabular-nums in-data-over:invisible">{value}</span>
      )}
    </>
  )
}
/** Moves only the part that scrolls, and only when it has to. */
function bringIntoView(row: HTMLElement, middle: boolean) {
  const pane = row.closest<HTMLElement>(".pane")
  if (!pane) return
  const [box, own] = [inSight(pane), row.getBoundingClientRect()]
  if (middle) pane.scrollTop += own.top + own.height / 2 - (box.top + box.bottom) / 2
  else bring(pane, own.top, own.bottom)
  pane.scrollLeft += past(own.left, own.right, box.left, box.right)
}

/** The attributes of the object on the screen. A quiet `Select` among them reads like the other values. */
export function Facts({ rows }: { rows: Readonly<Record<string, ReactNode>> }) {
  const { layout } = useBias()
  return (
    <dl
      data-slot="facts"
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
