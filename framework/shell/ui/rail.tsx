// The horizontal rail: open tabs in open order and Home (+) at the end.
// Hovering a closable tab's icon reveals an inline × that transitions to a 3-second Close? confirmation state (middle
// click enters the same confirmation; clicking the left icon cancels). Agent activity pulses a subtle dot at the icon
// corner (persistent on background tabs until visited) and shows a 1s action bubble left-aligned above/below
// non-selected tabs naming the action.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react"
import { PencilRulerIcon, PlusIcon, RefreshCwIcon, SettingsIcon, XIcon } from "lucide-react"
import { cn } from "../../kit/cn.ts"
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "../../kit/components/context-menu.tsx"
import type { Rail as Placed } from "../settings/src/settings.ts"
import { ACTION_BUBBLE_MS, CLOSE_CONFIRM_MS, MARK, onScreen, stepOf, type Mark, type TabAction } from "./rail.ts"
import { tabScrollOffset } from "./tab-scroll.ts"
import { useConventions } from "./tab.tsx"

/** A tab's button id by its address. */
export const tabId = (key: string) => `tab-${key.replaceAll("/", "-")}`
/** The panel a tab's button shows. */
export const contentId = (key: string) => `content-${key.replaceAll("/", "-")}`

/**
 * One open tab on the rail: `unread` when the agent touched it in the background; `pulse` increments on each agent
 * action to trigger a subtle dot pulse; `action` shows the 1s action bubble on background tabs; `close` where closable.
 */
export type RailItem = {
  id: string
  label: string
  icon: ReactNode
  mark?: Mark
  why?: string[]
  fresh?: boolean
  unread?: boolean
  pulse?: number
  action?: TabAction
  editing?: boolean
  toggleEdit?: () => void
  reload?: () => void
  close?: () => void
}

const swap = "transition-[scale,opacity] duration-[180ms,100ms] ease-[cubic-bezier(.3,1.6,.4,1),ease] motion-reduce:transition-none"

/** Horizontal tab rail along the top or bottom edge, with open tabs, trailing Home (+), and right-pinned Settings. */
export function Rail({
  placed,
  tabs,
  homeId,
  active,
  select,
  settingsOpen,
  onOpenSettings,
}: {
  placed: Placed
  tabs: RailItem[]
  homeId: string
  active: string
  select: (id: string) => void
  settingsOpen?: boolean
  onOpenSettings?: () => void
}) {
  const nav = useRef<HTMLElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const tabEls = useRef(new Map<string, HTMLElement>())
  const [more, setMore] = useState(false)
  const [confirming, setConfirming] = useState<string>()
  const [bubbles, setBubbles] = useState<Record<string, TabAction>>({})
  const [coords, setCoords] = useState<Record<string, number>>({})
  const seenActions = useRef<Record<string, number>>({})
  const timers = useRef<Record<string, number>>({})
  const still = useConventions().motion === "reduced"
  const order = onScreen(
    tabs.map((t) => t.id),
    homeId
  )

  // Trigger 1s action bubbles for new agent actions on non-selected tabs; never show on the active tab.
  useEffect(() => {
    const live = new Set(tabs.map((t) => t.id))

    for (const id of Object.keys(timers.current)) {
      if (!live.has(id) || id === active) {
        clearTimeout(timers.current[id])
        delete timers.current[id]
      }
    }
    setBubbles((prev) => {
      let changed = false
      const next = { ...prev }

      for (const id of Object.keys(next)) {
        if (!live.has(id) || id === active) {
          delete next[id]
          changed = true
        }
      }
      for (const item of tabs) {
        if (!item.action) continue
        const prevSeq = seenActions.current[item.id] ?? 0

        if (item.action.seq <= prevSeq) continue
        seenActions.current[item.id] = item.action.seq
        if (item.id === active) continue

        const action = item.action

        next[item.id] = action
        changed = true
        if (timers.current[item.id] !== undefined) clearTimeout(timers.current[item.id])
        timers.current[item.id] = window.setTimeout(() => {
          delete timers.current[item.id]
          setBubbles((cur) => {
            if (cur[item.id]?.seq !== action.seq) return cur
            const copy = { ...cur }

            delete copy[item.id]

            return copy
          })
        }, ACTION_BUBBLE_MS)
      }

      return changed ? next : prev
    })
  }, [tabs, active])

  // Clear timers on unmount.
  useEffect(() => {
    const map = timers.current

    return () => {
      for (const id of Object.keys(map)) clearTimeout(map[id])
    }
  }, [])

  // Measure each active bubble's left offset aligned with its tab inside `<nav>`, skipping tabs scrolled out of view.
  const bubbleIds = Object.keys(bubbles)

  useLayoutEffect(() => {
    if (!bubbleIds.length) {
      setCoords((prev) => (Object.keys(prev).length ? {} : prev))

      return
    }
    const navEl = nav.current
    const listEl = list.current

    if (!navEl || !listEl) return

    const measure = () => {
      const navRect = navEl.getBoundingClientRect()
      const listRect = listEl.getBoundingClientRect()
      const next: Record<string, number> = {}

      for (const id of bubbleIds) {
        const el = tabEls.current.get(id)

        if (!el) continue
        const rect = el.getBoundingClientRect()

        if (rect.right <= listRect.left || rect.left >= listRect.right) continue
        next[id] = Math.max(0, rect.left - navRect.left)
      }
      setCoords(next)
    }

    measure()
    const observer = new ResizeObserver(measure)

    observer.observe(navEl)
    observer.observe(listEl)
    listEl.addEventListener("scroll", measure, { passive: true })

    return () => {
      observer.disconnect()
      listEl.removeEventListener("scroll", measure)
    }
  }, [bubbleIds.join("\0"), tabs.length])

  useEffect(() => {
    if (!confirming) return

    const timer = window.setTimeout(() => setConfirming(undefined), CLOSE_CONFIRM_MS)
    const cancel = (e: KeyboardEvent | globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setConfirming(undefined)
    }

    window.addEventListener("keydown", cancel)

    return () => {
      clearTimeout(timer)
      window.removeEventListener("keydown", cancel)
    }
  }, [confirming])

  // Clear stale confirm state if the tab closed.
  useEffect(() => {
    if (confirming && !tabs.some((t) => t.id === confirming)) setConfirming(undefined)
  }, [confirming, tabs])

  // Where the tabs overflow, the far end fades; vertical wheel scrolls sideways.
  useLayoutEffect(() => {
    const element = list.current!
    const measure = () => setMore(element.scrollLeft + element.clientWidth < element.scrollWidth - 1)
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey || element.scrollWidth <= element.clientWidth) return

      const unit = event.deltaMode === 1 ? parseFloat(getComputedStyle(element).lineHeight) || 16 : event.deltaMode === 2 ? element.clientWidth : 1

      element.scrollLeft += (event.deltaX || event.deltaY) * unit
      event.preventDefault()
    }
    const observer = new ResizeObserver(measure)

    measure()
    observer.observe(element)
    for (const child of element.children) observer.observe(child)
    element.addEventListener("scroll", measure, { passive: true })
    element.addEventListener("wheel", wheel, { passive: false })

    return () => {
      observer.disconnect()
      element.removeEventListener("scroll", measure)
      element.removeEventListener("wheel", wheel)
    }
  })

  // Keep the active tab scrolled into view.
  useLayoutEffect(() => {
    const element = list.current
    const shown = element?.querySelector('[aria-selected="true"]')

    if (!element || !shown) return

    const a = shown.getBoundingClientRect()
    const b = element.getBoundingClientRect()
    const pad = parseFloat(getComputedStyle(element).paddingLeft) || 0

    element.scrollLeft += a.left < b.left + pad ? a.left - (b.left + pad) : a.right > b.right - pad ? a.right - (b.right - pad) : 0
  }, [active, tabs.length])

  const keys = (event: KeyboardEvent) => {
    const buttons = [...list.current!.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const step = at < 0 ? undefined : stepOf(event.key)

    if (step === undefined) return

    const to = step === "first" ? 0 : step === "last" ? buttons.length - 1 : (at + step + buttons.length) % buttons.length
    const target = order[to]!

    event.preventDefault()
    if (target !== active) select(target)
    buttons[to]!.focus()
  }

  return (
    <nav
      ref={nav}
      aria-label="Tabs"
      data-rail={placed.side}
      className={cn(
        "relative z-20 flex h-11 shrink-0 items-center border-border bg-sidebar",
        placed.side === "top" ? "border-b" : "border-t"
      )}
    >
      <div
        ref={list}
        role="tablist"
        aria-label="Open tabs"
        aria-orientation="horizontal"
        onKeyDown={keys}
        className={cn("no-scrollbar flex h-full min-w-0 flex-1 items-center gap-1 overflow-x-auto overscroll-x-contain px-2", more && "mask-r-from-[calc(100%-32px)]")}
      >
        {tabs.map((item) => (
          <Entry
            key={item.id}
            item={item}
            active={active === item.id}
            confirming={confirming === item.id}
            nodeRef={(el) => {
              if (el) tabEls.current.set(item.id, el)
              else tabEls.current.delete(item.id)
            }}
            select={() => {
              setConfirming(undefined)
              select(item.id)
            }}
            askClose={() => setConfirming(item.id)}
            confirmClose={() => {
              setConfirming(undefined)
              item.close?.()
            }}
            cancelClose={() => setConfirming(undefined)}
          />
        ))}
        <button
          type="button"
          role="tab"
          id={tabId(homeId)}
          data-rail-id={homeId}
          aria-selected={active === homeId}
          aria-controls={contentId(homeId)}
          aria-label="Home"
          title="Home"
          tabIndex={active === homeId ? 0 : -1}
          data-active={active === homeId || undefined}
          onClick={() => {
            setConfirming(undefined)
            select(homeId)
          }}
          className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground outline-none hover:bg-foreground/6 hover:text-foreground focus-visible:bg-foreground/6 focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 data-[active]:bg-foreground/11 data-[active]:text-foreground [&_svg]:size-3.5"
        >
          <PlusIcon aria-hidden />
        </button>
      </div>
      {onOpenSettings && (
        <div className="flex shrink-0 items-center pr-2 pl-1">
          <button
            type="button"
            data-slot="rail-settings"
            aria-label="Settings"
            aria-haspopup="dialog"
            aria-expanded={settingsOpen || undefined}
            title="Settings"
            data-active={settingsOpen || undefined}
            onClick={() => {
              setConfirming(undefined)
              onOpenSettings()
            }}
            className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground outline-none hover:bg-foreground/6 hover:text-foreground focus-visible:bg-foreground/6 focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 data-[active]:bg-foreground/11 data-[active]:text-foreground [&_svg]:size-3.5"
          >
            <SettingsIcon aria-hidden />
          </button>
        </div>
      )}
      {bubbleIds.map((id) => {
        const shown = bubbles[id]
        const left = coords[id]

        if (!shown || left === undefined || id === active) return null

        return (
          <div
            key={`${id}:${shown.seq}`}
            role="status"
            aria-live="polite"
            data-slot="tab-action-bubble"
            data-tab={id}
            style={{
              left: `${left}px`,
              ...(placed.side === "top" ? { top: "calc(100% + 8px)" } : { bottom: "calc(100% + 8px)" }),
              ...(!still && { animation: `${placed.side === "top" ? "tab-bubble-below" : "tab-bubble-above"} ${ACTION_BUBBLE_MS}ms ease-out forwards` }),
            }}
            className="pointer-events-none absolute z-30 flex max-w-48 items-center gap-1.5 rounded-full border border-border/80 bg-popover px-2.5 py-1 text-meta font-medium text-popover-foreground shadow-sm"
          >
            <span className="size-1.5 shrink-0 rounded-full bg-primary" aria-hidden />
            <span className="truncate">{shown.name}</span>
          </div>
        )
      })}
    </nav>
  )
}

/** One entry of the rail standing alone, as the guide shows a tab in a state. */
export function RailEntry({
  item,
  active,
  confirming = false,
  select = () => {},
  askClose = () => {},
  confirmClose = () => {},
  cancelClose = () => {},
}: {
  item: RailItem
  active: boolean
  confirming?: boolean
  select?: () => void
  askClose?: () => void
  confirmClose?: () => void
  cancelClose?: () => void
}) {
  return (
    <div role="tablist" className="contents">
      <Entry item={item} active={active} confirming={confirming} select={select} askClose={askClose} confirmClose={confirmClose} cancelClose={cancelClose} />
    </div>
  )
}

/** One tab pill on the horizontal rail, with hover × -> 3s Confirm close and subtle corner dot pulse. */
function Entry({
  item,
  active,
  confirming,
  nodeRef,
  select,
  askClose,
  confirmClose,
  cancelClose,
}: {
  item: RailItem
  active: boolean
  confirming: boolean
  nodeRef?: (el: HTMLElement | null) => void
  select: () => void
  askClose: () => void
  confirmClose: () => void
  cancelClose: () => void
}) {
  const [hover, setHover] = useState(false)
  const [transient, setTransient] = useState(0)
  const lastPulse = useRef(item.pulse ?? 0)
  const slotRef = useRef<HTMLSpanElement>(null)
  const titleWrapRef = useRef<HTMLSpanElement>(null)
  const confirmSizerRef = useRef<HTMLSpanElement>(null)
  const wasConfirming = useRef(confirming && !!item.close)
  const still = useConventions().motion === "reduced"

  useEffect(() => {
    const next = item.pulse ?? 0

    if (next <= lastPulse.current) return
    lastPulse.current = next
    setTransient(next)
    const timer = window.setTimeout(() => setTransient((cur) => (cur === next ? 0 : cur)), 1100)

    return () => clearTimeout(timer)
  }, [item.pulse])

  const said = item.why ?? []
  const isConfirming = confirming && !!item.close
  const persistentDot = !isConfirming && item.mark === undefined && !!item.unread
  const showTransient = !isConfirming && item.mark === undefined && !persistentDot && transient > 0

  // Smoothly expand narrow tabs to fit "Close?" on confirm, and ease back on cancel; wider tabs stay put.
  useLayoutEffect(() => {
    const slot = slotRef.current
    const titleWrap = titleWrapRef.current
    const sizer = confirmSizerRef.current
    const prev = wasConfirming.current

    wasConfirming.current = isConfirming
    if (!slot || !titleWrap || !sizer) return

    const closeW = Math.ceil(sizer.getBoundingClientRect().width)
    const titleW = Math.ceil(titleWrap.getBoundingClientRect().width)

    if (isConfirming) {
      if (closeW <= titleW) return
      if (!prev && !still) {
        slot.style.width = `${titleW}px`
        slot.getBoundingClientRect()
      }
      slot.style.width = `${closeW}px`

      return
    }
    if (!slot.style.width) return
    if (still) {
      slot.style.width = ""

      return
    }
    slot.style.width = `${titleW}px`
    const clear = () => {
      if (!wasConfirming.current) slot.style.width = ""
    }
    const timer = window.setTimeout(clear, 180)

    slot.addEventListener("transitionend", clear, { once: true })

    return () => {
      clearTimeout(timer)
      slot.removeEventListener("transitionend", clear)
    }
  }, [isConfirming, still])

  const hasMenu = Boolean(item.toggleEdit || item.reload || item.close)
  const pill = (
    <div ref={nodeRef} className="relative flex shrink-0 items-center">
      <button
        type="button"
        role="tab"
        id={tabId(item.id)}
        data-rail-id={item.id}
        data-confirming={isConfirming || undefined}
        data-editing={item.editing || undefined}
        aria-selected={active}
        aria-controls={contentId(item.id)}
        aria-label={isConfirming ? `Confirm closing ${item.label}` : [item.fresh ? `${item.label}, new` : item.label, ...(item.editing ? ["editing"] : []), ...said].join(". ")}
        tabIndex={active || isConfirming ? 0 : -1}
        title={isConfirming ? `Click to close ${item.label}` : [item.label, ...(item.editing ? ["Edit mode"] : []), ...said].join("\n")}
        data-active={active || undefined}
        className={cn(
          "group/tab relative flex h-7 max-w-52 min-w-0 shrink-0 cursor-pointer items-center rounded-full pr-2.5 pl-[3px] outline-none [&_svg:not([class*='size-'])]:size-3.5",
          isConfirming
            ? "bg-destructive/12 text-destructive ring-1 ring-destructive/30 hover:bg-destructive/18 focus-visible:ring-2 focus-visible:ring-destructive"
            : cn(
                "text-muted-foreground hover:bg-foreground/6 hover:text-foreground focus-visible:bg-foreground/6 focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 data-[active]:bg-foreground/11 data-[active]:text-foreground",
                item.editing && "ring-1 ring-primary/45"
              ),
          item.fresh && "animate-in duration-300 fade-in-0 zoom-in-90 motion-reduce:animate-none"
        )}
        onClick={isConfirming ? confirmClose : select}
        onBlur={
          isConfirming
            ? (e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) cancelClose()
              }
            : undefined
        }
        onMouseDown={(e) => item.close && e.button === 1 && e.preventDefault()}
        onAuxClick={(e) => {
          if (!item.close || e.button !== 1) return
          e.preventDefault()
          if (isConfirming) confirmClose()
          else askClose()
        }}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
      >
        {isConfirming && !still && (
          <span aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden rounded-full">
            <span
              className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-destructive/50"
              style={{ animation: `tab-confirm-drain ${CLOSE_CONFIRM_MS}ms linear forwards` }}
            />
          </span>
        )}
        <Icon {...(isConfirming ? { cancel: cancelClose } : item.close ? { close: askClose } : {})}>{item.icon}</Icon>
        <span
          ref={slotRef}
          className="relative flex min-w-0 items-center overflow-hidden transition-[width] duration-150 ease-out motion-reduce:transition-none"
        >
          <span
            ref={confirmSizerRef}
            aria-hidden
            className="pointer-events-none invisible absolute pl-[3px] font-medium whitespace-nowrap"
          >
            Close?
          </span>
          <span
            ref={titleWrapRef}
            className={cn("flex min-w-0 items-center", isConfirming && "pointer-events-none invisible")}
            aria-hidden={isConfirming || undefined}
          >
            <Title label={item.label} engaged={hover && !isConfirming} />
          </span>
          {isConfirming && (
            <span className="absolute inset-0 flex items-center pl-[3px] font-medium whitespace-nowrap">
              Close?
            </span>
          )}
        </span>
      </button>
      {/* Dot sits outside the button's overflow box at the icon's upper-right corner. */}
      {!isConfirming && item.mark && (
        <span aria-hidden className="pointer-events-none absolute top-[3px] left-[3px] z-20 size-[22px]">
          <span data-mark={item.mark} className={cn("absolute top-0 right-0 rounded-full ring-2 ring-sidebar", MARK[item.mark])} />
        </span>
      )}
      {persistentDot && (
        <span aria-hidden className="pointer-events-none absolute top-[3px] left-[3px] z-20 size-[22px]">
          {!still && transient > 0 && (
            <span
              key={`halo-${transient}`}
              className="absolute top-0 right-0 size-1.5 rounded-full bg-primary"
              style={{ animation: "tab-dot-halo 800ms ease-out forwards" }}
            />
          )}
          <span
            key={transient > 0 ? `bump-${transient}` : "steady"}
            data-mark="unread"
            className="absolute top-0 right-0 size-1.5 rounded-full bg-primary ring-2 ring-sidebar"
            style={!still && transient > 0 ? { animation: "tab-dot-bump 500ms ease-out" } : undefined}
          />
        </span>
      )}
      {showTransient && (
        <span aria-hidden className="pointer-events-none absolute top-[3px] left-[3px] z-20 size-[22px]">
          {!still && (
            <span
              key={`halo-${transient}`}
              className="absolute top-0 right-0 size-1.5 rounded-full bg-primary"
              style={{ animation: "tab-dot-halo 800ms ease-out forwards" }}
            />
          )}
          <span
            key={`dot-${transient}`}
            className="absolute top-0 right-0 size-1.5 rounded-full bg-primary ring-2 ring-sidebar"
            style={!still ? { animation: "tab-dot-transient 1050ms ease-out forwards" } : undefined}
          />
        </span>
      )}
    </div>
  )

  if (!hasMenu) return pill

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{pill}</ContextMenuTrigger>
      <ContextMenuContent>
        {item.toggleEdit && (
          <ContextMenuItem onSelect={() => item.toggleEdit?.()}>
            <PencilRulerIcon aria-hidden />
            {item.editing ? "Exit edit mode" : "Edit mode"}
          </ContextMenuItem>
        )}
        {item.reload && (
          <ContextMenuItem onSelect={() => item.reload?.()}>
            <RefreshCwIcon aria-hidden />
            Reload surface
          </ContextMenuItem>
        )}
        {(item.toggleEdit || item.reload) && item.close && <ContextMenuSeparator />}
        {item.close && (
          <ContextMenuItem variant="destructive" onSelect={() => item.close?.()}>
            <XIcon aria-hidden />
            Close tab
          </ContextMenuItem>
        )}
      </ContextMenuContent>
    </ContextMenu>
  )
}

/** Tab icon cell: hovering reveals × when closable; during close confirmation, stays the icon and cancels on click. */
function Icon({ close, cancel, children }: { close?: () => void; cancel?: () => void; children: ReactNode }) {
  return (
    <span
      data-slot="rail-icon"
      role={cancel ? "button" : undefined}
      aria-label={cancel ? "Cancel close" : undefined}
      className={cn(
        "relative grid size-[22px] shrink-0 place-items-center rounded-full",
        close && "group/icon hover:bg-foreground/11",
        cancel && "hover:bg-destructive/18"
      )}
      {...(cancel
        ? {
            onClick: (e: MouseEvent) => {
              e.stopPropagation()
              cancel()
            },
            title: "Cancel close",
          }
        : close && {
            onClick: (e: MouseEvent) => {
              e.stopPropagation()
              close()
            },
            title: "Close tab",
          })}
    >
      <span className={cn("col-start-1 row-start-1 grid place-items-center", swap, close && "group-hover/icon:scale-50 group-hover/icon:opacity-0")}>
        {children}
      </span>
      {close && (
        <span
          aria-hidden
          className={cn(
            "col-start-1 row-start-1 grid scale-50 place-items-center text-foreground opacity-0 group-hover/icon:scale-100 group-hover/icon:opacity-100 [&_svg]:size-3",
            swap
          )}
        >
          <XIcon />
        </span>
      )}
    </span>
  )
}

/** A pill's title, which slides to show the rest of itself while hovered when truncated; still where motion is reduced. */
function Title({ label, engaged }: { label: string; engaged: boolean }) {
  const viewport = useRef<HTMLSpanElement>(null)
  const moving = useRef<HTMLSpanElement>(null)
  const content = useRef<HTMLSpanElement>(null)
  const [distance, setDistance] = useState(0)
  const still = useConventions().motion === "reduced"

  useLayoutEffect(() => {
    const measure = () => setDistance(Math.max(0, content.current!.offsetWidth - viewport.current!.clientWidth))
    const observer = new ResizeObserver(measure)

    measure()
    observer.observe(viewport.current!)
    observer.observe(content.current!)

    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    const text = moving.current!
    let frame: number | undefined
    const stop = () => {
      if (frame !== undefined) cancelAnimationFrame(frame)
      frame = undefined
      text.style.transform = "translateX(0)"
    }

    stop()
    if (engaged && distance > 1 && !still) {
      const began = performance.now()
      const tick = (now: number) => {
        text.style.transform = `translateX(-${tabScrollOffset(now - began - 100, content.current!.offsetWidth)}px)`
        frame = requestAnimationFrame(tick)
      }

      frame = requestAnimationFrame(tick)
    }

    return stop
  }, [distance, engaged, still])

  return (
    <span ref={viewport} data-slot="tab-label" className={cn("block min-w-0 overflow-clip pl-[3px] whitespace-nowrap", distance > 1 && "mask-r-from-[calc(100%-24px)]")}>
      <span ref={moving} className="flex w-max">
        <span ref={content} className={cn("block", distance > 1 && "pr-6")}>
          {label}
        </span>
        <span aria-hidden="true" className={cn("pr-6", distance > 1 ? "block" : "hidden")}>
          {label}
        </span>
      </span>
    </span>
  )
}
