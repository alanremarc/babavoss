// Keys and clicks: which key opens the palette, how it is written, and which clicks belong to the browser

export interface KeyPress {
  readonly key: string
  readonly code: string
  readonly metaKey: boolean
  readonly ctrlKey: boolean
  readonly shiftKey: boolean
  readonly altKey: boolean
}

/** `Ctrl+K` or `⌘K`. On a layout without Latin letters the key is known by where it stands. */
export function isPaletteKey(press: KeyPress): boolean {
  const key = press.key.toLowerCase()
  const isK = key === "k" || (press.code === "KeyK" && !/^[a-z]$/.test(key))

  return isK && press.ctrlKey !== press.metaKey && !press.altKey && !press.shiftKey
}

export function paletteShortcut(isApple: boolean): string {
  return isApple ? "⌘K" : "Ctrl+K"
}

/** A click with a modifier key opens a link in another tab or window. */
export function isModifiedClick(click: Omit<KeyPress, "key" | "code">): boolean {
  return click.metaKey || click.ctrlKey || click.shiftKey || click.altKey
}

/** What a screen posts to the HUD when the palette key is pressed inside its frame. */
export const PALETTE_MESSAGE = "babavoss:palette"

export function isPaletteMessage(data: unknown): boolean {
  return typeof data === "object" && data !== null && "type" in data && data.type === PALETTE_MESSAGE
}
