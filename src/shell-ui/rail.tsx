// Main-parity 44px vertical icon rail with Radix Tooltip, ContextMenu, drag-to-reorder, middle-click close, and status marks

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react"
import { CopyIcon, ExternalLinkIcon, LogOutIcon, PlusIcon, RefreshCwIcon, TerminalIcon, XIcon } from "lucide-react"
import {
  cn,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "babavoss/ui"

export interface RailEntry {
  readonly id: string
  readonly label: string
  readonly tooltip: string
  readonly icon: ReactNode
  readonly pinned?: boolean
  readonly unopened?: boolean
  readonly mark?: "alert" | "headless" | "unread"
  readonly copyText?: string
  readonly copyLabel?: string
  readonly popoutUrl?: string
  readonly onSelect: () => void
  readonly onReload?: () => void
  readonly onNewSame?: () => void
  readonly onOpenHeadless?: () => void
  readonly onClose?: () => void
  readonly closeLabel?: string
  readonly rootNav?: (to: string) => void
}

function moved(order: readonly string[], id: string, to: number): string[] {
  if (!order.includes(id)) {
    return [...order]
  }
  const rest = order.filter((item) => item !== id)
  rest.splice(Math.max(0, Math.min(to, rest.length)), 0, id)

  return rest
}

export function Rail({
  items,
  activeId,
  side,
  reducedMotion,
  onReorder,
}: {
  readonly items: readonly RailEntry[]
  readonly activeId: string
  readonly side: "left" | "right"
  readonly reducedMotion: boolean
  readonly onReorder: (ids: string[]) => void
}) {
  const listRef = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<{ id: string; shifts: Record<string, number> } | null>(null)
  const gestureRef = useRef<{ abort: () => void; swallow: boolean }>({ abort: () => {}, swallow: false })
  const tipSide = side === "right" ? "left" : "right"
  const itemIdsKey = items.map((i) => i.id).join("\n")

  useEffect(() => () => gestureRef.current.abort(), [itemIdsKey])

  const onPointerDown = (event: ReactPointerEvent) => {
    const element = listRef.current
    const pillEl = (event.target as HTMLElement).closest<HTMLElement>("[data-rail-pill]")
    const id = pillEl?.dataset.railPill

    if (!element || !id || pillEl?.dataset.railPinned === "true" || event.button !== 0 || !event.isPrimary || event.pointerType === "touch") {
      return
    }

    const draggable = [...element.querySelectorAll<HTMLElement>("[data-rail-pill]:not([data-rail-pinned])")]
    const ids = draggable.map((el) => el.dataset.railPill!)
    const from = ids.indexOf(id)

    if (from < 0 || draggable.length < 2) {
      return
    }

    const rects = draggable.map((el) => el.getBoundingClientRect())
    const own = rects[from]!
    const height = own.bottom - own.top
    const gap = rects[from + 1] ? rects[from + 1]!.top - own.bottom : rects[from - 1] ? own.top - rects[from - 1]!.bottom : 4
    const spanTop = rects[0]!.top
    const spanBottom = rects[rects.length - 1]!.bottom
    let live = false
    let cancelled = false
    let to = from

    const move = (e: PointerEvent) => {
      if (e.pointerId !== event.pointerId || cancelled) {
        return
      }
      if (!live) {
        if (Math.abs(e.clientY - event.clientY) < 4) {
          return
        }
        live = true
        try {
          element.setPointerCapture(e.pointerId)
        } catch {
          // Ignore capture errors
        }
      }
      const dy = Math.max(spanTop - own.top, Math.min(spanBottom - own.bottom, e.clientY - event.clientY))
      const top = own.top + dy
      const bottom = own.bottom + dy
      to = from
      const shifts: Record<string, number> = {}

      for (let i = 0; i < rects.length; i += 1) {
        const key = ids[i]!

        if (i === from) {
          shifts[key] = dy
        } else if (i > from && bottom > (rects[i]!.top + rects[i]!.bottom) / 2) {
          shifts[key] = -(height + gap)
          to += 1
        } else if (i < from && top < (rects[i]!.top + rects[i]!.bottom) / 2) {
          shifts[key] = height + gap
          to -= 1
        } else {
          shifts[key] = 0
        }
      }
      setDrag({ id, shifts })
    }

    const finish = (drop: boolean) => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      window.removeEventListener("pointercancel", lose)
      window.removeEventListener("keydown", onKey)
      gestureRef.current.abort = () => {}
      if (live) {
        gestureRef.current.swallow = true
        setTimeout(() => {
          gestureRef.current.swallow = false
        }, 0)
      }
      setDrag(null)
      if (drop && live && !cancelled && to !== from) {
        onReorder(moved(ids, id, to))
      }
    }

    const up = (e: PointerEvent) => {
      if (e.pointerId === event.pointerId) {
        finish(true)
      }
    }
    const lose = () => finish(false)
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape" && live) {
        cancelled = true
        finish(false)
      }
    }

    gestureRef.current.abort = lose
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
    window.addEventListener("pointercancel", lose)
    window.addEventListener("keydown", onKey)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : event.key === "Home" ? "first" : event.key === "End" ? "last" : null

    if (!step || items.length === 0) {
      return
    }
    const buttons = [...(listRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [])]
    const current = (event.target as HTMLElement).closest<HTMLElement>("[data-rail-id]")?.dataset.railId ?? activeId
    const idx = items.findIndex((i) => i.id === current)
    const nextIdx = step === "first" ? 0 : step === "last" ? items.length - 1 : (((idx < 0 ? 0 : idx + step) % items.length) + items.length) % items.length
    const next = items[nextIdx]

    if (!next) {
      return
    }
    event.preventDefault()
    if (!next.unopened && next.id !== activeId) {
      next.onSelect()
    }
    buttons[nextIdx]?.focus()
  }

  return (
    <nav
      aria-label="Tabs"
      data-rail={side}
      className={cn(
        "relative z-20 flex w-11 shrink-0 flex-col items-center bg-sidebar",
        side === "right" ? "border-l border-border" : "border-r border-border",
      )}
    >
      <div
        ref={listRef}
        role="tablist"
        aria-label="Babas"
        aria-orientation="vertical"
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onClickCapture={(e) => {
          if (!gestureRef.current.swallow) {
            return
          }
          e.stopPropagation()
          e.preventDefault()
        }}
        className={cn(
          drag && "cursor-grabbing select-none",
          "no-scrollbar flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto overscroll-y-contain py-2",
        )}
      >
        {items.map((item, idx) => {
          const active = item.id === activeId
          const lifted = drag?.id === item.id
          const shift = drag?.shifts[item.id] ?? 0
          const hasMenu = Boolean(item.copyText || item.onReload || item.onClose || item.onOpenHeadless || item.rootNav)

          const pill = (
            <div
              data-rail-pill={item.id}
              data-rail-pinned={item.pinned ? "true" : undefined}
              className={cn("relative grid shrink-0 place-items-center", lifted && "z-30 rounded-full bg-sidebar shadow-md ring-1 ring-foreground/10")}
              style={
                drag
                  ? {
                      transform: `translateY(${shift}px)`,
                      ...(!lifted && !reducedMotion ? { transition: "transform 150ms ease" } : {}),
                    }
                  : undefined
              }
            >
              <button
                type="button"
                role="tab"
                data-rail-id={item.id}
                data-active={active || undefined}
                data-unopened={item.unopened || undefined}
                aria-selected={active}
                aria-label={item.tooltip}
                tabIndex={active ? 0 : -1}
                onClick={item.onSelect}
                onMouseDown={(e) => item.onClose && e.button === 1 && e.preventDefault()}
                onAuxClick={(e) => {
                  if (item.onClose && e.button === 1) {
                    e.preventDefault()
                    item.onClose()
                  }
                }}
                className={cn(
                  "relative grid size-7 shrink-0 cursor-pointer place-items-center rounded-full outline-none [&_svg:not([class*='size-'])]:size-3.5",
                  item.unopened
                    ? "text-muted-foreground/45 hover:bg-foreground/4 hover:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
                    : "text-muted-foreground hover:bg-foreground/6 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 data-[active]:bg-foreground/11 data-[active]:text-foreground",
                )}
              >
                <span className="grid size-[22px] shrink-0 place-items-center rounded-full">{item.icon}</span>
              </button>
              {item.mark && (
                <span aria-hidden className="pointer-events-none absolute top-[3px] left-[3px] z-20 size-[22px]">
                  <span
                    className={cn(
                      "absolute top-0 right-0 rounded-full ring-2 ring-sidebar",
                      item.mark === "alert"
                        ? "size-2 animate-pulse bg-destructive"
                        : item.mark === "headless"
                          ? "size-1.5 bg-info"
                          : "size-1.5 bg-primary",
                    )}
                  />
                </span>
              )}
            </div>
          )

          const wrapped = hasMenu ? (
            <ContextMenu key={item.id}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <ContextMenuTrigger asChild>{pill}</ContextMenuTrigger>
                </TooltipTrigger>
                <TooltipContent side={tipSide}>{item.tooltip}</TooltipContent>
              </Tooltip>
              <ContextMenuContent>
                {item.rootNav && (
                  <>
                    <ContextMenuItem onSelect={() => item.rootNav?.("/")}>babavoss</ContextMenuItem>
                    <ContextMenuItem onSelect={() => item.rootNav?.("/permissions")}>Permissions</ContextMenuItem>
                    <ContextMenuItem onSelect={() => item.rootNav?.("/audit")}>Audit &amp; Diagnostics</ContextMenuItem>
                    <ContextMenuItem onSelect={() => item.rootNav?.("/settings")}>Settings</ContextMenuItem>
                  </>
                )}
                {item.copyText && (
                  <ContextMenuItem onSelect={() => void navigator.clipboard?.writeText(item.copyText!)}>
                    <CopyIcon aria-hidden />
                    {item.copyLabel ?? `Copy ${item.copyText}`}
                  </ContextMenuItem>
                )}
                {item.onReload && (
                  <ContextMenuItem onSelect={item.onReload}>
                    <RefreshCwIcon aria-hidden />
                    Reload baba
                  </ContextMenuItem>
                )}
                {item.onNewSame && (
                  <ContextMenuItem onSelect={item.onNewSame}>
                    <PlusIcon aria-hidden />
                    New {item.label} page
                  </ContextMenuItem>
                )}
                {item.popoutUrl && (
                  <ContextMenuItem onSelect={() => window.open(item.popoutUrl, "_blank", "noopener")}>
                    <ExternalLinkIcon aria-hidden />
                    Pop out
                  </ContextMenuItem>
                )}
                {item.onOpenHeadless && (
                  <>
                    <ContextMenuItem onSelect={item.onSelect}>
                      <PlusIcon aria-hidden />
                      Open page
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={item.onOpenHeadless}>
                      <TerminalIcon aria-hidden />
                      Open headless
                    </ContextMenuItem>
                  </>
                )}
                {item.onClose && (
                  <>
                    {(item.rootNav || item.copyText || item.onReload || item.onNewSame || item.popoutUrl || item.onOpenHeadless) && (
                      <ContextMenuSeparator />
                    )}
                    <ContextMenuItem variant={item.closeLabel ? "default" : "destructive"} onSelect={item.onClose}>
                      {item.closeLabel ? <LogOutIcon aria-hidden /> : <XIcon aria-hidden />}
                      {item.closeLabel ?? "Close tab"}
                    </ContextMenuItem>
                  </>
                )}
              </ContextMenuContent>
            </ContextMenu>
          ) : (
            <Tooltip key={item.id}>
              <TooltipTrigger asChild>{pill}</TooltipTrigger>
              <TooltipContent side={tipSide}>{item.tooltip}</TooltipContent>
            </Tooltip>
          )

          return idx === 0 && item.pinned ? (
            <div key={item.id} className="flex flex-col items-center gap-1">
              {wrapped}
              <div className="my-0.5 h-px w-4 bg-border" />
            </div>
          ) : (
            wrapped
          )
        })}
      </div>
    </nav>
  )
}
