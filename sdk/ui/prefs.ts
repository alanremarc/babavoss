// Local per-origin UI preference persistence (sidebar widths, collapses, tree folds) in the browser's own storage

import { useCallback, useState, useSyncExternalStore } from "react"

const cache = new Map<string, string>()
const listeners = new Map<string, Set<() => void>>()

export function readPref(key: string): string | null {
  if (cache.has(key)) {
    return cache.get(key)!
  }
  try {
    const val = typeof localStorage !== "undefined" ? localStorage.getItem(key) : null

    if (val !== null) {
      cache.set(key, val)
    }

    return val
  } catch {
    return null
  }
}

export function writePref(key: string, value: string): void {
  if (cache.get(key) === value) {
    return
  }
  cache.set(key, value)
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(key, value)
    }
  } catch {
    // Ignore storage quota or sandbox errors
  }
  for (const fn of listeners.get(key) ?? []) {
    fn()
  }
}

function subscribePref(key: string, fn: () => void): () => void {
  let set = listeners.get(key)

  if (!set) {
    set = new Set()
    listeners.set(key, set)
  }
  set.add(fn)

  return () => {
    set.delete(fn)
    if (!set.size) {
      listeners.delete(key)
    }
  }
}

function decodePref<T extends string | number | boolean>(raw: string | null, fallback: T): T {
  if (raw === null) {
    return fallback
  }
  if (typeof fallback === "boolean") {
    return (raw === "1" ? true : raw === "0" ? false : fallback) as T
  }
  if (typeof fallback === "number") {
    const n = Number.parseFloat(raw)

    return (Number.isFinite(n) ? n : fallback) as T
  }

  return raw as T
}

function encodePref(value: string | number | boolean): string {
  if (typeof value === "boolean") {
    return value ? "1" : "0"
  }

  return String(value)
}

const noopSubscribe = () => () => {}

export function usePref<T extends string | number | boolean>(
  key: string | undefined,
  initial: T,
): [T, (next: T | ((prev: T) => T)) => void] {
  const [local, setLocal] = useState<T>(initial)
  const subscribe = useCallback((fn: () => void) => (key ? subscribePref(key, fn) : noopSubscribe()), [key])
  const get = useCallback(() => (key ? decodePref(readPref(key), initial) : initial), [key, initial])
  const persisted = useSyncExternalStore(subscribe, get, () => initial)
  const set = useCallback(
    (next: T | ((prev: T) => T)) => {
      if (!key) {
        setLocal(next)

        return
      }
      const current = decodePref(readPref(key), initial)
      const resolved = typeof next === "function" ? (next as (prev: T) => T)(current) : next

      writePref(key, encodePref(resolved))
    },
    [key, initial],
  )

  return [key ? persisted : local, set]
}
