// Which actions a search finds, and in which order.

const words = (text: string) =>
  text
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean)

/** Every typed word starts or stands in the name. Names that begin with what was typed come first, then those with a word that does. */
export function findActions<T extends { name: string }>(actions: readonly T[], query: string): T[] {
  const typed = words(query)
  if (!typed.length) return [...actions]
  function rank({ name }: T) {
    const of = words(name)
    if (!typed.every((word) => of.some((part) => part.includes(word)))) return 3
    if (name.toLowerCase().startsWith(query.trim().toLowerCase())) return 0
    return typed.every((word) => of.some((part) => part.startsWith(word))) ? 1 : 2
  }
  return actions
    .map((action) => ({ action, rank: rank(action) }))
    .filter((found) => found.rank < 3)
    .sort((a, b) => a.rank - b.rank)
    .map((found) => found.action)
}
