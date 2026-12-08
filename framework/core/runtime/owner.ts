// Per-tab single-owner floor control: at most one actor owns a tab at a time, on one real state (no forks, no deferred
// side effects). The person owns idle tabs; an agent takes ownership lazily on its first mutating call and releases it
// via `done` (steered by a 1-line CLI footer) or an idle lease TTL. If the person reclaims a tab while the agent holds
// it, the agent's next read or write on that tab is refused with a steering message until it explicitly calls `resume`.
import { tabAt } from "../present/present.ts"
import type { Json } from "../surface/view.ts"

/** Default idle duration before an agent's un-released tab ownership expires back to the person. */
export const OWNER_LEASE_MS = 60_000

export type OwnerEntry =
  | { owner: "person"; reclaimed: true; reclaimedAt: number }
  | { owner: "agent"; actor: string; since: number; touched: number; edits: number }

export type OwnerSummary =
  | { owner: "person"; reclaimed: true; reclaimedAt: number }
  | { owner: "agent"; since: number; edits: number }

export type OwnerSnapshot = Record<string, OwnerSummary>

export type AgentCheck = { refused: string } | { steer?: string; acquired?: boolean }
export type PersonCheck = { blocked: true; slot: string; edits: number; since: number } | { blocked: false; took: boolean }

export type OwnershipOptions = {
  command?: string
  leaseMs?: number
  now?: () => number
  onChange?: (snapshot: OwnerSnapshot) => void
}

/** Whether a root view is shaped as the shell (holding an open `tabs` list). */
const isShellView = (view: Json | undefined): boolean =>
  Boolean(view && typeof view === "object" && !Array.isArray(view) && Array.isArray((view as { tabs?: unknown }).tabs))

/**
 * Resolves a request `path` to its ownership slot:
 * - On the shell: the canonical open tab path (`tabAt`), or `undefined` for root-level shell paths (`/`).
 * - On a single-surface root without tabs: `"/"`.
 */
export function slotOf(rootView: Json | undefined, path: string): string | undefined {
  if (!isShellView(rootView)) return "/"

  return tabAt(rootView, path)
}

const cmdFor = (command: string, slot: string, verb: "done" | "resume") => (slot === "/" ? `${command} ${verb}` : `${command} ${verb} ${slot}`)

const holdLine = (slot: string, edits: number, command: string) =>
  `baba: you hold ${slot} (${edits} ${edits === 1 ? "edit" : "edits"}) — run \`${cmdFor(command, slot, "done")}\` when finished`

const reclaimedReason = (slot: string, command: string) =>
  `the person took control of ${slot}: stop working on this surface and ask the person when to continue; once they say go, run \`${cmdFor(command, slot, "resume")}\``

export type Ownership = {
  /** Resolves a path against `rootView` to its slot (`undefined` for root-level shell operations outside any tab). */
  slotOf(rootView: Json | undefined, path: string): string | undefined
  /** Checks an agent read on `slot`: refuses if reclaimed; refreshes lease and returns steering hint if held by agent. */
  agentRead(slot: string | undefined, actor: string): AgentCheck
  /** Checks whether an agent write on `slot` would be refused because the person reclaimed control, without mutating state. */
  agentCanWrite(slot: string | undefined): { refused: string } | undefined
  /** Records a successful agent write on `slot`: acquires/refreshes agent ownership and returns the 1-line steering hint. */
  agentWrite(slot: string | undefined, actor: string): AgentCheck
  /** Releases agent ownership on `slot` (or all agent-owned slots when `slot` is undefined or `"/"` on a shell). */
  agentDone(slot?: string): string[]
  /** Clears reclaimed status on `slot` (or all reclaimed slots when `slot` is undefined or `"/"` on a shell). */
  agentResume(slot?: string): string[]
  /** Checks a person write on `slot`: blocks unless `take` is true, in which case ownership flips to person (reclaimed). */
  personWrite(slot: string | undefined, take: boolean): PersonCheck
  /** Explicitly reclaims an agent-owned `slot` for the person. Returns true if ownership changed. */
  personTake(slot: string): boolean
  /** Drops tracked ownership for closed tabs no longer present in `openSlots`. */
  prune(openSlots: readonly string[]): void
  /** Current active (agent-owned or reclaimed) slots, after expiring any stale leases. */
  snapshot(): OwnerSnapshot
  /** Cancels any pending lease expiry timer. */
  close(): void
}

export function ownership(options: OwnershipOptions = {}): Ownership {
  const command = options.command ?? "baba"
  const leaseMs = options.leaseMs ?? OWNER_LEASE_MS
  const now = options.now ?? (() => Date.now())
  const slots = new Map<string, OwnerEntry>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let lastSent = "{}"

  const buildSnapshot = (): OwnerSnapshot => {
    const out: OwnerSnapshot = {}

    for (const [slot, entry] of slots) {
      out[slot] =
        entry.owner === "agent"
          ? { owner: "agent", since: entry.since, edits: entry.edits }
          : { owner: "person", reclaimed: true, reclaimedAt: entry.reclaimedAt }
    }

    return out
  }

  const reschedule = () => {
    clearTimeout(timer)
    timer = undefined

    let nextExpiry = Infinity
    const t = now()

    for (const entry of slots.values()) {
      if (entry.owner === "agent") nextExpiry = Math.min(nextExpiry, entry.touched + leaseMs)
    }
    if (Number.isFinite(nextExpiry)) {
      const wait = Math.max(1, nextExpiry - t)

      timer = setTimeout(() => {
        if (sweep()) emit()
        reschedule()
      }, wait)
      timer.unref()
    }
  }

  const sweep = (): boolean => {
    const t = now()
    let changed = false

    for (const [slot, entry] of slots) {
      if (entry.owner === "agent" && t - entry.touched >= leaseMs) {
        slots.delete(slot)
        changed = true
      }
    }

    return changed
  }

  const emit = () => {
    const snap = buildSnapshot()
    const serialized = JSON.stringify(snap)

    if (serialized === lastSent) return
    lastSent = serialized
    options.onChange?.(snap)
  }

  const sync = () => {
    reschedule()
    emit()
  }

  return {
    slotOf,

    agentRead(slot, _actor) {
      const expired = sweep()

      if (expired) sync()
      if (!slot) return {}

      const entry = slots.get(slot)

      if (!entry) return {}
      if (entry.owner === "person") return { refused: reclaimedReason(slot, command) }

      entry.touched = now()
      reschedule()

      return { steer: holdLine(slot, entry.edits, command) }
    },

    agentCanWrite(slot) {
      const expired = sweep()

      if (expired) sync()
      if (!slot) return undefined

      const entry = slots.get(slot)

      if (entry?.owner === "person") return { refused: reclaimedReason(slot, command) }

      return undefined
    },

    agentWrite(slot, actor) {
      const expired = sweep()

      if (expired) sync()
      if (!slot) return {}

      const t = now()
      const entry = slots.get(slot)

      if (entry?.owner === "person" && entry.reclaimed) return { refused: reclaimedReason(slot, command) }

      const acquired = entry?.owner !== "agent"
      const next: OwnerEntry =
        entry?.owner === "agent"
          ? { owner: "agent", actor, since: entry.since, touched: t, edits: entry.edits + 1 }
          : { owner: "agent", actor, since: t, touched: t, edits: 1 }

      slots.set(slot, next)
      sync()

      return { steer: holdLine(slot, next.edits, command), acquired }
    },

    agentDone(slot) {
      sweep()

      const released: string[] = []
      const all = !slot || (slot === "/" && !slots.has("/"))

      for (const [key, entry] of [...slots]) {
        if (entry.owner !== "agent") continue
        if (!all && key !== slot) continue
        slots.delete(key)
        released.push(key)
      }
      if (released.length) sync()

      return released
    },

    agentResume(slot) {
      sweep()

      const resumed: string[] = []
      const all = !slot || (slot === "/" && !slots.has("/"))

      for (const [key, entry] of [...slots]) {
        if (entry.owner !== "person" || !entry.reclaimed) continue
        if (!all && key !== slot) continue
        slots.delete(key)
        resumed.push(key)
      }
      if (resumed.length) sync()

      return resumed
    },

    personWrite(slot, take) {
      const expired = sweep()

      if (expired) sync()
      if (!slot) return { blocked: false, took: false }

      const entry = slots.get(slot)

      if (entry?.owner !== "agent") return { blocked: false, took: false }
      if (!take) return { blocked: true, slot, edits: entry.edits, since: entry.since }

      slots.set(slot, { owner: "person", reclaimed: true, reclaimedAt: now() })
      sync()

      return { blocked: false, took: true }
    },

    personTake(slot) {
      const expired = sweep()

      if (expired) sync()

      const entry = slots.get(slot)

      if (entry?.owner !== "agent") return false
      slots.set(slot, { owner: "person", reclaimed: true, reclaimedAt: now() })
      sync()

      return true
    },

    prune(openSlots) {
      sweep()

      const allowed = new Set(openSlots)
      let changed = false

      for (const key of [...slots.keys()]) {
        if (key !== "/" && !allowed.has(key)) {
          slots.delete(key)
          changed = true
        }
      }
      if (changed) sync()
    },

    snapshot() {
      if (sweep()) sync()

      return buildSnapshot()
    },

    close() {
      clearTimeout(timer)
      timer = undefined
    },
  }
}
