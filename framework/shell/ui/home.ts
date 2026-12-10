// What home offers, worked out without a page: a minimal command palette listing every discovered skill surface with
// its open/unacknowledged state, instant text filtering, and keyboard stepping across openable rows.
import type { ReactNode } from "react"
import type { Handle } from "../../core/index.ts"
import { MARK, type Mark } from "./rail.ts"

export type SurfaceEntry = { name: string; description?: string; icon?: string; open?: Handle; broken?: string }

/** Formats a kebab-case surface name into a human display label. */
export const named = (name: string): string =>
  name
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) => word[0]!.toUpperCase() + word.slice(1))
    .join(" ")

export type HomeProps = {
  title: string
  notice?: string
  surfaces: { name: string; label: string; description: string; icon?: ReactNode; broken?: string; open?: () => void }[]
  tabs: { at: string; surface: string; label: string; icon?: ReactNode; mark?: Mark; unacknowledged?: boolean; go: () => void }[]
  foot: ReactNode
  autoFocus?: boolean
}

export type Icon<S, T> = { surface: S; tabs: T[]; mark?: Mark }

const STRONGEST = Object.keys(MARK) as Mark[]

/** Groups open tabs under each discovered surface along with their strongest standing mark. */
export function iconsOf<S extends { name: string }, T extends { surface: string; mark?: Mark }>(surfaces: readonly S[], tabs: readonly T[]): Icon<S, T>[] {
  return surfaces.map((surface) => {
    const mine = tabs.filter((t) => t.surface === surface.name)
    const mark = STRONGEST.find((m) => mine.some((t) => t.mark === m))

    return { surface, tabs: mine, ...(mark && { mark }) }
  })
}

/** Label beside a surface in the launcher: Open, Local (not yet acknowledged by agent), or count. */
export const openOf = (tabs: readonly { unacknowledged?: boolean }[]): string | undefined => {
  if (!tabs.length) return undefined
  if (tabs.length === 1) return tabs[0]!.unacknowledged ? "Not acked" : "Open"

  return `${tabs.length} tabs`
}

/** Filters launcher items case-insensitively across surface name, label, and description. */
export function filterIcons<S extends { name: string; label: string; description: string }, T>(items: readonly Icon<S, T>[], query: string): Icon<S, T>[] {
  const needle = query.trim().toLowerCase()

  if (!needle) return [...items]

  return items.filter(({ surface }) => `${surface.label} ${surface.name} ${surface.description}`.toLowerCase().includes(needle))
}

/** Moves the active index in `direction` across enabled indices, wrapping around; returns `-1` if none are enabled. */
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
