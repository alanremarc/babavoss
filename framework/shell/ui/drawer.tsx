// The tab's floating command palette, with recent activity at its foot. The full history and home's closed tabs
// replace the commands in the same overlay. Escape or a click outside closes it and the shell restores focus.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { ArrowLeftIcon, ChevronRightIcon } from "lucide-react"
import { cn } from "../../kit/cn.ts"
import type { MenuItem } from "../../kit/layouts/menu.tsx"
import { ArchiveHead, ClosedLine, ClosedList, CLOSED, usePaged, type Archive } from "./closed.tsx"
import { Island } from "./island.tsx"
import {
  agoOf,
  authorOf,
  batchParts,
  callsLine,
  closedLine,
  closedName,
  didOf,
  foldLine,
  glanceOf,
  itemsOf,
  keyOf,
  lineOf,
  partsOf,
  refusedLine,
  tabLine,
  type ClosedTab,
  type Item,
  type Pinned,
  type Row,
} from "./thread.ts"

const Ago = ({ when }: { when: string }) => (
  <time dateTime={when} title={new Date(when).toLocaleString()} className="tabular-nums opacity-70">
    {agoOf(new Date(when), new Date())}
  </time>
)

export type DrawerProps = {
  /** The tab's title, or the root's on home. */
  label: string
  side: "left" | "right"
  /** Home's drawer, whose entries are the shell's own, each naming its surface. */
  home?: boolean
  menu: { items: MenuItem[]; find?: (query: string) => MenuItem[]; empty?: string }
  /** The tab's entries, newest first; `loaded` once they are read; `more` reads earlier ones, where there are. */
  rows: Row[]
  loaded: boolean
  more?: () => void
  /** The highlights not opened before the drawer opened, which keep a dot while it stays. */
  stay: ReadonlySet<number>
  pinned?: Pinned
  /** On home, the person's calls that wait for the agent's next turn, newest first. */
  waiting?: Row[]
  /** On home, the archive of closed tabs, read by its door. */
  archive?: Archive
  /** Goes where an entry happened; `where` says that place in a few words, none where it is the tab itself. */
  go: (row: Row) => void
  where?: (row: Row) => string | undefined
  /** What it shows as it opens: its commands, unless a specimen asks for another view. */
  opening?: Body
  reload: () => void
  close: () => void
}

/** The commands, this tab's history, or a view of home's archive. */
export type Body = { kind: "palette" } | { kind: "thread" } | { kind: "closed" } | { kind: "log"; tab: ClosedTab }

export function Drawer({ label, side, home = false, menu, rows, loaded, more, stay, pinned, waiting = [], archive, go, where, opening, reload, close }: DrawerProps) {
  const control = useRef<HTMLElement | null>(null)
  const [body, setBody] = useState<Body>(opening ?? { kind: "palette" })
  const archivePath = archive && (body.kind === "thread" || body.kind === "closed") ? `${CLOSED}#${body.kind}` : undefined
  const closed = usePaged<ClosedTab>(archive?.read ?? none, archivePath, "tabs")
  const focus = (element: HTMLElement | null) => { control.current = element }

  useEffect(() => {
    control.current?.focus()
  }, [body.kind])

  return (
    <>
      <button type="button" aria-label="Close command palette" tabIndex={-1} className="absolute inset-0 z-30 cursor-default bg-transparent" onClick={close} />
      <aside
        role="dialog"
        aria-label={`${label} command palette`}
        data-drawer={side}
        className={cn(
          "absolute top-3 z-40 flex max-h-[calc(100%-1.5rem)] w-[360px] max-w-[calc(100%-1.5rem)] flex-col overflow-hidden rounded-xl border bg-popover text-body text-popover-foreground shadow-lg duration-150 animate-in fade-in-0 motion-reduce:animate-none",
          side === "left" ? "left-3 slide-in-from-left-2" : "right-3 slide-in-from-right-2",
          body.kind !== "palette" && "h-[32rem]"
        )}
        onKeyDown={(e) => {
          if (e.key !== "Escape" || e.defaultPrevented) return
          e.preventDefault()
          e.stopPropagation()
          close()
        }}
      >
        {body.kind === "palette" && (
          <>
            <Island
              items={menu.items}
              {...(menu.find && { find: menu.find })}
              {...(menu.empty && { empty: menu.empty })}
              label={`Menu for ${label}`}
              done={close}
              field={focus}
            />
            <Recent rows={rows} loaded={loaded} home={home} stay={stay} open={() => setBody({ kind: "thread" })} />
          </>
        )}
        {body.kind === "thread" && (
          <>
            <div className="flex shrink-0 border-b p-2">
              <button
                ref={focus}
                type="button"
                aria-label="Back to commands"
                onClick={() => setBody({ kind: "palette" })}
                className="flex h-9 w-full cursor-pointer items-center gap-2 rounded-full bg-foreground/6 px-3 text-left outline-none hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ArrowLeftIcon aria-hidden className="size-3.5 shrink-0" />
                <span>History</span>
              </button>
            </div>
            <Thread
              label={label}
              home={home}
              rows={rows}
              loaded={loaded}
              {...(more && { more })}
              stay={stay}
              go={go}
              {...(where && { where })}
              settle={String(closed.kept)}
              after={archive && closed.kept > 0 && <ClosedLine kept={closed.kept} open={() => setBody({ kind: "closed" })} />}
            />
          </>
        )}
        {archive && body.kind === "closed" && (
          <>
            <ArchiveHead focus={focus} back={() => setBody({ kind: "thread" })} label="Back to history" title="Closed tabs" line="Read only: a closed tab is never opened again with its state." />
            <ClosedList tabs={closed.items} loaded={closed.loaded} {...(closed.more && { more: closed.more })} icon={archive.icon} open={(tab) => setBody({ kind: "log", tab })} />
          </>
        )}
        {archive && body.kind === "log" && <ClosedLog archive={archive} tab={body.tab} focus={focus} back={() => setBody({ kind: "closed" })} />}
        {(body.kind === "palette" || body.kind === "thread") && (pinned || waiting.length > 0) && (
          <div className="flex max-h-40 shrink-0 flex-col gap-2 overflow-y-auto px-3 pt-1 pb-3">
            {waiting.length > 0 && <Waiting rows={waiting} />}
            {pinned && <Pin pinned={pinned} reload={reload} />}
          </div>
        )}
      </aside>
    </>
  )
}

function Recent({ rows, loaded, home, stay, open }: { rows: Row[]; loaded: boolean; home: boolean; stay: ReadonlySet<number>; open: () => void }) {
  const recent = rows.slice(0, 3)
  const unread = rows.find((row) => row.highlight && stay.has(row.n))

  if (unread && !recent.includes(unread)) recent[2] = unread

  return (
    <div className="shrink-0 border-t px-2 py-1.5">
      <button
        type="button"
        aria-label="Open activity history"
        className="flex h-row w-full cursor-pointer items-center justify-between rounded-md px-2 text-left text-meta font-medium outline-none hover:bg-foreground/6 focus-visible:ring-2 focus-visible:ring-ring"
        onClick={open}
      >
        Recent activity
        <ChevronRightIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      </button>
      {recent.length > 0 ? (
        <ul aria-label="Recent activity" className="space-y-1 px-2 py-1 text-meta text-muted-foreground">
          {recent.map((row) => (
            <li key={row.n} className="flex min-w-0 items-center gap-2">
              <span className={cn("min-w-0 flex-1 truncate", row.highlight && "text-primary")}>{glanceOf(row, home)}</span>
              <Ago when={row.when} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-2 py-1 text-meta text-muted-foreground">{loaded ? "No activity yet" : "Reading activity…"}</p>
      )}
    </div>
  )
}

/** No archive: nothing is read. */
const none = <V,>(): Promise<V> => Promise.reject(new Error("no archive"))

/** A closed tab's log, read only, as a thread: its head says what it was, when it closed and by whom, with the way back. */
function ClosedLog({ archive, tab, back, focus }: { archive: Archive; tab: ClosedTab; back: () => void; focus: (element: HTMLElement | null) => void }) {
  const log = usePaged<Row>(archive.read, tab.at, "entries")
  const name = closedName(tab)

  return (
    <>
      <ArchiveHead focus={focus} back={back} label="Back to closed tabs" title={name} icon={archive.icon(tab.surface)} line={`${closedLine(tab, new Date())} · read only`} />
      <Thread label={name} home={false} rows={log.items} loaded={log.loaded} {...(log.more && { more: log.more })} stay={EMPTY} settle="" />
    </>
  )
}

const EMPTY: ReadonlySet<number> = new Set()

/**
 * A thread: its highlights, and the folds between them, newest at the foot. `go` goes where an entry happened, none in a
 * closed tab's log; `after` stands at its foot, under the newest; `settle` changes as what stands under it does, which
 * keeps the foot in view.
 */
export function Thread({
  label,
  home,
  rows,
  loaded,
  more,
  stay,
  go,
  where,
  after,
  settle,
}: {
  label: string
  home: boolean
  rows: Row[]
  loaded: boolean
  more?: () => void
  stay: ReadonlySet<number>
  go?: (row: Row) => void
  where?: (row: Row) => string | undefined
  after?: ReactNode
  settle: string
}) {
  const thread = useRef<HTMLDivElement>(null)
  const top = useRef<HTMLDivElement>(null)
  // Whether the person is at the foot, where the thread stays as entries arrive; and how tall it was, to hold the place when earlier ones come in above.
  const atFoot = useRef(true)
  const was = useRef({ height: 0, newest: 0 })
  // The entries of the folds the person opened: a fold is open while any of them is in it, as it grows.
  const [opened, setOpened] = useState<ReadonlySet<number>>(new Set())
  const parts = partsOf(rows)
  const newest = rows[0]?.n ?? 0

  useLayoutEffect(() => {
    const element = thread.current

    if (!element) return
    if (atFoot.current) element.scrollTop = element.scrollHeight
    // Earlier entries came in above, the newest the same: what the person looked at stays where it was.
    else if (was.current.newest === newest) element.scrollTop += element.scrollHeight - was.current.height
    was.current = { height: element.scrollHeight, newest }
  }, [rows.length, newest, settle])

  // Earlier entries are read as the head of the thread comes into view, until there are none or it is out of view.
  useEffect(() => {
    const element = top.current

    if (!element || !more || !loaded) return

    const observer = new IntersectionObserver((seen) => seen.some((s) => s.isIntersecting) && more(), { root: thread.current })

    observer.observe(element)

    return () => observer.disconnect()
  }, [more, loaded, rows.length])

  const flip = (fold: Row[], open: boolean) =>
    setOpened((was) => {
      const now = new Set(was)

      for (const r of fold) open ? now.add(r.n) : now.delete(r.n)

      return now
    })

  return (
    <div
      ref={thread}
      role="log"
      aria-label={`What happened in ${label}, newest last`}
      className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-3 py-3 [scrollbar-width:thin]"
      onScroll={(e) => {
        const element = e.currentTarget

        atFoot.current = element.scrollHeight - element.scrollTop - element.clientHeight < 24
      }}
    >
      <div className="flex flex-col gap-2.5">
        <div ref={top} aria-hidden className="h-px" />
        {!loaded ? (
          <p className="py-6 text-center text-meta text-muted-foreground">Reading…</p>
        ) : (
          !parts.length && <p className="py-6 text-center text-meta text-muted-foreground">Nothing has happened {home ? "here" : `in ${label}`} yet.</p>
        )}
        {[...parts].reverse().map((part, i, all) =>
          part.kind === "highlight" ? (
            <Notice
              key={keyOf(part)}
              row={part.row}
              author={authorOf(part.row.who, part.row.by, home ? part.row.surface : label)}
              fresh={stay.has(part.row.n)}
              {...(where?.(part.row) && { where: where(part.row) })}
              {...(go && { go: () => go({ ...part.row, at: part.row.saidAt ?? part.row.at }) })}
            />
          ) : (
            <Fold
              key={keyOf(part)}
              rows={part.rows}
              open={part.rows.some((r) => opened.has(r.n))}
              flip={(open) => flip(part.rows, open)}
              glance={i === all.length - 1}
              label={label}
              home={home}
              {...(go && { go })}
            />
          )
        )}
        {after}
      </div>
    </div>
  )
}

/**
 * The ordinary entries between two highlights, folded: one line, how many and by whom, between hairlines, which opens
 * them in place; the fold at the foot, `glance`, shows its newest entry's line under it, faint, until it is opened.
 */
export function Fold({ rows, open, flip, glance, label, home, go }: { rows: Row[]; open: boolean; flip: (open: boolean) => void; glance: boolean; label: string; home: boolean; go?: (row: Row) => void }) {
  const items = itemsOf(rows)
  const newest = rows[0]!

  return (
    <div className="flex flex-col gap-2" data-fold={open ? "open" : "folded"}>
      <button type="button" aria-expanded={open} className="group flex w-full cursor-pointer items-center gap-2 outline-none" onClick={() => flip(!open)}>
        <span aria-hidden className="h-px min-w-3 flex-1 bg-border/70" />
        <span className="flex min-w-0 items-center gap-1 rounded-2xl px-2 py-0.5 text-meta text-muted-foreground group-hover:bg-foreground/6 group-hover:text-foreground group-focus-visible:bg-foreground/8 group-focus-visible:text-foreground">
          <ChevronRightIcon aria-hidden className={cn("size-3 shrink-0 transition-transform duration-150 motion-reduce:transition-none", open && "rotate-90")} />
          <span className="text-balance">{foldLine(rows)}</span>
        </span>
        <span aria-hidden className="h-px min-w-3 flex-1 bg-border/70" />
      </button>
      {glance && !open && (
        <button
          type="button"
          tabIndex={-1}
          title="Open the fold"
          className="-mt-1.5 cursor-pointer truncate px-4 text-center text-meta text-muted-foreground/60 outline-none hover:text-muted-foreground"
          onClick={() => flip(true)}
        >
          {glanceOf(newest, home)} · <Ago when={newest.when} />
        </button>
      )}
      {open && (
        <div className="ml-1 flex flex-col gap-2 border-l border-border/70 pl-2.5">
          {[...items].reverse().map((item) => (
            <Line key={keyOf(item)} item={item} label={label} home={home} {...(go && { go })} />
          ))}
        </div>
      )}
    </div>
  )
}

/** One line of an opened fold: a notice's bubble, calls or a batch folded into one line, a refusal, or a tab entry. */
export function Line({ item, label, home, go }: { item: Item; label: string; home: boolean; go?: (row: Row) => void }) {
  const [open, setOpen] = useState(false)

  if (item.kind === "notice")
    return (
      <Notice
        row={item.row}
        author={authorOf(item.row.who, item.row.by, home ? item.row.surface : label)}
        fresh={false}
        {...(go && { go: () => go({ ...item.row, at: item.row.saidAt ?? item.row.at }) })}
      />
    )
  if (item.kind === "refused")
    return (
      <p className="py-1 text-center text-meta break-words text-muted-foreground/80">
        {refusedLine(item.row)} · <Ago when={item.row.when} />
      </p>
    )
  if (item.kind === "tab")
    return (
      <p className="py-1 text-center text-meta text-muted-foreground/80">
        {tabLine(item.row, home)} · <Ago when={item.row.when} />
      </p>
    )

  const first = item.rows[0]!
  const batch = item.kind === "batch" ? batchParts(item) : undefined

  return (
    <div className="flex flex-col items-center gap-1 py-0.5">
      <button
        type="button"
        aria-expanded={open}
        className="max-w-full cursor-pointer rounded-full px-2 py-0.5 text-center text-meta text-muted-foreground outline-none hover:bg-foreground/6 hover:text-foreground focus-visible:bg-foreground/8"
        onClick={() => setOpen(!open)}
      >
        {item.kind === "calls" ? callsLine(item) : batch!.head}
        {batch?.stop && <span className="text-destructive/90">, {batch.stop}</span>} · <Ago when={first.when} />
      </button>
      {open &&
        (item.kind === "calls" ? (
          <div className="flex w-full flex-col gap-0.5 rounded-lg bg-foreground/4 px-2.5 py-1.5">
            {[...item.rows].reverse().map((row) => (
              <span key={row.n} className="font-mono text-meta break-words text-muted-foreground">
                {didOf(row)}
              </span>
            ))}
          </div>
        ) : (
          <div className="flex w-full flex-col gap-2 rounded-xl bg-foreground/4 p-2">
            {[...itemsOf(item.rows, false)].reverse().map((inner) => (
              <Line key={keyOf(inner)} item={inner} label={label} home={home} {...(go && { go })} />
            ))}
          </div>
        ))}
    </div>
  )
}

/**
 * A notice as a message: its author and time above, its words in a bubble that goes where it happened, where it can; the
 * person's at the right, tinted; a highlight ringed and named so, with where it goes under it in place of what was done.
 */
export function Notice({ row, author, fresh, where, go }: { row: Row; author: string; fresh: boolean; where?: string; go?: () => void }) {
  const mine = row.who === "person"
  // The agent's own highlight says nothing its words do not: what was done is said only of a surface's.
  const did = row.did && !(row.highlight && row.did.startsWith("highlight ")) ? didOf(row) : undefined
  const under = [where && `→ ${where}`, did].filter(Boolean).join(" · ")
  const words = row.said!.map((text, i) => (
    <span key={i} className="block">
      {text}
    </span>
  ))
  const bubble = cn(
    "max-w-[85%] rounded-2xl px-3 py-2 text-left leading-snug wrap-anywhere text-foreground",
    mine ? "rounded-br-md bg-primary/15" : "rounded-bl-md bg-foreground/6",
    row.highlight && "bg-primary/10 ring-1 ring-primary/40"
  )

  return (
    <div className={cn("flex flex-col gap-0.5", mine ? "items-end" : "items-start")} data-highlight={row.highlight || undefined}>
      <span className="flex items-center gap-1.5 px-1 text-meta text-muted-foreground">
        {fresh && <span aria-label="new" className="size-1.5 rounded-full bg-primary" />}
        {row.highlight && <span className="font-medium text-primary">Highlight</span>}
        <span>{author}</span>
        <Ago when={row.when} />
      </span>
      {go ? (
        <button
          type="button"
          title={where ? `Go to ${where}` : "Go where this happened"}
          className={cn(bubble, "cursor-pointer outline-none hover:brightness-95 focus-visible:ring-2 focus-visible:ring-ring/60 dark:hover:brightness-125")}
          onClick={go}
        >
          {words}
        </button>
      ) : (
        <div className={bubble}>{words}</div>
      )}
      {under && (
        <span className="max-w-[85%] truncate px-1 font-mono text-badge text-muted-foreground/80" title={under}>
          {under}
        </span>
      )}
    </div>
  )
}

/** What is pinned at the foot: that the tab is broken, and Reload. */
export function Pin({ pinned, reload }: { pinned: Pinned; reload: () => void }) {
  const { does } = pinned

  return (
    <div role="status" className="flex items-start gap-2 rounded-2xl bg-destructive/8 px-3 py-2 ring-1 ring-destructive/20">
      <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-destructive" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-destructive">{pinned.text}</span>
        {pinned.detail && <span className="text-meta break-words text-muted-foreground">{pinned.detail}</span>}
      </span>
      {does && (
        <button
          type="button"
          className="shrink-0 cursor-pointer rounded-full px-2 py-0.5 text-meta font-medium text-primary outline-none hover:bg-foreground/6 focus-visible:ring-2 focus-visible:ring-ring/60"
          onClick={reload}
        >
          {does.label}
        </button>
      )}
    </div>
  )
}

/** On home, the person's calls that wait for the agent's next turn: how many, which open to each, set in type for code. */
export function Waiting({ rows }: { rows: Row[] }): ReactNode {
  const [open, setOpen] = useState(false)

  return (
    <div className="flex flex-col gap-1 rounded-2xl bg-foreground/5 px-3 py-2">
      <button type="button" aria-expanded={open} className="cursor-pointer text-left outline-none focus-visible:underline" onClick={() => setOpen(!open)}>
        The agent sees {rows.length === 1 ? "1 change" : `${rows.length} changes`} of yours <span className="text-muted-foreground">with your next message</span>
      </button>
      {open &&
        rows.map((row) => (
          <span key={row.n} className="font-mono text-meta break-words text-muted-foreground">
            {lineOf(row)}
          </span>
        ))}
    </div>
  )
}
