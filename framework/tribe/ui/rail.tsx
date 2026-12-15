// The rail: a vertical strip on the side the person sets. At its top, the open skill surface tabs as icons, titled on hover, in
// the order they are given (reordered by dragging a tab along y: the drag starts after 4px, the tab follows the pointer inside
// the strip, the others make room, and a drop calls `reorder`), with middle-click close, status/unread dots, the faces of who
// acts on a tab, and an Edit mode/Reload/Close context menu; a tab carries no close button, so none is hit by accident. Then
// the trailing `+` launcher. At its foot, a face for each member, stacked up from root at the bottom, root's carrying the
// count of decisions that wait on the person; below root, the Settings gear.
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react"
import { PencilRulerIcon, PlusIcon, RefreshCwIcon, SettingsIcon, XIcon } from "lucide-react"
import { cn } from "../../kit/cn.ts"
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "../../kit/components/context-menu.tsx"
import { Tooltip, TooltipContent, TooltipTrigger } from "../../kit/components/tooltip.tsx"
import { useConventions } from "../../ui/tab.tsx"
import { dragged, MARK, moved, stepOf, type Mark } from "./rail.ts"
import { Face } from "./face.tsx"
import type { State } from "./members.ts"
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

/** A member's face at the rail's foot: who it is and how it stands, in words (`says`); on root's, how many decisions wait on the person. */
export type RailMember = {
  name: string
  says: string
  state?: State
  count?: number
  id?: string
  active?: boolean
  open: () => void
}

const BUTTON =
  "grid size-7 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground outline-none hover:bg-foreground/6 hover:text-foreground focus-visible:bg-foreground/6 focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 data-[active]:bg-foreground/11 data-[active]:text-foreground [&_svg]:size-3.5"

export function Rail({
  tabs,
  reorder,
  homeId,
  active,
  select,
  side,
  members = [],
  settingsOpen,
  onOpenSettings,
}: {
  tabs: RailItem[]
  /** Called with every tab's id in the order a drop leaves them; without it tabs are not dragged. */
  reorder?: (ids: string[]) => void
  homeId?: string
  active: string
  select: (id: string) => void
  /** The side of the page the rail stands on; what it shows on hover opens away from that edge. */
  side: "left" | "right"
  /** Root first, then each member as enlisted: drawn up from root at the bottom. */
  members?: RailMember[]
  settingsOpen?: boolean
  onOpenSettings?: () => void
}) {
  const list = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)
  const order = homeId ? [...tabs.map((t) => t.id), homeId] : tabs.map((t) => t.id)
  const [drag, setDrag] = useState<{ id: string; shifts: Record<string, number> }>()
  const gesture = useRef<{ abort: () => void; swallow: boolean }>({ abort: () => {}, swallow: false })
  const tabIds = tabs.map((t) => t.id).join("\n")
  const tip = side === "right" ? "left" : "right"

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
    const span = { top: rects[0]!.top, bottom: rects[rects.length - 1]!.bottom }
    const from = ids.indexOf(id)
    const scroll = element.scrollTop
    let live = false
    let put = false
    let to = from
    const move = (e: PointerEvent) => {
      if (e.pointerId !== event.pointerId || put) return
      if (!live) {
        if (Math.abs(e.clientY - event.clientY) < 4) return
        live = true
        try {
          element.setPointerCapture(e.pointerId)
        } catch {}
      }

      const scrolled = element.scrollTop - scroll
      const shown = dragged(rects, from, e.clientY - event.clientY + scrolled, {
        top: Math.max(span.top, view.top + scrolled),
        bottom: Math.min(span.bottom, view.bottom + scrolled),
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
    const measure = () => setMore(element.scrollTop + element.clientHeight < element.scrollHeight - 1)
    const observer = new ResizeObserver(measure)

    measure()
    observer.observe(element)
    element.addEventListener("scroll", measure, { passive: true })

    return () => {
      observer.disconnect()
      element.removeEventListener("scroll", measure)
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
    <nav
      aria-label="Tabs"
      data-rail={side}
      className={cn("relative z-20 flex w-11 shrink-0 flex-col items-center bg-sidebar", side === "right" ? "border-l border-border" : "border-r border-border")}
    >
      <div
        ref={list}
        role="tablist"
        aria-label="Open tabs"
        aria-orientation="vertical"
        onKeyDown={keys}
        onPointerDown={press}
        onClickCapture={(event) => {
          if (!gesture.current.swallow) return
          event.stopPropagation()
          event.preventDefault()
        }}
        className={cn(
          drag && "cursor-grabbing select-none",
          "no-scrollbar flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto overscroll-y-contain py-2",
          more && "mask-b-from-[calc(100%-32px)]"
        )}
      >
        {tabs.map((item) => (
          <Entry
            key={item.id}
            item={item}
            tip={tip}
            active={active === item.id}
            select={() => select(item.id)}
            {...(drag && { drag: { lifted: drag.id === item.id, shift: drag.shifts[item.id] ?? 0 } })}
          />
        ))}
        {homeId && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                role="tab"
                id={tabId(homeId)}
                data-rail-id={homeId}
                aria-selected={active === homeId}
                aria-controls={contentId(homeId)}
                aria-label="Open surface"
                tabIndex={active === homeId ? 0 : -1}
                data-active={active === homeId || undefined}
                onClick={() => select(homeId)}
                className={BUTTON}
              >
                <PlusIcon aria-hidden />
              </button>
            </TooltipTrigger>
            <TooltipContent side={tip}>Open surface</TooltipContent>
          </Tooltip>
        )}
      </div>
      {(members.length > 0 || onOpenSettings) && (
        <div data-slot="rail-foot" className="flex shrink-0 flex-col items-center gap-1 pt-1 pb-2">
          <div data-slot="rail-members" className="flex flex-col-reverse items-center gap-1">
            {members.map((member) => (
              <Member key={member.name} member={member} tip={tip} />
            ))}
          </div>
          {onOpenSettings && (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  data-slot="rail-settings"
                  aria-label="Settings"
                  aria-haspopup="dialog"
                  aria-expanded={settingsOpen || undefined}
                  data-active={settingsOpen || undefined}
                  onClick={onOpenSettings}
                  className={BUTTON}
                >
                  <SettingsIcon aria-hidden />
                </button>
              </TooltipTrigger>
              <TooltipContent side={tip}>Settings</TooltipContent>
            </Tooltip>
          )}
        </div>
      )}
    </nav>
  )
}

/** A member's face at the rail's foot: a click opens its sheet on the members page, root's the decisions. */
function Member({ member, tip }: { member: RailMember; tip: "left" | "right" }) {
  const label = member.says

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          {...(member.id && { id: member.id })}
          data-member={member.name}
          aria-label={label}
          data-active={member.active || undefined}
          onClick={member.open}
          className="relative grid size-7 shrink-0 cursor-pointer place-items-center rounded-full outline-none hover:bg-foreground/6 focus-visible:bg-foreground/6 focus-visible:ring-2 focus-visible:ring-ring/60 data-[active]:bg-foreground/11"
        >
          <Face name={member.name} size={20} {...(member.state && { state: member.state })} />
          {member.count ? (
            <span
              data-count={member.count}
              className="absolute -top-0.5 -right-1 grid h-3.5 min-w-3.5 place-items-center rounded-full bg-warning px-[3px] text-[9px] leading-none font-semibold text-background tabular-nums ring-2 ring-sidebar"
            >
              {member.count}
            </span>
          ) : null}
        </button>
      </TooltipTrigger>
      <TooltipContent side={tip}>{label}</TooltipContent>
    </Tooltip>
  )
}

function Entry({
  item,
  tip,
  active,
  select,
  drag,
}: {
  item: RailItem
  tip: "left" | "right"
  active: boolean
  select: () => void
  drag?: { lifted: boolean; shift: number }
}) {
  const still = useConventions().motion === "reduced"
  const shown = item.faces ?? []
  const said = item.why ?? []
  const persistentDot = item.mark === undefined && !!item.unread
  const hasMenu = Boolean(item.toggleEdit || item.reload || item.close)
  const unacked = Boolean(item.unacknowledged)
  const unackedNote = unacked ? ["Not yet opened by agent"] : []
  // Who a face is, in words: its colour alone tells only someone who knows the members page.
  const names = shown.filter((face) => !face.fading).map((face) => face.name)
  const acting = names.length ? [`${names.join(", ")} acting`] : []
  const notes = [...unackedNote, ...(item.editing ? ["Edit mode"] : []), ...said, ...acting]

  const pill = (
    <div
      data-rail-pill={item.id}
      className={cn("relative grid shrink-0 place-items-center", drag?.lifted && "z-30 rounded-full bg-sidebar shadow-md ring-1 ring-foreground/10")}
      {...(drag && { style: { transform: `translateY(${drag.shift}px)`, ...(!drag.lifted && !still && { transition: "transform 150ms ease" }) } })}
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
        data-active={active || undefined}
        className={cn(
          "group/tab relative grid size-7 shrink-0 cursor-pointer place-items-center rounded-full outline-none [&_svg:not([class*='size-'])]:size-3.5",
          unacked
            ? "border border-dashed border-foreground/12 text-muted-foreground/85 hover:border-foreground/20 hover:bg-foreground/4 hover:text-foreground focus-visible:border-foreground/20 focus-visible:bg-foreground/4 focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 data-[active]:border-foreground/20 data-[active]:bg-foreground/[0.06] data-[active]:text-foreground/90"
            : "text-muted-foreground hover:bg-foreground/6 hover:text-foreground focus-visible:bg-foreground/6 focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 data-[active]:bg-foreground/11 data-[active]:text-foreground",
          item.editing && "ring-1 ring-primary/45",
          item.fresh && "animate-in duration-300 fade-in-0 zoom-in-90 motion-reduce:animate-none"
        )}
        onClick={select}
        onMouseDown={(e) => item.close && e.button === 1 && e.preventDefault()}
        onAuxClick={(e) => {
          if (!item.close || e.button !== 1) return
          e.preventDefault()
          item.close()
        }}
      >
        <Icon present={shown.some((face) => !face.fading)}>{item.icon}</Icon>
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

  // Every tab has its tooltip, its title first: the rail shows only icons. It never comes and goes with a face, which would mount the pill anew.
  const tipContent = (
    <TooltipContent side={tip} data-slot="rail-title">
      {[item.label, ...notes].join(" · ")}
    </TooltipContent>
  )

  if (!hasMenu) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>{pill}</TooltipTrigger>
        {tipContent}
      </Tooltip>
    )
  }

  return (
    <ContextMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <ContextMenuTrigger asChild>{pill}</ContextMenuTrigger>
        </TooltipTrigger>
        {tipContent}
      </Tooltip>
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

/** An opacity fade over `ms`, which still runs where motion is reduced (styles.css): it moves nothing. */
const fade = (ms: number) => ({ transition: "opacity var(--presence-fade) ease-out", "--presence-fade": `${ms}ms` }) as CSSProperties

/** A tab's icon, which gives way while a face is drawn over it. */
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
