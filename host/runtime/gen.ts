// Per-tab generation tracking for opt-in optimistic concurrency (CAS): every open tab (or single-surface root) has a
// monotonic positive integer generation that increments on every non-quiet state mutation by person, surface, or agent.
// Unlocked agent calls succeed and prepend recent person/surface diffs; passing `--gen N` guards against stale state
// and refuses with 409 + net diff + fresh view if the tab changed since generation N.
import { join } from "node:path"
import { tabAt, tabsIn } from "./present/present.ts"
import { readJsonFile, writeJsonFile } from "./state/json-file.ts"
import type { Json } from "../../core/surface/view.ts"

/** Whether a root view is shaped as the shell (holding an open `tabs` list). */
export const isShellView = (view: Json | undefined): boolean =>
  Boolean(view && typeof view === "object" && !Array.isArray(view) && Array.isArray((view as { tabs?: unknown }).tabs))

/**
 * Resolves a request `path` to its generation slot:
 * - On the shell: the canonical open tab path (`tabAt`), or `undefined` for root-level shell paths (`/`).
 * - On a single-surface root without tabs: `"/"`.
 */
export function slotOf(rootView: Json | undefined, path: string): string | undefined {
  if (!isShellView(rootView)) return "/"

  return tabAt(rootView, path)
}

export type Generations = {
  /** Resolves a path against `rootView` to its slot (`undefined` for shell-level operations outside any tab). */
  slotOf(rootView: Json | undefined, path: string): string | undefined
  /** Current positive integer generation of `slot` (initializes to 1 if unseen). */
  current(slot: string): number
  /** Increments `slot`'s generation by 1 and returns the new value. */
  bump(slot: string): number
  /** Drops tracked generations for closed tabs no longer present in `openSlots`. */
  prune(openSlots: readonly string[]): void
  /** Current generation map for every open tab in `rootView` (or `{ "/": gen }` on a single-surface root). */
  snapshot(rootView: Json | undefined): Record<string, number>
}

export function generations(dir?: string): Generations {
  const file = dir ? join(dir, "gens.json") : undefined
  const kept = file ? readJsonFile<Record<string, unknown>>(file, { tolerant: true }) : undefined
  const slots = new Map<string, number>()

  if (kept && typeof kept === "object") {
    for (const [slot, gen] of Object.entries(kept)) {
      if (typeof gen === "number" && Number.isInteger(gen) && gen >= 1) slots.set(slot, gen)
    }
  }

  const persist = () => {
    if (file) writeJsonFile(file, Object.fromEntries(slots), { own: true })
  }

  const current = (slot: string): number => {
    const existing = slots.get(slot)

    if (existing !== undefined) return existing
    slots.set(slot, 1)
    persist()

    return 1
  }

  const bump = (slot: string): number => {
    const next = current(slot) + 1

    slots.set(slot, next)
    persist()

    return next
  }

  const prune = (openSlots: readonly string[]): void => {
    const open = new Set(openSlots)
    let changed = false

    for (const slot of [...slots.keys()]) {
      if (!open.has(slot)) {
        slots.delete(slot)
        changed = true
      }
    }
    if (changed) persist()
  }

  const snapshot = (rootView: Json | undefined): Record<string, number> => {
    if (!isShellView(rootView)) return { "/": current("/") }

    const out: Record<string, number> = {}

    for (const tab of tabsIn(rootView)) out[tab.at] = current(tab.at)

    return out
  }

  return { slotOf, current, bump, prune, snapshot }
}
