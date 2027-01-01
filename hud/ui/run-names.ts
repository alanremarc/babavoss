// Shows the rest of a cut name in a list: while the mouse rests on its row, the name runs through its place.

/** What is one line of a list. A name in it is cut by `truncate`. */
const ROW = "[data-object], [data-row], [role=treeitem], [role=option], [role^=menuitem]"
/** Milliseconds: before it starts, and at each end. */
const REST = 600
const STAY = 1200
/** Pixels in a second, slow enough to read along. */
const PACE = 50

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches
/** The tooltip of a row whose name can run. It says the name only where nothing moves, and always what the row leaves out. */
export const besideRun = (name: string, more?: string) =>
  [still() && name, more].filter(Boolean).join("\n") || undefined

interface Name {
  part: Element
  text: string | null
  /** How far it scrolls, which is negative from right to left. */
  way: number
}

/** Watches the lists of a document or a shadow root, which keeps the moves inside it to itself. It returns how to stop. */
export function runNames(root: Document | ShadowRoot = document) {
  let row: Element | undefined
  let names: Name[] = []
  let wait: ReturnType<typeof setTimeout> | undefined
  let frame = 0
  const sizes = new ResizeObserver(() => {
    measure()
    if (!names.length) halt()
  })
  function halt() {
    clearTimeout(wait)
    cancelAnimationFrame(frame)
    sizes.disconnect()
    for (const { part } of names) part.scrollLeft = 0
    names = []
  }
  function leave() {
    halt()
    row?.removeEventListener("pointerleave", leave)
    row = undefined
  }
  const rest = () => (wait = setTimeout(run, REST))
  function measure() {
    names = [...row!.querySelectorAll(".truncate")].flatMap((part) => {
      const way = part.scrollWidth - part.clientWidth
      if (way <= 1) return []
      return { part, text: part.textContent, way: getComputedStyle(part).direction === "rtl" ? -way : way }
    })
  }
  function run() {
    if (!row?.isConnected) return leave()
    if (still()) return
    measure()
    if (!names.length) return
    for (const { part } of names) sizes.observe(part)
    let start = performance.now()
    const step = (now: number) => {
      // A list can change under a mouse that stands still.
      if (!row?.isConnected) return leave()
      if (names.some(({ part, text }) => !part.isConnected || part.textContent !== text)) {
        halt()
        rest()
        return
      }
      const going = (Math.max(...names.map(({ way }) => Math.abs(way))) / PACE) * 1000
      if (now - start >= going + 2 * STAY) start = now
      const time = Math.max(0, now - start)
      const gone = time < going + STAY ? (time / 1000) * PACE : 0
      for (const { part, way } of names) part.scrollLeft = Math.sign(way) * Math.min(gone, Math.abs(way))
      frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
  }
  function over(event: Event) {
    const e = event as PointerEvent
    const next = (e.pointerType === "mouse" && e.target instanceof Element && e.target.closest(ROW)) || undefined
    if (next === row) return
    leave()
    row = next
    // Out of the page no other element tells of the mouse.
    row?.addEventListener("pointerleave", leave)
    if (row) rest()
  }
  const options = { capture: true, passive: true }
  root.addEventListener("pointerover", over, options)
  // After the window lost the focus the mouse can still be in the row that it was in, and only its next move tells.
  root.addEventListener("pointermove", over, options)
  // What is pressed is chosen, dragged or selected, and stands still for it until the mouse comes again.
  root.addEventListener("pointerdown", halt, options)
  window.addEventListener("blur", leave)
  return () => {
    leave()
    root.removeEventListener("pointerover", over, options)
    root.removeEventListener("pointermove", over, options)
    root.removeEventListener("pointerdown", halt, options)
    window.removeEventListener("blur", leave)
  }
}
