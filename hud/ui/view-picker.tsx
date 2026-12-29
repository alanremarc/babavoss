// Home search and content list, with status and actions on each pin.
import { type ReactNode, useMemo, useLayoutEffect, useRef, useState } from "react"
import {
  Copy,
  ExternalLink,
  Star,
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronRight,
  GitBranch,
  Ellipsis,
  RefreshCw,
  Search,
  StarOff,
  X,
} from "lucide-react"
import { HOME_ID, type Baba } from "../contracts/library.ts"
import { navigationChoices, placeFor, type Place } from "../core/directory.ts"
import { placeIcon, ProjectPath } from "./project-navigation.tsx"
import { address, needsAttention } from "../core/library.ts"
import { exactly, when } from "../core/when.ts"
import type { Library, View } from "../core/library.ts"
import { ActionMenu } from "./controls.tsx"
import type { MenuAction } from "./controls.tsx"
import { useScrollFade } from "./scroll-fade.ts"
import { Mark } from "./mark.tsx"
import { Button } from "./button.tsx"
import { Popover, PopoverTrigger, PopoverContent } from "./popover.tsx"
import { cn } from "./cn.ts"

export type ViewAction = "open" | "copy" | "editPin" | "observe" | "unpin"

export function viewMenu(target: View, current: string, perform: (op: ViewAction) => void): MenuAction[] {
  const items: MenuAction[] = []
  if (target.app) {
    if (target.url !== current) items.push({ label: "Open view", icon: ArrowUpRight, run: () => perform("open") })
    items.push({
      label: "Open in new tab",
      icon: ExternalLink,
      run: () => window.open(target.url, "_blank", "noopener,noreferrer"),
    })
  }
  items.push({ label: "Copy link", icon: Copy, run: () => perform("copy") })
  if (target.app)
    items.push({
      label: target.pin ? "Edit pin" : "Pin view",
      icon: Star,
      divider: true,
      run: () => perform("editPin"),
    })
  if (target.pin) {
    if (target.app?.observer)
      items.push({ label: "Refresh observation", icon: RefreshCw, run: () => perform("observe") })
    items.push({ label: "Unpin", icon: StarOff, run: () => perform("unpin") })
  }
  return items
}

/** What the person should know about a pin before opening it. */
function attention(view: View) {
  if (view.stale) return "Couldn’t refresh"
  if (!needsAttention(view)) return ""
  const more = view.signals.length - 1
  return view.signals[0]!.reason + (more ? " +" + more : "")
}

type Action = (op: "observe" | "unpin", url: string) => Promise<void>
function PinMenu({ view, action, focus }: { view: View; action: Action; focus: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  async function apply(op: "observe" | "unpin") {
    setBusy(true)
    setError("")
    try {
      await action(op, view.url)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const status = view.stale
    ? "Couldn’t refresh"
    : view.signals.length
      ? "Needs attention"
      : view.changed
        ? "Changed"
        : ""
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="mr-0.5 size-6 text-muted-foreground pointer-coarse:size-10"
          aria-label={"Options for " + view.title}
          aria-description={status || undefined}
          hint={status || "Pin options"}
        >
          {status ? (
            <span
              role="img"
              aria-label={status}
              className={cn(
                "size-2 rounded-full",
                view.stale ? "bg-destructive" : view.signals.length ? "bg-warning" : "bg-selection"
              )}
            />
          ) : (
            <Ellipsis className="size-4" />
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={8}
        aria-label="Pin options"
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          focus()
        }}
        className="pane max-h-[60dvh] w-64 max-w-[90vw] gap-px p-1"
      >
        <strong className="truncate px-2 py-1 font-medium">{view.title}</strong>
        {view.observation && (
          <p className="px-2 text-muted-foreground [overflow-wrap:anywhere]">{view.observation.value.title}</p>
        )}
        {view.signals.map((s) => (
          <a
            key={s.key}
            className="flex min-h-7 items-center gap-2 rounded-2xl px-2 py-1 text-selection pointer-coarse:min-h-10 hover:bg-muted"
            href={s.url}
          >
            <ArrowUpRight className="size-3.5 shrink-0" />
            {s.reason}
          </a>
        ))}
        {(view.stale || error) && (
          <div role="alert" className="px-2 py-0.5">
            <p className="text-destructive">Couldn’t refresh</p>
            <p className="line-clamp-2 text-muted-foreground [overflow-wrap:anywhere]">{error || view.stale}</p>
          </div>
        )}
        {view.app?.observer && (
          <Button
            variant="ghost"
            className="justify-start gap-2 pointer-coarse:h-10"
            disabled={busy}
            onClick={() => apply("observe")}
          >
            <RefreshCw className={busy ? "animate-spin" : ""} />
            Refresh
          </Button>
        )}
        <Button
          variant="ghost"
          className="justify-start gap-2 pointer-coarse:h-10"
          disabled={busy}
          onClick={() => apply("unpin")}
        >
          <StarOff />
          Unpin
        </Button>
      </PopoverContent>
    </Popover>
  )
}

interface Props {
  viewActions: (view: View) => MenuAction[]
  model: Library
  current?: string
  action: Action
  layout: (search: ReactNode, list: ReactNode, searching: boolean, clear: () => void) => ReactNode
  showProjects?: boolean
  places: Place[]
  readFolder: (path: string) => Promise<string>
}
export function ViewPicker({
  viewActions,
  model,
  current = "/",
  action,
  layout,
  showProjects,
  places,
  readFolder,
}: Props) {
  const [scope, setScope] = useState<Baba>()
  const place = placeFor(current, places)
  const [query, type] = useState("")
  // Nothing is marked until the person searches or reaches for the arrows.
  const [index, select] = useState(-1)
  const input = useRef<HTMLInputElement>(null)
  const results = useRef<HTMLDivElement>(null)
  useScrollFade(results)
  const announce = useRef<HTMLSpanElement>(null)
  const { groups, global, twins } = useMemo(
    () => navigationChoices({ model, place, places, query, scope: query.trim() ? undefined : scope }),
    [model, place, places, query, scope]
  )
  const count = groups.reduce((sum, g) => sum + g.items.length, 0)
  const active = Math.min(query.trim() ? Math.max(index, 0) : index, count - 1)
  const row = (i: number) => results.current?.querySelector<HTMLElement>('[data-choice="' + i + '"]')
  const focus = () => {
    if (!matchMedia("(pointer:coarse)").matches) input.current?.focus({ preventScroll: true })
  }
  useLayoutEffect(() => {
    results.current?.scrollTo(0, 0)
  }, [scope, query, place.path])
  function browse(app?: Baba) {
    setScope(app)
    type("")
    select(-1)
    focus()
  }
  function back() {
    if (query) {
      type("")
      select(-1)
      focus()
    } else if (scope) browse()
  }
  function context(view?: View, app?: Baba) {
    if (!app) return "Unavailable"
    if (app.id === HOME_ID) return ""
    const spread = global || showProjects
    const home = !spread ? "" : app.worktree ? app.project + " / " + app.worktree.name : app.project || "Personal"
    if (view) {
      const owner = scope && !global ? "" : app.title
      return [owner.toLowerCase() !== view.title.toLowerCase() && owner, home].filter(Boolean).join(" · ")
    }
    if (twins.has(app.id)) return (home || app.project || "Personal") + " · " + app.id.split("/")[1]
    return home || app.detail || ""
  }
  let next = 0
  const search = (
    <div className="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-full bg-muted px-2.5 focus-within:ring-1 focus-within:ring-inset focus-within:ring-input pointer-coarse:h-11">
      <Search className="size-3.5 shrink-0 text-subtle-foreground" />
      <input
        type="search"
        autoComplete="off"
        spellCheck={false}
        aria-label="Find a view"
        placeholder="Search…"
        ref={input}
        value={query}
        className="h-full min-w-0 flex-1 bg-transparent px-1 text-[14px] text-ellipsis outline-none placeholder:text-subtle-foreground pointer-coarse:text-[16px] [&::-webkit-search-cancel-button]:hidden"
        onChange={(e) => {
          type(e.target.value)
          select(-1)
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.defaultPrevented) return
          if (e.key === "Escape") {
            e.preventDefault()
            back()
          }
          if (e.key === "Backspace" && !query && scope) {
            e.preventDefault()
            browse()
          }
          if (!count) return
          if (e.key === "Enter") {
            e.preventDefault()
            row(active)?.click()
          }
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault()
            const down = e.key === "ArrowDown"
            const i = active < 0 ? (down ? 0 : count - 1) : (active + (down ? 1 : -1) + count) % count
            select(i)
            const choice = row(i)
            choice?.scrollIntoView({ block: "nearest" })
            if (announce.current) announce.current.textContent = choice?.textContent ?? ""
          }
        }}
      />
      {query ? (
        <Button
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground"
          aria-label="Clear search"
          hint="Clear search"
          shortcut="Esc"
          onClick={back}
        >
          <X className="size-3.5" />
        </Button>
      ) : (
        <span className="size-6 shrink-0" />
      )}
    </div>
  )
  const list = (
    <section
      aria-label="View picker"
      className="flex h-full min-h-0 min-w-0 flex-col"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) {
          e.preventDefault()
          back()
        }
      }}
    >
      <span className="sr-only" role="status" ref={announce} />
      <div className="flex h-8 shrink-0 items-center gap-2 px-2.5">
        {scope && !global && (
          <Button aria-label="Back to babas" variant="ghost" size="icon-sm" onClick={() => browse()}>
            <ArrowLeft />
          </Button>
        )}
        <h1 className="truncate text-base font-semibold">
          {global
            ? "Search results"
            : (scope?.title ?? (place.tree?.key ? place.project + " / " + place.name : place.name))}
        </h1>
        {!global && place.tree?.branch && (
          <span
            className="ml-auto flex max-w-[48%] items-center gap-1.5 font-normal text-muted-foreground"
            title={place.tree.branch}
          >
            <GitBranch className="size-3.5 shrink-0" />
            <span className="truncate">{place.tree.branch}</span>
          </span>
        )}
      </div>
      <div ref={results} className="pane scroll-fade mt-1 flex-1">
        <div>
          {groups.map((group) => (
            <section key={group.title} aria-label={group.title} className="mb-1 flex flex-col gap-px last:mb-0">
              <h2 className="flex h-5 items-center gap-2 px-2.5 text-xs font-medium text-subtle-foreground">
                {group.title}
              </h2>
              {group.items.map((item) => {
                const i = next++
                const view = item.type === "view" ? item.view : undefined
                const app = view ? view.app : item.type === "baba" ? item.app : undefined
                const title = view ? view.title : (app?.title ?? "")
                const href = view ? view.url : address(app!)
                const destination = app?.id === HOME_ID ? places.find((p) => p.project && p.path === href) : undefined
                const PlaceIcon = destination && placeIcon(destination, current === href)
                const alert = view && attention(view)
                const recent = group.title === "Recent" && view?.visit
                return (
                  <ActionMenu key={app && !view ? app.id : href} actions={() => viewActions(view ?? model.view(href))}>
                    <div
                      onPointerMove={() => query && select(i)}
                      className={cn("flex items-center rounded-full hover:bg-muted", active === i && "bg-accent")}
                    >
                      <a
                        data-choice={i}
                        aria-label={title}
                        className="hud-row flex-1"
                        onFocus={() => select(i)}
                        href={href}
                        aria-current={current === href ? "page" : undefined}
                        onClick={(e) => {
                          if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
                          if (current === href) {
                            e.preventDefault()
                            browse()
                          }
                        }}
                      >
                        {PlaceIcon ? (
                          <PlaceIcon className="size-4 shrink-0" />
                        ) : (
                          <Mark id={app?.id ?? title} className="size-4" />
                        )}
                        <span className="min-w-0 truncate">{title}</span>
                        <span className="min-w-0 flex-1 truncate text-sm font-normal text-subtle-foreground">
                          {context(view, app)}
                        </span>
                        {alert && (
                          <span
                            className={cn(
                              "max-w-[50%] shrink-0 truncate text-sm font-normal",
                              view.stale ? "text-destructive" : "text-warning"
                            )}
                          >
                            {alert}
                          </span>
                        )}
                        {recent && (
                          <time
                            title={exactly(recent.stamp)}
                            className="shrink-0 text-sm font-normal text-subtle-foreground tabular-nums"
                          >
                            {when(recent.stamp)}
                          </time>
                        )}
                        {current === href && <Check aria-label="Current view" className="size-3.5 text-selection" />}
                      </a>
                      {view?.pin && <PinMenu view={view} action={action} focus={focus} />}
                      {item.type === "baba" && item.more && (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="mr-0.5 size-6 text-subtle-foreground pointer-coarse:size-10"
                          aria-label={"Views of " + title}
                          hint="Views"
                          onClick={() => browse(item.app)}
                        >
                          <ChevronRight className="size-3.5" />
                        </Button>
                      )}
                    </div>
                  </ActionMenu>
                )
              })}
            </section>
          ))}
          {!count && (
            <p className="p-6 text-center text-muted-foreground">
              {query ? "No matching views" : "No babas installed"}
            </p>
          )}
        </div>
      </div>
      {place.project && !global && (
        <footer>
          <ProjectPath key={place.path} path={place.path} readFolder={readFolder} />
        </footer>
      )}
    </section>
  )
  return layout(search, list, global, () => browse())
}
