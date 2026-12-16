// A browser tab's own state: kept in sessionStorage, so a reload keeps it and another browser tab never sees it. And
// how a tab follows the agent: where it last pointed, once its count has moved since the tab last saw it.
import { useCallback, useState } from "react"
import { escaped } from "./routes.ts"
import type { Pointed } from "./types.ts"

/** What the tab keeps under a key, or `init` where it keeps nothing readable. */
export const read = <T>(key: string, init: T): T => {
  try {
    const raw = sessionStorage.getItem(key)

    return raw === null ? init : (JSON.parse(raw) as T)
  } catch {
    return init
  }
}

/** The value `next` makes of `was`, kept under the key. */
export const kept = <T>(key: string, was: T, next: T | ((was: T) => T)): T => {
  const now = typeof next === "function" ? (next as (was: T) => T)(was) : next

  try {
    sessionStorage.setItem(key, JSON.stringify(now))
  } catch {
    // A browser that keeps nothing keeps it for this page's life.
  }

  return now
}

export function useOwn<T>(key: string, init: T): [T, (next: T | ((was: T) => T)) => void] {
  const [value, setValue] = useState(() => read(key, init))
  const set = useCallback((next: T | ((was: T) => T)) => setValue((was) => kept(key, was, next)), [key])

  return [value, set]
}

/** A path's folders from the top, the path itself left out: what must be unfolded to show it. */
export const above = (path: string) => path.split("/").slice(0, -1).map((_, i, all) => all.slice(0, i + 1).join("/"))

/**
 * What a tab does as the overview arrives, `seen` the count it last saw (undefined before its first overview) and
 * `shown` the file its route shows: once the count has moved, it takes the agent's filter, unfolds to where it pointed
 * and goes to a file it pointed at, escaped. A tab that just loaded only notes the count.
 */
export const followed = (pointed: Pointed | undefined, seen: number | undefined, shown: string | undefined) => {
  const n = pointed?.n ?? 0

  if (seen === undefined || !pointed || pointed.n === seen) return { seen: n }

  return {
    seen: n,
    ...(pointed.query !== undefined && { query: pointed.query }),
    ...(pointed.path !== undefined && { unfold: [...above(pointed.path), ...(pointed.dir && pointed.path ? [pointed.path] : [])] }),
    ...(pointed.at && pointed.path !== shown && { go: escaped(pointed.at) }),
  }
}
