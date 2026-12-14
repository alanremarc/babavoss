// The top horizontal tab strip, led by what stands before the tabs (the logo button), then open skill surface tabs in the order they are given (reordered by dragging a tab along x: the drag starts after 4px,
// the tab follows the pointer inside the strip, the others make room, and a drop calls `reorder`; with middle-click close, status/unread dots, the faces of who acts on a tab,
// fade-scroll marquee titles, and Edit mode/Reload/Close context menu; a tab carries no close button, so none is hit by accident) plus
// the trailing `+` launcher and right-pinned Settings gear icon, neither of which is dragged.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react"
import { PencilRulerIcon, PlusIcon, RefreshCwIcon, SettingsIcon, XIcon } from "lucide-react"
import { cn } from "../../kit/cn.ts"
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "../../kit/components/context-menu.tsx"
import { Tooltip, TooltipContent, TooltipTrigger } from "../../kit/components/tooltip.tsx"
import { useConventions } from "../../ui/tab.tsx"
import { dragged, MARK, moved, stepOf, type Mark } from "./rail.ts"
import { tabScrollOffset } from "./tab-scroll.ts"
import { Face } from "./face.tsx"
import { FADE_IN, FADE_OUT, PEAK, type Shown } from "./presence.ts"

export const tabId = (key: string) => `tab-${key.replaceAll("/", "-")}`
export const contentId = (key: string) => `content-${key.replaceAll("/", "-")}`

export type RailItem = {
  id: string
  label: string
  icon: ReactNode
  mark?: Mark
  why?: string[]
  fresh?: boolean
  unread?: boolean
  unacknowledged?: boolean
  editing?: boolean
  /** Who is acting on the tab now, from presence.ts. */
  faces?: Shown[]
  toggleEdit?: () => void
  reload?: () => void
  close?: () => void
}

export function Rail({
  tabs,
  reorder,
  homeId,
  active,
  select,
  settingsOpen,
  onOpenSettings,
  lead,
  beside,
}: {
  tabs: RailItem[]
  /** Called with every tab's id in the order a drop leaves them; without it tabs are not dragged. */
  reorder?: (ids: string[]) => void
  homeId?: string
  active: string
  select: (id: string) => void
  settingsOpen?: boolean
  onOpenSettings?: () => void
  /** What leads the strip, before the tabs: the logo button. */
  lead?: ReactNode
  /** What stands at the rail's right edge before Settings: the way to the other sessions. */
  beside?: ReactNode
}) {
  const list = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)
  const order = homeId ? [...tabs.map((t) => t.id), homeId] : tabs.map((t) => t.id)
  const [drag, setDrag] = useState<{ id: string; shifts: Record<string, number> }>()
  const gesture = useRef<{ abort: () => void; swallow: boolean }>({ abort: () => {}, swallow: false })
  const tabIds = tabs.map((t) => t.id).join("\n")

  // A tab that opens or closes mid-drag leaves the measured strip stale: put the tab back.
  useEffect(() => () => gesture.current.abort(), [tabIds])

  const press = (event: ReactPointerEvent) => {
    const element = list.current
    const id = (event.target as HTMLElement).closest<HTMLElement>("[data-rail-pill]")?.dataset.railPill

    if (!reorder || !element || !id || event.button !== 0 || !event.isPrimary || event.pointerType === "touch") return

    const pills = [...element.querySelectorAll<HTMLElement>("[data-rail-pill]")]
    const ids = pills.map((pill) => pill.dataset.railPill!)
    const rects = pills.map((pill) => pill.getBoundingClientRect())
    const view = element.getBoundingClientRect()
    const span = { left: rects[0]!.left, right: rects[rects.length - 1]!.right }
    const from = ids.indexOf(id)
    const scroll = element.scrollLeft
    let live = false
    let put = false
    let to = from
    const move = (e: PointerEvent) => {
      if (e.pointerId !== event.pointerId || put) return
      if (!live) {
        if (Math.abs(e.clientX - event.clientX) < 4) return
        live = true
        try {
          element.setPointerCapture(e.pointerId)
        } catch {}
      }

      const scrolled = element.scrollLeft - scroll
      const shown = dragged(rects, from, e.clientX - event.clientX + scrolled, {
        left: Math.max(span.left, view.left + scrolled),
        right: Math.min(span.right, view.right + scrolled),
      })

      to = shown.to
      setDrag({ id, shifts: Object.fromEntries(ids.map((key, i) => [key, shown.shifts[i]!])) })
    }
    const finish = (drop: boolean) => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      window.removeEventListener("pointercancel", lose)
      window.removeEventListener("keydown", key)
      element.removeEventListener("lostpointercapture", lose)
      gesture.current.abort = () => {}
      if (live) {
        gesture.current.swallow = true
        setTimeout(() => (gesture.current.swallow = false), 0)
      }
      setDrag(undefined)
      if (drop && live && !put && to !== from) reorder(moved(ids, id, to))
    }
    const up = (e: PointerEvent) => e.pointerId === event.pointerId && finish(true)
    const lose = () => finish(false)
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || !live) return
      put = true
      setDrag(undefined)
    }

    gesture.current.abort = lose
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
    window.addEventListener("pointercancel", lose)
    window.addEventListener("keydown", key)
    element.addEventListener("lostpointercapture", lose)
  }

  useEffect(() => {
    const element = list.current

    if (!element) return
    const measure = () => setMore(element.scrollLeft + element.clientWidth < element.scrollWidth - 1)
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey || element.scrollWidth <= element.clientWidth) return
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return
      element.scrollLeft += event.deltaY
      event.preventDefault()
    }
    const observer = new ResizeObserver(measure)

    measure()
    observer.observe(element)
    element.addEventListener("scroll", measure, { passive: true })
    element.addEventListener("wheel", wheel, { passive: false })

    return () => {
      observer.disconnect()
      element.removeEventListener("scroll", measure)
      element.removeEventListener("wheel", wheel)
    }
  }, [tabs.length])

  const keys = (event: KeyboardEvent) => {
    const step = stepOf(event.key)

    if (!step || !order.length) return

    const buttons = [...(list.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [])]
    const current = (event.target as HTMLElement).closest<HTMLElement>("[data-rail-id]")?.dataset.railId ?? active
    const i = order.indexOf(current)
    const nextIndex =
      step === "first"
        ? 0
        : step === "last"
          ? order.length - 1
          : (((i < 0 ? 0 : i + step) % order.length) + order.length) % order.length
    const target = order[nextIndex]

    if (!target) return
    event.preventDefault()
    if (target !== active) select(target)
    buttons[nextIndex]?.focus()
  }

  return (
    <nav aria-label="Tabs" data-rail="top" className="relative z-20 flex h-11 shrink-0 items-center border-b border-border bg-sidebar">
      {lead}
      <div
        ref={list}
        role="tablist"
        aria-label="Open tabs"
        aria-orientation="horizontal"
        onKeyDown={keys}
        onPointerDown={press}
        onClickCapture={(event) => {
          if (!gesture.current.swallow) return
          event.stopPropagation()
          event.preventDefault()
        }}
        className={cn(
          drag && "cursor-grabbing select-none",
          "no-scrollbar flex h-full min-w-0 flex-1 items-center gap-1 overflow-x-auto overscroll-x-contain px-2",
          more && "mask-r-from-[calc(100%-32px)]"
        )}
      >
        {tabs.map((item) => (
          <Entry
            key={item.id}
            item={item}
            active={active === item.id}
            select={() => select(item.id)}
            {...(drag && { drag: { lifted: drag.id === item.id, shift: drag.shifts[item.id] ?? 0 } })}
          />
        ))}
        {homeId && (
          <button
            type="button"
            role="tab"
            id={tabId(homeId)}
            data-rail-id={homeId}
            aria-selected={active === homeId}
            aria-controls={contentId(homeId)}
            aria-label="Open surface"
            title="Open surface"
            tabIndex={active === homeId ? 0 : -1}
            data-active={active === homeId || undefined}
            onClick={() => select(homeId)}
            className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground outline-none hover:bg-foreground/6 hover:text-foreground focus-visible:bg-foreground/6 focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 data-[active]:bg-foreground/11 data-[active]:text-foreground [&_svg]:size-3.5"
          >
            <PlusIcon aria-hidden />
          </button>
        )}
      </div>
      {(onOpenSettings || beside) && (
        <div className="flex shrink-0 items-center gap-1 pr-2 pl-1">
          {beside}
          {onOpenSettings && (
            <button
              type="button"
              data-slot="rail-settings"
              aria-label="Settings"
              aria-haspopup="dialog"
              aria-expanded={settingsOpen || undefined}
              title="Settings"
              data-active={settingsOpen || undefined}
              onClick={onOpenSettings}
              className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground outline-none hover:bg-foreground/6 hover:text-foreground focus-visible:bg-foreground/6 focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 data-[active]:bg-foreground/11 data-[active]:text-foreground [&_svg]:size-3.5"
            >
              <SettingsIcon aria-hidden />
            </button>
          )}
        </div>
      )}
    </nav>
  )
}

function Entry({ item, active, select, drag }: { item: RailItem; active: boolean; select: () => void; drag?: { lifted: boolean; shift: number } }) {
  const [hover, setHover] = useState(false)
  const still = useConventions().motion === "reduced"
  const shown = item.faces ?? []
  const said = item.why ?? []
  const persistentDot = item.mark === undefined && !!item.unread
  const hasMenu = Boolean(item.toggleEdit || item.reload || item.close)
  const unacked = Boolean(item.unacknowledged)
  const unackedNote = unacked ? ["Not yet opened by agent"] : []
  // Who a face is, in words: its colour alone tells only someone who knows the members page. The words join the tooltip the tab
  // has, or its title: they never decide whether it has a tooltip, which would mount the pill anew as a face comes and goes.
  const names = shown.filter((face) => !face.fading).map((face) => face.name)
  const acting = names.length ? [`${names.join(", ")} acting`] : []
  const notes = [...unackedNote, ...(item.editing ? ["Edit mode"] : []), ...said]
  const showTip = notes.length > 0
  const tipText = [...notes, ...acting].join(" · ")

  const pill = (
    <div
      data-rail-pill={item.id}
      className={cn("relative flex shrink-0 items-center", drag?.lifted && "z-30 rounded-full bg-sidebar shadow-md ring-1 ring-foreground/10")}
      {...(drag && { style: { transform: `translateX(${drag.shift}px)`, ...(!drag.lifted && !still && { transition: "transform 150ms ease" }) } })}
    >
      <button
        type="button"
        role="tab"
        id={tabId(item.id)}
        data-rail-id={item.id}
        data-unacknowledged={unacked || undefined}
        data-editing={item.editing || undefined}
        aria-selected={active}
        aria-controls={contentId(item.id)}
        aria-label={[item.fresh ? `${item.label}, new` : item.label, ...unackedNote, ...(item.editing ? ["editing"] : []), ...said, ...acting].join(". ")}
        tabIndex={active ? 0 : -1}
        title={showTip ? undefined : [item.label, ...acting].join(" · ")}
        data-active={active || undefined}
        className={cn(
          "group/tab relative flex h-7 max-w-52 min-w-0 shrink-0 cursor-pointer items-center rounded-full pr-2.5 pl-[3px] outline-none [&_svg:not([class*='size-'])]:size-3.5",
          unacked
            ? cn(
                "border border-dashed border-foreground/12 pr-[9px] pl-[2px] text-muted-foreground/85 hover:border-foreground/20 hover:bg-foreground/4 hover:text-foreground focus-visible:border-foreground/20 focus-visible:bg-foreground/4 focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 data-[active]:border-foreground/20 data-[active]:bg-foreground/[0.06] data-[active]:text-foreground/90",
                item.editing && "ring-1 ring-primary/45"
              )
            : cn(
                "text-muted-foreground hover:bg-foreground/6 hover:text-foreground focus-visible:bg-foreground/6 focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 data-[active]:bg-foreground/11 data-[active]:text-foreground",
                item.editing && "ring-1 ring-primary/45"
              ),
          item.fresh && "animate-in duration-300 fade-in-0 zoom-in-90 motion-reduce:animate-none"
        )}
        onClick={select}
        onMouseDown={(e) => item.close && e.button === 1 && e.preventDefault()}
        onAuxClick={(e) => {
          if (!item.close || e.button !== 1) return
          e.preventDefault()
          item.close()
        }}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
      >
        <Icon present={shown.some((face) => !face.fading)}>{item.icon}</Icon>
        <Title label={item.label} engaged={hover} />
      </button>
      {/* Who is acting on this tab: faces over the icon, in places that never move, so the strip never shifts. */}
      {shown.length > 0 && (
        <span aria-hidden data-slot="rail-presence" className="pointer-events-none absolute top-[3px] left-[3px] z-10 size-[22px]">
          {shown.map((face) => (
            <span
              key={face.name}
              data-presence={face.name}
              data-fading={face.fading || undefined}
              className={cn("absolute rounded-[30%]", face.place === 0 ? "top-1 left-1" : "top-2 left-2 ring-1 ring-sidebar")}
              style={{ opacity: face.fading ? 0 : PEAK, ...fade(face.fading ? FADE_OUT : FADE_IN) }}
            >
              <Face name={face.name} size={14} />
            </span>
          ))}
        </span>
      )}
      {/* Dot sits outside the button's overflow box at the icon's upper-right corner. */}
      {item.mark && (
        <span aria-hidden className="pointer-events-none absolute top-[3px] left-[3px] z-20 size-[22px]">
          <span data-mark={item.mark} className={cn("absolute top-0 right-0 rounded-full ring-2 ring-sidebar", MARK[item.mark])} />
        </span>
      )}
      {persistentDot && (
        <span aria-hidden className="pointer-events-none absolute top-[3px] left-[3px] z-20 size-[22px]">
          <span data-mark="unread" className="absolute top-0 right-0 size-1.5 rounded-full bg-primary ring-2 ring-sidebar" />
        </span>
      )}
    </div>
  )

  const tipContent = showTip ? <TooltipContent side="bottom">{tipText}</TooltipContent> : null

  if (!hasMenu) {
    return showTip ? (
      <Tooltip>
        <TooltipTrigger asChild>{pill}</TooltipTrigger>
        {tipContent}
      </Tooltip>
    ) : (
      pill
    )
  }

  return (
    <ContextMenu>
      {showTip ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <ContextMenuTrigger asChild>{pill}</ContextMenuTrigger>
          </TooltipTrigger>
          {tipContent}
        </Tooltip>
      ) : (
        <ContextMenuTrigger asChild>{pill}</ContextMenuTrigger>
      )}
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

/** Tab icon cell. */
/** An opacity fade over `ms`, which still runs where motion is reduced (styles.css): it moves nothing. */
const fade = (ms: number) => ({ transition: "opacity var(--presence-fade) ease-out", "--presence-fade": `${ms}ms` }) as CSSProperties

/** A pill's leading slot: the surface's icon, which gives way while a face is drawn over it. */
function Icon({ children, present }: { children: ReactNode; present?: boolean }) {
  return (
    <span
      data-slot="rail-icon"
      className="grid size-[22px] shrink-0 place-items-center rounded-full"
      style={{ opacity: present ? 0 : 1, ...fade(present ? FADE_IN : FADE_OUT) }}
    >
      {children}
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
