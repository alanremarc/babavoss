// The conventions: what the shell hands every page of how the person wants pages to be, derived from their settings and
// browser preferences. Exposed via useConventions() and as data-* attributes / CSS custom properties on :root.
import { resolveMode, type Mode, type Settings } from "../settings/src/settings.ts"

export type Conventions = {
  /** Whether a page animates: reduced shows each state at once. */
  motion: "full" | "reduced"
  /** The size of text, as a multiplier of the base rem scale. */
  scale: number
  /** The side a surface's own sidebar docks on. */
  side: "left" | "right"
  /** The resolved color mode. */
  mode: Mode
}

/** Browser-reported media preferences. */
export type Machine = { dark: boolean; reduced: boolean }

export function conventionsOf(settings: Settings, machine: Machine): Conventions {
  const { motion, scale, side } = settings.preferences

  return {
    motion: motion === "system" ? (machine.reduced ? "reduced" : "full") : motion,
    scale,
    side,
    mode: resolveMode(settings.appearance, machine.dark),
  }
}

/** The conventions as attributes and CSS variables on the page's root. */
export function attributesOf(conventions: Conventions): { data: Record<string, string>; vars: Record<string, string> } {
  const entries = Object.entries(conventions)

  return {
    data: Object.fromEntries(entries.map(([name, value]) => [name, String(value)])),
    vars: Object.fromEntries(entries.filter(([, value]) => typeof value === "number").map(([name, value]) => [`--${name}`, String(value)])),
  }
}
