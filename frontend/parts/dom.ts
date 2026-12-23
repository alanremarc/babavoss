// What a part asks of the page itself: whether something open owns the keys, and where options stand

import type { Spot } from "../core/keys.ts"

/** An open menu or dialog owns the keys. */
export function isOverlayOpen(): boolean {
  return document.querySelector('[role="menu"], [role="dialog"]') !== null
}

/** A menu or a dialog lies over the palette, or over the page when the palette is closed. */
export function isPaletteCovered(): boolean {
  return document.querySelector('[role="menu"], [role="dialog"]:not([data-slot="palette"])') !== null
}

export function spotsOf(options: readonly HTMLElement[]): readonly Spot[] {
  return options.map((el) => {
    const { left, top } = el.getBoundingClientRect()

    return { x: left, y: top }
  })
}
