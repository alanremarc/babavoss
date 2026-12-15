// What a review keeps beyond a session: the change judged (base to head), its perspectives with their framings and
// signatures, the findings each recorded, and the builder's account. One record a review, written whole.

export const SEVERITIES = ["blocker", "should", "note"] as const
export type Severity = (typeof SEVERITIES)[number]
export const STATES = ["open", "fixed", "disputed", "closed"] as const
export type State = (typeof STATES)[number]

/** A file the change touches: its path in the head tree (`from` where renamed), how, by how much, and how many lines it has now. */
export type Touched = { path: string; from?: string; status: "added" | "modified" | "deleted" | "renamed"; plus: number; minus: number; lines: number; binary?: true }

/** A reviewer saying it has read this tree through its perspective's framing. */
export type Signature = { head: string; note: string; by: string; t: number }

/** A perspective's seat as held: the SHA-256 of the key its reviewer made up, never the key, and when it was claimed. */
export type Seat = { hash: string; t: number }

/** One act on a seat: claimed by a reviewer, or reseated by anyone, with why and the head of the signature it voided. */
export type SeatStep = { act: "claimed" | "reseated"; why?: string; voided?: string; by: string; t: number }

/**
 * One framing the change is read through, by its own reviewer: only the holder of its seat finds, closes and signs from it.
 * A record written before seats has none; its first claim takes it.
 */
export type Perspective = { name: string; framing: string; signature?: Signature; seat?: Seat; seats?: SeatStep[] }

/** One move of a finding's state, with why. */
export type Step = { state: State; note: string; by: string; t: number }

/** The lines of the file around a finding, from the tree it was pinned on: `from` is the first line's number. */
export type Quote = { from: number; lines: string[] }

export type Finding = {
  k: number
  perspective: string
  /** A path of the change, or empty for the change as a whole. */
  file: string
  /** Its line in the head tree it was pinned on; 0 for the file, or the change, as a whole. */
  line: number
  severity: Severity
  text: string
  /** The input, state or contract that fails; empty only on a note. */
  breaks: string
  state: State
  trail: Step[]
  /** The head tree it was pinned on. */
  tree: string
  quote?: Quote
  by: string
  t: number
}

export type Review = {
  n: number
  /** Bumped on every write: of two copies of a review, the higher is newer. */
  v: number
  /** The repository directory whose working tree the review reads. */
  dir: string
  /** The base as asked: a branch, tag, commit or tree. */
  base: string
  /** The tree the base resolved to when the review started, and how. */
  baseTree: string
  said: string
  /** The working tree as a git tree, as last read; and when. */
  head: string
  read: number
  files: Touched[]
  perspectives: Perspective[]
  findings: Finding[]
  account?: { text: string; by: string; t: number }
  t: number
}

/** The four framings every new review starts with: what the reviewer takes the change as, attends, mutes, and what a finding names. */
export const FRAMINGS: Perspective[] = [
  {
    name: "security",
    framing:
      "Takes the change as attack surface. Attends every place it lets outside input reach a file path, a process, a network address, a query or a secret, and every check it removes, weakens or moves after the act it guarded. Mutes style, naming, and hardening of code the change does not touch. A finding names the input and what it reaches.",
  },
  {
    name: "cleanliness",
    framing:
      "Takes the change as something the next person must read and change. Attends names that lie, one concept kept in two places, a boundary crossed the wrong way, dead branches, comments that restate or contradict the code. Mutes formatting taste and rewrites of untouched code. A finding names the wrong conclusion a reader would draw, or the second place that must now change too.",
  },
  {
    name: "testing",
    framing:
      "Takes the change as a set of claims and asks which are proved. Attends behaviour it adds or alters that no test would catch if it broke, tests that pass whether or not the code works, failing paths never exercised. Mutes coverage numbers and tests of trivial accessors. A finding names the break that would ship green.",
  },
  {
    name: "lean",
    framing:
      "Takes the change as weight added to the codebase. Attends code with no caller, options nobody sets, an abstraction with one use, a dependency for what ten lines do, what the change could have deleted and did not. Mutes lines that carry behaviour the change needs, and micro-optimisation. A finding names what can go and what still works without it.",
  },
]

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value)

/** A review as read from a file: the record when its shape holds, else undefined, so a torn or foreign file is passed over. */
export const reviewOf = (value: unknown): Review | undefined => {
  if (!isObject(value)) return undefined

  const ok =
    typeof value.n === "number" &&
    typeof value.v === "number" &&
    typeof value.dir === "string" &&
    typeof value.base === "string" &&
    typeof value.baseTree === "string" &&
    typeof value.head === "string" &&
    Array.isArray(value.files) &&
    Array.isArray(value.perspectives) &&
    Array.isArray(value.findings)

  return ok ? (value as Review) : undefined
}
