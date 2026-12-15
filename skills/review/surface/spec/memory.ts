// A stand-in for the review surface's port: records kept in memory and heard by every surface over it, as two sessions of
// one project hear each other's files; and a working tree the spec moves by hand, as an edit would.
import type { Port } from "../src/port.ts"
import type { Review, Touched } from "../src/records.ts"

export const FILES: Touched[] = [
  { path: "src/login.ts", status: "modified", plus: 12, minus: 3, lines: 40 },
  { path: "src/session.ts", status: "added", plus: 20, minus: 0, lines: 20 },
  { path: "src/old.ts", status: "deleted", plus: 0, minus: 9, lines: 0 },
]

export function memory(options: { dir?: string; bases?: Record<string, string> } = {}) {
  const kept = new Map<number, Review>()
  const hearers = new Set<() => void>()
  const lookers = new Set<(tree: string | undefined) => void>()
  const bases = options.bases ?? { main: "b0" }
  let tree: string | undefined = "t1"
  let files = FILES
  let saves = 0

  const io: Port = {
    dir: options.dir ?? "/repo",
    kept: "memory",
    load: () => [...kept.values()].map((r) => structuredClone(r)).sort((a, b) => a.n - b.n),
    save: (review) => {
      saves += 1
      kept.set(review.n, structuredClone(review))
      for (const hear of hearers) hear()
    },
    hear: (changed, signal) =>
      new Promise<void>((resolve) => {
        hearers.add(changed)
        signal.addEventListener("abort", () => (hearers.delete(changed), resolve()), { once: true })
      }),
    tree: async () => tree,
    look: (seen, signal) =>
      new Promise<void>((resolve) => {
        seen(tree)
        lookers.add(seen)
        signal.addEventListener("abort", () => (lookers.delete(seen), resolve()), { once: true })
      }),
    based: async (base) => (bases[base] ? { tree: bases[base]!, said: `where HEAD left ${base}` } : undefined),
    touched: async () => structuredClone(files),
    quote: async (_tree, _file, line) => ({ from: Math.max(1, line - 2), lines: ["a", "b", "c", "d", "e"] }),
  }

  return {
    io,
    /** The working tree moves, as an edit moves it: every surface looking at it is told. */
    edit: (next: string | undefined, changed: Touched[] = files) => {
      tree = next
      files = changed
      for (const seen of lookers) seen(tree)
    },
    /** How many writes reached the records. */
    saves: () => saves,
    /** A record as kept, for a spec of what reaches the files: never the surface's model. */
    kept: (n: number) => kept.get(n),
  }
}
