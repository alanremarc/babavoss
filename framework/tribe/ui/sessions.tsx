// The sessions of this machine, as the front door lists them: the page at the front door's own address, where the person
// finds any session and opens it, and the menu on a session's rail that leads to the others. Each session is at a port of
// its own; opening its address is what wakes it, so each entry is a plain link.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react"
import { ChevronRightIcon, CornerDownLeftIcon, LayersIcon, SearchIcon, XIcon } from "lucide-react"
import { FRONT_ROUTE } from "../../core/session.ts"
import { cn } from "../../kit/cn.ts"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../kit/components/dropdown-menu.tsx"
import { TooltipProvider } from "../../kit/components/tooltip.tsx"
import { useSettings } from "../../ui/appearance.ts"
import { ALLOW_SHORTCUTS_MARK } from "../../ui/shortcuts.ts"
import { ConventionsContext } from "../../ui/tab.tsx"
import { addressOf, ago, matching, ordered, type SessionRow } from "./sessions.ts"

/** How often an open page asks for the sessions again. */
const ASK_MS = 5000

/**
 * The sessions as the front door lists them, and the port it lists them at, asked again while the page is seen; undefined
 * until they are known, and for good where no front door answers, as on a page at a runtime's own port.
 */
export function useSessions(): { rows: SessionRow[] | undefined; front: number; now: number } {
  const [state, setState] = useState<{ rows: SessionRow[] | undefined; front: number; now: number }>({ rows: undefined, front: 0, now: Date.now() })

  useEffect(() => {
    let stopped = false
    const ask = () => {
      if (document.hidden) return
      void fetch(`${FRONT_ROUTE}/sessions`, { headers: { accept: "application/json" } })
        .then((res) => (res.ok ? (res.json() as Promise<{ sessions?: SessionRow[]; front?: number }>) : undefined))
        .then((data) => {
          if (!stopped && Array.isArray(data?.sessions)) setState({ rows: data.sessions, front: data.front ?? Number(location.port), now: Date.now() })
        })
        .catch(() => {})
    }
    const timer = setInterval(ask, ASK_MS)

    ask()
    document.addEventListener("visibilitychange", ask)

    return () => {
      stopped = true
      clearInterval(timer)
      document.removeEventListener("visibilitychange", ask)
    }
  }, [])

  return state
}

const Dot = ({ awake }: { awake: boolean }) => (
  <span
    aria-hidden
    data-awake={awake || undefined}
    className={cn("size-1.5 shrink-0 rounded-full", awake ? "bg-primary" : "bg-muted-foreground/35")}
  />
)

/** The page at the front door's address: every session, searched and opened from the keyboard or by a click. */
export function SessionsPage() {
  const { conventions } = useSettings()
  const { rows, front, now } = useSessions()
  const [query, setQuery] = useState("")
  const [selected, setSelected] = useState(0)
  const [showOlder, setShowOlder] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const rowRefs = useRef<(HTMLAnchorElement | null)[]>([])
  const { recent, older } = useMemo(() => ordered(matching(rows ?? [], query), now), [rows, query, now])
  // A search looks among the older ones too: what is asked for by name is not hidden.
  const shown = query.trim() || showOlder ? [...recent, ...older] : recent
  const active = Math.min(selected, shown.length - 1)

  useEffect(() => {
    document.title = "Sessions · baba"
    inputRef.current?.focus()
  }, [])
  useEffect(() => setSelected(0), [query])
  useEffect(() => {
    if (active >= 0) rowRefs.current[active]?.scrollIntoView({ block: "nearest" })
  }, [active])

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      if (shown.length) setSelected((active + (event.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length)
    } else if (event.key === "Enter" && shown[active]) {
      event.preventDefault()
      location.assign(addressOf(shown[active], front))
    } else if (event.key === "Escape" && query) {
      event.preventDefault()
      setQuery("")
    }
  }

  return (
    <ConventionsContext.Provider value={conventions}>
      <TooltipProvider>
        <div className="flex h-dvh min-h-64 flex-col overflow-hidden text-body">
          <nav aria-label="Baba Voss" className="flex h-11 shrink-0 items-center gap-2 border-b border-border bg-sidebar px-4 text-muted-foreground">
            <LayersIcon aria-hidden className="size-3.5" />
            <span className="text-foreground">Sessions</span>
          </nav>
          <main className="flex min-h-0 flex-1 flex-col items-center overflow-auto px-4 py-4">
            <h1 className="sr-only">Sessions</h1>
            <div className="my-auto flex w-full max-w-md flex-col gap-2 py-4">
              <div className="flex h-8 items-center gap-2 rounded-full bg-foreground/[0.055] pr-3 pl-2.5 transition-colors focus-within:bg-foreground/[0.08]">
                <SearchIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                <input
                  ref={inputRef}
                  type="text"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={onKeyDown}
                  placeholder="Open a session…"
                  aria-label="Search sessions"
                  aria-autocomplete="list"
                  aria-controls="sessions-list"
                  aria-activedescendant={shown[active] ? `session-${shown[active].name}` : undefined}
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
              <ul id="sessions-list" role="listbox" aria-label="Sessions" className="flex max-h-[min(60vh,420px)] flex-col gap-px overflow-y-auto">
                {shown.length === 0 ? (
                  <li className="px-2.5 py-5 text-center text-meta text-muted-foreground">
                    {rows === undefined
                      ? "Looking for sessions…"
                      : query.trim()
                        ? `No sessions matching “${query.trim()}”`
                        : older.length
                          ? "No recent sessions"
                          : "No sessions yet: one appears when an agent runs baba open"}
                  </li>
                ) : (
                  shown.map((row, index) => (
                    <li key={row.name} role="presentation">
                      <a
                        ref={(el) => {
                          rowRefs.current[index] = el
                        }}
                        id={`session-${row.name}`}
                        role="option"
                        aria-selected={index === active}
                        href={addressOf(row, front)}
                        title={row.directory}
                        data-session={row.name}
                        onMouseEnter={() => setSelected(index)}
                        className={cn(
                          "flex h-7 w-full items-center gap-2 overflow-hidden rounded-full pr-3 pl-3 transition-colors outline-none",
                          index === active ? "bg-foreground/8 text-foreground" : "text-foreground/85 hover:bg-foreground/5 hover:text-foreground"
                        )}
                      >
                        <Dot awake={row.awake} />
                        <span className="shrink-0 truncate">{row.said}</span>
                        {row.project && <span className="min-w-0 flex-1 truncate text-muted-foreground">{row.project}</span>}
                        <span className="ml-auto shrink-0 text-meta text-muted-foreground">{row.awake ? "awake" : ago(row.active, now)}</span>
                        {index === active && <CornerDownLeftIcon aria-hidden className="size-3 shrink-0 text-muted-foreground/70" />}
                      </a>
                    </li>
                  ))
                )}
              </ul>
              {!query.trim() && older.length > 0 && (
                <button
                  type="button"
                  aria-expanded={showOlder}
                  onClick={() => setShowOlder((cur) => !cur)}
                  className="flex h-7 cursor-pointer items-center gap-1.5 self-start rounded-full px-2.5 text-meta text-muted-foreground outline-none hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
                >
                  <ChevronRightIcon aria-hidden className={cn("size-3 transition-transform", showOlder && "rotate-90")} />
                  {older.length} older
                </button>
              )}
            </div>
          </main>
        </div>
      </TooltipProvider>
    </ConventionsContext.Provider>
  )
}

/** The rail's way to the other sessions; nothing where no front door answers. `current`: this session's name, the one listed at this page's port. */
export function SessionsMenu({ rows, front, now, current }: { rows: SessionRow[] | undefined; front: number; now: number; current: string }) {
  if (!rows) return null

  const { recent, older } = ordered(rows, now)
  const others = recent.filter((row) => row.name !== current)

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-slot="rail-sessions"
          aria-label="Sessions"
          title="Sessions"
          className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground outline-none hover:bg-foreground/6 hover:text-foreground focus-visible:bg-foreground/6 focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 data-[state=open]:bg-foreground/11 data-[state=open]:text-foreground [&_svg]:size-3.5"
        >
          <LayersIcon aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>{others.length ? "Other sessions" : "No other recent sessions"}</DropdownMenuLabel>
        {others.map((row) => (
          <DropdownMenuItem key={row.name} asChild>
            <a href={addressOf(row, front)} data-session={row.name} title={row.directory}>
              <Dot awake={row.awake} />
              <span className="shrink-0 truncate">{row.said}</span>
              {row.project && <span className="min-w-0 flex-1 truncate text-muted-foreground">{row.project}</span>}
              <span className="ml-auto shrink-0 text-meta text-muted-foreground">{row.awake ? "awake" : ago(row.active, now)}</span>
            </a>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <a href={`http://127.0.0.1:${front}/`}>
            <LayersIcon aria-hidden />
            All sessions{older.length ? ` (${older.length} older)` : ""}
          </a>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
