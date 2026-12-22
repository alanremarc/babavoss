// Blueprint state for story() specs: one value that several mock babas share, versioned like the real file

import { ERROR_CODES } from "../contracts/index.ts"
import type { BlueprintState, CapabilityName, HostBlueprintClient, HostErrorShape } from "../contracts/index.ts"

export interface MockBlueprintState {
  readonly current: BlueprintState
  /** Writes as somebody else would: another baba, or git. Every watching baba hears of it. */
  set(state: unknown): void
  /** Makes the file unreadable, as an unresolved merge conflict does. The next `set` repairs it. */
  break(): void
  client(record: (method: CapabilityName, params: unknown) => void): HostBlueprintClient
}

function sorted(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sorted)
  }
  if (typeof value !== "object" || value === null) {
    return value
  }

  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, item]) => [key, sorted(item)]),
  )
}

function versionOf(text: string): string {
  let hash = 0x811c9dc5

  for (let i = 0; i < text.length; i += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193)
  }

  return (hash >>> 0).toString(16).padStart(8, "0")
}

function refuse(code: HostErrorShape["code"], message: string): never {
  throw Object.assign(new Error(message), { shape: { code, message } })
}

export function mockBlueprintState(initial?: unknown): MockBlueprintState {
  let text: string | null = null
  let broken = false
  const listeners = new Set<(change: { readonly version: string }) => void>()

  const current = (): BlueprintState => ({ state: text === null ? null : JSON.parse(text), version: text === null ? "" : versionOf(text) })

  function put(state: unknown): string {
    const next = JSON.stringify(sorted(state))

    if (next !== text || broken) {
      text = next
      broken = false
      announce()
    }

    return versionOf(next)
  }

  function announce(): void {
    const version = broken ? "broken" : current().version

    for (const listener of listeners) {
      queueMicrotask(() => listener({ version }))
    }
  }

  function readable(): void {
    if (broken) {
      refuse(ERROR_CODES.E_BROKEN_STATE, "the blueprint state file is not valid JSON")
    }
  }

  if (initial !== undefined) {
    put(initial)
  }

  return {
    get current(): BlueprintState {
      return current()
    },
    set(state: unknown): void {
      put(state)
    },
    break(): void {
      broken = true
      announce()
    },
    client: (record) => ({
      async read<T>(): Promise<BlueprintState<T>> {
        record("host.blueprint.read", {})
        readable()

        return current() as BlueprintState<T>
      },
      async write({ state, version }): Promise<{ version: string }> {
        record("host.blueprint.write", { state, version })
        readable()
        if (state === undefined) {
          refuse(ERROR_CODES.E_INVALID_REQUEST, "state is missing")
        }
        if (version !== current().version) {
          refuse(ERROR_CODES.E_STALE, "blueprint state changed since it was read. Read it again, then write.")
        }

        return { version: put(state) }
      },
      async watch(onChange): Promise<{ close(): Promise<void> }> {
        record("host.blueprint.watch", {})
        listeners.add(onChange)

        return {
          async close(): Promise<void> {
            listeners.delete(onChange)
          },
        }
      },
    }),
  }
}
