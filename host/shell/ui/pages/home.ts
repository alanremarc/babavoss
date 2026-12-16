// What home needs, worked out without a page: a surface's row at /, its display label, and home's props.
import type { ReactNode } from "react"
import type { Handle } from "../../../../core/index.ts"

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
  foot: ReactNode
}
