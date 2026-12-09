// Home: what a click on + shows, and the page where no tab is open. A minimal centered command palette with no card
// background: a pill-shaped focused search box and one-line pill rows per surface (small icon, label, open/broken state),
// with ArrowUp/ArrowDown/Enter navigation. At the foot, one muted line: root, version, session, and updates.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import { BoxIcon, CornerDownLeftIcon, PlusIcon, SearchIcon, XIcon } from "lucide-react"
import { cn } from "../../kit/cn.ts"
import { filterIcons, iconsOf, openOf, stepEnabled, type HomeProps } from "./home.ts"
import { MARK } from "./rail.ts"
import { ALLOW_SHORTCUTS_MARK } from "./shortcuts.ts"

const slugify = (raw: string) =>
  raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")

/** Minimal centered command-palette launcher for opening, jumping to, or creating project surfaces. */
export function Desktop({ title, notice, surfaces, tabs, onCreateSurface, foot, autoFocus = true }: HomeProps) {
  const [query, setQuery] = useState("")
  const [selected, setSelected] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const rowRefs = useRef<(HTMLButtonElement | null)[]>([])

  const all = useMemo(() => iconsOf(surfaces, tabs), [surfaces, tabs])
  const items = useMemo(() => filterIcons(all, query), [all, query])
  const hasCreate = Boolean(onCreateSurface)
  const createIndex = hasCreate ? items.length : -1
  const enabled = useMemo(
    () => [...items.map(({ surface, tabs: mine }) => Boolean(mine[0]?.go ?? surface.open)), ...(hasCreate ? [true] : [])],
    [items, hasCreate]
  )
  const active = enabled[selected] ? selected : enabled.findIndex(Boolean)
  const suggestedSlug = slugify(query)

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
    if (hasCreate && index === createIndex) {
      onCreateSurface?.(suggestedSlug || undefined)

      return
    }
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
    <section aria-label="Home" className="flex min-h-0 flex-1 flex-col items-center overflow-auto px-4 py-4 text-body">
      <h1 className="sr-only">{title}</h1>
      <div className="my-auto flex w-full max-w-sm flex-col gap-2 py-4">
        <div className="flex h-8 items-center gap-2 rounded-full bg-foreground/[0.055] pr-3 pl-2.5 transition-colors focus-within:bg-foreground/[0.08]">
          <SearchIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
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
            aria-activedescendant={
              active >= 0 ? (active === createIndex ? "home-surface-create" : `home-surface-${items[active]!.surface.name}`) : undefined
            }
            {...{ [ALLOW_SHORTCUTS_MARK]: "" }}
            className="min-w-0 flex-1 bg-transparent text-body text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setQuery("")
                inputRef.current?.focus()
              }}
              className="grid size-4 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground hover:bg-foreground/8 hover:text-foreground"
            >
              <XIcon aria-hidden className="size-3" />
            </button>
          )}
        </div>
        {notice && <p className="px-2.5 text-meta text-muted-foreground">{notice}</p>}
        <ul id="home-surface-list" role="listbox" aria-label="Surfaces" className="flex max-h-[min(54vh,360px)] flex-col gap-px overflow-y-auto">
          {items.length === 0 && !hasCreate ? (
            <li className="px-2.5 py-5 text-center text-meta text-muted-foreground">
              {query.trim() ? `No surfaces matching “${query.trim()}”` : "No surfaces available"}
            </li>
          ) : (
            <>
              {items.map(({ surface, tabs: mine, mark }, index) => {
                const click = mine[0]?.go ?? surface.open
                const broken = surface.broken !== undefined
                const status = broken ? "Does not load" : openOf(mine.length)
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
                        "flex h-7 w-full cursor-pointer items-center gap-2 overflow-hidden rounded-full pr-3 pl-2.5 text-left transition-colors outline-none disabled:cursor-default disabled:opacity-45",
                        isActive ? "bg-foreground/8 text-foreground" : "text-foreground/85 hover:bg-foreground/5 hover:text-foreground"
                      )}
                    >
                      <span className="relative grid size-3.5 shrink-0 place-items-center text-muted-foreground [&_svg]:size-3.5">
                        {surface.icon ?? <BoxIcon aria-hidden />}
                        {mark && <span aria-hidden data-mark={mark} className={cn("absolute -top-0.5 -right-0.5 rounded-full ring-2 ring-background", MARK[mark])} />}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{surface.label}</span>
                      {status && (
                        <span className={cn("shrink-0 text-meta", broken ? "text-destructive" : "text-muted-foreground")}>
                          {status}
                        </span>
                      )}
                      {isActive && click && (
                        <CornerDownLeftIcon aria-hidden className="size-3 shrink-0 text-muted-foreground/70" />
                      )}
                    </button>
                  </li>
                )
              })}
              {hasCreate && (
                <li role="presentation" className={items.length > 0 ? "mt-1 border-t border-border/50 pt-1" : undefined}>
                  <button
                    ref={(el) => {
                      rowRefs.current[createIndex] = el
                    }}
                    id="home-surface-create"
                    type="button"
                    role="option"
                    aria-selected={active === createIndex}
                    data-surface-create=""
                    onMouseEnter={() => setSelected(createIndex)}
                    onClick={() => onCreateSurface?.(suggestedSlug || undefined)}
                    className={cn(
                      "flex h-7 w-full cursor-pointer items-center gap-2 overflow-hidden rounded-full pr-3 pl-2.5 text-left transition-colors outline-none",
                      active === createIndex ? "bg-foreground/8 text-foreground" : "text-muted-foreground hover:bg-foreground/5 hover:text-foreground"
                    )}
                  >
                    <span className="grid size-3.5 shrink-0 place-items-center [&_svg]:size-3.5">
                      <PlusIcon aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      {suggestedSlug && items.length === 0 ? `New surface “${suggestedSlug}”…` : "New surface…"}
                    </span>
                    {active === createIndex && <CornerDownLeftIcon aria-hidden className="size-3 shrink-0 text-muted-foreground/70" />}
                  </button>
                </li>
              )}
            </>
          )}
        </ul>
      </div>
      <div className="pt-2">{foot}</div>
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
