// Keys and clicks: the key of the palette, where an arrow key leads among options on the page, and whether a click asks for another tab

/** Where an option stands on the page. */
export interface Spot {
  readonly x: number
  readonly y: number
}

type StepKey = "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight"

export function isStepKey(key: string): key is StepKey {
  return key === "ArrowUp" || key === "ArrowDown" || key === "ArrowLeft" || key === "ArrowRight"
}

/** Two options within this distance stand on one line. */
const SAME_LINE = 4

/**
 * The option an arrow key leads to, over full-width rows and rows of several options alike. Up and down go around the
 * ends and keep to the nearest column; left and right stay on their line.
 */
export function stepOption(spots: readonly Spot[], current: number, key: StepKey): number {
  const from = spots[current]
  if (!from) {
    return spots.length > 0 ? 0 : -1
  }
  const sameLine = (a: Spot, b: Spot): boolean => Math.abs(a.y - b.y) < SAME_LINE
  if (key === "ArrowLeft" || key === "ArrowRight") {
    const next = current + (key === "ArrowLeft" ? -1 : 1)
    const to = spots[next]

    return to && sameLine(from, to) ? next : current
  }
  const lines: Spot[] = []
  for (const spot of spots) {
    if (!lines.some((line) => sameLine(line, spot))) {
      lines.push(spot)
    }
  }
  const line = lines.findIndex((l) => sameLine(l, from))
  const target = lines[(line + (key === "ArrowUp" ? -1 : 1) + lines.length) % lines.length]!
  let best = current
  let distance = Infinity
  spots.forEach((spot, i) => {
    if (sameLine(spot, target) && Math.abs(spot.x - from.x) < distance) {
      best = i
      distance = Math.abs(spot.x - from.x)
    }
  })

  return best
}

/** A click with a modifier key belongs to the browser: it opens a link in another tab or window. */
export function isModified(e: { readonly metaKey: boolean; readonly ctrlKey: boolean; readonly shiftKey: boolean; readonly altKey: boolean }): boolean {
  return e.metaKey || e.ctrlKey || e.shiftKey || e.altKey
}

/** Ctrl K or ⌘ K. On a layout without Latin letters the key is known by where it stands. */
export function isPaletteKey(e: Pick<KeyboardEvent, "key" | "code" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">): boolean {
  const key = e.key.toLowerCase()
  const isK = key === "k" || (e.code === "KeyK" && !/^[a-z]$/.test(key))

  return isK && e.ctrlKey !== e.metaKey && !e.altKey && !e.shiftKey
}

/** The baba whose screen passed the palette's key on. Null for a message that says anything else. */
export function paletteAskedIn(message: unknown): string | null {
  if (!message || typeof message !== "object") {
    return null
  }
  const { type, babaId } = message as { readonly type?: unknown; readonly babaId?: unknown }

  return type === "baba:palette" && typeof babaId === "string" && babaId ? babaId : null
}
