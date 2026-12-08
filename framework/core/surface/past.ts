// Turn-level version history and atomic Undo/Redo/Reset per part (tab). Because at most one actor owns a tab at a time,
// consecutive mutations by the same actor kind (person vs agent) group automatically into one turn stretch; switching
// actor kinds or sealing explicitly (e.g. `done` or `take control`) commits that stretch as a single undoable version.
import { isPerson } from "../session.ts"

/** Maximum kept versions per part before the oldest are pruned. */
export const MAX_VERSIONS = 50

export type ActorKind = "person" | "agent" | "surface"
export type VersionInfo = { n: number; by: ActorKind; t: number; ops: number }
export type StepInfo = { by: ActorKind; ops: number; what: "edits" | "version" }
export type PastSummary = {
  list: VersionInfo[]
  head?: number
  open?: { by: ActorKind; ops: number }
  undo?: StepInfo
  redo?: StepInfo
}

type StoredVersion = VersionInfo & { state: unknown }
type OpenTurn = { by: ActorKind; since: number; ops: number; base: unknown }
type RedoTurn = { by: ActorKind; ops: number; state: unknown; base: unknown }

type PartHistory = {
  seq: number
  versions: StoredVersion[]
  head: number
  open?: OpenTurn
  redoOpen?: RedoTurn
}

type PersistedPart = {
  seq: number
  versions: StoredVersion[]
  head: number
  open?: OpenTurn
}

export type PersistedPast = Record<string, PersistedPart>

const clone = <T>(value: T): T => (value === undefined ? value : structuredClone(value))

export const actorKind = (actor: string): ActorKind =>
  isPerson(actor) ? "person" : actor.startsWith("agent:") ? "agent" : "surface"

export type PastStore = {
  /** Records a non-quiet commit on `part`, transitioning from `before` to `after` by `actor`. */
  record(part: string, actor: string, before: unknown, after: unknown, t: number): void
  /** Seals any open turn stretch on `part` into a committed version, given `part`'s current state. */
  seal(part: string, current: unknown, t: number): boolean
  /** Summary of `part`'s versions, open stretch, and available undo/redo steps. */
  summary(part: string): PastSummary
  /** Undoes the open turn stretch or steps back one version; returns the target state to restore, or a refusal reason. */
  undo(part: string, current: unknown): { state: unknown } | { cannot: string }
  /** Re-applies the last undone open turn or steps forward one version; returns the target state, or a refusal reason. */
  redo(part: string): { state: unknown } | { cannot: string }
  /** Reverts uncommitted person edits on `part` back to the start of the current person stretch. */
  reset(part: string): { state: unknown } | { cannot: string }
  /** Jumps to committed version `n` on `part`, sealing any open stretch first so nothing is lost. */
  goto(part: string, n: number, current: unknown, t: number): { state: unknown } | { cannot: string }
  /** Drops history for parts no longer present. */
  keep(parts: readonly string[]): void
  /** Serializable snapshot for persistence. */
  export(): PersistedPast
}

export function pastStore(initial?: unknown): PastStore {
  const parts = new Map<string, PartHistory>()

  if (initial && typeof initial === "object" && !Array.isArray(initial)) {
    for (const [key, raw] of Object.entries(initial as Record<string, unknown>)) {
      if (!raw || typeof raw !== "object") continue
      const entry = raw as Partial<PersistedPart>

      if (typeof entry.seq !== "number" || !Array.isArray(entry.versions) || typeof entry.head !== "number") continue
      parts.set(key, {
        seq: entry.seq,
        versions: entry.versions.map((v) => ({ n: v.n, by: v.by, t: v.t, ops: v.ops, state: clone(v.state) })),
        head: entry.head,
        ...(entry.open && { open: { ...entry.open, base: clone(entry.open.base) } }),
      })
    }
  }

  const ensure = (part: string): PartHistory => {
    let h = parts.get(part)

    if (!h) {
      h = { seq: 0, versions: [], head: 0 }
      parts.set(part, h)
    }

    return h
  }

  const trim = (h: PartHistory) => {
    if (h.versions.length <= MAX_VERSIONS) return
    h.versions.splice(0, h.versions.length - MAX_VERSIONS)
    if (!h.versions.some((v) => v.n === h.head)) h.head = h.versions.at(-1)?.n ?? 0
  }

  const dropFuture = (h: PartHistory) => {
    delete h.redoOpen

    const idx = h.versions.findIndex((v) => v.n === h.head)

    if (idx >= 0 && idx < h.versions.length - 1) h.versions.splice(idx + 1)
  }

  const pushVersion = (h: PartHistory, by: ActorKind, t: number, ops: number, state: unknown) => {
    dropFuture(h)
    const n = ++h.seq

    h.versions.push({ n, by, t, ops, state: clone(state) })
    h.head = n
    trim(h)
  }

  const headIndex = (h: PartHistory) => h.versions.findIndex((v) => v.n === h.head)

  return {
    record(part, actor, before, after, t) {
      const by = actorKind(actor)

      if (by === "surface") return

      const h = ensure(part)

      // Seed v0 baseline once before the first recorded change so version 1 can always be undone cleanly.
      if (h.versions.length === 0 && !h.open) {
        h.versions.push({ n: 0, by: "surface", t, ops: 0, state: clone(before) })
        h.head = 0
      }

      if (h.open) {
        if (h.open.by === by) {
          h.open.ops += 1
          delete h.redoOpen

          return
        }
        // Actor flipped: seal the completed turn stretch using the state right before this new actor's edit.
        pushVersion(h, h.open.by, t, h.open.ops, before)
        h.open = { by, since: t, ops: 1, base: clone(before) }

        return
      }

      dropFuture(h)
      h.open = { by, since: t, ops: 1, base: clone(before) }
      void after
    },

    seal(part, current, t) {
      const h = parts.get(part)

      if (!h?.open || h.open.ops <= 0) return false
      pushVersion(h, h.open.by, t, h.open.ops, current)
      delete h.open

      return true
    },

    summary(part) {
      const h = parts.get(part)

      if (!h) return { list: [] }

      const list: VersionInfo[] = h.versions.filter((v) => v.n > 0).map(({ n, by, t, ops }) => ({ n, by, t, ops }))
      const idx = headIndex(h)
      const currentVersion = idx >= 0 ? h.versions[idx] : undefined
      const undo: StepInfo | undefined = h.open
        ? { by: h.open.by, ops: h.open.ops, what: "edits" }
        : currentVersion && currentVersion.n > 0 && idx > 0
          ? { by: currentVersion.by, ops: currentVersion.ops, what: "version" }
          : undefined
      const nextVersion = idx >= 0 ? h.versions[idx + 1] : undefined
      const redo: StepInfo | undefined = h.redoOpen
        ? { by: h.redoOpen.by, ops: h.redoOpen.ops, what: "edits" }
        : nextVersion
          ? { by: nextVersion.by, ops: nextVersion.ops, what: "version" }
          : undefined

      return {
        list,
        ...(h.head > 0 && { head: h.head }),
        ...(h.open && { open: { by: h.open.by, ops: h.open.ops } }),
        ...(undo && { undo }),
        ...(redo && { redo }),
      }
    },

    undo(part, current) {
      const h = parts.get(part)

      if (!h) return { cannot: "nothing to undo" }
      if (h.open) {
        const base = clone(h.open.base)

        h.redoOpen = { by: h.open.by, ops: h.open.ops, state: clone(current), base: clone(h.open.base) }
        delete h.open

        return { state: base }
      }

      const idx = headIndex(h)

      if (idx <= 0) return { cannot: "nothing to undo" }
      const target = h.versions[idx - 1]!

      h.head = target.n
      delete h.redoOpen

      return { state: clone(target.state) }
    },

    redo(part) {
      const h = parts.get(part)

      if (!h) return { cannot: "nothing to redo" }
      if (h.redoOpen) {
        const restored = clone(h.redoOpen.state)

        h.open = { by: h.redoOpen.by, since: Date.now(), ops: h.redoOpen.ops, base: clone(h.redoOpen.base) }
        delete h.redoOpen

        return { state: restored }
      }

      const idx = headIndex(h)

      if (idx < 0 || idx >= h.versions.length - 1) return { cannot: "nothing to redo" }
      const target = h.versions[idx + 1]!

      h.head = target.n

      return { state: clone(target.state) }
    },

    reset(part) {
      const h = parts.get(part)

      if (!h?.open || h.open.by !== "person") return { cannot: "no uncommitted person edits to reset" }
      const base = clone(h.open.base)

      delete h.open
      delete h.redoOpen

      return { state: base }
    },

    goto(part, n, current, t) {
      const h = parts.get(part)

      if (!h) return { cannot: `version ${n} not found` }
      if (h.open) {
        pushVersion(h, h.open.by, t, h.open.ops, current)
        delete h.open
      }

      const target = h.versions.find((v) => v.n === n)

      if (!target) return { cannot: `version ${n} not found` }
      h.head = target.n
      delete h.redoOpen

      return { state: clone(target.state) }
    },

    keep(active) {
      const set = new Set(active)

      for (const key of [...parts.keys()]) {
        if (key !== "default" && !set.has(key)) parts.delete(key)
      }
    },

    export() {
      const out: PersistedPast = {}

      for (const [key, h] of parts) {
        out[key] = {
          seq: h.seq,
          versions: h.versions,
          head: h.head,
          ...(h.open && { open: h.open }),
        }
      }

      return out
    },
  }
}
