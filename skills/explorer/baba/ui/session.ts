// A browser tab's own state: kept in sessionStorage, so a reload keeps it and another browser tab never sees it.
import { useCallback, useState } from "react"

const read = <T>(key: string, init: T): T => {
  try {
    const raw = sessionStorage.getItem(key)

    return raw === null ? init : (JSON.parse(raw) as T)
  } catch {
    return init
  }
}

export function useOwn<T>(key: string, init: T): [T, (next: T | ((was: T) => T)) => void] {
  const [value, setValue] = useState(() => read(key, init))
  const set = useCallback(
    (next: T | ((was: T) => T)) =>
      setValue((was) => {
        const now = typeof next === "function" ? (next as (was: T) => T)(was) : next

        try {
          sessionStorage.setItem(key, JSON.stringify(now))
        } catch {
          // A browser that keeps nothing keeps it for this page's life.
        }

        return now
      }),
    [key]
  )

  return [value, set]
}
