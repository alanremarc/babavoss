// What home offers, worked out without a page: a desktop with an icon per surface, showing how many tabs of it are open
// and the strongest mark among them; a click goes to its newest tab or opens one; a surface that does not load is shown
// and cannot be opened.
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
 * What a home is given to draw itself, the desktop or a project's own `.baba/home.tsx`: the project's title, and what the
 * shell says where there are no surfaces or no .baba/; its surfaces, each with a way to open a tab of it, none where it
 * does not load, saying why; the open tabs, newest first, each with its mark and a way to go there; and the foot that says
 * whose page this is.
 */
export type HomeProps = {
  title: string
  notice?: string
  surfaces: { name: string; label: string; description: string; icon?: ReactNode; broken?: string; open?: () => void }[]
  tabs: { at: string; surface: string; label: string; icon?: ReactNode; mark?: Mark; go: () => void }[]
  foot: ReactNode
}

/** A surface on the desktop: its open tabs, newest first, and the strongest mark among them. */
export type Icon<S, T> = { surface: S; tabs: T[]; mark?: Mark }

const STRONGEST = Object.keys(MARK) as Mark[]

/** The desktop's icons, the surfaces in the order given, each with its open tabs, newest first as given, and their strongest mark. */
export function iconsOf<S extends { name: string }, T extends { surface: string; mark?: Mark }>(surfaces: readonly S[], tabs: readonly T[]): Icon<S, T>[] {
  return surfaces.map((surface) => {
    const mine = tabs.filter((t) => t.surface === surface.name)
    const mark = STRONGEST.find((m) => mine.some((t) => t.mark === m))

    return { surface, tabs: mine, ...(mark && { mark }) }
  })
}

/** What an icon says under its name: Open, or how many tabs; nothing where none is open. */
export const openOf = (tabs: number): string | undefined => (tabs === 0 ? undefined : tabs === 1 ? "Open" : `${tabs} tabs`)
