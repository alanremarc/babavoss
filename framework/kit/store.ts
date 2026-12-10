// Minimal selector-based state store (`createStore`) built on React's `useSyncExternalStore`.
// Gives multi-slot surfaces one opinionated, zero-dependency primitive for ephemeral/cross-slot UI state
// (active tool, filter query, camera/zoom, local toggles) without prop-drilling or whole-page re-renders.
import { useCallback, useSyncExternalStore } from "react"

export type StoreSetter<S> = Partial<S> | ((prev: S) => Partial<S>)

export type StoreHook<S> = {
  (): S
  <T>(selector: (state: S) => T): T
  get: () => S
  set: (patch: StoreSetter<S>) => void
  reset: () => void
  subscribe: (listener: () => void) => () => void
}

/** Creates a typed reactive store hook with selector subscriptions (`useStore(s => s.field)` and `useStore.set(...)`). */
export function createStore<S extends Record<string, unknown>>(initial: S): StoreHook<S> {
  const snapshot = { ...initial }
  let state: S = { ...snapshot }
  const listeners = new Set<() => void>()

  const get = () => state
  const subscribe = (listener: () => void) => {
    listeners.add(listener)

    return () => {
      listeners.delete(listener)
    }
  }
  const emit = () => {
    for (const listener of Array.from(listeners)) listener()
  }
  const set = (patch: StoreSetter<S>) => {
    const partial = typeof patch === "function" ? patch(state) : patch
    const next = { ...state, ...partial }
    let changed = false

    for (const key of Object.keys(partial) as (keyof S)[]) {
      if (!Object.is(state[key], next[key])) {
        changed = true
        break
      }
    }
    if (!changed) return
    state = next
    emit()
  }
  const reset = () => {
    state = { ...snapshot }
    emit()
  }

  function useStore(): S
  function useStore<T>(selector: (state: S) => T): T
  function useStore<T>(selector?: (state: S) => T): S | T {
    const select = useCallback(() => (selector ? selector(state) : state), [selector])

    return useSyncExternalStore(subscribe, select, select)
  }

  useStore.get = get
  useStore.set = set
  useStore.reset = reset
  useStore.subscribe = subscribe

  return useStore as StoreHook<S>
}
