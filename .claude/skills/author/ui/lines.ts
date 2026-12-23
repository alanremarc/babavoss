// Which lines of a text stayed, went, or came, against the text it was

export interface Line {
  readonly kind: "same" | "gone" | "came"
  readonly text: string
}

/** A line diff by the longest common run of lines. Sections are short, so the whole table is fine. */
export function diffLines(was: string, now: string): Line[] {
  const a = was === "" ? [] : was.split("\n")
  const b = now === "" ? [] : now.split("\n")
  const common: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))

  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      common[i]![j] = a[i] === b[j] ? common[i + 1]![j + 1]! + 1 : Math.max(common[i + 1]![j]!, common[i]![j + 1]!)
    }
  }
  const lines: Line[] = []
  let i = 0
  let j = 0

  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      lines.push({ kind: "same", text: a[i]! })
      i += 1
      j += 1
    } else if (common[i + 1]![j]! >= common[i]![j + 1]!) {
      lines.push({ kind: "gone", text: a[i]! })
      i += 1
    } else {
      lines.push({ kind: "came", text: b[j]! })
      j += 1
    }
  }
  for (; i < a.length; i += 1) lines.push({ kind: "gone", text: a[i]! })
  for (; j < b.length; j += 1) lines.push({ kind: "came", text: b[j]! })

  return lines
}
