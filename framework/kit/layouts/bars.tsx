// Header and Toolbar layout primitives (Layer 2: header/* and toolbar/*): compact h-bar headers, navigation
// breadcrumbs (strictly for sub-page drill-down), icon/text segments with non-blocking tooltips, 2-click resource
// copy button, and floating icon pills.
import { useEffect, useRef, useState, type ReactNode } from "react"
import { CheckIcon, ChevronDownIcon, CopyIcon } from "lucide-react"
import { cn } from "../cn.ts"
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "../components/dropdown-menu.tsx"
import { Tooltip, TooltipContent, TooltipTrigger } from "../components/tooltip.tsx"
import type { StatusTone } from "./sidebar.tsx"

const muted = "text-muted-foreground"
const ring = "outline-none focus-visible:ring-2 focus-visible:ring-ring"
const bar = "flex h-bar shrink-0 items-center"
const STATUS_DOT: Record<StatusTone, string> = {
  neutral: "bg-muted-foreground/45",
  ok: "bg-success",
  warn: "bg-warning",
  error: "bg-destructive",
  active: "bg-primary",
}

/** A thin content header bar: navigation on the left, spacer, current page's toolbar on the right. */
export function HeaderBar({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div role="toolbar" aria-label={label} data-baba-layout="Header.Bar" data-baba-layout-level="L2" className={cn(`${bar} gap-1 border-b px-2`, className)}>
      {children}
    </div>
  )
}

/**
 * Standard single-line page heading inside `Header.Bar` (`headerNav`), with an optional status dot; `meta` is mono, for a
 * count or a path, and `note` is a phrase in words beside it ("nothing waits on you"), cut first where room runs out.
 */
export function HeaderTitle({
  status,
  meta,
  note,
  className,
  children,
}: {
  status?: StatusTone
  meta?: ReactNode
  note?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1.5 px-1", className)}>
      {status && <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", STATUS_DOT[status])} />}
      <h1 className="min-w-0 truncate text-body font-semibold text-foreground">{children}</h1>
      {meta && <span className="shrink-0 font-mono text-meta text-muted-foreground tabular-nums">{meta}</span>}
      {note && <span className="ml-0.5 min-w-0 shrink-[100] truncate text-meta text-muted-foreground">{note}</span>}
    </span>
  )
}

/** Pushes trailing toolbar controls to the far end of a HeaderBar. */
export const HeaderSpacer = () => <div className="flex-1" />

/** Clickable parent breadcrumb segment with separator — use strictly for page-to-page sub-page drill-down. */
export function HeaderCrumb({ label, onClick }: { label: ReactNode; onClick: () => void }) {
  return (
    <>
      <button
        type="button"
        onClick={onClick}
        className={`min-w-0 truncate rounded-sm px-1 text-meta ${muted} hover:text-foreground ${ring}`}
      >
        {label}
      </button>
      <span aria-hidden className="text-meta text-muted-foreground/50 select-none">/</span>
    </>
  )
}

/** One choice among a few, shown side by side. Passing `icon` renders compact icon toggles with instant tooltips. */
export function HeaderSegments<T extends string>({
  label,
  options,
  value,
  set,
}: {
  label: string
  options: { id: T; label: string; icon?: ReactNode }[]
  value: T
  set: (value: T) => void
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex h-row shrink-0 rounded-md bg-foreground/5 p-0.5">
      {options.map((o) => {
        const button = (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={value === o.id}
            aria-label={o.icon ? o.label : undefined}
            className={cn(
              `inline-flex items-center justify-center rounded-[5px] text-meta ${ring}`,
              o.icon ? "w-6 px-0 [&_svg]:size-glyph" : "flex-1 px-2 whitespace-nowrap",
              value === o.id ? "bg-background text-foreground shadow-xs" : `${muted} hover:text-foreground`,
            )}
            onClick={() => set(o.id)}
          >
            {o.icon ?? o.label}
          </button>
        )

        if (!o.icon) return button

        return (
          <Tooltip key={o.id}>
            <TooltipTrigger asChild>{button}</TooltipTrigger>
            <TooltipContent>{o.label}</TooltipContent>
          </Tooltip>
        )
      })}
    </div>
  )
}

/**
 * Compact 2-click resource copy button: icon-only at rest, arms into "Copy?" on first click (auto-cancelling on
 * timeout, Escape, or blur), and copies `uri` on the second click with a brief check mark.
 */
export function HeaderCopy({ uri, className }: { uri: string; className?: string }) {
  const [state, setState] = useState<"idle" | "confirm" | "copied">("idle")
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    clearTimeout(timer.current)
    setState("idle")
  }, [uri])

  useEffect(() => () => clearTimeout(timer.current), [])

  const disarm = () => {
    clearTimeout(timer.current)
    setState("idle")
  }

  const click = () => {
    if (state === "idle") {
      clearTimeout(timer.current)
      setState("confirm")
      timer.current = setTimeout(() => setState("idle"), 3000)

      return
    }
    if (state === "confirm") {
      clearTimeout(timer.current)
      void navigator.clipboard
        ?.writeText(uri)
        .then(() => {
          setState("copied")
          timer.current = setTimeout(() => setState("idle"), 1500)
        })
        .catch(() => setState("idle"))
    }
  }

  const tip = state === "confirm" ? "Click again to copy" : state === "copied" ? "Copied" : "Copy address"

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={state === "confirm" ? "Confirm copy address" : state === "copied" ? "Copied address" : "Copy address"}
          onClick={click}
          onBlur={() => state === "confirm" && disarm()}
          onKeyDown={(event) => {
            if (event.key === "Escape" && state === "confirm") {
              event.stopPropagation()
              disarm()
            }
          }}
          className={cn(
            `inline-flex h-row shrink-0 items-center justify-center rounded-md text-meta transition-all ${ring}`,
            state === "confirm"
              ? "gap-1 bg-foreground/[0.08] px-2 font-medium text-foreground"
              : state === "copied"
                ? "w-row bg-foreground/[0.06] text-foreground"
                : `w-row ${muted} hover:bg-muted hover:text-foreground`,
            className,
          )}
        >
          {state === "copied" ? <CheckIcon aria-hidden className="size-glyph shrink-0" /> : <CopyIcon aria-hidden className="size-glyph shrink-0" />}
          {state === "confirm" && <span>Copy?</span>}
        </button>
      </TooltipTrigger>
      <TooltipContent>{tip}</TooltipContent>
    </Tooltip>
  )
}

/** A compact floating pill toolbar (for canvas tools or in-content preview controls). */
export function ToolbarFloating({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div
      role="toolbar"
      aria-label={label}
      data-baba-layout="Toolbar.Floating"
      data-baba-layout-level="L2"
      className={cn("inline-flex items-center gap-1 rounded-full border bg-popover/95 px-2 py-1 shadow-xs backdrop-blur-xs", className)}
    >
      {children}
    </div>
  )
}

/** A quiet hairline divider between icon groups in a toolbar. */
export const ToolbarDivider = () => <span aria-hidden className="h-3.5 w-px shrink-0 bg-border" />

/** Compact file/command menu trigger (`Header.Menu`) styled for `Header.Bar`, wrapping `DropdownMenu` items. */
export function HeaderMenu({
  label,
  align = "start",
  className,
  children,
}: {
  label: ReactNode
  align?: "start" | "center" | "end"
  className?: string
  children: ReactNode
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(
            `inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-meta font-medium ${muted} transition-colors hover:bg-foreground/6 hover:text-foreground data-[state=open]:bg-foreground/8 data-[state=open]:text-foreground ${ring}`,
            className,
          )}
        >
          <span>{label}</span>
          <ChevronDownIcon aria-hidden className="size-3 opacity-60" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align}>{children}</DropdownMenuContent>
    </DropdownMenu>
  )
}

export const Header = {
  Bar: HeaderBar,
  Title: HeaderTitle,
  Menu: HeaderMenu,
  Spacer: HeaderSpacer,
  Crumb: HeaderCrumb,
  Segments: HeaderSegments,
  Copy: HeaderCopy,
} as const

export const Toolbar = {
  Floating: ToolbarFloating,
  Divider: ToolbarDivider,
} as const
