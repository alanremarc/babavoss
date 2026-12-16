// The rows one file's diff is drawn as, pure: a hunk's head, or the lines it skipped once opened; the tokens that differ
// between a removed line and its added twin; a highlighted line with those tokens marked; and each row's height once a
// long line wraps under itself, so the page can draw only what is on screen. And a file's path at a line, as a
// review's link to a finding names it, and a path escaped into a route and back.
import type { Line } from "../src/git.ts"

/** A row of the diff: a line kept, added or removed (a skipped line shown is one kept), or a hunk's head with how many lines it skips. */
export type Row = { k: Line["k"]; a: number; b: number; t: string; hunk?: number; skips?: number; marks?: [number, number][] }

/** Past this many token pairs a line pair is not compared: the change is too large for marks to help. */
const PAIRS = 40_000
/** A pair of lines shares at least this much, by tokens, before its differences are marked; less, and the lines are not twins. */
const ALIKE = 0.5

const tokens = (text: string) => text.match(/\w+|\s+|[^\w\s]/g) ?? []

/** The character ranges of each of two lines that the other does not share, by tokens; undefined where the two are not alike. */
export const differ = (was: string, now: string): { was: [number, number][]; now: [number, number][] } | undefined => {
  const a = tokens(was)
  const b = tokens(now)

  if (a.length * b.length > PAIRS || !a.length || !b.length) return undefined

  // The longest run of tokens both share, in order: a table of the longest from each pair of positions to the end.
  const longest = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1))

  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) longest[i]![j] = a[i] === b[j] ? longest[i + 1]![j + 1]! + 1 : Math.max(longest[i + 1]![j]!, longest[i]![j + 1]!)

  const shared = longest[0]![0]!

  if ((2 * shared) / (a.length + b.length) < ALIKE) return undefined

  const keepA = new Set<number>()
  const keepB = new Set<number>()

  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] === b[j]) {
      keepA.add(i++)
      keepB.add(j++)
    } else if (longest[i + 1]![j]! >= longest[i]![j + 1]!) i++
    else j++
  }

  const ranges = (list: string[], keep: Set<number>) => {
    const out: [number, number][] = []
    let at = 0

    list.forEach((token, i) => {
      const end = at + token.length

      if (!keep.has(i)) {
        const last = out.at(-1)

        if (last && last[1] === at) last[1] = end
        else out.push([at, end])
      }
      at = end
    })

    return out
  }

  return { was: ranges(a, keepA), now: ranges(b, keepB) }
}

/**
 * A file's lines as rows. A hunk's head says how many lines it skips; an opened hunk shows them in its place, read from
 * the text after (else before). A run of removed lines followed by a run of added ones pairs them in order, and marks
 * the tokens that differ in each twin.
 */
export const rowsOf = (lines: Line[], text: { before: string[]; after: string[] }, opened: Set<number>): Row[] => {
  const rows: Row[] = []
  let a = 0
  let b = 0
  let hunk = -1

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!

    if (line.k !== "@") {
      if (line.a) a = line.a
      if (line.b) b = line.b
      rows.push({ ...line })
      continue
    }

    hunk += 1

    // The hunk's first line on the old side (or, for one that only adds, the new) says where the skipped lines end.
    let firstA = 0
    let firstB = 0

    for (let j = i + 1; j < lines.length && lines[j]!.k !== "@" && !(firstA && firstB); j++) {
      firstA ||= lines[j]!.a
      firstB ||= lines[j]!.b
    }


    const skips = Math.max(0, firstA ? firstA - 1 - a : firstB ? firstB - 1 - b : 0)

    if (opened.has(hunk) && skips > 0) {
      for (let n = 1; n <= skips; n++) rows.push({ k: " ", a: a + n, b: b + n, t: text.after[b + n - 1] ?? text.before[a + n - 1] ?? "", ...(n === 1 && { hunk }) })
    } else rows.push({ ...line, hunk, skips })
  }

  // Twins: each run of removed lines, then the run of added lines that follows it, paired in order.
  for (let i = 0; i < rows.length; ) {
    if (rows[i]!.k !== "-") {
      i++
      continue
    }

    const minus = i

    while (rows[i]?.k === "-") i++

    const plus = i

    while (rows[i]?.k === "+") i++

    for (let n = 0; n < Math.min(plus - minus, i - plus); n++) {
      const was = rows[minus + n]!
      const now = rows[plus + n]!
      const marks = differ(was.t, now.t)

      if (marks) {
        was.marks = marks.was
        now.marks = marks.now
      }
    }
  }

  return rows
}

/** Highlighted HTML with these character ranges of its text marked; a mark closes and opens again around each tag it crosses, so it nests. */
export const marked = (html: string, ranges: [number, number][]) => {
  if (!ranges.length) return html

  let out = ""
  let at = 0
  let inside = false

  for (let i = 0; i < html.length; ) {
    if (html[i] === "<") {
      const end = html.indexOf(">", i) + 1

      out += inside ? `</mark>${html.slice(i, end)}<mark>` : html.slice(i, end)
      i = end
      continue
    }

    const want = ranges.some(([from, to]) => at >= from && at < to)

    if (want !== inside) {
      out += want ? "<mark>" : "</mark>"
      inside = want
    }

    // An entity is one character of the text.
    const end = html[i] === "&" ? html.indexOf(";", i) + 1 || i + 1 : i + 1

    out += html.slice(i, end)
    i = end
    at += 1
  }

  return inside ? `${out}</mark>` : out
}

/** How many screen lines a text takes at `cols` characters a line, its tabs as `tab` each. */
export const wrapped = (text: string, cols: number, tab = 2) => Math.max(1, Math.ceil((text.length + (text.split("\t").length - 1) * (tab - 1)) / Math.max(1, cols)))

/**
 * A file's path with a line after it, as a review's link to a finding names it (`docs/DESIGN.md:22`); line 0 where none
 * is said. `baba` sends the colon encoded (`%3A`), and the route keeps it so.
 */
export const atLine = (path: string) => {
  const found = /^(.+)(?::|%3A)(\d+)$/i.exec(path)

  return found ? { path: found[1]!, line: Number(found[2]) } : { path, line: 0 }
}

/** A raw path or `at`, as the baba hands it out, escaped part by part: the page navigates only so, as the address bar holds it. */
export const escaped = (path: string) => path.split("/").map(encodeURIComponent).join("/")

/** A route's parts unescaped, back to the raw path; a part a hand-typed address leaves unescapable stays as typed. */
export const decoded = (parts: string[]) =>
  parts
    .map((part) => {
      try {
        return decodeURIComponent(part)
      } catch {
        return part
      }
    })
    .join("/")
