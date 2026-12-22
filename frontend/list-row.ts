// The shared look and keyboard steps of Studio's lists: the home picker and the home page

/** One dense row: an icon column, then text. */
export const ROW = "flex h-7 min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-[5px] px-2 text-left text-body outline-none"
export const ROW_ICON = "grid size-4.5 shrink-0 place-items-center text-muted-foreground [&_svg]:size-3.5"
export const HIGHLIGHT = "bg-foreground/[0.07]"

/** Where an option stands on the page. */
export interface Spot {
  readonly x: number
  readonly y: number
}

export type StepKey = "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight"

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
