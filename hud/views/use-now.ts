// The time as React state, for texts that say how long ago something was

import { useEffect, useState } from "react"

export function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(Date.now)

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs)

    return () => clearInterval(timer)
  }, [everyMs])

  return now
}
