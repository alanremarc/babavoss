// Pure helpers for the top tab rail: tab ordering, close successor, cycling, arrow navigation, and status marks.
export const CLOSE_CONFIRM_MS = 3000

/** Tabs in open order, oldest to newest, left to right. */
export function openOrder<T extends { n: number }>(tabs: readonly T[]): T[] {
  return [...tabs].sort((a, b) => a.n - b.n)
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
