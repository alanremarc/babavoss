// Texts in Studio: a count in words, the first sentence, whether a text matches what was typed, and what went wrong

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

export function firstSentence(text: string): string {
  const cut = /^(.+?[.!?])\s+(?=[A-Z`"“(])/.exec(text)

  return cut ? cut[1]! : text
}

/** Tells whether a text holds every word that was typed. Nothing typed matches everything. */
export function matcherOf(query: string): (text: string) => boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)

  return (text) => {
    const lower = text.toLowerCase()

    return words.every((word) => lower.includes(word))
  }
}

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}
