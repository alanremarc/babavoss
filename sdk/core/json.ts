// What the core does to values of a program: a copy as JSON, keys in one order, and a view whose actions are always a list

import type { BabaView } from "../contracts/index.ts"

export function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

/** A program written in plain JavaScript can leave `actions` out, which means none. */
export function withActions(view: BabaView): BabaView {
  const { actions } = view as Partial<BabaView>

  return actions ? view : { ...view, actions: [] }
}

/** The same value with the keys of every object in one order, so equal values read the same. */
export function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortKeys)
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {}
    for (const k of Object.keys(value as Record<string, unknown>).sort()) {
      out[k] = sortKeys((value as Record<string, unknown>)[k])
    }

    return out
  }

  return value
}
