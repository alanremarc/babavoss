// A piece's truth, computed and never claimed. At keep time the text a piece points at is stamped (a hash of its lines);
// ever after, reading the file again says whether it holds (same text, same lines), moved (same text, other lines),
// changed (text gone) or is gone (no such file). Pure: the surface hands the text it read.
import { createHash } from "node:crypto"

export type Status = "holds" | "moved" | "changed" | "gone"
/** A piece's lines: from and to, both counted from 1; 0 and 0 for a whole file or a directory. */
export type Lines = { from: number; to: number }
/** What is stamped at keep time: the hash of the text pointed at, and how many lines it was. */
export type Stamp = { sha: string; count: number; first: string }
/** How a piece stands now: its status, and its lines now where it moved. */
export type PieceStatus = { status: Status; now?: Lines }

const linesOf = (text: string) => text.replace(/\r\n/g, "\n").split("\n")
const hash = (lines: string[]) => createHash("sha1").update(lines.join("\n")).digest("hex").slice(0, 16)

/** `A-B`, `A`, or empty, read into lines; undefined where it says no range. */
export const parseLines = (raw: string): Lines | undefined => {
  const it = raw.trim()

  if (!it) return { from: 0, to: 0 }

  const found = /^(\d+)(?:\s*[-–:]\s*(\d+))?$/.exec(it)

  if (!found) return undefined

  const from = Number(found[1])
  const to = Number(found[2] ?? found[1])

  return from >= 1 && to >= from ? { from, to } : undefined
}

export const saidLines = (lines: Lines) => (!lines.from ? "" : lines.from === lines.to ? `${lines.from}` : `${lines.from}-${lines.to}`)

/** How many lines a text has, a final newline ending the last line rather than opening one more. */
export const countOf = (text: string) => {
  const lines = linesOf(text)

  return lines.at(-1) === "" ? lines.length - 1 : lines.length
}

/** The stamp of a file's text at these lines (the whole text for 0-0); undefined where the range is outside the file. */
export const stamp = (text: string, lines: Lines): Stamp | undefined => {
  const all = linesOf(text)

  if (!lines.from) return { sha: hash(all), count: countOf(text), first: hash(all.slice(0, 1)) }
  if (lines.to > countOf(text)) return undefined

  return { sha: hash(all.slice(lines.from - 1, lines.to)), count: lines.to - lines.from + 1, first: hash([all[lines.from - 1]!]) }
}

/**
 * How a piece stands against a file's text now: undefined text is a file gone, `dir` a directory that stands. A range
 * whose text is found elsewhere has moved, to the place nearest where it was.
 */
export const statusOf = (text: string | undefined | "dir", lines: Lines, was: Stamp | undefined): PieceStatus => {
  if (text === undefined) return { status: "gone" }
  if (text === "dir" || !was) return { status: "holds" }

  const all = linesOf(text)

  if (!lines.from) return { status: hash(all) === was.sha ? "holds" : "changed" }
  if (lines.from + was.count - 1 <= all.length && hash(all.slice(lines.from - 1, lines.from - 1 + was.count)) === was.sha) return { status: "holds" }

  let best = 0

  for (let start = 1; start + was.count - 1 <= all.length; start++) {
    // The first line is compared before the whole range is hashed: most places differ there.
    if (hash([all[start - 1]!]) !== was.first || hash(all.slice(start - 1, start - 1 + was.count)) !== was.sha) continue
    if (!best || Math.abs(start - lines.from) < Math.abs(best - lines.from)) best = start
  }

  return best ? { status: "moved", now: { from: best, to: best + was.count - 1 } } : { status: "changed" }
}
