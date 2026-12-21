// In-memory stand-in for the part of Claude's `db` capability the artifact relay uses

import type { RelayCollection, RelayDb, RelayDocument, RelaySnapshot } from "../../sdk/client/artifact-relay.ts"

type Body = Record<string, unknown>
type Change = { readonly type: "added" | "modified" | "removed"; readonly doc: RelaySnapshot }

export interface MemoryRelayDb extends RelayDb {
  /** Every document now stored, by path. */
  readonly docs: ReadonlyMap<string, Body>
}

export function createMemoryRelayDb(): MemoryRelayDb {
  const docs = new Map<string, Body>()
  const leases = new Map<string, { holder: string; until: number }>()
  const watchers = new Set<(path: string, change: Change) => void>()

  const snapshot = (path: string, body = docs.get(path)): RelaySnapshot => ({
    id: path.slice(path.lastIndexOf("/") + 1),
    exists: body !== undefined,
    data: () => body,
  })

  function announce(path: string, change: Change): void {
    for (const watcher of [...watchers]) {
      queueMicrotask(() => watchers.has(watcher) && watcher(path, change))
    }
  }

  function write(path: string, body: Body): void {
    const type = docs.has(path) ? "modified" : "added"
    // Bodies cross a network in the real store, so they must be plain JSON within its size cap.
    const json = JSON.stringify(body)
    if (json.length > 256 * 1024) {
      throw Object.assign(new Error("document over 256 KiB"), { code: "invalid_argument" })
    }
    docs.set(path, JSON.parse(json) as Body)
    announce(path, { type, doc: snapshot(path) })
  }

  function doc(path: string): RelayDocument {
    return {
      get: async () => snapshot(path),
      set: async (data) => write(path, data),
      delete: async () => {
        const last = docs.get(path)
        if (docs.delete(path)) {
          announce(path, { type: "removed", doc: snapshot(path, last) })
        }
      },
      acquire: async ({ holder, ttlMs }) => {
        const lease = leases.get(path)
        if (lease && lease.holder !== holder && lease.until > Date.now()) {
          return { acquired: false }
        }
        leases.set(path, { holder, until: Date.now() + ttlMs })
        write(path, docs.get(path) ?? {})

        return { acquired: true }
      },
      onSnapshot: (next) => {
        const watcher = (changed: string, change: Change): void => {
          if (changed === path) {
            next(change.type === "removed" ? snapshot(path) : change.doc)
          }
        }
        watchers.add(watcher)
        queueMicrotask(() => next(snapshot(path)))

        return () => watchers.delete(watcher)
      },
    }
  }

  function collection(prefix: string): RelayCollection {
    const inside = (path: string): boolean => path.slice(0, path.lastIndexOf("/")) === prefix
    const all = (): RelaySnapshot[] => [...docs.keys()].filter(inside).map((path) => snapshot(path))

    return {
      doc: (id) => doc(`${prefix}/${id}`),
      get: async () => ({ docs: all() }),
      onSnapshot: (next) => {
        const watcher = (path: string, change: Change): void => {
          if (inside(path)) {
            next({ docChanges: () => [change] })
          }
        }
        watchers.add(watcher)
        const first = all().map((found): Change => ({ type: "added", doc: found }))
        queueMicrotask(() => next({ docChanges: () => first }))

        return () => watchers.delete(watcher)
      },
    }
  }

  return { docs, collection }
}
