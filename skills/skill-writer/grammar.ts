// Salience GFM: reads a structured file into its blocks, the lines that steer an agent and the plain text between them

interface Span {
  /** The first line of the block in its file, from 1. */
  readonly line: number
  readonly end: number
}

export type Block = Span &
  (
    | { readonly kind: "framing"; readonly name: string; readonly text: string }
    | { readonly kind: "when"; readonly text: string }
    | { readonly kind: "attend" | "mute"; readonly name: string; readonly text: string }
    | { readonly kind: "leap"; readonly from: string; readonly to: string; readonly text: string }
    | {
        readonly kind: "taste"
        readonly winner: string
        readonly loser: string
        readonly text: string
        readonly reject: string
        readonly prefer: string
      }
    | { readonly kind: "open"; readonly when: string; readonly target: string; readonly text: string }
    | { readonly kind: "boundary"; readonly text: string }
    | { readonly kind: "text"; readonly text: string }
  )

export interface Link {
  readonly target: string
  readonly line: number
}

export interface Doc {
  /** The YAML at the top. Null when there is none. */
  readonly meta: { readonly name: string; readonly description: string } | null
  readonly title: string
  readonly blocks: readonly Block[]
  /** Every Markdown link that is not a web address or an anchor. */
  readonly links: readonly Link[]
  readonly lines: number
}

const FRAMING = /^>\s*\*\*(.+?):?\*\*:?\s*(.*)$/
const CUE = /^[-*]\s+\*\*(Attend|Mute)\s*(?:—|--|-|:)\s*(.+?):?\*\*:?\s*(.*)$/i
const BOUNDARY = /^[-*]\s+\*\*Boundary:?\*\*:?\s*(.*)$/i
const LEAP = /^[-*]\s+~~(.+?)~~\s*(?:→|->)\s*\*\*(.+?):?\*\*:?\s*(.*)$/
const OPEN = /^[-*]\s+\*\*(.+?):?\*\*\s*(?:→|->)[^[]*\[[^\]]+\]\(([^)\s]+)\)\s*(.*)$/
const TASTE = /^[-*]\s+\*\*([^>*]+?)\s+>\s+([^*]+?):?\*\*:?\s*(.*)$/
const SIDE = /^\s+[-*]\s+\*\*(Reject|Prefer):?\*\*:?\s*(.*)$/i
const FENCE = /^\s*(`{3,}|~{3,})/
const LINK = /\[[^\]]*\]\(([^)\s]+)\)/g

const isWeb = (target: string): boolean => /^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/i.test(target)

/** The plain values of `name` and `description`, also when the text runs over several lines. */
function readMeta(lines: readonly string[]): { meta: Doc["meta"]; next: number } {
  const close = lines[0]?.trim() === "---" ? lines.findIndex((line, i) => i > 0 && line.trim() === "---") : -1

  if (close < 0) {
    return { meta: null, next: 0 }
  }
  const valueOf = (key: string): string => {
    const at = lines.findIndex((line, i) => i > 0 && i < close && line.startsWith(`${key}:`))

    if (at < 0) {
      return ""
    }
    const parts = [
      lines[at]!.slice(key.length + 1)
        .trim()
        .replace(/^[>|][+-]?$/, ""),
    ]

    for (let i = at + 1; i < close && /^(\s+\S|\s*$)/.test(lines[i]!); i += 1) {
      parts.push(lines[i]!.trim())
    }
    const text = parts.filter(Boolean).join(" ")

    return /^(["']).*\1$/.test(text) ? text.slice(1, -1) : text
  }

  return { meta: { name: valueOf("name"), description: valueOf("description") }, next: close + 1 }
}

export function parseDoc(source: string): Doc {
  const lines = source.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n")
  const { meta, next } = readMeta(lines)
  const blocks: Block[] = []
  const links: Link[] = []
  let title = ""
  let fence = ""
  /** The first line of the plain text that is being read, as an index, or -1. */
  let plain = -1

  const endPlain = (end: number) => {
    if (plain < 0) {
      return
    }
    let last = end

    while (last > plain && !lines[last - 1]!.trim()) {
      last -= 1
    }
    blocks.push({ kind: "text", text: lines.slice(plain, last).join("\n"), line: plain + 1, end: last })
    plain = -1
  }

  /** Lines that go on with the bullet at `i`: indented, and no bullet of their own. */
  const tail = (i: number): number => {
    let end = i + 1

    while (end < lines.length && /^\s{2,}(?![-*]\s|\d+\.\s|`{3}|~{3})\S/.test(lines[end]!)) {
      end += 1
    }

    return end
  }
  const joined = (first: string, from: number, end: number): string =>
    [first, ...lines.slice(from, end)]
      .map((part) => part.trim())
      .filter(Boolean)
      .join(" ")

  for (let i = next; i < lines.length;) {
    const line = lines[i]!
    const mark = FENCE.exec(line)?.[1]

    if (fence || mark) {
      plain = plain < 0 ? i : plain
      fence = !fence ? mark! : mark?.startsWith(fence) && line.trim() === mark ? "" : fence
      i += 1
      continue
    }

    const read = readBlock(line, i)

    if (!read) {
      if (/^#\s/.test(line) && !title) {
        endPlain(i)
        title = line.replace(/^#\s+/, "").trim()
      } else if (line.trim() && plain < 0) {
        plain = i
      }
      i += 1
      continue
    }
    endPlain(i)
    blocks.push(read)
    i = read.end
  }
  endPlain(lines.length)

  let inFence = ""

  lines.forEach((line, i) => {
    const mark = FENCE.exec(line)?.[1]

    if (inFence || mark) {
      inFence = !inFence ? mark! : mark?.startsWith(inFence) ? "" : inFence

      return
    }
    for (const [, target] of line.replace(/`[^`]*`/g, "").matchAll(LINK)) {
      if (!isWeb(target!)) {
        links.push({ target: target!.replace(/#.*$/, ""), line: i + 1 })
      }
    }
  })

  return { meta, title, blocks, links, lines: lines.length }

  function readBlock(line: string, i: number): Block | null {
    const when = /^##\s+(.+?)\s*#*$/.exec(line)

    if (when) {
      return { kind: "when", text: when[1]!, line: i + 1, end: i + 1 }
    }
    const framing = FRAMING.exec(line)

    if (framing) {
      let end = i + 1

      while (end < lines.length && lines[end]!.startsWith(">") && !FRAMING.test(lines[end]!)) {
        end += 1
      }
      const rest = lines.slice(i + 1, end).map((one) => one.replace(/^>\s?/, "").trim())

      return {
        kind: "framing",
        name: framing[1]!,
        text: [framing[2]!, ...rest].filter(Boolean).join(" "),
        line: i + 1,
        end,
      }
    }
    const end = tail(i)
    const span = { line: i + 1, end }
    const cue = CUE.exec(line)

    if (cue) {
      return {
        kind: cue[1]!.toLowerCase() as "attend" | "mute",
        name: cue[2]!,
        text: joined(cue[3]!, i + 1, end),
        ...span,
      }
    }
    const boundary = BOUNDARY.exec(line)

    if (boundary) {
      return { kind: "boundary", text: joined(boundary[1]!, i + 1, end), ...span }
    }
    const leap = LEAP.exec(line)

    if (leap) {
      return { kind: "leap", from: leap[1]!, to: leap[2]!, text: joined(leap[3]!, i + 1, end), ...span }
    }
    const open = OPEN.exec(line)

    if (open && !isWeb(open[2]!)) {
      return { kind: "open", when: open[1]!, target: open[2]!, text: joined(open[3]!, i + 1, end), ...span }
    }
    const taste = TASTE.exec(line)

    if (taste) {
      const sides = { reject: "", prefer: "" }
      let last = end

      for (let side = SIDE.exec(lines[last] ?? ""); side; side = SIDE.exec(lines[last] ?? "")) {
        const stop = tail(last)

        sides[side[1]!.toLowerCase() as "reject" | "prefer"] = joined(side[2]!, last + 1, stop)
        last = stop
      }

      return {
        kind: "taste",
        winner: taste[1]!,
        loser: taste[2]!,
        text: joined(taste[3]!, i + 1, end),
        ...sides,
        line: i + 1,
        end: last,
      }
    }

    return null
  }
}

/** A file is structured when the first thing it says is the stance its reader takes. */
export const setsStance = (doc: Doc): boolean => doc.blocks[0]?.kind === "framing"
