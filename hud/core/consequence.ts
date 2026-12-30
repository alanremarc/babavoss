// What an action leads to: the words at the end of its row, and the question before it.
import type { Consequence } from "../contracts/tools.ts"

// The most serious comes first, as on the command line.
const words: readonly [keyof Consequence, string][] = [
  ["destroys", "for good"],
  ["reaches", "reaches others"],
  ["costs", "costs"],
]
const kinds = (consequence: Consequence = {}) => words.filter(([kind]) => consequence[kind])

/** The mark of an action, such as "costs". Empty when there is nothing to know first. */
export const markOf = (consequence?: Consequence) =>
  kinds(consequence)
    .map(([, word]) => word)
    .join(", ")

/** What the action asks first. The baba's own words go before those of the tool. */
export function questionOf<Q extends { title?: string; detail?: unknown }>(
  name: string,
  confirm?: Q,
  consequence?: Consequence
) {
  const sentences = kinds(consequence).map(([kind]) => consequence![kind])
  if (!confirm && !sentences.length) return
  return {
    title: confirm?.title ?? name + "?",
    detail: (confirm?.detail ?? (sentences.join(" ") || undefined)) as Q["detail"],
  }
}
