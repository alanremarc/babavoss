// Pure helpers for the side rail: dragging (a pinned entry never), close successor, cycling, arrow navigation, and status marks.

/** The order with `id` put at index `to` (clamped to the ends); unchanged where `id` is not in it. */
export function moved(order: readonly string[], id: string, to: number): string[] {
  if (!order.includes(id)) return [...order]

  const rest = order.filter((item) => item !== id)

  rest.splice(Math.max(0, Math.min(to, rest.length)), 0, id)

  return rest
}

/** What a press on `id` may drag: the entries not pinned, in order, and its place among them; nothing where it is pinned. */
export function grip(entries: readonly { id: string; pinned?: boolean }[], id: string): { ids: string[]; from: number } | undefined {
  const ids = entries.filter((entry) => !entry.pinned).map((entry) => entry.id)
  const from = ids.indexOf(id)

  return from < 0 ? undefined : { ids, from }
}

/** What a drag shows: the dragged entry follows the pointer held to the span it may travel, the others shift to make room, and `to` is where it would land. */
export function dragged(rects: readonly { top: number; bottom: number }[], from: number, travel: number, span: { top: number; bottom: number }) {
  const own = rects[from]!
  const height = own.bottom - own.top
  const gap = rects[from + 1] ? rects[from + 1]!.top - own.bottom : rects[from - 1] ? own.top - rects[from - 1]!.bottom : 0
  const dy = Math.max(span.top - own.top, Math.min(span.bottom - own.bottom, travel))
  const [top, bottom] = [own.top + dy, own.bottom + dy]
  const shifts = rects.map((rect, i) =>
    i === from ? dy : i > from && bottom > (rect.top + rect.bottom) / 2 ? -(height + gap) : i < from && top < (rect.top + rect.bottom) / 2 ? height + gap : 0
  )
  const to = shifts.reduce((at, shift, i) => (i === from ? at : shift < 0 ? at + 1 : shift > 0 ? at - 1 : at), from)

  return { shifts, to }
}

/** Where focus lands when the open tab at `at` closes: the next open tab below, else the one above, else undefined. */
export function successor<T extends { at: string }>(ordered: readonly T[], at: string): string | undefined {
  const i = ordered.findIndex((tab) => tab.at === at)

  if (i < 0) return undefined

  return (ordered[i + 1] ?? ordered[i - 1])?.at
}

/** Next or previous entry from `active`, wrapping at either end. */
export function cycled(order: readonly string[], active: string, step: 1 | -1): string | undefined {
  const i = order.indexOf(active)

  if (!order.length) return undefined

  return order[(((i < 0 ? 0 : i + step) % order.length) + order.length) % order.length]
}

/** Arrow / Home / End navigation along the vertical rail. */
export function stepOf(key: string): 1 | -1 | "first" | "last" | undefined {
  if (key === "Home") return "first"
  if (key === "End") return "last"
  if (key === "ArrowDown") return 1
  if (key === "ArrowUp") return -1

  return undefined
}

/** Status dot on a tab icon: broken (red), starting (muted pulse), or busy (primary pulse). */
export const MARK = {
  broken: "size-2 bg-destructive",
  starting: "size-1.5 bg-muted-foreground animate-pulse",
  busy: "size-1.5 bg-primary animate-pulse",
}
export type Mark = keyof typeof MARK

export const markOf = ({ broken, starting, busy }: { broken?: string; starting?: boolean; busy?: boolean }): Mark | undefined =>
  broken !== undefined ? "broken" : starting ? "starting" : busy ? "busy" : undefined

export const standing = ({ broken, starting, busy }: { broken?: string; starting?: boolean; busy?: boolean }): string[] => [
  ...(broken !== undefined ? ["Broken"] : []),
  ...(starting ? ["Starting"] : []),
  ...(busy ? ["Working"] : []),
]
