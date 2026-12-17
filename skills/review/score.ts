// Pure deterministic review score arithmetic ported from main's skills/review/baba/src/score.ts

export type Severity = "blocker" | "should" | "note"
export type FindingState = "open" | "fixed" | "disputed" | "closed"

export interface Signature {
  readonly by: string
  readonly head: string
  readonly note: string
  readonly at: string
}

export interface Perspective {
  readonly name: string
  readonly framing: string
  signature?: Signature
}

export interface Finding {
  readonly id: number
  readonly perspective: string
  readonly severity: Severity
  readonly where: string
  readonly summary: string
  readonly by: string
  state: FindingState
  answer?: {
    readonly by: string
    readonly text: string
    readonly at: string
  }
  closedBy?: string
  closedNote?: string
}

export interface ReviewRecord {
  readonly id: number
  readonly title: string
  readonly base: string
  head: string
  account: string
  readonly createdAt: string
  readonly perspectives: Perspective[]
  readonly findings: Finding[]
  nextFindingId: number
}

export const WEIGHTS: Record<Severity, number> = { blocker: 40, should: 10, note: 2 }
export const FULL = 100

export function ruleOf(weights: Record<Severity, number>): string {
  const parts = (Object.keys(weights) as Severity[]).map((s) => `${s} ${weights[s]}`).join(", ")

  return (
    `A signed perspective scores ${FULL} minus the weight of each of its findings not closed (${parts}), floor 0; ` +
    "fixed and disputed still count. An unsigned perspective scores nothing. A signature binds the head tree it was given on: " +
    "once the tree moves, the perspective is stale. The review scores its lowest perspective, and only once every perspective is signed and none is stale."
  )
}

export const RULE = ruleOf(WEIGHTS)

export type Counts = Record<Severity, number>

export interface ScoredPerspective {
  readonly name: string
  readonly framing: string
  readonly signed: boolean
  readonly stale: boolean
  readonly score: number | null
  readonly counts: Counts
  readonly sum: string
  readonly signature?: Signature
}

export interface ReviewStanding {
  readonly score: number | null
  readonly complete: boolean
  readonly signed: number
  readonly of: number
  readonly stale: readonly string[]
  readonly unsigned: readonly string[]
  readonly said: string
}

export function countingFindings(findings: readonly Finding[], perspective: string): Finding[] {
  return findings.filter((f) => f.perspective === perspective && f.state !== "closed")
}

export function isStale(review: ReviewRecord, perspective: Perspective, nowHead: string | undefined): boolean {
  if (!perspective.signature) {
    return false
  }

  return (
    perspective.signature.head !== review.head ||
    (nowHead !== undefined && nowHead !== perspective.signature.head)
  )
}

export function scorePerspective(
  review: ReviewRecord,
  perspective: Perspective,
  nowHead: string | undefined,
): ScoredPerspective {
  const counts: Counts = { blocker: 0, should: 0, note: 0 }

  for (const f of countingFindings(review.findings, perspective.name)) {
    counts[f.severity] += 1
  }

  const taken = (Object.keys(WEIGHTS) as Severity[]).reduce((acc, s) => acc + counts[s] * WEIGHTS[s], 0)
  const raw = FULL - taken
  const score = Math.max(0, raw)
  const terms = (Object.keys(WEIGHTS) as Severity[])
    .filter((s) => counts[s] > 0)
    .map((s) => ` − ${counts[s]}×${WEIGHTS[s]}`)
  const signed = Boolean(perspective.signature)
  const sum = signed ? `${FULL}${terms.join("")} = ${raw}${raw < 0 ? " → 0" : ""}` : "unsigned: no score"

  return {
    name: perspective.name,
    framing: perspective.framing,
    signed,
    stale: isStale(review, perspective, nowHead),
    score: signed ? score : null,
    counts,
    sum,
    ...(perspective.signature ? { signature: perspective.signature } : {}),
  }
}

export function computeStanding(review: ReviewRecord, nowHead: string | undefined): ReviewStanding {
  const all = review.perspectives.map((p) => scorePerspective(review, p, nowHead))
  const stale = all.filter((p) => p.stale).map((p) => p.name)
  const unsigned = all.filter((p) => !p.signed).map((p) => p.name)
  const signed = all.length - unsigned.length
  const complete = all.length > 0 && unsigned.length === 0 && stale.length === 0
  const score = complete ? Math.min(...all.map((p) => p.score ?? 0)) : null
  const said =
    all.length === 0
      ? "no perspectives"
      : [`${signed} of ${all.length} signed`, stale.length > 0 ? `${stale.length} stale` : ""]
          .filter(Boolean)
          .join(", ")

  return { score, complete, signed, of: all.length, stale, unsigned, said }
}
