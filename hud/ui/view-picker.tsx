// One picker at the root and over a running baba, with status and actions on each pin.
import { type ReactNode, useMemo, useLayoutEffect, useRef, useState } from "react"
import {
  Copy,
  ExternalLink,
  Star,
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronRight,
  Ellipsis,
  RefreshCw,
  Search,
  StarOff,
  X,
} from "lucide-react"
import { HOME_ID, type Baba } from "../contracts/library.ts"
import { choices, address } from "../core/library.ts"
import type { Library, View } from "../core/library.ts"
import { Dialog, DialogContent, DialogTitle } from "./dialog.tsx"
import { ActionMenu } from "./controls.tsx"
import type { MenuAction } from "./controls.tsx"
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
  if (target.app) items.push({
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
          className="mr-1 size-7 text-muted-foreground pointer-coarse:size-10"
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
        className="pane max-h-[60dvh] w-64 max-w-[90vw] gap-1"
      >
        <strong className="truncate px-2 py-1 font-medium">{view.title}</strong>
        {view.observation && (
          <p className="px-2 text-muted-foreground [overflow-wrap:anywhere]">{view.observation.value.title}</p>
        )}
        {view.signals.map((s) => (
          <a key={s.key} className="flex items-center gap-2 rounded-md p-2 text-selection hover:bg-muted" href={s.url}>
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
          <Button variant="ghost" className="justify-start gap-2" disabled={busy} onClick={() => apply("observe")}>
            <RefreshCw className={busy ? "animate-spin" : ""} />
            Refresh
          </Button>
        )}
        <Button variant="ghost" className="justify-start gap-2" disabled={busy} onClick={() => apply("unpin")}>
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
  close?: () => void
  footer?: ReactNode
  open?: View[]
  showProjects?: boolean
}
export function ViewPicker({ viewActions, model, current, action, close, footer, open, showProjects }: Props) {
  const [scope, setScope] = useState<Baba>()
  const [query, type] = useState("")
  const [index, select] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const announce = useRef<HTMLSpanElement>(null)
  const groups = useMemo(
    () => choices(model, query, scope, !close, open),
    [model, query, scope, !!close, open]
  )
  const names = useMemo(() => {
    const counts = new Map<string, number>()
    for (const app of model.apps) counts.set(app.title, (counts.get(app.title) ?? 0) + 1)
    return counts
  }, [model.apps])
  const count = groups.reduce((sum, g) => sum + g.items.length, 0)
  const active = Math.min(index, count - 1)
  const row = (i: number) => results.current?.querySelector<HTMLElement>('[data-choice="' + i + '"]')
  const focus = () => {
    if (!matchMedia("(pointer:coarse)").matches) input.current?.focus({ preventScroll: true })
  }
  // Let the browser paint the modal above the sandbox before accepting pointer hits.
  // Search and keyboard navigation stay available from the first render.
  const [presented, setPresented] = useState(!close)
  useLayoutEffect(() => {
    focus()
    if (!close) return
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setPresented(true))
    })
    return () => cancelAnimationFrame(frame)
  }, [])
  useLayoutEffect(() => {
    results.current?.scrollTo(0, 0)
  }, [scope, query])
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
    else close?.()
  }
  let next = 0
  const picker = (
    <section
      aria-label="View picker"
      onKeyDown={(e) => {
        if (!close && e.key === "Escape" && !e.defaultPrevented) {
          e.preventDefault()
          back()
        }
      }}
      className={cn("flex min-h-0 min-w-0 flex-col", close && "max-h-[80dvh] overflow-hidden rounded-xl bg-popover text-popover-foreground")}
    >
      <span className="sr-only" role="status" ref={announce} />
      <div className={cn(
        "flex h-12 shrink-0 items-center gap-2 px-3",
        close ? "border-b border-border-subtle" : "rounded-xl bg-muted focus-within:ring-1 focus-within:ring-input"
      )}>
        {scope ? (
          <Button aria-label="All babas" hint="Back" variant="ghost" size="icon-sm" onClick={() => browse()}>
            <ArrowLeft className="size-4" />
          </Button>
        ) : (
          <Search className="mx-1 size-4 shrink-0 text-subtle-foreground" />
        )}
        <input
          type="search"
          autoComplete="off"
          spellCheck={false}
          aria-label="Find a view"
          placeholder={scope ? "Search " + scope.title : "Find a view…"}
          ref={input}
          value={query}
          className="h-full min-w-0 flex-1 bg-transparent px-1 text-[14px] outline-none placeholder:text-subtle-foreground pointer-coarse:text-[16px] [&::-webkit-search-cancel-button]:hidden"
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
        {query || close ? (
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground"
            aria-label={query ? "Clear search" : "Close picker"}
            hint={query ? "Clear search" : "Close picker"}
            shortcut="Esc"
            onClick={query ? back : close}
          >
            <X className="size-3.5" />
          </Button>
        ) : (
          <span className="size-6 shrink-0" />
        )}
      </div>
      <div ref={results} className={cn(
        close ? "pane max-h-[min(60dvh,480px)] p-1.5" : "pane mt-4",
        !presented && "pointer-events-none"
      )}>
        {groups.map((group) => (
          <section key={group.title} aria-label={group.title} className="mb-2 last:mb-0">
            <h2 className="flex h-7 items-center gap-2 px-2.5 text-xs font-medium text-subtle-foreground">
              {scope ? scope.title + " · " + group.title : group.title}
            </h2>
            {group.items.map((item) => {
              const i = next++
              const view = item.type === "view" ? item.view : undefined
              const app = item.type === "baba" ? item.app : item.view.app
              const href = item.type === "view" ? item.view.url : item.direct
              const title = item.type === "view" ? item.view.title : item.app.title
              let secondary = ""
              if (!app) secondary = "Unavailable"
              else if (!scope && app.id !== HOME_ID) {
                if ((names.get(app.title) ?? 0) > 1) secondary = (app.project || "Personal") + " · " + app.id.split("/")[1]
                else if (view) secondary = title.toLowerCase() === app.title.toLowerCase() ? "" : app.title
                else if (showProjects) secondary = app.project || "Personal"
                else if (!close) secondary = app.detail || ""
              }
              const content = (
                <>
                  <Mark id={app?.id ?? title} className="size-4" />
                  <span className="min-w-0 flex-1 truncate text-left">{title}</span>
                  {current === href && current && (
                    <Check aria-label="Current view" className="size-3.5 text-selection" />
                  )}
                  {secondary && (
                    <span className="max-w-[40%] truncate text-sm font-normal text-subtle-foreground">{secondary}</span>
                  )}
                  {!href && <ChevronRight className="size-3.5 text-subtle-foreground" />}
                </>
              )
              const props = {
                "data-choice": i,
                "aria-label": title,

                className:
                  "flex h-9 min-w-0 flex-1 items-center gap-2.5 rounded-md px-2.5 text-base font-medium outline-offset-[-2px] pointer-coarse:h-11",
                onFocus: () => select(i),
              }
              return (
                <ActionMenu
                  key={item.type === "baba" ? item.app.id : item.view.url}
                  actions={() => viewActions(item.type === "view" ? item.view : model.view(address(item.app)))}
                >
                  <div
                    onPointerMove={() => select(i)}
                    className={cn(
                      "flex items-center rounded-md",
                      active === i && "bg-accent",
                      view && !view.pin && model.pinned.length > 0 && "pr-8 pointer-coarse:pr-11"
                    )}
                  >
                    {href ? (
                      <a
                        {...props}
                        href={href}
                        aria-current={current === href ? "page" : undefined}
                        onClick={(e) => {
                          if (current === href && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
                            e.preventDefault()
                            if (close) close()
                            else browse()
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
          <p className="p-6 text-center text-muted-foreground">{query ? "No matching views" : "No babas installed"}</p>
        )}
      </div>
      {footer}
    </section>
  )
  if (!close) return picker
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogContent
        id="switcher"
        aria-describedby={undefined}
        showCloseButton={false}
        className="top-[min(14dvh,140px)] block max-w-[calc(100%-1.5rem)] translate-y-0 overflow-hidden p-0 sm:max-w-[480px] [scrollbar-gutter:auto]"
        onEscapeKeyDown={(e) => {
          if (query || scope) {
            e.preventDefault()
            back()
          }
        }}
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          focus()
        }}
      >
        <DialogTitle className="sr-only">Switch view</DialogTitle>
        {picker}
      </DialogContent>
    </Dialog>
  )
}
