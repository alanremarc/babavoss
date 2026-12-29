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
import { address } from "../core/library.ts"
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
  const status = view.stale ? "Refresh failed" : view.signals.length ? "Needs attention" : view.changed ? "Changed" : ""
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
                view.stale ? "bg-destructive" : view.signals.length ? "bg-amber-500" : "bg-selection"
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
          <p role="alert" className="px-2 text-destructive">
            {error || view.stale}
          </p>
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
  const [index, select] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const results = useRef<HTMLDivElement>(null)
  useScrollFade(results)
  const announce = useRef<HTMLSpanElement>(null)
  const { groups, global, names } = useMemo(
    () => navigationChoices({ model, place, places, query, scope: query.trim() ? undefined : scope }),
    [model, place, places, query, scope]
  )
  const count = groups.reduce((sum, g) => sum + g.items.length, 0)
  const active = Math.min(index, count - 1)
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
    select(0)
    focus()
  }
  function back() {
    if (query) {
      type("")
      select(0)
      focus()
    } else if (scope) browse()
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
          select(0)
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
            const i = (active + (e.key === "ArrowDown" ? 1 : -1) + count) % count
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
                const app = item.type === "baba" ? item.app : item.view.app
                const href = item.type === "view" ? item.view.url : item.direct
                const title = item.type === "view" ? item.view.title : item.app.title
                let secondary = ""
                if (!app) secondary = "Unavailable"
                else if ((!scope || global) && app.id !== HOME_ID) {
                  if (app.worktree && (global || !place.filter)) secondary = app.project + " / " + app.worktree.name
                  else if (global && app.project) secondary = app.project
                  else if ((names.get(app.title) ?? 0) > 1)
                    secondary = (app.project || "Personal") + " · " + app.id.split("/")[1]
                  else if (view) secondary = title.toLowerCase() === app.title.toLowerCase() ? "" : app.title
                  else if (showProjects) secondary = app.project || "Personal"
                  else secondary = app.detail || ""
                }
                const destination =
                  app?.id === HOME_ID && href ? places.find((p) => p.project && p.path === href) : undefined
                const PlaceIcon = destination && placeIcon(destination, current === href)
                const content = (
                  <>
                    {PlaceIcon ? (
                      <PlaceIcon className="size-4 shrink-0" />
                    ) : (
                      <Mark id={app?.id ?? title} className="size-4" />
                    )}
                    <span className="min-w-0 flex-1 truncate text-left">{title}</span>
                    {item.type === "baba" && item.pinned && (
                      <Star aria-label="Has pinned views" className="size-3 shrink-0 fill-current text-amber-500" />
                    )}
                    {current === href && current && (
                      <Check aria-label="Current view" className="size-3.5 text-selection" />
                    )}
                    {secondary && (
                      <span className="max-w-[40%] truncate text-sm font-normal text-subtle-foreground">
                        {secondary}
                      </span>
                    )}
                    {!href && <ChevronRight className="size-3.5 text-subtle-foreground" />}
                  </>
                )
                const props = {
                  "data-choice": i,
                  "aria-label": title,
                  className: "hud-row flex-1",
                  onFocus: () => select(i),
                }
                return (
                  <ActionMenu
                    key={item.type === "baba" ? item.app.id : item.view.url}
                    actions={() => {
                      return viewActions(item.type === "view" ? item.view : model.view(address(item.app)))
                    }}
                  >
                    <div
                      onPointerMove={() => select(i)}
                      className={cn(
                        "flex items-center rounded-full",
                        active === i && "bg-accent",
                        view && !view.pin && model.pinned.length > 0 && "pr-6.5 pointer-coarse:pr-10.5"
                      )}
                    >
                      {href ? (
                        <a
                          {...props}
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
                          {content}
                        </a>
                      ) : (
                        <button {...props} type="button" onClick={() => browse(app)}>
                          {content}
                        </button>
                      )}
                      {view?.pin && <PinMenu view={view} action={action} focus={focus} />}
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
