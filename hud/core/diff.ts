// Read a unified diff into numbered lines, so that a part can draw it without knowing the format.

export interface DiffLine {
  kind: "added" | "removed" | "same" | "hunk"
  /** The line in the old file. An added one has none. */
  before?: number
  /** The line in the new file. A removed one has none. */
  after?: number
  text: string
  /** What differs from its counterpart on the other side, from one character to another. */
  changed?: readonly [number, number]
  /** Lines of the new file that a hunk leaves out before it, from the first to the last. */
  gap?: readonly [number, number]
}

const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/

/** Takes one file. What stands before the first hunk names the file, which the screen already does. */
export function diffLines(text: string): DiffLine[] {
  const lines: DiffLine[] = []
  let [before, after] = [1, 1]
  for (const raw of text.replace(/\n$/, "").split("\n")) {
    const start = hunk.exec(raw)
    if (start) {
      const from = after
      // A side without lines names the line before it.
      before = Number(start[1]) + Number(start[2] === "0")
      after = Number(start[3]) + Number(start[4] === "0")
      lines.push({ kind: "hunk", text: start[5]!, ...(after > from && { gap: [from, after - 1] as const }) })
      continue
    }
    // A note such as "No newline at end of file" belongs to neither side.
    if (!lines.length || raw.startsWith("\\")) continue
    const said = raw.slice(1)
    if (raw.startsWith("+")) lines.push({ kind: "added", after: after++, text: said })
    else if (raw.startsWith("-")) lines.push({ kind: "removed", before: before++, text: said })
    else lines.push({ kind: "same", before: before++, after: after++, text: said })
  }
  markChanges(lines)
  return lines
}

/** How far below a removed line its counterpart is looked for. */
const reach = 20
/** A removed line and the added one that took its place say which words changed. */
function markChanges(lines: DiffLine[]) {
  for (let i = 0; i < lines.length; i++) {
    if (lines[i]!.kind !== "removed") continue
    let added = i
    while (lines[added]?.kind === "removed") added++
    // Both sides keep their order, so the search goes on below the last counterpart.
    let next = added
    for (const was of lines.slice(i, added))
      for (let at = next; at < next + reach && lines[at]?.kind === "added"; at++) {
        const now = lines[at]!
        const ranges = changedWords(was.text, now.text)
        if (!ranges) continue
        ;[was.changed, now.changed] = ranges
        next = at + 1
        break
      }
    i = added - 1
  }
}

const words = /[\p{L}\p{N}_]+|\s+|./gu
/** The part between the words that both lines start with and the words that both end with. */
function changedWords(was: string, now: string) {
  const [a, b] = [was.match(words) ?? [], now.match(words) ?? []]
  let start = 0
  while (start < Math.min(a.length, b.length) && a[start] === b[start]) start++
  let end = 0
  while (end < Math.min(a.length, b.length) - start && a.at(-1 - end) === b.at(-1 - end)) end++
  const length = (parts: readonly string[]) => parts.join("").length
  const same = length(a.slice(0, start)) + (end ? length(a.slice(-end)) : 0)
  // Lines with little in common are two different lines.
  if (same * 3 < Math.max(was.length, now.length)) return undefined
  const range = (parts: string[]) =>
    [length(parts.slice(0, start)), length(parts.slice(0, parts.length - end))] as const
  return [range(a), range(b)] as const
}
