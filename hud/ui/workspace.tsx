// Shared selection, search, responsive navigation and object inspection for React babas.
import { useEffect, useRef, useState } from "react"
import type { ComponentProps, KeyboardEvent, ReactNode } from "react"
import { ChevronRight, RefreshCw, Search } from "lucide-react"
import type { LucideIcon } from "lucide-react"
import { ToggleGroup } from "radix-ui"
import { ActionMenu } from "./controls.tsx"
import type { MenuAction } from "./controls.tsx"
import { Button } from "./button.tsx"
import { cn } from "./cn.ts"

export const shortDate = (value: string | number) =>
  new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric" })
export function Picker({ className, ...props }: ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "h-7 min-w-0 max-w-full rounded-md border bg-card px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 disabled:opacity-50 pointer-coarse:h-10 pointer-coarse:text-[16px]",
        className
      )}
      {...props}
    />
  )
}
export function Status({ value, compact = false }: { value: string; compact?: boolean }) {
  const label = value.replaceAll("_", " ")
  const color = ["success", "open"].includes(value)
    ? "bg-success"
    : ["failure", "timed_out"].includes(value)
      ? "bg-destructive"
      : ["queued", "in_progress", "closed"].includes(value)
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
    <Button id="reload" variant="outline" aria-label="Refresh" hint="Refresh" disabled={busy} onClick={onClick}>
      <RefreshCw className={busy ? "animate-spin" : ""} />
      <span className="hidden lg:inline">Refresh</span>
    </Button>
  )
}
export type Group = {
  title: string
  items: readonly { id: string; label: string; icon: LucideIcon; count?: number; status?: string }[]
}
interface WorkspaceProps {
  groups: readonly Group[]
  group: string
  onGroup: (id: string) => void
  navID?: string
  pickerID?: string
  search: string
  placeholder: string
  onSearch: (q: string) => void
  searchID?: string
  actions?: ReactNode
  extra?: ReactNode
  error?: string
  list: ReactNode
  children: ReactNode
}
export function SearchField({
  searchID = "search",
  search,
  onSearch,
  placeholder,
  className,
}: Pick<WorkspaceProps, "searchID" | "search" | "onSearch" | "placeholder"> & { className?: string }) {
  const [query, setQuery] = useState(search)
  useEffect(() => setQuery(search), [search])
  return (
    <label className={cn(
      "flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-lg border bg-card px-3 text-subtle-foreground focus-within:border-input max-[681px]:basis-full",
      className
    )}>
      <Search className="size-4 shrink-0" />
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
          const items = e.currentTarget.closest("main, [role=dialog]")?.querySelectorAll<HTMLButtonElement>("[data-object]")
          if (!items?.length) return
          e.preventDefault()
          items[e.key === "ArrowDown" ? 0 : items.length - 1]?.focus()
        }}
      />
    </label>
  )
}

export function Workspace({
  groups,
  group,
  onGroup,
  navID = "categories",
  pickerID = "filter",
  search,
  onSearch,
  searchID = "search",
  placeholder,
  actions,
  extra,
  error,
  list,
  children,
}: WorkspaceProps) {
  return (
    <main
      className="mx-auto flex h-dvh min-h-0 max-w-[1392px] flex-col gap-3 px-5 py-4 max-[681px]:overflow-y-auto max-[681px]:[scrollbar-gutter:stable] max-[681px]:gap-2 max-[681px]:p-2 max-[681px]:pb-16"
    >
      <header className="flex shrink-0 items-center gap-2 max-[681px]:flex-wrap">
        <SearchField searchID={searchID} search={search} placeholder={placeholder} onSearch={onSearch} />
        <Picker
          id={pickerID}
          aria-label="View"
          className="max-w-[35%] max-[681px]:flex-1 min-[941px]:hidden"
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
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 max-[681px]:flex-[1_0_auto] max-[681px]:grid-rows-[max-content_1fr] min-[681px]:grid-cols-[minmax(214px,30%)_minmax(0,1fr)] min-[681px]:grid-rows-[minmax(0,1fr)] min-[941px]:grid-cols-[clamp(150px,16vw,188px)_minmax(220px,26%)_minmax(0,1fr)]">
        <nav id={navID} className="pane hidden min-[941px]:block" aria-label="Views">
          {groups.map(
            (g) =>
              g.items.length > 0 && (
                <div className="mb-3" key={g.title}>
                  <Caption>{g.title}</Caption>
                  <ToggleGroup.Root
                    type="single"
                    orientation="vertical"
                    aria-label={g.title}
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
                        className="flex h-9 w-full items-center gap-2 rounded-md px-2 text-left text-muted-foreground outline-offset-[-2px] hover:bg-muted hover:text-foreground data-[state=on]:bg-accent data-[state=on]:text-foreground"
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
          {extra}
        </nav>
        {list}
        {children}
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
type Item = { id: string; title: string; meta?: string; label?: string; icon?: LucideIcon; badge?: ReactNode }
export function Collection({
  id,
  title,
  items,
  selected,
  onSelect,
  menu,
  empty = "No matches",
  action,
  fill = false,
  mobile,
}: {
  id: string
  title: string
  items: readonly Item[]
  selected?: string
  onSelect: (id: string) => void
  menu?: (id: string) => MenuAction[]
  empty?: string
  action?: ReactNode
  fill?: boolean
  mobile?: ReactNode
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
      className={cn(
        "pane flex flex-1 flex-col gap-px",
        !fill && "max-[681px]:h-[clamp(108px,20dvh,176px)] max-[681px]:flex-none",
        mobile && "max-[681px]:hidden"
      )}
      onKeyDown={move}
    >
      {items.map(({ id: key, title, meta, label, icon: Icon, badge }) => (
        <button
          type="button"
          key={key}
          data-object={key}
          title={label || title}
          aria-label={label}
          aria-pressed={key === selected}
          onClick={() => onSelect(key)}
          className="flex h-[52px] w-full shrink-0 items-center gap-2 rounded-md px-2 text-left outline-offset-[-2px] hover:bg-muted aria-pressed:bg-accent"
        >
          {Icon && <Icon className="size-3.5 shrink-0 text-muted-foreground" />}
          <span className="grid min-w-0 flex-1 gap-0.5">
            <span className="truncate font-medium">{title}</span>
            <span className="truncate text-xs text-muted-foreground">{meta}</span>
          </span>
          {badge}
        </button>
      ))}
      {!items.length && <p className="empty p-2 text-muted-foreground">{empty}</p>}
    </div>
  )
  return (
    <section className={cn("flex min-h-0 min-w-0 flex-col", fill && "flex-1")}>
      <Caption>
        <span className="truncate">{title}</span>
        {action ?? <span className="tabular-nums">{items.length}</span>}
      </Caption>
      {mobile}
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
        "flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border bg-card max-[681px]:min-h-80",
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
      <summary className="flex min-h-8 list-none items-center gap-2 rounded px-1 hover:bg-muted">
        <ChevronRight className="size-3.5 shrink-0 group-open:rotate-90" />
        {title}
      </summary>
      {children}
    </details>
  )
}
