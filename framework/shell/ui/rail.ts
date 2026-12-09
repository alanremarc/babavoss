// The horizontal rail's order and keys, worked out without a page: tabs in open order with Home (+) at the end;
// where the person lands when the active tab closes; arrow/Home/End navigation along the strip; and a tab's broken mark.
export const CLOSE_CONFIRM_MS = 3000
export const ACTION_BUBBLE_MS = 1000

/** The latest agent action on a tab, with a monotonic sequence number so repeated actions re-trigger the 1s bubble. */
export type TabAction = { name: string; seq: number }

/** The tabs in open order, oldest to newest, left to right. */
export function openOrder<T extends { n: number }>(tabs: readonly T[]): T[] {
  return [...tabs].sort((a, b) => a.n - b.n)
}

/** The tabs newest first, by their number, which grows with each one opened. */
export function newestFirst<T extends { n: number }>(tabs: readonly T[]): T[] {
  return [...tabs].sort((a, b) => b.n - a.n)
}

/** Where the person lands when the tab at `at` closes: the next tab to the right, else to the left, else nowhere. */
export function successor<T extends { at: string }>(ordered: readonly T[], at: string): string | undefined {
  const i = ordered.findIndex((tab) => tab.at === at)

  if (i < 0) return undefined

  return (ordered[i + 1] ?? ordered[i - 1])?.at
}

/** Where the next or previous entry is from `active`, along `order`: one step, round from either end. */
export function cycled(order: readonly string[], active: string, step: 1 | -1): string | undefined {
  const i = order.indexOf(active)

  if (!order.length) return undefined

  return order[(((i < 0 ? 0 : i + step) % order.length) + order.length) % order.length]
}

/** The rail's entries left to right: the open tabs in order, then the Home (+) button. */
export function onScreen<T>(tabs: readonly T[], home: T): T[] {
  return [...tabs, home]
}

/** What a key does on the horizontal rail: Left/Right step along it, Home/End jump to either end. */
export function stepOf(key: string): 1 | -1 | "first" | "last" | undefined {
  if (key === "Home") return "first"
  if (key === "End") return "last"
  if (key === "ArrowRight") return 1
  if (key === "ArrowLeft") return -1

  return undefined
}

/** A tab's state mark on its icon: broken (red), starting (muted pulse), or busy (primary pulse). */
export const MARK = {
  broken: "size-2 bg-destructive",
  starting: "size-1.5 bg-muted-foreground animate-pulse",
  busy: "size-1.5 bg-primary animate-pulse",
}
export type Mark = keyof typeof MARK

/** A tab's mark: broken > starting > busy > none. */
export const markOf = ({ broken, starting, busy }: { broken?: string; starting?: boolean; busy?: boolean }): Mark | undefined =>
  broken !== undefined ? "broken" : starting ? "starting" : busy ? "busy" : undefined

/** Why a tab is marked, for its tooltip and accessible label. */
export const standing = ({ broken, starting, busy }: { broken?: string; starting?: boolean; busy?: boolean }): string[] => [
  ...(broken !== undefined ? ["Broken"] : []),
  ...(starting ? ["Starting"] : []),
  ...(busy ? ["Working"] : []),
]
