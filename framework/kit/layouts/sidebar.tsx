// Sidebar layout primitives (Layer 2: sidebar/*): FS-tree navigation with roving arrow-key focus (Sidebar.Tree /
// Group / Item), searchable flat feed (Sidebar.List + flat Sidebar.Item), and inspector building blocks
// (Sidebar.Section / Field / Scrub) for Frame.Split and Frame.Canvas panels.
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react"
import { ChevronRightIcon, FileIcon, FolderIcon, FolderOpenIcon, RotateCcwIcon, SearchIcon, XIcon } from "lucide-react"
import { type ActMark } from "../act.ts"
import { cn } from "../cn.ts"
import { Tooltip, TooltipContent, TooltipTrigger } from "../components/tooltip.tsx"
import { usePref } from "../prefs.ts"
import { SidebarModeContext, useFrameChrome, useSidebarMode } from "./context.ts"

export type StatusTone = "neutral" | "ok" | "warn" | "error" | "active"

const STATUS_DOT: Record<StatusTone, string> = {
  neutral: "bg-muted-foreground/45",
  ok: "bg-success",
  warn: "bg-warning",
  error: "bg-destructive",
  active: "bg-primary",
}

const treeRow = [
  "flex h-row w-full items-center gap-1.5 pr-2 text-start text-meta text-muted-foreground outline-none hover:bg-foreground/6 hover:text-foreground",
  "focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring",
  "aria-[current]:bg-foreground/8 aria-[current]:font-medium aria-[current]:text-foreground",
].join(" ")

const listRow = [
  "flex h-row w-full items-center gap-2 px-3 text-start text-meta text-muted-foreground outline-none hover:bg-foreground/6 hover:text-foreground",
  "focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring",
  "aria-[current]:bg-foreground/8 aria-[current]:font-medium aria-[current]:text-foreground",
].join(" ")

/** A filesystem-style sidebar tree container with arrow-key roving focus across visible rows. */
export function SidebarTree({ label, className, children }: { label?: string; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return
    const container = ref.current

    if (!container) return
    const focusables = [...container.querySelectorAll<HTMLElement>('[data-sidebar-focus="1"]')]
    const idx = focusables.indexOf(document.activeElement as HTMLElement)

    if (idx < 0 || !focusables.length) return
    event.preventDefault()
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? focusables.length - 1
          : (idx + (event.key === "ArrowDown" ? 1 : -1) + focusables.length) % focusables.length

    focusables[next]?.focus()
  }

  return (
    <SidebarModeContext.Provider value="tree">
      <div
        ref={ref}
        role="tree"
        aria-label={label}
        data-baba-layout="Sidebar.Tree"
        data-baba-layout-level="L2"
        onKeyDown={onKeyDown}
        className={cn("flex flex-col py-1 select-none", className)}
      >
        {children}
      </div>
    </SidebarModeContext.Provider>
  )
}

/**
 * A collapsible folder/section node in a Sidebar.Tree, persisted in canonical project prefs when `storageKey` is set.
 * `onClick` is the row's own action, as `act` from babavoss/ui gives it with its mark: a click on the row, its chevron or
 * an arrow key calls it in place of `onToggle`, and the mark reaches the row.
 */
export function SidebarGroup({
  label,
  depth = 0,
  defaultOpen = true,
  open: controlledOpen,
  onToggle,
  storageKey,
  count,
  icon,
  active,
  onSelect,
  onClick,
  "data-baba-act": mark,
  children,
}: ActMark & {
  label: ReactNode
  depth?: number
  defaultOpen?: boolean
  open?: boolean
  onToggle?: () => void
  storageKey?: string
  count?: number
  icon?: ReactNode
  active?: boolean
  onSelect?: () => void
  onClick?: () => void
  children?: ReactNode
}) {
  const [uncontrolledOpen, setOpen] = usePref<boolean>(storageKey ? `babavoss.tree.${storageKey}` : undefined, defaultOpen)
  const open = controlledOpen ?? uncontrolledOpen
  const toggle = () => {
    if (onClick) onClick()
    else if (onToggle) onToggle()
    else setOpen(!open)
  }
  const indent = `${0.5 + depth * 0.75}rem`
  const guide = `${0.5 + depth * 0.75 + 0.375}rem`
  const glyph =
    icon === undefined ? (
      open ? (
        <FolderOpenIcon aria-hidden className="size-glyph shrink-0 text-muted-foreground/80" />
      ) : (
        <FolderIcon aria-hidden className="size-glyph shrink-0 text-muted-foreground/80" />
      )
    ) : (
      icon
    )

  return (
    <div role="treeitem" aria-expanded={open} className="flex flex-col">
      <div className={cn(treeRow, active && "bg-foreground/8 font-medium text-foreground")} style={{ paddingLeft: indent }}>
        <button
          type="button"
          tabIndex={-1}
          aria-label={open ? "Collapse group" : "Expand group"}
          onClick={toggle}
          className="inline-flex size-4 shrink-0 items-center justify-center rounded-xs text-muted-foreground/80 hover:text-foreground"
        >
          <ChevronRightIcon aria-hidden className={cn("size-3 transition-transform motion-reduce:transition-none", open && "rotate-90")} />
        </button>
        <button
          type="button"
          data-sidebar-focus="1"
          data-baba-act={mark}
          aria-current={active ? "page" : undefined}
          onKeyDown={(event) => {
            if (event.key === "ArrowRight" && !open) {
              event.preventDefault()
              toggle()
            } else if (event.key === "ArrowLeft" && open) {
              event.preventDefault()
              toggle()
            }
          }}
          onClick={() => {
            if (onSelect) {
              if (!open && !onToggle) setOpen(true)
              onSelect()
            } else {
              toggle()
            }
          }}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-start outline-none"
        >
          {glyph}
          <span className="min-w-0 flex-1 truncate">{label}</span>
          {count !== undefined && <span className="font-mono text-meta font-normal text-muted-foreground/70 tabular-nums">{count}</span>}
        </button>
      </div>
      {open && children && (
        <div role="group" className="relative flex flex-col">
          <span aria-hidden className="pointer-events-none absolute top-0 bottom-0 w-px bg-border/60" style={{ left: guide }} />
          {children}
        </div>
      )}
    </div>
  )
}

/**
 * A selectable row inside `Sidebar.Tree` (indented with default file icon) or `Sidebar.List` (flat edge-to-edge row
 * with optional status dot). Automatically closes narrow Frame drawers on click. Takes `act` from babavoss/ui whole:
 * its handler is `onClick`, and its mark reaches the row.
 */
export function SidebarItem({
  label,
  depth = 0,
  icon,
  status,
  active,
  href,
  title,
  meta,
  onClick,
  "data-baba-act": mark,
}: ActMark & {
  label: ReactNode
  depth?: number
  icon?: ReactNode
  status?: StatusTone
  active?: boolean
  href?: string
  title?: string
  meta?: ReactNode
  onClick?: (event: MouseEvent<HTMLElement>) => void
}) {
  const mode = useSidebarMode()
  const { closeDrawer } = useFrameChrome()
  const isList = mode === "list"
  const indent = `${0.5 + depth * 0.75 + 1.125}rem`
  const glyph =
    icon !== undefined ? (
      icon
    ) : status !== undefined ? (
      <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", STATUS_DOT[status])} />
    ) : isList ? null : (
      <FileIcon aria-hidden className="size-glyph shrink-0 opacity-65" />
    )
  const handleClick = (event: MouseEvent<HTMLElement>) => {
    onClick?.(event)
    closeDrawer()
  }
  const inner = (
    <>
      {glyph}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {meta && <span className="shrink-0 font-mono text-meta text-muted-foreground/70 tabular-nums">{meta}</span>}
    </>
  )
  const cls = isList ? listRow : treeRow
  const style = isList ? undefined : { paddingLeft: indent }
  const role = isList ? "option" : "treeitem"

  if (href) {
    return (
      <a
        role={role}
        data-sidebar-focus="1"
        data-baba-act={mark}
        href={href}
        title={title}
        aria-current={active ? "page" : undefined}
        aria-selected={isList ? active : undefined}
        className={cls}
        style={style}
        onClick={handleClick}
      >
        {inner}
      </a>
    )
  }

  return (
    <button
      role={role}
      data-sidebar-focus="1"
      data-baba-act={mark}
      type="button"
      title={title}
      aria-current={active ? "page" : undefined}
      aria-selected={isList ? active : undefined}
      className={cls}
      style={style}
      onClick={handleClick}
    >
      {inner}
    </button>
  )
}

/** A flat, optionally filterable sidebar feed (`sidebar/list`) for items without folder hierarchy (runs, issues, logs). */
export function SidebarList({
  query,
  onQuery,
  placeholder = "Filter…",
  empty,
  className,
  children,
}: {
  query?: string
  onQuery?: (next: string) => void
  placeholder?: string
  empty?: ReactNode
  className?: string
  children?: ReactNode
}) {
  return (
    <SidebarModeContext.Provider value="list">
      <div data-baba-layout="Sidebar.List" data-baba-layout-level="L2" className={cn("flex min-h-0 flex-1 flex-col", className)}>
        {onQuery && (
          <div className="shrink-0 p-2 pb-1">
            <div className="flex h-6 items-center gap-1.5 rounded-full bg-foreground/[0.04] px-2.5 focus-within:bg-foreground/[0.06]">
              <SearchIcon aria-hidden className="size-glyph shrink-0 text-muted-foreground/70" />
              <input
                type="text"
                value={query ?? ""}
                onChange={(e) => onQuery(e.target.value)}
                placeholder={placeholder}
                aria-label={placeholder}
                className="w-full min-w-0 bg-transparent text-meta text-foreground outline-none placeholder:text-muted-foreground/70"
              />
              {query && (
                <button type="button" aria-label="Clear filter" onClick={() => onQuery("")} className="text-muted-foreground hover:text-foreground">
                  <XIcon aria-hidden className="size-glyph" />
                </button>
              )}
            </div>
          </div>
        )}
        <div role="listbox" className="flex min-h-0 flex-1 flex-col overflow-y-auto py-1">
          {children ?? empty}
        </div>
      </div>
    </SidebarModeContext.Provider>
  )
}

/** Flat hairline collapsible inspector section (Level 1 progressive disclosure) with optional trailing action (`+`). */
export function SidebarSection({
  title,
  defaultOpen = true,
  storageKey,
  action,
  children,
}: {
  title: string
  defaultOpen?: boolean
  storageKey?: string
  action?: ReactNode
  children: ReactNode
}) {
  const [open, setOpen] = usePref<boolean>(storageKey ? `babavoss.inspector.${storageKey}` : undefined, defaultOpen)
  const toggle = () => setOpen((was) => !was)

  return (
    <section data-baba-layout="Sidebar.Section" data-baba-layout-level="L2" className="border-t border-border/70">
      <div className="flex h-7 items-center justify-between gap-1 px-2.5">
        <button
          type="button"
          onClick={toggle}
          className="flex min-w-0 flex-1 items-center gap-1 text-start text-meta font-medium text-muted-foreground hover:text-foreground"
        >
          <ChevronRightIcon aria-hidden className={cn("size-3 shrink-0 transition-transform motion-reduce:transition-none", open && "rotate-90")} />
          <span className="truncate">{title}</span>
        </button>
        {action}
      </div>
      {open && <div className="flex flex-col gap-2 px-2.5 pt-0.5 pb-2.5">{children}</div>}
    </section>
  )
}

/**
 * Universal inspector property row (`Sidebar.Field`): pairs a compact label (and optional tooltip, modified indicator,
 * and hover-revealed reset action) with any kit control (`Switch`, `Select`, `Slider`, `Input`, `Sidebar.Scrub`).
 */
export function SidebarField({
  label,
  tip,
  modified,
  onReset,
  stacked = false,
  className,
  children,
}: {
  label: ReactNode
  tip?: string
  modified?: boolean
  onReset?: () => void
  stacked?: boolean
  className?: string
  children: ReactNode
}) {
  const labelNode = (
    <span className="inline-flex min-w-0 items-center gap-1 text-meta text-muted-foreground">
      <span className="truncate">{label}</span>
      {modified && <span aria-hidden className="size-1 shrink-0 rounded-full bg-primary" />}
    </span>
  )
  const renderedLabel = tip ? (
    <Tooltip>
      <TooltipTrigger asChild>{labelNode}</TooltipTrigger>
      <TooltipContent>{tip}</TooltipContent>
    </Tooltip>
  ) : (
    labelNode
  )

  return (
    <div className={cn("group flex min-w-0 gap-1.5", stacked ? "flex-col" : "items-center justify-between", className)}>
      <div className="flex min-w-0 items-center gap-1">
        {renderedLabel}
        {modified && onReset && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label={`Reset ${typeof label === "string" ? label : "field"}`}
                onClick={onReset}
                className="shrink-0 text-muted-foreground opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:text-foreground"
              >
                <RotateCcwIcon aria-hidden className="size-2.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent>Reset</TooltipContent>
          </Tooltip>
        )}
      </div>
      <div className={cn("flex min-w-0 items-center", stacked ? "w-full" : "justify-end")}>{children}</div>
    </div>
  )
}

/**
 * Scrubbable compact numeric inspector field: drag horizontally on the prefix label (Shift = 10x) for 60fps preview
 * (`onChange`) and single commit on release (`onCommit`) so dragging never spams surface calls or churns `--gen`.
 * Click to type (Enter/blur commits, Escape reverts, ArrowUp/ArrowDown steps), supports `mixed` multi-select and reset.
 */
export function SidebarScrub({
  label,
  tip,
  value,
  mixed,
  unit,
  min = -9999,
  max = 9999,
  step = 1,
  modified,
  onReset,
  onChange,
  onCommit,
}: {
  label: string
  tip: string
  value: number
  mixed?: boolean
  unit?: string
  min?: number
  max?: number
  step?: number
  modified?: boolean
  onReset?: () => void
  onChange: (next: number) => void
  onCommit?: (final: number) => void
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState("")
  const drag = useRef<{ startX: number; origin: number; latest: number; moved: boolean } | null>(null)
  const clamp = (n: number) => Math.min(max, Math.max(min, Math.round(n)))

  useEffect(() => {
    if (!editing) setDraft(mixed ? "" : String(value))
  }, [value, mixed, editing])

  const startScrub = (event: PointerEvent<HTMLSpanElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    const origin = mixed ? 0 : value

    drag.current = { startX: event.clientX, origin, latest: origin, moved: false }
  }

  const moveScrub = (event: PointerEvent<HTMLSpanElement>) => {
    if (!drag.current) return

    const dx = event.clientX - drag.current.startX
    const mult = event.shiftKey ? step * 10 : event.altKey ? Math.max(1, step * 0.5) : step
    const next = clamp(drag.current.origin + Math.round(dx / 3) * mult)

    if (next !== drag.current.latest) {
      drag.current.latest = next
      drag.current.moved = true
      onChange(next)
    }
  }

  const endScrub = () => {
    const active = drag.current

    drag.current = null
    if (active?.moved) onCommit?.(active.latest)
  }

  const commit = () => {
    setEditing(false)

    const parsed = Number(draft.trim())

    if (draft.trim() !== "" && Number.isFinite(parsed)) {
      const next = clamp(parsed)

      onChange(next)
      onCommit?.(next)
    } else {
      setDraft(mixed ? "" : String(value))
    }
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.currentTarget.blur()

      return
    }
    if (event.key === "Escape") {
      setDraft(mixed ? "" : String(value))
      setEditing(false)
      event.currentTarget.blur()

      return
    }
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault()

      const delta = (event.key === "ArrowUp" ? 1 : -1) * (event.shiftKey ? step * 10 : step)
      const next = clamp((mixed ? 0 : value) + delta)

      onChange(next)
      onCommit?.(next)
    }
  }

  return (
    <div className="group relative flex h-6 min-w-0 items-center gap-1 rounded-md bg-foreground/[0.04] px-1.5 ring-ring/40 transition-colors focus-within:bg-background focus-within:ring-1 hover:bg-foreground/[0.06]">
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            onPointerDown={startScrub}
            onPointerMove={moveScrub}
            onPointerUp={endScrub}
            onPointerCancel={endScrub}
            className="shrink-0 cursor-ew-resize text-meta font-medium text-muted-foreground select-none hover:text-foreground"
          >
            {label}
          </span>
        </TooltipTrigger>
        <TooltipContent>{tip} — drag to scrub (Shift = 10×)</TooltipContent>
      </Tooltip>
      <input
        type="text"
        inputMode="numeric"
        aria-label={tip}
        value={editing ? draft : mixed ? "" : String(value)}
        placeholder={mixed ? "Mixed" : undefined}
        onFocus={(e) => {
          setEditing(true)
          setDraft(mixed ? "" : String(value))
          e.currentTarget.select()
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={onKeyDown}
        className="w-full min-w-0 bg-transparent font-mono text-meta text-foreground tabular-nums outline-none placeholder:text-muted-foreground/70"
      />
      {unit && !modified && <span className="shrink-0 font-mono text-badge text-muted-foreground/70 select-none">{unit}</span>}
      {modified && onReset && (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label={`Reset ${tip}`}
              onClick={onReset}
              className="shrink-0 text-muted-foreground opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:text-foreground"
            >
              <RotateCcwIcon aria-hidden className="size-2.5" />
            </button>
          </TooltipTrigger>
          <TooltipContent>Reset {tip}</TooltipContent>
        </Tooltip>
      )}
    </div>
  )
}

export type SidebarTabItem<T extends string = string> = {
  id: T
  label: string
  icon?: ReactNode
  badge?: number | string
}

/**
 * Multi-tab sidebar container (`sidebar/tabs`): places a thin hairline tab strip at the top of a sidebar or floating
 * panel so complex tools can cleanly switch between panes (e.g. Tree, Inspector, Outline, Shell API) without stacking.
 */
export function SidebarTabs<T extends string>({
  tabs,
  value,
  onChange,
  label = "Sidebar views",
  className,
  children,
}: {
  tabs: readonly SidebarTabItem<T>[]
  value: T
  onChange: (next: T) => void
  label?: string
  className?: string
  children: ReactNode
}) {
  return (
    <div data-baba-layout="Sidebar.Tabs" data-baba-layout-level="L2" className={cn("flex min-h-0 flex-1 flex-col", className)}>
      <div role="tablist" aria-label={label} className="flex h-7 shrink-0 items-stretch border-b border-border/70 px-1">
        {tabs.map((tab) => {
          const active = tab.id === value

          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(tab.id)}
              className={cn(
                "relative flex min-w-0 flex-1 items-center justify-center gap-1 px-1.5 text-meta transition-colors outline-none focus-visible:text-foreground [&_svg]:size-3",
                active ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {tab.icon}
              <span className="truncate">{tab.label}</span>
              {tab.badge !== undefined && (typeof tab.badge === "number" ? tab.badge > 0 : tab.badge.length > 0) && (
                <span className="rounded-full bg-foreground/10 px-1 font-mono text-badge tabular-nums">{tab.badge}</span>
              )}
              {active && <span aria-hidden className="absolute inset-x-1.5 bottom-0 h-0.5 rounded-full bg-primary" />}
            </button>
          )
        })}
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">{children}</div>
    </div>
  )
}

export const Sidebar = {
  Tabs: SidebarTabs,
  Tree: SidebarTree,
  Group: SidebarGroup,
  Item: SidebarItem,
  List: SidebarList,
  Section: SidebarSection,
  Field: SidebarField,
  Scrub: SidebarScrub,
} as const
