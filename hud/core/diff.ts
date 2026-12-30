// Read a unified diff into numbered lines, so that a part can draw it without knowing the format.

export interface DiffLine {
  kind: "added" | "removed" | "same" | "hunk"
  /** The line in the new file, or in the old one when it was removed. A hunk has none. */
  line?: number
  text: string
}

const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/

/** Takes one file. What stands before the first hunk names the file, which the screen already does. */
export function diffLines(text: string): DiffLine[] {
  const lines: DiffLine[] = []
  let [before, after] = [0, 0]
  for (const raw of text.replace(/\n$/, "").split("\n")) {
    const start = hunk.exec(raw)
    if (start) {
      before = Number(start[1])
      after = Number(start[2])
      lines.push({ kind: "hunk", text: start[3]! })
      continue
    }
    // A note such as "No newline at end of file" belongs to neither side.
    if (!lines.length || raw.startsWith("\\")) continue
    const said = raw.slice(1)
    if (raw.startsWith("+")) lines.push({ kind: "added", line: after++, text: said })
    else if (raw.startsWith("-")) lines.push({ kind: "removed", line: before++, text: said })
    else {
      lines.push({ kind: "same", line: after++, text: said })
      before++
    }
  }
  return lines
}
