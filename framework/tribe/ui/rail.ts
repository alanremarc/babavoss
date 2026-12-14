// Pure helpers for the top tab rail: tab ordering (open order, then the person's saved order), dragging, close successor, cycling, arrow navigation, and status marks.

/** Tabs in open order, oldest to newest, left to right. */
export function openOrder<T extends { n: number }>(tabs: readonly T[]): T[] {
  return [...tabs].sort((a, b) => a.n - b.n)
}

/** The saved tab order read from its preference: a JSON list of tab addresses; anything else reads as empty. */
export function savedOrder(raw: string): string[] {
  try {
    const list: unknown = JSON.parse(raw)

    return Array.isArray(list) ? list.filter((item): item is string => typeof item === "string") : []
  } catch {
    return []
  }
}

/** Tabs (given in open order) with those whose address is saved first, in the saved order, and the rest after in open order. */
export function arranged<T extends { at: string }>(tabs: readonly T[], saved: readonly string[]): T[] {
  const first = saved.flatMap((at) => tabs.filter((tab) => tab.at === at).slice(0, 1))

  return [...first, ...tabs.filter((tab) => !first.includes(tab))]
}

/** The order with `id` put at index `to` (clamped to the ends); unchanged where `id` is not in it. */
export function moved(order: readonly string[], id: string, to: number): string[] {
  if (!order.includes(id)) return [...order]

  const rest = order.filter((item) => item !== id)

  rest.splice(Math.max(0, Math.min(to, rest.length)), 0, id)

  return rest
}

/** What a drag shows: the dragged tab follows the pointer held to the span it may travel, the others shift to make room, and `to` is where it would land. */
export function dragged(rects: readonly { left: number; right: number }[], from: number, travel: number, span: { left: number; right: number }) {
  const own = rects[from]!
  const width = own.right - own.left
  const gap = rects[from + 1] ? rects[from + 1]!.left - own.right : rects[from - 1] ? own.left - rects[from - 1]!.right : 0
  const dx = Math.max(span.left - own.left, Math.min(span.right - own.right, travel))
  const [left, right] = [own.left + dx, own.right + dx]
  const shifts = rects.map((rect, i) =>
    i === from ? dx : i > from && right > (rect.left + rect.right) / 2 ? -(width + gap) : i < from && left < (rect.left + rect.right) / 2 ? width + gap : 0
  )
  const to = shifts.reduce((at, shift, i) => (i === from ? at : shift < 0 ? at + 1 : shift > 0 ? at - 1 : at), from)

  return { shifts, to }
}

/** Where focus lands when the tab at `at` closes: next tab to the right, else to the left, else undefined. */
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

/** Arrow / Home / End navigation along the horizontal tab strip. */
export function stepOf(key: string): 1 | -1 | "first" | "last" | undefined {
  if (key === "Home") return "first"
  if (key === "End") return "last"
  if (key === "ArrowRight") return 1
  if (key === "ArrowLeft") return -1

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
