// Page identity, search, selection and object inspection shared by React babas.
import { Fragment, useEffect, useRef, useState } from "react"
import type { ComponentProps, KeyboardEvent, ReactNode } from "react"
import { ArrowLeft, ChevronRight, RefreshCw, Search } from "lucide-react"
import type { LucideIcon } from "lucide-react"
import { ToggleGroup } from "radix-ui"
import { ActionMenu } from "./controls.tsx"
import type { MenuAction } from "./controls.tsx"
import { Button } from "./button.tsx"
import { Mark } from "./mark.tsx"
import { cn } from "./cn.ts"

export function Picker({ className, ...props }: ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "h-7 min-w-0 max-w-full rounded-full border border-transparent bg-muted px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 disabled:opacity-50 pointer-coarse:h-10 pointer-coarse:text-[16px]",
        className
      )}
      {...props}
    />
  )
}
export function Status({ value, compact = false }: { value: string; compact?: boolean }) {
  const label = value.replaceAll("_", " ")
  const color = ["success", "completed", "open"].includes(value)
    ? "bg-success"
    : ["failure", "timed_out"].includes(value)
      ? "bg-destructive"
      : ["queued", "in_progress", "started"].includes(value)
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
export function Refresh({ busy, onClick }: { busy: boolean; onClick: () => void }) {
  return (
    <Button
      id="reload"
      variant="ghost"
      className="size-8 p-0 text-muted-foreground pointer-coarse:size-10"
      aria-label="Refresh"
      hint="Refresh"
      disabled={busy}
      onClick={onClick}
    >
      <RefreshCw className={busy ? "animate-spin" : ""} />
    </Button>
  )
}
export type Group = {
  title: string
  items: readonly { id: string; label: string; icon: LucideIcon; count?: number; status?: string }[]
}
interface SearchProps {
  search: string
  placeholder: string
  onSearch: (q: string) => void
  searchID?: string
}
export function SearchField({
  searchID = "search",
  search,
  onSearch,
  placeholder,
  className,
}: SearchProps & { className?: string }) {
  const [query, setQuery] = useState(search)
  useEffect(() => setQuery(search), [search])
  return (
    <label
      className={cn(
        "flex h-8 min-w-0 flex-1 items-center gap-2 rounded-full border border-transparent bg-muted px-3 text-subtle-foreground focus-within:border-input pointer-coarse:h-10",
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
        className="h-full min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-subtle-foreground pointer-coarse:text-[16px]"
        onChange={(e) => {
          setQuery(e.target.value)
          onSearch(e.target.value)
        }}
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return
          const items = e.currentTarget
            .closest("main, [role=dialog]")
            ?.querySelectorAll<HTMLButtonElement>("[data-object]")
          if (!items?.length) return
          e.preventDefault()
          items[e.key === "ArrowDown" ? 0 : items.length - 1]?.focus()
        }}
      />
    </label>
  )
}

const page =
  "group/page mx-auto flex h-dvh min-h-0 max-w-[1320px] flex-col gap-3 px-4 pt-3 max-[681px]:gap-2 max-[681px]:px-2 max-[681px]:pt-2"
/** Anything beside a list on a phone gives way to the object opened from it. */
export const beside = "max-[681px]:group-has-[[data-inspecting]]/page:hidden"

/** Names the baba and its source on one line, with its few faces and controls beside them. */
export function Page({
  id,
  title,
  context,
  faces,
  controls,
  error,
  children,
}: {
  id: string
  title: string
  context?: string
  faces?: ReactNode
  controls?: ReactNode
  error?: string
  children: ReactNode
}) {
  return (
    <main className={page}>
      <header className={cn("flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2", beside)}>
        <div className="flex h-8 min-w-0 items-center gap-2 px-1">
          <Mark id={id} className="size-5" />
          <h1 className="shrink-0 text-base font-semibold">{title}</h1>
          {context && <span className="truncate text-sm text-subtle-foreground">{context}</span>}
        </div>
        {faces}
        <div className="ml-auto flex min-w-0 items-center gap-1 max-[681px]:ml-0 max-[681px]:w-full min-[681px]:w-[min(320px,38vw)]">
          {controls}
        </div>
      </header>
      {error && (
        <p role="alert" className="px-1 text-destructive">
          {error}
        </p>
      )}
      {children}
    </main>
  )
}

interface SplitProps {
  list: ReactNode
  children: ReactNode
  /** On a phone one side shows at a time. An explicit selection shows the object. */
  open: boolean
  onBack: () => void
}
const single = "max-[681px]:hidden"
function Sides({ list, children, open, onBack }: SplitProps) {
  return (
    <>
      <div className={cn("avatar-room flex min-h-0 min-w-0 flex-col min-[1440px]:pb-3", open && single)}>{list}</div>
      <div
        data-inspecting={open || undefined}
        className={cn("flex min-h-0 min-w-0 flex-col pb-3 max-[681px]:avatar-room", !open && single)}
      >
        <Button
          variant="ghost"
          className="mb-1 h-8 self-start min-[681px]:hidden pointer-coarse:h-10"
          onClick={onBack}
        >
          <ArrowLeft /> Back
        </Button>
        {children}
      </div>
    </>
  )
}

/** A list and the object selected in it. */
export function Split(props: SplitProps) {
  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)] gap-4 min-[681px]:grid-cols-[minmax(260px,40%)_minmax(0,1fr)]">
      <Sides {...props} />
    </div>
  )
}

interface WorkspaceProps extends SearchProps, SplitProps {
  groups: readonly Group[]
  group: string
  onGroup: (id: string) => void
  navID?: string
  pickerID?: string
  actions?: ReactNode
  error?: string
}
export function Workspace({
  groups,
  group,
  onGroup,
  navID = "categories",
  pickerID = "filter",
  search,
  onSearch,
  searchID,
  placeholder,
  actions,
  error,
  ...sides
}: WorkspaceProps) {
  return (
    <main className={page}>
      <header className={cn("flex shrink-0 items-center gap-2 max-[681px]:flex-wrap", beside)}>
        <SearchField
          searchID={searchID}
          search={search}
          placeholder={placeholder}
          onSearch={onSearch}
          className="max-[681px]:basis-full"
        />
        <Picker
          id={pickerID}
          aria-label="View"
          className="max-w-[35%] max-[681px]:mr-auto max-[681px]:max-w-[45%] min-[941px]:hidden"
          value={group}
          onChange={(e) => onGroup(e.target.value)}
        >
          {groups.map((g) => (
            <optgroup key={g.title} label={g.title}>
              {g.items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.label}
                  {i.count !== undefined ? " (" + i.count + ")" : ""}
                </option>
              ))}
            </optgroup>
          ))}
        </Picker>
        {actions}
      </header>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)] gap-3 min-[681px]:grid-cols-[minmax(214px,30%)_minmax(0,1fr)] min-[941px]:grid-cols-[clamp(150px,16vw,188px)_minmax(220px,26%)_minmax(0,1fr)]">
        <div className="avatar-room hidden min-h-0 min-[941px]:flex min-[1440px]:pb-3">
          <nav id={navID} className="pane flex-1" aria-label="Views">
            {groups.map(
              (g) =>
                g.items.length > 0 && (
                  <div className="mb-3" key={g.title}>
                    <Caption>{g.title}</Caption>
                    <ToggleGroup.Root
                      type="single"
                      orientation="vertical"
                      aria-label={g.title}
                      className="grid gap-px"
                      value={"id:" + group}
                      onValueChange={(v) => {
                        if (v) onGroup(v.slice(3))
                      }}
                    >
                      {g.items.map(({ id, label, icon: Icon, count, status }) => (
                        <ToggleGroup.Item
                          key={id}
                          value={"id:" + id}
                          title={label}
                          className="hud-row w-full text-left font-normal text-muted-foreground hover:bg-muted hover:text-foreground data-[state=on]:bg-accent data-[state=on]:text-foreground"
                        >
                          <Icon className="size-3.5 shrink-0" />
                          <span className="min-w-0 flex-1 truncate">{label}</span>
                          {status && <Status compact value={status} />}
                          {count !== undefined && (
                            <span className="text-xs tabular-nums text-subtle-foreground">{count}</span>
                          )}
                        </ToggleGroup.Item>
                      ))}
                    </ToggleGroup.Root>
                  </div>
                )
            )}
          </nav>
        </div>
        <Sides {...sides} />
      </div>
    </main>
  )
}

export function Caption({ children }: { children: ReactNode }) {
  return (
    <h2 className="flex h-8 shrink-0 items-center justify-between gap-2 px-2 text-xs font-medium text-subtle-foreground">
      {children}
    </h2>
  )
}
type Item = {
  id: string
  title: string
  meta?: string
  label?: string
  icon?: LucideIcon
  badge?: ReactNode
  /** Rows that share a heading stand together under it. */
  heading?: string
}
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
  items: readonly Item[]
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
    const top = row.getBoundingClientRect().top - pane.getBoundingClientRect().top
    if (top < 0) pane.scrollTop += top
    else if (top + row.offsetHeight > pane.clientHeight) pane.scrollTop += top + row.offsetHeight - pane.clientHeight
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
    <div
      ref={root}
      id={id}
      className="pane flex flex-1 flex-col gap-px"
      onKeyDown={move}
    >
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

export function Detail({ children, className, ...props }: ComponentProps<"article">) {
  return (
    <article
      className={cn(
        "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border-subtle bg-card",
        className
      )}
      {...props}
    >
      {children}
    </article>
  )
}
export function DetailHeader({ children }: { children: ReactNode }) {
  return (
    <header className="flex shrink-0 flex-col gap-2 border-b border-border-subtle px-4 py-3 max-sm:px-3">
      {children}
    </header>
  )
}
export function Footer({ children }: { children: ReactNode }) {
  return (
    <footer className="flex min-h-10 shrink-0 items-center gap-2 border-t border-border-subtle px-4 py-2 text-xs text-muted-foreground">
      {children}
    </footer>
  )
}
export function Disclosure({
  children,
  title,
  open = false,
}: {
  children: ReactNode
  title: ReactNode
  open?: boolean
}) {
  return (
    <details open={open} className="group border-b border-border-subtle py-1">
      <summary className="flex min-h-8 list-none items-center gap-2 rounded-full px-2 hover:bg-muted">
        <ChevronRight className="size-3.5 shrink-0 group-open:rotate-90" />
        {title}
      </summary>
      {children}
    </details>
  )
}
