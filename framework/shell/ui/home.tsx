// Home: what a click on + shows, and the page where no tab is open. A centered command palette with a focused search
// box and one row per surface (icon, name, concise summary, and open/broken state), supporting ArrowUp/ArrowDown/Enter
// navigation. At the foot, one muted line: the root and its version, the session, and a later release where one is out.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import { BoxIcon, CornerDownLeftIcon, SearchIcon, XIcon } from "lucide-react"
import { cn } from "../../kit/cn.ts"
import { filterIcons, iconsOf, openOf, stepEnabled, summaryOf, type HomeProps } from "./home.ts"
import { MARK } from "./rail.ts"

/** Centered command-palette launcher for opening or jumping to project surfaces. */
export function Desktop({ title, notice, surfaces, tabs, foot, autoFocus = true }: HomeProps) {
  const [query, setQuery] = useState("")
  const [selected, setSelected] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const rowRefs = useRef<(HTMLButtonElement | null)[]>([])

  const all = useMemo(() => iconsOf(surfaces, tabs), [surfaces, tabs])
  const items = useMemo(() => filterIcons(all, query), [all, query])
  const enabled = useMemo(() => items.map(({ surface, tabs: mine }) => Boolean(mine[0]?.go ?? surface.open)), [items])
  const active = enabled[selected] ? selected : enabled.findIndex(Boolean)

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus()
  }, [autoFocus])

  useEffect(() => {
    setSelected(enabled.findIndex(Boolean))
  }, [query])

  useEffect(() => {
    if (active >= 0) rowRefs.current[active]?.scrollIntoView({ block: "nearest" })
  }, [active])

  const activate = (index: number) => {
    const item = items[index]

    if (!item) return

    const click = item.tabs[0]?.go ?? item.surface.open

    click?.()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault()
      setSelected(stepEnabled(enabled, active, 1))
    } else if (event.key === "ArrowUp") {
      event.preventDefault()
      setSelected(stepEnabled(enabled, active, -1))
    } else if (event.key === "Enter" && active >= 0) {
      event.preventDefault()
      activate(active)
    } else if (event.key === "Escape" && query) {
      event.preventDefault()
      setQuery("")
    }
  }

  return (
    <section aria-label="Home" className="flex min-h-0 flex-1 flex-col items-center overflow-auto px-4 pt-[min(14vh,112px)] pb-4 text-body">
      <h1 className="sr-only">{title}</h1>
      <div className="w-full max-w-lg overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-sm">
        <div className="flex items-center gap-2.5 border-b border-border px-3.5 py-2.5">
          <SearchIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Open a surface…"
            aria-label="Search surfaces"
            aria-autocomplete="list"
            aria-controls="home-surface-list"
            aria-activedescendant={active >= 0 ? `home-surface-${items[active]!.surface.name}` : undefined}
            className="min-w-0 flex-1 bg-transparent text-large text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setQuery("")
                inputRef.current?.focus()
              }}
              className="grid size-5 shrink-0 cursor-pointer place-items-center rounded text-muted-foreground hover:bg-foreground/8 hover:text-foreground"
            >
              <XIcon aria-hidden className="size-3.5" />
            </button>
          )}
        </div>
        {notice && (
          <p className="border-b border-border bg-muted/40 px-3.5 py-2.5 text-meta text-muted-foreground">{notice}</p>
        )}
        <ul id="home-surface-list" role="listbox" aria-label="Surfaces" className="max-h-[min(56vh,420px)] overflow-y-auto p-1.5">
          {items.length === 0 ? (
            <li className="px-3 py-8 text-center text-meta text-muted-foreground">
              {query.trim() ? `No surfaces matching “${query.trim()}”` : "No surfaces available"}
            </li>
          ) : (
            items.map(({ surface, tabs: mine, mark }, index) => {
              const click = mine[0]?.go ?? surface.open
              const broken = surface.broken !== undefined
              const status = broken ? "Does not load" : openOf(mine.length)
              const summary = broken ? surface.broken : summaryOf(surface.description)
              const isActive = index === active

              return (
                <li key={surface.name} role="presentation">
                  <button
                    ref={(el) => {
                      rowRefs.current[index] = el
                    }}
                    id={`home-surface-${surface.name}`}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    title={surface.broken ?? surface.description}
                    disabled={!click}
                    data-surface-icon={surface.name}
                    onMouseEnter={() => {
                      if (click) setSelected(index)
                    }}
                    onClick={() => click?.()}
                    className={cn(
                      "flex w-full cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors outline-none disabled:cursor-default disabled:opacity-50",
                      isActive ? "bg-accent text-accent-foreground" : "hover:bg-accent/60"
                    )}
                  >
                    <span className="relative grid size-8 shrink-0 place-items-center rounded-md bg-foreground/6 text-foreground ring-1 ring-foreground/8 [&_svg]:size-4">
                      {surface.icon ?? <BoxIcon aria-hidden />}
                      {mark && <span aria-hidden data-mark={mark} className={cn("absolute -top-0.5 -right-0.5 rounded-full ring-2 ring-popover", MARK[mark])} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-foreground">{surface.label}</span>
                      {summary && (
                        <span className={cn("block truncate text-meta", broken ? "text-destructive" : "text-muted-foreground")}>
                          {summary}
                        </span>
                      )}
                    </span>
                    {status && (
                      <span
                        className={cn(
                          "shrink-0 rounded-md px-1.5 py-0.5 text-meta",
                          broken ? "text-destructive" : "bg-foreground/6 text-muted-foreground"
                        )}
                      >
                        {status}
                      </span>
                    )}
                    {isActive && click && (
                      <CornerDownLeftIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                    )}
                  </button>
                </li>
              )
            })
          )}
        </ul>
      </div>
      <div className="mt-auto pt-8">{foot}</div>
    </section>
  )
}

/** Whose page this is, from the meta tags the runtime serves the page with; presentation, never in a view. */
const about = (key: string): string | undefined => (typeof document === "undefined" ? undefined : document.querySelector<HTMLMetaElement>(`meta[name="babavoss:${key}"]`)?.content || undefined)

/** The facts home's foot says, read once from the page's head. */
export const factsOf = () => ({ root: about("root"), version: about("version"), session: about("session"), update: about("update") })

/**
 * Home's foot, one muted line: the root and its version, then the session shortened, whole on hover and copied on a
 * click; and a later release, where one is out.
 */
export function Foot({ className, facts: given }: { className?: string; facts?: ReturnType<typeof factsOf> }): ReactNode {
  const [facts] = useState(() => given ?? factsOf())
  const [copied, setCopied] = useState(false)
  const { root, version, session, update } = facts

  useEffect(() => {
    if (!copied) return

    const timer = setTimeout(() => setCopied(false), 1500)

    return () => clearTimeout(timer)
  }, [copied])

  if (!root && !session) return null

  return (
    <footer className={cn("flex w-full flex-wrap justify-center gap-x-3 px-2 text-meta text-muted-foreground", className)}>
      {root && <span className="truncate">{version ? `${root} ${version}` : root}</span>}
      {session && (
        <button
          type="button"
          title={session}
          aria-label={`Copy session id ${session}`}
          className="cursor-pointer rounded-sm whitespace-nowrap hover:text-foreground focus-visible:text-foreground focus-visible:outline-none"
          onClick={() => void navigator.clipboard?.writeText(session).then(() => setCopied(true))}
        >
          {copied ? "Copied" : `session ${session.slice(0, 8)}`}
        </button>
      )}
      {update && (
        <span className="truncate" title={`babavoss ${update} is out; the agent is told how to take it`}>
          babavoss {update} is out: ask the agent to update
        </span>
      )}
    </footer>
  )
}
