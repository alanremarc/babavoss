// Something that is true for a moment, such as "copied" or a question asked twice

import { useEffect, useState } from "react"

/** False again `ms` after it was set. */
export function useBriefly(ms: number): readonly [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(false)

  useEffect(() => {
    if (!on) {
      return
    }
    const timer = setTimeout(() => setOn(false), ms)

    return () => clearTimeout(timer)
  }, [ms, on])

  return [on, setOn]
}
