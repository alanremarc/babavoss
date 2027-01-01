// What lies over a part that scrolls: its fade, a toolbar, titles that stay.

/** The part of the screen where the content of a pane stands clear. `scroll-padding` holds what lies over each edge. */
export function inSight(pane: Element) {
  const box = pane.getBoundingClientRect()
  const over = getComputedStyle(pane)
  const at = (side: string) => parseFloat(side) || 0
  return {
    top: box.top + at(over.scrollPaddingTop),
    bottom: box.bottom - at(over.scrollPaddingBottom),
    left: box.left + at(over.scrollPaddingLeft),
    right: box.right - at(over.scrollPaddingRight),
  }
}
/** How far to scroll, so that what goes from `start` to `end` stands between two edges. What is too long shows its start. */
export const past = (start: number, end: number, from: number, to: number) =>
  start < from ? start - from : Math.max(0, Math.min(end - to, start - from))
/** Brings what stands between two heights of the screen into sight, and moves nothing when it is. */
export function bring(pane: Element, top: number, bottom: number) {
  const sight = inSight(pane)
  pane.scrollTop += past(top, bottom, sight.top, sight.bottom)
}
