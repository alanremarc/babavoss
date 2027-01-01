// One line of controls after a title or a search. They fold behind a button when they do not fit.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import type { FocusEvent, KeyboardEvent, PointerEvent, ReactNode } from "react"
import { createPortal } from "react-dom"
import { Ellipsis } from "lucide-react"
import { Bias } from "./bias.ts"
import { Button } from "./button.tsx"
import { cn } from "./cn.ts"
import { Popover, PopoverContent, PopoverTrigger } from "./popover.tsx"

/** What the title keeps before the controls fold, as far as it needs it. */
const TITLE = 160
/** The same for a search: its icon, its cross and a short word. */
const SEARCH = 104
/** One button alone would only give way to another one. */
const BUTTON = 40
const bar = { layout: "Bar" } as const
const icons = "[&_[data-size=icon]]:size-(--tool) [&_[data-size=icon]_svg]:size-3.5"
/** Folded, every control has a row of its own, and a button with only an icon says its name. */
const list = cn(
  "flex flex-col items-stretch gap-0.5",
  "[&_[role=toolbar]]:h-auto! [&_[role=toolbar]]:flex-col! [&_[role=toolbar]]:items-stretch! [&_[role=toolbar]]:gap-0.5! [&_[role=toolbar]]:overflow-visible! [&_[role=toolbar]]:p-0!",
  "[&_[role=separator]]:mx-2.5! [&_[role=separator]]:my-1! [&_[role=separator]]:h-px! [&_[role=separator]]:w-auto!",
  "[&_button[data-variant]]:h-7! [&_button[data-variant]]:grow [&_button[data-variant]]:justify-start! [&_button[data-variant]]:gap-2! [&_button[data-variant]]:px-2.5! pointer-coarse:[&_button[data-variant]]:h-10!",
  "[&_button[data-size^=icon]]:w-auto! [&_button[data-size^=icon]]:text-foreground [&_button[data-size^=icon]]:after:content-[attr(aria-label)] [&_button[data-size^=icon]_svg]:size-3.5!"
)
const stops = "button, a[href], input, select, textarea, [tabindex]"

/**
 * `title` shrinks, and `search` takes the room that is left. The controls keep their width, and all of them fold
 * together. They are drawn once, in an element that moves between the line and the popover, so that their state, their
 * keys and what they opened stay.
 */
export function FoldBar({
  title,
  search,
  toolbar,
  actions,
  refresh,
  pinned = false,
  place,
  onFold,
  hidden = false,
  onHand,
  className,
}: {
  title?: ReactNode
  search?: ReactNode
  toolbar?: ReactNode
  actions?: ReactNode
  refresh?: ReactNode
  /** Folds the toolbar only. */
  pinned?: boolean
  /** Where the button stands once everything is folded, and nothing is left here. Without one it stands in the line. */
  place?: { element: HTMLElement | null }
  /** Whether everything is folded into that place. */
  onFold?: (folded: boolean) => void
  /** Whether the line is out of sight. It still says whether its controls would fit. */
  hidden?: boolean
  /** The controls leave `place` with the focus for a line that is out of sight, so the focus has to go elsewhere. */
  onHand?: () => void
  /** The surface. It is out of sight while everything is folded into `place`. */
  className?: string
}) {
  const [box] = useState(() => {
    const element = document.createElement("div")
    element.style.display = "contents"
    return element
  })
  const line = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const name = useRef<HTMLDivElement>(null)
  const end = useRef<HTMLDivElement>(null)
  const home = useRef<HTMLDivElement>(null)
  const controls = useRef<HTMLDivElement>(null)
  const dots = useRef<HTMLButtonElement>(null)
  const [folded, setFolded] = useState(false)
  const [open, setOpen] = useState(false)
  const listed = folded && open
  const lead = search || title
  const away = folded && !lead && !pinned && !!place
  /** Their width in the line. In the popover they have another one. */
  const needed = useRef(0)
  /** The control that had the focus when the controls folded or came back. */
  const held = useRef<HTMLElement>(undefined)
  const inHome = useCallback(
    (place: HTMLDivElement | null) => {
      home.current = place
      place?.append(box)
    },
    [box]
  )
  const inPopover = useCallback((place: HTMLDivElement | null) => (place ?? home.current)?.append(box), [box])

  /** Where the keyboard can stop among them. */
  const reachable = () =>
    [...box.querySelectorAll<HTMLElement>(stops)].filter(
      (stop) => stop.tabIndex >= 0 && !stop.matches(":disabled") && stop.checkVisibility()
    )
  function fit() {
    const whole = line.current!.getBoundingClientRect().width
    // Out of sight there is nothing to measure, and nothing to hang a popover on.
    if (!whole) return setOpen(false)
    if (!listed) needed.current = controls.current!.getBoundingClientRect().width
    const look = getComputedStyle(frame.current!)
    const edges = [look.paddingLeft, look.paddingRight, look.borderLeftWidth, look.borderRightWidth]
    const room = edges.reduce((left, edge) => left - parseFloat(edge), whole) - (end.current?.offsetWidth ?? 0)
    // A name that only a screen reader gets takes no room.
    const named = [...(name.current?.children ?? [])].filter((part) => getComputedStyle(part).position !== "absolute")
    const wanted = named.reduce((sum, part) => sum + part.scrollWidth, 0)
    const kept = search ? SEARCH : Math.min(wanted, TITLE)
    const next = needed.current > BUTTON && needed.current + kept > room + 0.5
    if (next === folded) return
    const active = document.activeElement
    const inside = active instanceof HTMLElement && box.contains(active)
    if (folded && hidden) {
      // That also closes what the controls opened.
      if (inside || active === dots.current || active === focused.current) onHand?.()
    }
    // The button goes away with the focus, so the first control takes it.
    else if (folded && active === dots.current) held.current = reachable()[0]
    else held.current = inside ? active : undefined
    setFolded(next)
    setOpen(false)
  }
  const latest = useRef(fit)
  useLayoutEffect(() => {
    latest.current = fit
    fit()
  })
  useLayoutEffect(() => {
    const sizes = new ResizeObserver(() => latest.current())
    sizes.observe(line.current!)
    sizes.observe(controls.current!)
    if (end.current) sizes.observe(end.current)
    return () => sizes.disconnect()
  }, [pinned])
  useLayoutEffect(() => onFold?.(away), [away])
  useLayoutEffect(() => {
    // The place for the button comes a moment after the fold.
    const next = held.current && (folded ? dots.current : held.current)
    if (!next) return
    next.focus({ preventScroll: true })
    held.current = undefined
  })

  // The popover does not know the controls as its own, nor the menus and settings that they open.
  const own = useRef<Event>(undefined)
  const mark = (e: PointerEvent | FocusEvent) => void (own.current = e.nativeEvent)
  /** What had the focus last among the controls and in what they opened. */
  const focused = useRef<EventTarget>(undefined)
  // Settings can be open while their button is folded away. Escape then has no button to give the focus back to.
  useEffect(() => {
    if (!folded || open) return
    let timer: ReturnType<typeof setTimeout>
    function leave(e: globalThis.KeyboardEvent) {
      if (e.key !== "Escape" || document.activeElement !== focused.current) return
      clearTimeout(timer)
      timer = setTimeout(() => document.activeElement === document.body && dots.current?.focus({ preventScroll: true }))
    }
    window.addEventListener("keydown", leave, true)
    return () => {
      clearTimeout(timer)
      window.removeEventListener("keydown", leave, true)
    }
  }, [folded, open])
  function move(e: KeyboardEvent) {
    const active = e.target as HTMLElement
    if (!listed || !box.contains(active)) return
    // The tooltip of the control that has the focus would take the first press for itself.
    if (e.key === "Escape") return setOpen(false)
    if (e.defaultPrevented) return
    const all = reachable()
    const at = all.findLastIndex((stop) => stop.contains(active))
    let next: HTMLElement | undefined
    if (e.key === "Tab") {
      // Within the list the browser goes on by itself. A group of choices counts as one stop.
      if (e.shiftKey && all[0]?.contains(active)) next = all.at(-1)
      else if (!e.shiftKey && at === all.length - 1) next = all[0]
    } else if (!active.matches("input, select, textarea, [contenteditable=true]")) {
      if (e.key === "ArrowDown") next = all[(at + 1) % all.length]
      else if (e.key === "ArrowUp") next = all.at(at - 1)
    }
    if (!next) return
    e.preventDefault()
    next.focus()
  }

  const button = (
    <PopoverTrigger asChild>
      <Button ref={dots} variant="ghost" size="icon" hint="Controls" className="size-7 [&_svg]:size-3.5">
        <Ellipsis />
      </Button>
    </PopoverTrigger>
  )
  const last = (
    <>
      {actions}
      {refresh}
    </>
  )
  return (
    <div ref={line} className="pointer-events-none h-full min-w-0 flex-1">
      <div
        ref={frame}
        className={cn(
          "pointer-events-auto relative flex h-full items-center",
          icons,
          // The room between controls, and how far a toolbar reaches past its own. It needs some for the focus outline.
          "[--between:0px] [--past:0px]",
          folded && !lead && "ml-auto w-fit",
          className,
          away && "invisible"
        )}
      >
        {lead && (
          <div ref={name} className="flex h-full min-w-0 flex-1 items-center gap-0.5">
            {lead}
          </div>
        )}
        {/* Folded and closed, the controls wait here out of sight, where they can still be measured. */}
        <div
          ref={inHome}
          className={cn(
            "flex h-full items-center",
            folded ? "invisible absolute top-0 right-0" : !lead && "min-w-0 flex-1"
          )}
        />
        {createPortal(
          <div
            ref={controls}
            className={
              listed
                ? list
                : cn(
                    "flex w-max items-center gap-(--between) [&_[role=toolbar]]:-mx-(--past) [&_[role=toolbar]]:px-1",
                    !!lead && "ps-(--between) empty:hidden",
                    // Alone in the line they take all of it, with the actions at its end.
                    !lead && !folded && "w-auto min-w-max grow [&>[role=toolbar]]:grow"
                  )
            }
            onPointerDownCapture={mark}
            onFocusCapture={(e) => {
              mark(e)
              focused.current = e.target
            }}
            onKeyDown={move}
          >
            <Bias value={bar}>
              {toolbar}
              {!pinned && (
                <div className={listed ? "contents" : "ml-auto flex items-center gap-(--between) empty:hidden"}>
                  {last}
                </div>
              )}
            </Bias>
          </div>,
          box
        )}
        {folded && (
          <Popover open={open} onOpenChange={setOpen}>
            {!away ? button : place.element && createPortal(button, place.element)}
            <PopoverContent
              align="end"
              collisionPadding={8}
              aria-label="Controls"
              onInteractOutside={(e) => e.detail.originalEvent === own.current && e.preventDefault()}
              className="max-h-(--radix-popover-content-available-height) w-fit max-w-(--radix-popover-content-available-width) min-w-44 gap-0 overflow-auto p-1"
            >
              <div ref={inPopover} />
            </PopoverContent>
          </Popover>
        )}
        {pinned && (
          <div ref={end} className="flex shrink-0 items-center gap-(--between) ps-(--between) empty:hidden">
            <Bias value={bar}>{last}</Bias>
          </div>
        )}
      </div>
    </div>
  )
}
