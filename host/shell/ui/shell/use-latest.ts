// Keeps a ref synchronized with the latest value so long-lived event listeners never read stale closures.
import { useRef } from "react"

export function useLatest<T>(value: T) {
  const ref = useRef(value)

  ref.current = value

  return ref
}
