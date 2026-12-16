// A run: some cases walked on one tree, each step with its result and a note of what was done and seen, and the
// verifier's account. How a run stands and whether it still holds are computed from it, never stored.
import type { Case } from "./cases.ts"

export const RESULTS = ["pass", "fail", "skip"] as const
export type Result = (typeof RESULTS)[number]
/** One recording of a step: its result, what was seen, by whom and when. */
export type Recorded = { result: Result; note: string; by: string; t: number }
/** A step as walked: its latest recording, and every one it replaced, oldest first, so a rewrite always shows. */
export type Walk = { act: string; expect: string; result: "" | Result; note: string; by: string; t: number; was?: Recorded[] }
export type Walked = { id: string; title: string; path: string; steps: Walk[] }
export type Run = {
  n: number
  /** What the run is for, in the starter's words; empty where none was given. */
  label: string
  /** The working tree it started on, as a git tree; empty until it is read, and outside git. */
  tree: string
  cases: Walked[]
  account?: { text: string; by: string; t: number }
  by: string
  t: number
  /** Counts the run's changes, so the later of two copies of it is told from the earlier. */
  rev: number
}

/** A run's cases as it starts: each case's steps copied, none walked yet. */
export const fresh = (cases: Case[]): Walked[] =>
  cases.map((c) => ({ id: c.id, title: c.title, path: c.path, steps: c.steps.map((step) => ({ ...step, result: "" as const, note: "", by: "", t: 0 })) }))

/** How a run stands: failed on any failed step; passed once every step passed or was skipped and one at least passed; open until then. */
export const walked = (run: Run): "open" | "failed" | "passed" => {
  const results = run.cases.flatMap((walk) => walk.steps.map((step) => step.result))

  if (results.includes("fail")) return "failed"

  return results.every((result) => result === "pass" || result === "skip") && results.includes("pass") ? "passed" : "open"
}

/** Whether the tree is still the one the run walked; null where either tree is unknown. */
export const holds = (run: Run, tree: string): boolean | null => (run.tree && tree ? run.tree === tree : null)

/** The runs as read from disk laid over the runs held: of two copies of a run, the later stands; a run not yet on disk stays. */
export const merged = (held: Run[], read: Run[]): Run[] => {
  const byN = new Map(held.map((run) => [run.n, run]))

  for (const run of read) {
    const mine = byN.get(run.n)

    if (!mine || run.rev >= mine.rev) byN.set(run.n, run)
  }

  return [...byN.values()].sort((a, b) => a.n - b.n)
}
