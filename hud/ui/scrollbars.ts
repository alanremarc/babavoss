// The scrollbars of a document or a shadow root: how much room they take, and when they show.

/** How long they stay after a scroll, or after the pointer left them. */
const STAY = 800

/**
 * Shows the bars of a part with `data-bars` while it scrolls and while the pointer is over them. One listener serves all
 * parts. `place` goes around everything in the root.
 */
export function followScrollbars(root: Document | ShadowRoot = document, place = document.documentElement) {
  const page = document.documentElement
  const room = measure(root === document ? document.body : place)
  // The mask of a part also covers its bars, and CSS cannot ask how wide they are.
  place.style.setProperty("--scrollbar", room + "px")
  // Bars that lie over the content come and go by themselves.
  if (!room) return
  place.style.setProperty("--thumb-idle", "transparent")

  const shown = new Map<Element, ReturnType<typeof setTimeout>>()
  let over: Element | undefined
  function show(part: Element) {
    clearTimeout(shown.get(part))
    part.setAttribute("data-bars", "")
    shown.set(
      part,
      setTimeout(() => {
        if (part === over) return
        shown.delete(part)
        part.removeAttribute("data-bars")
      }, STAY)
    )
  }
  /** Whether a part has bars. One that only cuts off its content, or hides them, has none. */
  function barred(part: Element): part is HTMLElement {
    if (part === page) return innerWidth - page.clientWidth >= room || innerHeight - page.clientHeight >= room
    if (!(part instanceof HTMLElement)) return false
    return part.offsetWidth - part.clientWidth >= room || part.offsetHeight - part.clientHeight >= room
  }
  /** Over a bar the browser names the part itself, outside the box of its content. */
  function onBar(part: Element, e: PointerEvent) {
    if (!barred(part)) return false
    const box = part === page ? { left: 0, top: 0 } : part.getBoundingClientRect()
    const [x, y] = [e.clientX - box.left - part.clientLeft, e.clientY - box.top - part.clientTop]
    return x < 0 || y < 0 || x >= part.clientWidth || y >= part.clientHeight
  }
  function aim(next?: Element) {
    if (next === over) return
    const last = over
    over = next
    if (last) show(last)
    if (next) show(next)
  }
  const options = { capture: true, passive: true }
  root.addEventListener(
    "scroll",
    (e) => {
      const part = e.target === document ? page : (e.target as Element)
      if (barred(part)) show(part)
    },
    options
  )
  root.addEventListener(
    "pointermove",
    (event) => {
      const e = event as PointerEvent
      const part = e.target as Element
      aim(e.pointerType !== "touch" && onBar(part, e) ? part : undefined)
    },
    options
  )
  // The pointer can go to another document, where nothing tells of it.
  root.addEventListener("pointerout", (e) => e.target === over && aim(), options)
}

function measure(place: HTMLElement) {
  const probe = document.createElement("div")
  probe.style.cssText = "position: absolute; visibility: hidden; overflow: scroll"
  place.append(probe)
  const room = probe.offsetWidth - probe.clientWidth
  probe.remove()
  return room
}
