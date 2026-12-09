// What home offers, worked out without a page: a command palette listing every surface with its open tabs and broken
// mark, instant text filtering, human-facing summaries, and keyboard stepping across openable rows.
import type { ReactNode } from "react"
import type { Handle } from "../../core/index.ts"
import { MARK, type Mark } from "./rail.ts"

/** A surface as / lists it: one that loads, with what it is for and how to open it; or one whose code does not load, with why. */
export type SurfaceEntry = { name: string; description?: string; open?: Handle; broken?: string }

/** A surface's display name: capitalised words from its kebab-case directory name. */
export const named = (name: string): string =>
  name
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) => word[0]!.toUpperCase() + word.slice(1))
    .join(" ")

/**
 * What the built-in command-palette home is given to draw itself: the project's title, any empty/missing notice, its
 * surfaces, open tabs (newest first), and the foot that says whose page this is.
 */
export type HomeProps = {
  title: string
  notice?: string
  surfaces: { name: string; label: string; description: string; icon?: ReactNode; broken?: string; open?: () => void }[]
  tabs: { at: string; surface: string; label: string; icon?: ReactNode; mark?: Mark; go: () => void }[]
  foot: ReactNode
  autoFocus?: boolean
}

/** A surface in the launcher: its open tabs, newest first, and the strongest mark among them. */
export type Icon<S, T> = { surface: S; tabs: T[]; mark?: Mark }

const STRONGEST = Object.keys(MARK) as Mark[]

/** The launcher's entries, the surfaces in the order given, each with its open tabs, newest first as given, and their strongest mark. */
export function iconsOf<S extends { name: string }, T extends { surface: string; mark?: Mark }>(surfaces: readonly S[], tabs: readonly T[]): Icon<S, T>[] {
  return surfaces.map((surface) => {
    const mine = tabs.filter((t) => t.surface === surface.name)
    const mark = STRONGEST.find((m) => mine.some((t) => t.mark === m))

    return { surface, tabs: mine, ...(mark && { mark }) }
  })
}

/** What an entry says beside its name: Open, or how many tabs; nothing where none is open. */
export const openOf = (tabs: number): string | undefined => (tabs === 0 ? undefined : tabs === 1 ? "Open" : `${tabs} tabs`)

/** Human-facing summary of a surface description, stripping the trailing agent-routing "Use when …" clause. */
export const summaryOf = (description: string): string =>
  description.replace(/\s+Use when\b[\s\S]*$/i, "").trim()

/** Filters launcher items case-insensitively across surface name, label, and description. */
export function filterIcons<S extends { name: string; label: string; description: string }, T>(items: readonly Icon<S, T>[], query: string): Icon<S, T>[] {
  const needle = query.trim().toLowerCase()

  if (!needle) return [...items]

  return items.filter(({ surface }) =>
    `${surface.label} ${surface.name} ${surface.description}`.toLowerCase().includes(needle)
  )
}

/** Moves the active index in `direction` (`1` or `-1`) across enabled indices, wrapping around; returns `-1` if none are enabled. */
export function stepEnabled(enabled: readonly boolean[], current: number, direction: 1 | -1): number {
  const count = enabled.length

  if (!count || !enabled.some(Boolean)) return -1

  let index = current < 0 || current >= count ? (direction === 1 ? -1 : count) : current

  for (let i = 0; i < count; i++) {
    index = (index + direction + count) % count
    if (enabled[index]) return index
  }

  return -1
}
