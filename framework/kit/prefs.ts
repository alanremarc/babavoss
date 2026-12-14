// Client-side bridge to the project's canonical UI preferences cache (~/.baba/projects/<hash>/prefs.json),
// seeded in #babavoss-settings on initial HTML load and synced back via PATCH /_/prefs.json so sidebar widths, collapse
// states, and tree folds carry across sessions, ports, and git worktrees. Falls back to sessionStorage when unhosted.
import { useCallback, useState, useSyncExternalStore } from "react"
import { sessionMount } from "./mount.ts"

const cache = new Map<string, string>()
const listeners = new Map<string, Set<() => void>>()
const pending: Record<string, string | null> = {}
let loaded = false
let hosted = false
let timer: ReturnType<typeof setTimeout> | undefined

function ensureLoaded() {
  if (loaded) return
  loaded = true
  if (typeof document === "undefined") return

  const node = document.getElementById("babavoss-settings")

  if (!node?.textContent) return
  try {
    const parsed = JSON.parse(node.textContent) as { prefs?: Record<string, unknown> }

    if (parsed && typeof parsed === "object" && parsed.prefs && typeof parsed.prefs === "object") {
      hosted = true
      for (const [k, v] of Object.entries(parsed.prefs)) {
        if (typeof v === "string") cache.set(k, v)
      }
    }
  } catch {}
  if (hosted && typeof window !== "undefined") {
    window.addEventListener("pagehide", flushPrefs)
  }
}

function flushPrefs() {
  clearTimeout(timer)
  timer = undefined

  const keys = Object.keys(pending)

  if (!keys.length || !hosted || typeof fetch === "undefined") return

  const body = JSON.stringify(pending)

  for (const k of keys) delete pending[k]
  void fetch(`${sessionMount()}/_/prefs.json`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body,
    keepalive: true,
  }).catch(() => {})
}

/** Reads a project UI preference from the canonical worktree cache, falling back to sessionStorage. */
export function readPref(key: string): string | null {
  ensureLoaded()
  if (cache.has(key)) return cache.get(key)!
  try {
    return typeof sessionStorage !== "undefined" ? sessionStorage.getItem(key) : null
  } catch {
    return null
  }
}

/** Writes a project UI preference to memory, sessionStorage, and (debounced) the canonical main-worktree prefs file. */
export function writePref(key: string, value: string): void {
  ensureLoaded()
  if (cache.get(key) === value) return
  cache.set(key, value)
  try {
    if (typeof sessionStorage !== "undefined") sessionStorage.setItem(key, value)
  } catch {}
  for (const fn of listeners.get(key) ?? []) fn()
  if (!hosted) return
  pending[key] = value
  clearTimeout(timer)
  timer = setTimeout(flushPrefs, 150)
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
    if (!set.size) listeners.delete(key)
  }
}

function decodePref<T extends string | number | boolean>(raw: string | null, fallback: T): T {
  if (raw === null) return fallback
  if (typeof fallback === "boolean") return (raw === "1" ? true : raw === "0" ? false : fallback) as T
  if (typeof fallback === "number") {
    const n = Number.parseFloat(raw)

    return (Number.isFinite(n) ? n : fallback) as T
  }

  return raw as T
}

function encodePref(value: string | number | boolean): string {
  if (typeof value === "boolean") return value ? "1" : "0"

  return String(value)
}

const noopSubscribe = () => () => {}

/**
 * Typed reactive hook over the canonical project UI preferences cache (`prefs.json`).
 * Persists boolean, number, or string layout habits cleanly across sessions, ports, and git worktrees.
 * When `key` is `undefined`, falls back to local component state without touching shared preferences.
 */
export function usePref<T extends string | number | boolean>(key: string | undefined, initial: T): [T, (next: T | ((prev: T) => T)) => void] {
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
