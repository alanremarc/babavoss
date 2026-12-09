// Sidebar layout primitives (Layer 2: sidebar/*): FS-tree navigation (Sidebar.Tree / Group / Item), searchable flat
// feed (Sidebar.List), and inspector building blocks (Sidebar.Section / Scrub) for Frame.Split and Frame.Canvas panels.
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react"
import { ChevronRightIcon, FileIcon, FolderIcon, FolderOpenIcon, RotateCcwIcon, SearchIcon, XIcon } from "lucide-react"
import { cn } from "../cn.ts"
import { Tooltip, TooltipContent, TooltipTrigger } from "../components/tooltip.tsx"
import { readPref, writePref } from "../prefs.ts"

/** A navigation sidebar with a fixed heading aligned to the toolbar and a scrollable, edge-to-edge list. */
export function WorkbenchSidebar({ label, title, className, children }: { label: string; title: ReactNode; className?: string; children: ReactNode }) {
  return (
    <nav aria-label={label} className={cn("flex min-h-0 shrink-0 flex-col bg-sidebar", className)}>
      <header className="flex h-bar shrink-0 items-center gap-2 border-b px-3 text-body font-semibold">{title}</header>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </nav>
  )
}

export const workbenchSidebarRow = [
  "flex h-row w-full items-center gap-2 px-3 text-start text-meta text-muted-foreground outline-none hover:bg-foreground/6 hover:text-foreground",
  "focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring",
  "aria-[current]:bg-foreground/8 aria-[current]:text-foreground",
].join(" ")

/** A filesystem-style sidebar tree container for nested sections, groups, and entries. */
export function SidebarTree({ label, className, children }: { label?: string; className?: string; children: ReactNode }) {
  return (
    <div role="tree" aria-label={label} className={cn("flex flex-col py-1 select-none", className)}>
      {children}
    </div>
  )
}

const treeRow = [
  "flex h-row w-full items-center gap-1.5 pr-2 text-start text-meta text-muted-foreground outline-none hover:bg-foreground/6 hover:text-foreground",
  "focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring",
  "aria-[current]:bg-foreground/8 aria-[current]:font-medium aria-[current]:text-foreground",
].join(" ")

/** A collapsible folder/section node in a Sidebar.Tree, persisted in canonical project prefs when `storageKey` is set. */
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
  children,
}: {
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
  children?: ReactNode
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(() => {
    if (!storageKey) return defaultOpen

    const stored = readPref(`babavoss.tree.${storageKey}`)

    return stored === "0" ? false : stored === "1" ? true : defaultOpen
  })
  const open = controlledOpen ?? uncontrolledOpen
  const setOpen = (next: boolean) => {
    setUncontrolledOpen(next)
    if (storageKey) writePref(`babavoss.tree.${storageKey}`, next ? "1" : "0")
  }
  const toggle = () => {
    if (onToggle) onToggle()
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
          aria-label={open ? "Collapse group" : "Expand group"}
          onClick={toggle}
          className="inline-flex size-4 shrink-0 items-center justify-center rounded-xs text-muted-foreground/80 hover:text-foreground"
        >
          <ChevronRightIcon aria-hidden className={cn("size-3 transition-transform motion-reduce:transition-none", open && "rotate-90")} />
        </button>
        <button
          type="button"
          aria-current={active ? "page" : undefined}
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

/** A leaf entry inside a Sidebar.Tree, indented to align with its nesting depth. */
export function SidebarItem({
  label,
  depth = 0,
  icon,
  active,
  href,
  title,
  meta,
  onClick,
}: {
  label: ReactNode
  depth?: number
  icon?: ReactNode
  active?: boolean
  href?: string
  title?: string
  meta?: ReactNode
  onClick?: (event: MouseEvent<HTMLElement>) => void
}) {
  const indent = `${0.5 + depth * 0.75 + 1.125}rem`
  const glyph = icon === undefined ? <FileIcon aria-hidden className="size-glyph shrink-0 opacity-65" /> : icon
  const inner = (
    <>
      {glyph}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {meta && <span className="shrink-0 font-mono text-meta text-muted-foreground/70 tabular-nums">{meta}</span>}
    </>
  )

  if (href) {
    return (
      <a role="treeitem" href={href} title={title} aria-current={active ? "page" : undefined} className={treeRow} style={{ paddingLeft: indent }} onClick={onClick}>
        {inner}
      </a>
    )
  }

  return (
    <button role="treeitem" type="button" title={title} aria-current={active ? "page" : undefined} className={treeRow} style={{ paddingLeft: indent }} onClick={onClick}>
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
    <div className={cn("flex min-h-0 flex-1 flex-col", className)}>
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
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto py-1">{children ?? empty}</div>
    </div>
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
  const [open, setOpen] = useState(() => {
    if (!storageKey) return defaultOpen

    const stored = readPref(`babavoss.inspector.${storageKey}`)

    return stored === "0" ? false : stored === "1" ? true : defaultOpen
  })
  const toggle = () => {
    setOpen((was) => {
      const next = !was

      if (storageKey) writePref(`babavoss.inspector.${storageKey}`, next ? "1" : "0")

      return next
    })
  }

  return (
    <section className="border-t border-border/70">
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
 * Scrubbable compact numeric inspector field: drag horizontally on the prefix label (Shift = 10x), click to type
 * (Enter commits, Escape reverts, ArrowUp/ArrowDown steps), supports `mixed` multi-select state and hover-revealed reset.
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
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState("")
  const drag = useRef<{ startX: number; origin: number } | null>(null)
  const clamp = (n: number) => Math.min(max, Math.max(min, Math.round(n)))

  useEffect(() => {
    if (!editing) setDraft(mixed ? "" : String(value))
  }, [value, mixed, editing])

  const startScrub = (event: PointerEvent<HTMLSpanElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { startX: event.clientX, origin: mixed ? 0 : value }
  }

  const moveScrub = (event: PointerEvent<HTMLSpanElement>) => {
    if (!drag.current) return

    const dx = event.clientX - drag.current.startX
    const mult = event.shiftKey ? step * 10 : event.altKey ? Math.max(1, step * 0.5) : step

    onChange(clamp(drag.current.origin + Math.round(dx / 3) * mult))
  }

  const endScrub = () => {
    drag.current = null
  }

  const commit = () => {
    setEditing(false)

    const parsed = Number(draft.trim())

    if (draft.trim() !== "" && Number.isFinite(parsed)) onChange(clamp(parsed))
    else setDraft(mixed ? "" : String(value))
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

      onChange(clamp((mixed ? 0 : value) + delta))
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

export const Sidebar = {
  Tree: SidebarTree,
  Group: SidebarGroup,
  Item: SidebarItem,
  List: SidebarList,
  Section: SidebarSection,
  Scrub: SidebarScrub,
} as const
