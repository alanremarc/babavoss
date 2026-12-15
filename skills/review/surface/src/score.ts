// The arithmetic, the one place it is written: a pure function of a review's findings and signatures, and of the tree now.
// Nobody writes a score. Silence never reads as clean: an unsigned perspective scores nothing, and a review is a number
// only once every perspective has signed the tree as it stands.
import type { Finding, Perspective, Review, Severity } from "./records.ts"

/** What each finding that is not closed takes from its perspective's 100. */
export const WEIGHTS: Record<Severity, number> = { blocker: 40, should: 10, note: 2 }
export const FULL = 100

/** The rule in words, made from the weights it states, so the page never says one number while the sums use another. */
export const ruleOf = (weights: Record<Severity, number>) =>
  `A signed perspective scores ${FULL} minus the weight of each of its findings not closed (${(Object.keys(weights) as Severity[]).map((s) => `${s} ${weights[s]}`).join(", ")}), floor 0; fixed and disputed still count. ` +
  "An unsigned perspective scores nothing. A signature binds the head tree it was given on: once the tree moves, the perspective is stale. " +
  "The review scores its lowest perspective, and only once every perspective is signed and none is stale; until then it is incomplete."

export const RULE = ruleOf(WEIGHTS)

export type Counts = Record<Severity, number>

/** How one perspective stands: its findings that count, by severity; the sum written out; and its score, if it is signed. */
export type Scored = {
  name: string
  signed: boolean
  /** Signed on a tree the change has since moved from. */
  stale: boolean
  /** A number once signed, stale or not; null while unsigned. */
  score: number | null
  counts: Counts
  /** The sum as a person checks it by hand, `100 − 1×40 − 2×2 = 56`, once signed. */
  sum: string
}

export type Standing = {
  /** The lowest perspective's score, once complete; null until then. */
  score: number | null
  complete: boolean
  signed: number
  of: number
  stale: string[]
  unsigned: string[]
  /** In words, never a number that looks final while incomplete: `2 of 4 signed`, `1 stale`. */
  said: string
}

/** The findings that count against a perspective: every one of its own not closed. */
export const counting = (findings: Finding[], perspective: string) => findings.filter((f) => f.perspective === perspective && f.state !== "closed")

/**
 * Whether a perspective's signature is stale: given on another tree than the review's head, or than the working tree now,
 * where the tree now is known. `now` is undefined where it is not: outside a repository, or for a review of another worktree.
 */
export const isStale = (review: Review, perspective: Perspective, now: string | undefined) =>
  !!perspective.signature && (perspective.signature.head !== review.head || (now !== undefined && now !== perspective.signature.head))

export function scored(review: Review, perspective: Perspective, now: string | undefined): Scored {
  const counts: Counts = { blocker: 0, should: 0, note: 0 }

  for (const f of counting(review.findings, perspective.name)) counts[f.severity] += 1

  const taken = (Object.keys(WEIGHTS) as Severity[]).reduce((sum, s) => sum + counts[s] * WEIGHTS[s], 0)
  const raw = FULL - taken
  const score = Math.max(0, raw)
  const terms = (Object.keys(WEIGHTS) as Severity[]).filter((s) => counts[s]).map((s) => ` − ${counts[s]}×${WEIGHTS[s]}`)
  const signed = !!perspective.signature
  // Unsigned, there is no sum to check: a number here would read as a score nobody gave.
  const sum = signed ? `${FULL}${terms.join("")} = ${raw}${raw < 0 ? " → 0" : ""}` : "unsigned: no score"

  return { name: perspective.name, signed, stale: isStale(review, perspective, now), score: signed ? score : null, counts, sum }
}

export function standing(review: Review, now: string | undefined): Standing {
  const all = review.perspectives.map((p) => scored(review, p, now))
  const stale = all.filter((p) => p.stale).map((p) => p.name)
  const unsigned = all.filter((p) => !p.signed).map((p) => p.name)
  const signed = all.length - unsigned.length
  const complete = all.length > 0 && unsigned.length === 0 && stale.length === 0
  const score = complete ? Math.min(...all.map((p) => p.score ?? 0)) : null
  const said = all.length === 0 ? "no perspectives" : [`${signed} of ${all.length} signed`, stale.length ? `${stale.length} stale` : ""].filter(Boolean).join(", ")

  return { score, complete, signed, of: all.length, stale, unsigned, said }
}
