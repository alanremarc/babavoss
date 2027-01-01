// Lists, search, status and refresh shared by babas.
import { Fragment, useEffect, useRef, useState } from "react"
import type { ComponentType, KeyboardEvent, ReactNode } from "react"
import { RefreshCw, Search } from "lucide-react"
import { Button } from "./button.tsx"
import { ActionMenu } from "./menu.tsx"
import type { MenuAction } from "./menu.tsx"
import { cn } from "./cn.ts"
import { toStart } from "./find.ts"

/** The state of work as a colored dot and its word. */
export function Status({ value, compact = false }: { value: string; compact?: boolean }) {
  const label = value.replaceAll("_", " ")
  const color = ["success", "completed", "open"].includes(value)
    ? "bg-success"
    : ["failure", "timed_out"].includes(value)
      ? "bg-destructive"
      : ["queued", "in_progress", "started", "ongoing"].includes(value)
        ? "bg-selection"
        : "bg-subtle-foreground"
  return (
    <span
      title={label}
      className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs font-normal capitalize text-muted-foreground"
    >
      <span className={cn("size-1.5 rounded-full", color)} />
      <span className={compact ? "sr-only" : ""}>{label}</span>
    </span>
  )
}
/** The button that reads the data of the view again. */
export function Refresh({ busy, onClick }: { busy: boolean; onClick: () => void }) {
  return (
    <Button id="reload" variant="ghost" size="icon" hint="Refresh" disabled={busy} onClick={onClick}>
      <RefreshCw className={busy ? "animate-spin" : ""} />
    </Button>
  )
}
interface SearchProps {
  search: string
  placeholder: string
  onSearch: (q: string) => void
  searchID?: string
}
/** Finds as the person types. Arrow keys go on into the rows. */
export function SearchField({
  searchID = "search",
  search,
  onSearch,
  placeholder,
  className,
}: SearchProps & { className?: string }) {
  const [query, setQuery] = useState(search)
  const box = useRef<HTMLLabelElement>(null)
  const last = useRef(search)
  // What was typed comes back from the address a letter or two late, and is no news then.
  const sent = useRef<string[]>([])
  useEffect(() => {
    const at = sent.current.indexOf(search)
    if (at < 0) {
      sent.current = []
      setQuery(search)
    } else sent.current.splice(0, at + 1)
  }, [search])
  useEffect(() => {
    if (last.current !== search) toStart(box.current)
    last.current = search
  }, [search])
  return (
    <label
      ref={box}
      className={cn(
        "flex h-8 max-h-8 min-h-8 min-w-0 flex-1 items-center gap-2 rounded-full border border-transparent bg-muted px-3 text-subtle-foreground focus-within:border-input pointer-coarse:h-10 pointer-coarse:max-h-10 pointer-coarse:min-h-10",
        className
      )}
    >
      <Search className="size-3.5 shrink-0" />
      <input
        type="search"
        autoComplete="off"
        spellCheck={false}
        id={searchID}
        value={query}
        aria-label={placeholder}
        placeholder={placeholder}
        className="hint-fade h-full min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-subtle-foreground pointer-coarse:text-[16px]"
        onChange={(e) => {
          setQuery(e.target.value)
          if (e.target.value !== search) sent.current.push(e.target.value)
          onSearch(e.target.value)
        }}
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return
          const items = e.currentTarget
            .closest("aside, main, [role=dialog]")
            ?.querySelectorAll<HTMLElement>("[role=tree], [data-object]:not([role=treeitem])")
          if (!items?.length) return
          e.preventDefault()
          items[e.key === "ArrowDown" ? 0 : items.length - 1]?.focus()
        }}
      />
    </label>
  )
}

function Caption({ children }: { children: ReactNode }) {
  return (
    <h2 className="flex h-8 shrink-0 items-center justify-between gap-2 px-2 text-xs font-medium text-subtle-foreground">
      {children}
    </h2>
  )
}
export type CollectionItem = {
  id: string
  title: string
  meta?: string
  label?: string
  icon?: ComponentType<{ className?: string }>
  badge?: ReactNode
  /** Rows that share a heading stand together under it. */
  heading?: string
}
/** Rows that stay beside what they open. In the side of a page layout take `Rows` or a `Tree`. */
export function Collection({
  id,
  title,
  items,
  selected,
  onSelect,
  menu,
  empty = "No matches",
  action,
}: {
  id: string
  title?: string
  items: readonly CollectionItem[]
  selected?: string
  onSelect: (id: string) => void
  menu?: (id: string) => MenuAction[]
  empty?: string
  action?: ReactNode
}) {
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const row = root.current?.querySelector<HTMLButtonElement>("[aria-pressed=true]")
    if (!row || !root.current) return
    const pane = root.current
    // The row stops beside the fade of the edge.
    const top = row.getBoundingClientRect().top - pane.getBoundingClientRect().top - 16
    const past = top + row.offsetHeight + 32 - pane.clientHeight
    if (top < 0) pane.scrollTop += top
    else if (past > 0) pane.scrollTop += past
  }, [selected, items.length])
  function move(e: KeyboardEvent<HTMLDivElement>) {
    const buttons = Array.from(root.current!.querySelectorAll("button"))
    const i = buttons.indexOf(e.target as HTMLButtonElement)
    const next = ({ ArrowUp: i - 1, ArrowDown: i + 1, Home: 0, End: buttons.length - 1 } as Record<string, number>)[
      e.key
    ]
    if (next !== undefined) {
      e.preventDefault()
      buttons[next]?.focus()
    }
  }
  const rows = (
    <div ref={root} id={id} className="pane flex flex-1 flex-col gap-px" onKeyDown={move}>
      {items.map(({ id: key, title, meta, label, icon: Icon, badge, heading }, i) => (
        <Fragment key={key}>
          {heading && heading !== items[i - 1]?.heading && <Caption>{heading}</Caption>}
          <button
            type="button"
            data-object={key}
            title={label || title}
            aria-label={label}
            aria-pressed={key === selected}
            onClick={() => onSelect(key)}
            className="flex min-h-11 w-full shrink-0 items-center gap-2.5 rounded-2xl px-2.5 py-1 text-left outline-offset-[-2px] hover:bg-muted aria-pressed:bg-accent"
          >
            {Icon && <Icon className="size-3.5 shrink-0 text-muted-foreground" />}
            <span className="grid min-w-0 flex-1">
              <span className="truncate text-base font-medium">{title}</span>
              {meta && <span className="truncate text-xs text-muted-foreground">{meta}</span>}
            </span>
            {badge}
          </button>
        </Fragment>
      ))}
      {!items.length && <p className="empty p-2 text-muted-foreground">{empty}</p>}
    </div>
  )
  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col">
      {title && (
        <Caption>
          <span className="truncate">{title}</span>
          {action ?? <span className="tabular-nums">{items.length}</span>}
        </Caption>
      )}
      {menu ? (
        <ActionMenu
          actions={(target) => {
            const id = target.closest<HTMLElement>("[data-object]")?.dataset.object
            return id ? menu(id) : []
          }}
        >
          {rows}
        </ActionMenu>
      ) : (
        rows
      )}
    </section>
  )
}
