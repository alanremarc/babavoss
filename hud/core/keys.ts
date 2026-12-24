// Keys, clicks, and screen messages: which key opens the palette, which clicks belong to the browser, and what a screen posts to the HUD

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

/** What a screen posts to the HUD when the daemon no longer takes its token, so that the HUD loads the screen anew. */
export const RELOAD_SCREEN_MESSAGE = "babavoss:reload-screen"

const isMessageOf = (type: string, data: unknown): boolean =>
  typeof data === "object" && data !== null && "type" in data && data.type === type

export function isPaletteMessage(data: unknown): boolean {
  return isMessageOf(PALETTE_MESSAGE, data)
}

export function isReloadScreenMessage(data: unknown): boolean {
  return isMessageOf(RELOAD_SCREEN_MESSAGE, data)
}
