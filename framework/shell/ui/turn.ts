// How the mark stands, derived purely from per-tab ownership and running jobs: working while the agent owns any tab or
// background work is running; still otherwise.
import type { OwnerSnapshot } from "../../core/index.ts"

/** How the logo stands: still when idle, working while the agent holds a tab or jobs are running. */
export type Standing = { state: "still" | "working"; held: string[]; reclaimed: string[]; said: string }

/** Derives the logo's standing from the current ownership snapshot and active background jobs. */
export function standingOf(owners: OwnerSnapshot | undefined, jobs: readonly string[] = []): Standing {
  const entries = Object.entries(owners ?? {})
  const held = entries.filter(([, entry]) => entry.owner === "agent").map(([slot]) => slot)
  const reclaimed = entries.filter(([, entry]) => entry.owner === "person" && entry.reclaimed).map(([slot]) => slot)

  if (held.length === 1) return { state: "working", held, reclaimed, said: `Agent is editing ${held[0]}` }
  if (held.length > 1) return { state: "working", held, reclaimed, said: `Agent is editing ${held.length} tabs` }
  if (jobs.length > 0) return { state: "working", held, reclaimed, said: "Running background work" }
  if (reclaimed.length === 1) return { state: "still", held, reclaimed, said: `You took control of ${reclaimed[0]}` }
  if (reclaimed.length > 1) return { state: "still", held, reclaimed, said: `You took control of ${reclaimed.length} tabs` }

  return { state: "still", held, reclaimed, said: "Your turn" }
}
