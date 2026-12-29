// Expose only the edges that have more content, including after filtering or resizing.
import { useLayoutEffect, type RefObject } from "react"

export function useScrollFade(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const pane = ref.current
    if (!pane) return
    const update = () => {
      const remaining = pane.scrollHeight - pane.clientHeight - pane.scrollTop
      pane.toggleAttribute("data-fade-top", pane.scrollTop > 1)
      pane.toggleAttribute("data-fade-bottom", remaining > 1)
    }
    const observer = new ResizeObserver(update)
    observer.observe(pane)
    if (pane.firstElementChild) observer.observe(pane.firstElementChild)
    pane.addEventListener("scroll", update, { passive: true })
    update()
    return () => {
      observer.disconnect()
      pane.removeEventListener("scroll", update)
    }
  }, [ref])
}
