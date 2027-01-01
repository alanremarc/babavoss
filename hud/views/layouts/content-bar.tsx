// The one line over the work: what it is, and its controls, which fold behind a button when they do not fit.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import type { FocusEvent, KeyboardEvent, PointerEvent, ReactNode } from "react"
import { createPortal } from "react-dom"
import { Ellipsis } from "lucide-react"
import { Bias } from "../../ui/bias.ts"
import { Button } from "../../ui/button.tsx"
import { cn } from "../../ui/cn.ts"
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover.tsx"

/** What the title keeps before the controls fold, as far as it needs it. */
const TITLE = 160
/** One button alone would only give way to another one. */
const BUTTON = 40
const bar = { layout: "Bar" } as const
const icons = "[&_[data-size=icon]]:size-7 [&_[data-size=icon]_svg]:size-3.5"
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
 * The header of the open object. `title` is the way back, the name and a detail, and shrinks. The controls keep their
 * width, and all of them fold together. They are drawn once, in an element that moves between the line and the popover,
 * so that their state, their keys and what they opened stay.
 */
export function ContentBar({
  title,
  toolbar,
  actions,
  refresh,
}: {
  title: ReactNode
  toolbar?: ReactNode
  actions?: ReactNode
  refresh?: ReactNode
}) {
  const [box] = useState(() => {
    const element = document.createElement("div")
    element.style.display = "contents"
    return element
  })
  const line = useRef<HTMLDivElement>(null)
  const name = useRef<HTMLDivElement>(null)
  const home = useRef<HTMLDivElement>(null)
  const controls = useRef<HTMLDivElement>(null)
  const dots = useRef<HTMLButtonElement>(null)
  const [folded, setFolded] = useState(false)
  const [open, setOpen] = useState(false)
  const listed = folded && open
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

  function fit() {
    const room = line.current!.clientWidth
    // Out of sight there is nothing to measure, and nothing to hang a popover on.
    if (!room) return setOpen(false)
    if (!listed) needed.current = Math.ceil(controls.current!.getBoundingClientRect().width)
    // A name that only a screen reader gets takes no room.
    const named = [...name.current!.children].filter((part) => getComputedStyle(part).position !== "absolute")
    const wanted = named.reduce((sum, part) => sum + part.scrollWidth, 0)
    const next = needed.current > BUTTON && needed.current + Math.min(wanted, TITLE) > room
    if (next === folded) return
    const active = document.activeElement
    held.current = active instanceof HTMLElement && box.contains(active) ? active : undefined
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
    return () => sizes.disconnect()
  }, [])
  useLayoutEffect(() => {
    if (held.current) (folded ? dots.current : held.current)?.focus({ preventScroll: true })
    held.current = undefined
  }, [folded])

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
    const all = [...box.querySelectorAll<HTMLElement>(stops)].filter(
      (stop) => stop.tabIndex >= 0 && !stop.matches(":disabled") && stop.checkVisibility()
    )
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

  return (
    <div ref={line} className="relative mx-1.5 flex h-10 min-w-0 flex-1 items-center">
      <div ref={name} className={cn("flex h-10 min-w-0 flex-1 items-center gap-0.5", icons)}>
        {title}
      </div>
      {/* Folded and closed, the controls wait here out of sight, where they can still be measured. */}
      <div ref={inHome} className={cn("flex h-10 items-center", icons, folded && "invisible absolute top-0 right-0")} />
      {createPortal(
        <div
          ref={controls}
          className={listed ? list : "flex w-max items-center [&_[role=toolbar]]:px-1"}
          onPointerDownCapture={mark}
          onFocusCapture={(e) => {
            mark(e)
            focused.current = e.target
          }}
          onKeyDown={move}
        >
          <Bias value={bar}>
            {toolbar}
            {actions}
            {refresh}
          </Bias>
        </div>,
        box
      )}
      {folded && (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button ref={dots} variant="ghost" size="icon" hint="Controls" className="size-7 [&_svg]:size-3.5">
              <Ellipsis />
            </Button>
          </PopoverTrigger>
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
    </div>
  )
}
