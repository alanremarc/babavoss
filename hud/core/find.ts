// Finds words in the lines of a text.

export interface Hit {
  /** Counts from 0. */
  line: number
  from: number
  to: number
}
/** More are not worth going through one by one. */
export const MOST_HITS = 5000

export function findIn(lines: readonly string[], words: string, exact = false): Hit[] {
  if (!words) return []
  const hits: Hit[] = []
  // Another case can have another length, so lines are compared by a pattern and not in small letters.
  const pattern = new RegExp(words.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"), exact ? "gu" : "giu")
  for (let line = 0; line < lines.length; line++)
    for (const match of lines[line]!.matchAll(pattern)) {
      hits.push({ line, from: match.index, to: match.index + match[0].length })
      if (hits.length === MOST_HITS) return hits
    }
  return hits
}
