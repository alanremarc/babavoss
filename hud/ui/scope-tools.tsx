// The tools of a scope: the bar that floats over its body, and the caret beside its title that hides the bar.
import { createContext, isValidElement, useContext, useId, useLayoutEffect, useMemo, useRef, useState } from "react"
import type { FocusEvent, ReactNode, RefObject } from "react"
import { ChevronDown, ChevronUp, Search, X } from "lucide-react"
import { Button } from "./button.tsx"
import { cn } from "./cn.ts"
import { FoldBar } from "./fold-bar.tsx"

/** A bar that is mounted, and what is looked for in it. */
interface Mounted {
  of: object
  query: string
}
const Tools = createContext<
  | {
      scope: string
      id: string
      collapsed: boolean
      /** `keep` remembers it. */
      collapse: (next: boolean, keep: boolean) => void
      mounted?: Mounted
      mount: (next: Mounted) => () => void
      overlay: RefObject<HTMLDivElement | null>
      clear: RefObject<() => void>
      /** Everything in the bar is folded, and its button stands beside the title, whether the bar is hidden or not. */
      folded: boolean
      setFolded: (folded: boolean) => void
      /** Where that button stands. */
      place: HTMLElement | null
      setPlace: (place: HTMLElement | null) => void
      /** What stands beside the title goes away with the focus. What takes its place takes that too. */
      handing: RefObject<boolean>
    }
  | undefined
>(undefined)

/** Goes around the title and the body of one scope. */
export function ScopeTools({
  scope,
  initiallyCollapsed,
  onCollapse,
  children,
}: {
  scope: "side" | "work" | "inspector"
  initiallyCollapsed: boolean
  /** The person hid the bar or brought it back. */
  onCollapse: (collapsed: boolean) => void
  children?: ReactNode
}) {
  const id = useId()
  const [collapsed, setCollapsed] = useState(initiallyCollapsed)
  const [mounted, setMounted] = useState<Mounted>()
  const [folded, setFolded] = useState(false)
  const [place, setPlace] = useState<HTMLElement | null>(null)
  const handing = useRef(false)
  const overlay = useRef<HTMLDivElement>(null)
  const clear = useRef(() => {})
  const told = useRef(onCollapse)
  told.current = onCollapse
  const onCaret = () => !!document.activeElement?.matches(`button[aria-controls="${id}"]`)
  const value = useMemo(
    () => ({
      scope,
      id,
      collapsed,
      collapse(next: boolean, keep: boolean) {
        setCollapsed(next)
        if (keep) told.current(next)
      },
      mounted,
      mount(next: Mounted) {
        setMounted(next)
        // Another bar may have taken its place already.
        return () => setMounted((now) => (now === next ? undefined : now))
      },
      overlay,
      clear,
      folded,
      setFolded(next: boolean) {
        handing.current ||= onCaret()
        setFolded(next)
      },
      place,
      setPlace,
      handing,
    }),
    [scope, id, collapsed, mounted, folded, place]
  )
  return <Tools value={value}>{children}</Tools>
}

/** Stands beside the title. It shows nothing while the scope has no bar. */
export function ToolsToggle() {
  const tools = useContext(Tools)
  const caret = useRef<HTMLButtonElement>(null)
  /** Who used the search in place of the caret goes on in the field, or at the caret once it is cleared. */
  const next = useRef<"field" | "caret">(undefined)
  const query = tools?.collapsed ? tools.mounted?.query : ""
  useLayoutEffect(() => {
    if (next.current === "field")
      tools?.overlay.current?.querySelector<HTMLElement>("input[type=search]")?.focus({ preventScroll: true })
    else if (next.current === "caret" && !query) caret.current?.focus({ preventScroll: true })
    else return
    next.current = undefined
  }, [tools?.collapsed, query])
  useLayoutEffect(() => {
    const button = tools?.place?.querySelector("button") ?? caret.current
    if (!tools?.handing.current || !button) return
    tools.handing.current = false
    button.focus({ preventScroll: true })
  })
  if (!tools?.mounted) return null
  const { scope, id, collapsed, collapse, clear, folded, setPlace } = tools
  const label = `${collapsed ? "Show" : "Hide"} ${scope} tools`
  if (query)
    return (
      <span className="flex h-6 min-w-14 shrink items-center rounded-full bg-muted pointer-coarse:h-8">
        <button
          type="button"
          aria-label={`${label}, search: ${query}`}
          aria-expanded={false}
          aria-controls={id}
          className="flex h-full min-w-0 items-center gap-1 rounded-full pl-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => {
            next.current = "field"
            collapse(false, true)
          }}
        >
          <Search className="size-3 shrink-0 text-subtle-foreground" />
          <span className="max-w-32 min-w-0 truncate">{query}</span>
        </button>
        <button
          type="button"
          aria-label="Clear the search"
          className="grid h-full w-6 shrink-0 place-items-center rounded-full text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:w-8"
          onClick={() => {
            next.current = "caret"
            clear.current()
          }}
        >
          <X className="size-3" />
        </button>
      </span>
    )
  if (folded) return <span ref={setPlace} className="inline-flex shrink-0" />
  return (
    <Button
      ref={caret}
      variant="ghost"
      size="icon-sm"
      hint={label}
      aria-expanded={!collapsed}
      aria-controls={id}
      className="text-subtle-foreground aria-expanded:not-hover:bg-transparent aria-expanded:not-hover:text-subtle-foreground pointer-coarse:size-9"
      onClick={() => collapse(!collapsed, true)}
    >
      {collapsed ? <ChevronDown /> : <ChevronUp />}
    </Button>
  )
}

/** The bar itself. It lies over the start of the body, which leaves room for it. */
export function ToolsOverlay({
  search,
  toolbar,
  actions,
  refresh,
}: {
  /** A `SearchField`. What it looks for stays in sight while the bar is hidden. */
  search?: ReactNode
  toolbar?: ReactNode
  actions?: ReactNode
  refresh?: ReactNode
}) {
  const tools = useContext(Tools)
  const own = useRef({})
  const field = isValidElement<{ search?: unknown; onSearch?: unknown }>(search) ? search.props : undefined
  const query = typeof field?.search === "string" ? field.search : ""
  const mount = tools?.mount
  const clear = tools?.clear
  useLayoutEffect(() => {
    if (clear) clear.current = () => typeof field?.onSearch === "function" && field.onSearch("")
  })
  useLayoutEffect(() => mount?.({ of: own.current, query }), [query])
  /** Folded beside the title, the controls are in reach whether the bar is hidden or not. */
  const hidden = !!tools?.collapsed && !tools.folded
  /** What was opened from elsewhere, such as settings from the action search, needs its button in sight. */
  function show(e: FocusEvent<HTMLDivElement>) {
    if (hidden && !e.currentTarget.contains(e.target)) tools?.collapse(false, false)
  }
  return (
    <div
      ref={tools?.overlay}
      id={tools?.id}
      data-tools-overlay=""
      // It stays laid out, because its width says at any time whether the controls fit.
      data-tools-away={tools?.collapsed || tools?.folded ? "" : undefined}
      onFocusCapture={show}
      className={cn("pointer-events-none absolute inset-x-1.5 top-0 z-20 flex h-(--toolbar)", hidden && "invisible")}
    >
      <FoldBar
        search={search}
        toolbar={toolbar}
        actions={actions}
        refresh={refresh}
        // The side is narrow and is used by its search and the menu of its row.
        pinned={tools?.scope === "side"}
        place={tools && { element: tools.place }}
        onFold={tools?.setFolded}
        hidden={tools?.collapsed}
        onHand={() => tools && (tools.handing.current = true)}
        className="rounded-full bg-popover px-1 shadow-sm [--between:0.25rem] [--past:0.25rem] has-[input[type=search]:focus]:ring-1 has-[input[type=search]:focus]:ring-ring pointer-coarse:[&_[data-slot=button]]:min-h-(--tool) pointer-coarse:[&_[data-slot=input]]:h-(--tool) pointer-coarse:[&_[data-slot=segmented-item]]:h-[calc(var(--tool)-0.25rem)] [&_label:has(>[type=search])]:border-transparent! [&_label:has(>[type=search])]:bg-transparent! [&_label:has(>[type=search])]:px-2"
      />
    </div>
  )
}

/** Shows its children only while the scope has no bar, such as a refresh button that would stand in it. */
export function WithoutTools({ children }: { children?: ReactNode }) {
  return useContext(Tools)?.mounted ? null : children
}
