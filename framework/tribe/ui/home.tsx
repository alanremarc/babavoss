// Home: what clicking `+` (or `mod+p`) shows, and the page where no tab is open. A minimal centered command palette
// listing discovered skill surfaces so the person can open or jump to any surface directly; person-opened tabs stay
// marked unacknowledged until the agent opens them via its skill (`baba open <name>`).
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import { BoxIcon, CornerDownLeftIcon, SearchIcon, XIcon } from "lucide-react"
import { agentNameOf } from "../../core/session.ts"
import { cn } from "../../kit/cn.ts"
import { Tooltip, TooltipContent, TooltipTrigger } from "../../kit/components/tooltip.tsx"
import { filterIcons, iconsOf, openOf, stepEnabled, type HomeProps } from "./home.ts"
import { MARK } from "./rail.ts"
import { ALLOW_SHORTCUTS_MARK } from "../../ui/shortcuts.ts"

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
            aria-activedescendant={active >= 0 ? `home-surface-${items[active]!.surface.name}` : undefined}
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
          {items.length === 0 ? (
            <li className="px-2.5 py-5 text-center text-meta text-muted-foreground">
              {query.trim() ? `No surfaces matching “${query.trim()}”` : "No surfaces available"}
            </li>
          ) : (
            items.map(({ surface, tabs: mine, mark }, index) => {
              const click = mine[0]?.go ?? surface.open
              const broken = surface.broken !== undefined
              const status = broken ? "Does not load" : openOf(mine)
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
                    {isActive && click && <CornerDownLeftIcon aria-hidden className="size-3 shrink-0 text-muted-foreground/70" />}
                  </button>
                </li>
              )
            })
          )}
        </ul>
      </div>
      <div className="pt-2">{foot}</div>
    </section>
  )
}

const about = (key: string): string | undefined =>
  typeof document === "undefined" ? undefined : document.querySelector<HTMLMetaElement>(`meta[name="babavoss:${key}"]`)?.content || undefined

export const factsOf = () => {
  const session = about("session")

  return {
    root: about("root"),
    version: about("version"),
    session,
    agent: about("agent") ?? (session ? agentNameOf(session) : undefined),
    update: about("update"),
  }
}

/** Muted session footer: root/version, Northern agent name (click to copy session id), and update notice if any. */
export function Foot({ className, facts: given }: { className?: string; facts?: ReturnType<typeof factsOf> }): ReactNode {
  const [facts] = useState(() => given ?? factsOf())
  const [copied, setCopied] = useState(false)
  const { root, version, session, agent, update } = facts

  useEffect(() => {
    if (!copied) return

    const timer = setTimeout(() => setCopied(false), 1500)

    return () => clearTimeout(timer)
  }, [copied])

  if (!root && !session && !agent) return null

  const identity = agent ?? (session ? `session ${session.slice(0, 8)}` : undefined)

  return (
    <footer className={cn("flex w-full flex-wrap justify-center gap-x-3 px-2 text-meta text-muted-foreground", className)}>
      {root && <span className="truncate">{version ? `${root} ${version}` : root}</span>}
      {identity &&
        (session ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label={`Copy session id for ${identity}`}
                className="cursor-pointer rounded-sm font-medium whitespace-nowrap text-foreground/75 transition-colors hover:text-foreground focus-visible:text-foreground focus-visible:outline-none"
                onClick={() => void navigator.clipboard?.writeText(session).then(() => setCopied(true))}
              >
                {copied ? "Copied" : identity}
              </button>
            </TooltipTrigger>
            <TooltipContent side="top">session {session.slice(0, 8)} · click to copy</TooltipContent>
          </Tooltip>
        ) : (
          <span className="font-medium whitespace-nowrap text-foreground/75">{identity}</span>
        ))}
      {update && (
        <span className="truncate" title={`babavoss ${update} is out; ask the agent to update`}>
          babavoss {update} is out
        </span>
      )}
    </footer>
  )
}
