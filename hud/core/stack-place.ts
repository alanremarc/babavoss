// Where the open stack lies around the avatar, so that the active entry takes the avatar's place.

export interface StackPlace {
  /** Position of the active entry among all entries. */
  index: number
  top: number
  height: number
  /** How far the list starts scrolled when it is taller than the window. */
  scroll: number
}

export function placeStack({
  count,
  index,
  center,
  room,
  row,
  gap,
  padding,
}: {
  count: number
  /** The active entry in the usual order. */
  index: number
  /** The middle of the avatar, from the top of the room. */
  center: number
  room: number
  row: number
  gap: number
  padding: number
}): StackPlace {
  const step = row + gap
  const half = row / 2 + padding
  const fits = (space: number) => Math.max(0, Math.floor((space - half + padding) / step))
  // The entries after the active one always fit. Those before it can scroll.
  const after = Math.min(fits(room - center), Math.max(count - 1 - index, count - 1 - fits(center)))
  const before = count - 1 - after
  const start = center - half - before * step
  const top = Math.max(-padding, start)
  return { index: before, top, height: center + half + after * step - top, scroll: top - start }
}

/** The stack opens to the right. It opens to the left only when there is room for it there and not on the right. */
export function opensLeft({
  start,
  handle,
  room,
  stack,
}: {
  /** The avatar's left edge, from the left of the room. */
  start: number
  /** Width of the avatar. */
  handle: number
  room: number
  /** Width of the stack. */
  stack: number
}) {
  return start + stack > room && start + handle >= stack
}

/** Entries with the active one at its place. The others keep their order. */
export function arrange<T>(entries: T[], from: number, to: number) {
  const rest = entries.filter((_, i) => i !== from)
  return [...rest.slice(0, to), entries[from]!, ...rest.slice(to)]
}
