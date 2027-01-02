// Look into a picture or a diagram: the wheel zooms towards the pointer, a drag moves it, a double click goes in and out.
import { useEffect, useRef, useState } from "react"
import type { PointerEvent } from "react"

const start = { scale: 1, x: 0, y: 0 }
type View = typeof start
export const most = 8

/** Whether the wheel has something to scroll here. */
function scrolls(el: HTMLElement | null): boolean {
  if (!el) return false
  const page = el === document.documentElement
  const over = el.scrollHeight > el.clientHeight && (page || /auto|scroll/.test(getComputedStyle(el).overflowY))
  return over || scrolls(el.parentElement)
}

/** `inPage` leaves the wheel to a page that scrolls. A pinch, and the wheel with Ctrl, zoom everywhere. */
export function useZoom({ inPage = false } = {}) {
  const place = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number }>(undefined)
  const [view, setView] = useState(start)
  /** Some of it always stays in the place. */
  function within({ scale, x, y }: View): View {
    if (scale === 1) return start
    const { clientWidth, clientHeight } = place.current!
    const held = (at: number, size: number) =>
      Math.min(Math.max(at, (-size * (scale - 1)) / 2), (size * (scale - 1)) / 2)
    return { scale, x: held(x, clientWidth), y: held(y, clientHeight) }
  }
  /** Keeps the point at (x, y) where it is, counted from the middle. */
  const zoom = (by: number, x = 0, y = 0) =>
    setView((v) => {
      const scale = Math.min(most, Math.max(1, v.scale * by))
      return within({ scale, x: x - ((x - v.x) * scale) / v.scale, y: y - ((y - v.y) * scale) / v.scale })
    })
  function middle(e: { clientX: number; clientY: number }) {
    const box = place.current!.getBoundingClientRect()
    return [e.clientX - box.left - box.width / 2, e.clientY - box.top - box.height / 2] as const
  }
  // React listens to the wheel in a way that cannot keep the page from scrolling.
  useEffect(() => {
    const box = place.current!
    const turn = (e: WheelEvent) => {
      if (inPage && !e.ctrlKey && scrolls(box)) return
      e.preventDefault()
      zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)), ...middle(e))
    }
    box.addEventListener("wheel", turn, { passive: false })
    return () => box.removeEventListener("wheel", turn)
  }, [inPage])
  const zoomed = view.scale > 1
  const bind = {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      if (e.button || !zoomed) return
      drag.current = { x: e.clientX - view.x, y: e.clientY - view.y }
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      const from = drag.current
      if (from) setView((v) => within({ ...v, x: e.clientX - from.x, y: e.clientY - from.y }))
    },
    onLostPointerCapture: () => (drag.current = undefined),
    onDoubleClick: (e: { clientX: number; clientY: number }) => zoom(zoomed ? 0 : 2.5, ...middle(e)),
  }
  return {
    place,
    view: { ...view, transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` },
    zoomed,
    zoom,
    whole: () => setView(start),
    bind,
  }
}
