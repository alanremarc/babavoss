// The rail: a vertical strip on the side the person sets. At its top, every surface as an icon, titled on hover, in the
// order given (reordered by dragging one along y: the drag starts after 4px, the icon follows the pointer inside the strip,
// the others make room, Escape puts it back, and a drop calls `reorder`): an open one with middle-click close, status/unread dots, the faces of who acts on it, and an Edit
// mode/Reload/Close context menu (no close button, so none is hit by accident); one not open dimmed, opened by a click.
// At its foot, a face for each member, stacked up from root at the bottom, root's carrying the count of decisions that
// wait on the person; below root, the Settings gear, the rail's last item, which shows the settings page. An entry or a face
// is drawn again only where what it shows changed: what it does is read at the moment it is done, from the rail's last draw.
import {
  memo,
  useContext,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react"
import { PencilRulerIcon, RefreshCwIcon, SettingsIcon, XIcon } from "lucide-react"
import { cn } from "../../../kit/cn.ts"
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "../../../kit/components/context-menu.tsx"
import { Tooltip, TooltipContent, TooltipTrigger } from "../../../kit/components/tooltip.tsx"
import { useConventions } from "../../../ui/tab.tsx"
import { dragged, MARK, moved, stepOf, type Mark } from "./rail.ts"
import { Face, Faces, hueOf } from "../../../ui/face.tsx"
import { titled, type State } from "../pages/members.ts"
import { FADE_IN, FADE_OUT, type Shown } from "../shell/presence.ts"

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
  /** The surface is not open: its icon is dimmed, and selecting it opens it. */
  unopened?: boolean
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
  /** How many calls it has made while the page is open: its face pulses once as this grows. */
  pulse?: number
  open: () => void
}

const BUTTON =
  "grid size-7 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground outline-none hover:bg-foreground/6 hover:text-foreground focus-visible:bg-foreground/6 focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 data-[active]:bg-foreground/11 data-[active]:text-foreground [&_svg]:size-3.5"

export function Rail({
  tabs,
  active,
  select,
  reorder,
  side,
  members = [],
  settingsActive,
  onOpenSettings,
  onNear,
}: {
  tabs: RailItem[]
  active: string
  select: (id: string) => void
  /** Called with every surface's id in the order a drop leaves them; without it nothing is dragged. */
  reorder?: (ids: string[]) => void
  /** The side of the page the rail stands on; what it shows on hover opens away from that edge. */
  side: "left" | "right"
  /** Root first, then each member as enlisted: drawn up from root at the bottom. */
  members?: RailMember[]
  /** The settings page is the one shown. */
  settingsActive?: boolean
  onOpenSettings?: () => void
  /** The pointer or focus reached the gear or a face: what a click there shows can be fetched ahead. */
  onNear?: (what: "settings" | "members") => void
}) {
  const list = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)
  const order = tabs.map((t) => t.id)
  const [drag, setDrag] = useState<{ id: string; shifts: Record<string, number> }>()
  const gesture = useRef<{ abort: () => void; swallow: boolean }>({ abort: () => {}, swallow: false })
  const tabIds = tabs.map((t) => t.id).join("\n")
  const tip = side === "right" ? "left" : "right"
  // What each entry and face does, as last drawn: a click reads it then, so one not drawn again still does what is current.
  const acts = useRef<Acts>({ items: new Map(), members: new Map(), select })

  acts.current = {
    items: new Map(tabs.map((item) => [item.id, item])),
    members: new Map(members.map((member) => [member.name, member])),
    select,
    ...(onOpenSettings && { settings: onOpenSettings }),
    ...(onNear && { near: onNear }),
  }

  // A surface that comes or goes mid-drag leaves the measured strip stale: put the dragged one back.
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
    // Arrows move between open surfaces' tabs; one not open only takes focus, and opens on Enter or a click.
    if (target !== active && !tabs[nextIndex]?.unopened) select(target)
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
        aria-label="Surfaces"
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
            acts={acts}
            {...(drag && { drag: { lifted: drag.id === item.id, shift: drag.shifts[item.id] ?? 0 } })}
          />
        ))}
      </div>
      {(members.length > 0 || onOpenSettings) && (
        <div data-slot="rail-foot" className="flex shrink-0 flex-col items-center gap-1 pt-1 pb-2">
          <div data-slot="rail-members" className="flex flex-col-reverse items-center gap-1">
            {members.map((member) => (
              <Member key={member.name} member={member} tip={tip} acts={acts} />
            ))}
          </div>
          {onOpenSettings && <Gear active={!!settingsActive} tip={tip} acts={acts} />}
        </div>
      )}
    </nav>
  )
}

type Acts = {
  items: Map<string, RailItem>
  members: Map<string, RailMember>
  select: (id: string) => void
  settings?: () => void
  near?: (what: "settings" | "members") => void
}

/** The Settings gear, the rail's last item. */
const Gear = memo(function Gear({ active, tip, acts }: { active: boolean; tip: "left" | "right"; acts: RefObject<Acts> }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          id={tabId("settings")}
          data-slot="rail-settings"
          aria-label="Settings"
          aria-current={active ? "page" : undefined}
          data-active={active || undefined}
          onClick={() => acts.current.settings?.()}
          onPointerEnter={() => acts.current.near?.("settings")}
          onFocus={() => acts.current.near?.("settings")}
          className={BUTTON}
        >
          <SettingsIcon aria-hidden />
        </button>
      </TooltipTrigger>
      <TooltipContent side={tip}>Settings</TooltipContent>
    </Tooltip>
  )
})

/** Whether two values draw the same: functions are read when acted on, so any two are alike; the rest by what they hold. */
const alike = (a: unknown, b: unknown): boolean => {
  if (a === b || (typeof a === "function" && typeof b === "function")) return true
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((it, i) => alike(it, b[i]))
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || "$$typeof" in a) return false

  const keys = Object.keys(a)

  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && alike((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]))
  )
}

/** A member's face at the rail's foot: a click opens its page, root's with the decisions. */
const Member = memo(function Member({ member, tip, acts }: { member: RailMember; tip: "left" | "right"; acts: RefObject<Acts> }) {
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
          onClick={() => acts.current.members.get(member.name)?.open()}
          onPointerEnter={() => acts.current.near?.("members")}
          onFocus={() => acts.current.near?.("members")}
          className="relative grid size-7 shrink-0 cursor-pointer place-items-center rounded-full outline-none hover:bg-foreground/6 focus-visible:bg-foreground/6 focus-visible:ring-2 focus-visible:ring-ring/60 data-[active]:bg-foreground/11"
        >
          {/* Keyed by its calls, the face is drawn anew with each, and pulses once; the first draw does not pulse. */}
          <span key={member.pulse ?? 0} data-pulse={member.pulse || undefined} className={cn("grid place-items-center rounded-[30%]", member.pulse && "baba-face-pulse")}>
            <Face name={member.name} size={20} {...(member.state && { state: member.state })} />
          </span>
          {member.count ? (
            <span
              data-count={member.count}
              className="absolute -top-0.5 -right-1 grid h-3.5 min-w-3.5 place-items-center rounded-full bg-warning px-[3px] text-badge leading-none font-semibold text-background tabular-nums ring-2 ring-sidebar"
            >
              {member.count}
            </span>
          ) : null}
        </button>
      </TooltipTrigger>
      <TooltipContent side={tip}>{label}</TooltipContent>
    </Tooltip>
  )
}, alike)

const Entry = memo(function Entry({
  item,
  tip,
  active,
  acts,
  drag,
}: {
  item: RailItem
  tip: "left" | "right"
  active: boolean
  acts: RefObject<Acts>
  drag?: { lifted: boolean; shift: number }
}) {
  const now = () => acts.current.items.get(item.id)

  const still = useConventions().motion === "reduced"
  const shown = item.faces ?? []
  const said = item.why ?? []
  const persistentDot = item.mark === undefined && !!item.unread
  const hasMenu = Boolean(item.toggleEdit || item.reload || item.close)
  const unopenedNote = item.unopened ? ["Not open"] : []
  // Who a face is, in words: its colour alone tells only someone who knows the members' pages.
  const names = shown.filter((face) => !face.fading).map((face) => titled(face.name))
  // The one the dot is drawn for: whoever is still acting and acted last, else the last to fade.
  const dot = [...shown].sort((a, b) => Number(!a.fading) - Number(!b.fading) || a.gone - b.gone).at(-1)
  const palette = useContext(Faces)
  const acting = names.length ? [`${names.join(", ")} acting`] : []
  const notes = [...unopenedNote, ...(item.editing ? ["Edit mode"] : []), ...said, ...acting]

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
        data-unopened={item.unopened || undefined}
        data-editing={item.editing || undefined}
        aria-selected={active}
        aria-controls={contentId(item.id)}
        aria-label={[item.fresh ? `${item.label}, new` : item.label, ...unopenedNote, ...(item.editing ? ["editing"] : []), ...said, ...acting].join(". ")}
        tabIndex={active ? 0 : -1}
        data-active={active || undefined}
        className={cn(
          "group/tab relative grid size-7 shrink-0 cursor-pointer place-items-center rounded-full outline-none [&_svg:not([class*='size-'])]:size-3.5",
          item.unopened
            ? "text-muted-foreground/45 hover:bg-foreground/4 hover:text-muted-foreground focus-visible:bg-foreground/4 focus-visible:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
            : "text-muted-foreground hover:bg-foreground/6 hover:text-foreground focus-visible:bg-foreground/6 focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 data-[active]:bg-foreground/11 data-[active]:text-foreground",
          item.editing && "ring-1 ring-primary/45",
          item.fresh && "animate-in duration-300 fade-in-0 zoom-in-90 motion-reduce:animate-none"
        )}
        onClick={() => acts.current.select(item.id)}
        onMouseDown={(e) => item.close && e.button === 1 && e.preventDefault()}
        onAuxClick={(e) => {
          if (!item.close || e.button !== 1) return
          e.preventDefault()
          now()?.close?.()
        }}
      >
        <Icon>{item.icon}</Icon>
      </button>
      {/* An agent acts on this tab: a dot at the icon's lower corner pulses in the colour of whoever acted last, and fades once all stop. */}
      {dot && (
        <span aria-hidden data-slot="rail-presence" className="pointer-events-none absolute top-[3px] left-[3px] z-20 size-[22px]">
          <span
            data-presence={dot.name}
            data-fading={dot.fading || undefined}
            className={cn("absolute right-0 bottom-0 size-1.5 rounded-full ring-2 ring-sidebar", !dot.fading && "baba-acting")}
            style={{ color: `oklch(0.72 0.15 ${palette.get(dot.name) ?? hueOf(dot.name)})`, background: "currentColor", opacity: dot.fading ? 0 : 1, ...fade(dot.fading ? FADE_OUT : FADE_IN) }}
          />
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
          <ContextMenuItem onSelect={() => now()?.toggleEdit?.()}>
            <PencilRulerIcon aria-hidden />
            {item.editing ? "Exit edit mode" : "Edit mode"}
          </ContextMenuItem>
        )}
        {item.reload && (
          <ContextMenuItem onSelect={() => now()?.reload?.()}>
            <RefreshCwIcon aria-hidden />
            Reload surface
          </ContextMenuItem>
        )}
        {(item.toggleEdit || item.reload) && item.close && <ContextMenuSeparator />}
        {item.close && (
          <ContextMenuItem variant="destructive" onSelect={() => now()?.close?.()}>
            <XIcon aria-hidden />
            Close tab
          </ContextMenuItem>
        )}
      </ContextMenuContent>
    </ContextMenu>
  )
}, alike)

/** An opacity fade over `ms`, which still runs where motion is reduced (styles.css): it moves nothing. */
const fade = (ms: number) => ({ transition: "opacity var(--presence-fade) ease-out", "--presence-fade": `${ms}ms` }) as CSSProperties

/** A tab's icon. */
function Icon({ children }: { children: ReactNode }) {
  return (
    <span data-slot="rail-icon" className="grid size-[22px] shrink-0 place-items-center rounded-full">
      {children}
    </span>
  )
}
