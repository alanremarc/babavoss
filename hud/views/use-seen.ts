// Which sessions changed unseen: remembers the gen shown of each, shared by the tabs of this browser

import { useEffect, useMemo, useRef, useState } from "react"
import { readSeen, subscribeSeen, writeSeen } from "../adapters/storage.ts"
import type { SessionSummary } from "../contracts/index.ts"
import { isUnseen, markSeen, pruneSeen } from "../core/sessions.ts"
import type { Seen } from "../core/sessions.ts"

function useIsPageVisible(): boolean {
  const [isVisible, setIsVisible] = useState(() => document.visibilityState === "visible")

  useEffect(() => {
    const onChange = () => setIsVisible(document.visibilityState === "visible")
    document.addEventListener("visibilitychange", onChange)

    return () => document.removeEventListener("visibilitychange", onChange)
  }, [])

  return isVisible
}

/** Ids of the unseen sessions. The one in view counts as seen while the page is visible. */
export function useUnseen(
  sessions: readonly SessionSummary[] | null,
  inView: SessionSummary | undefined
): ReadonlySet<string> {
  const [seen, setSeen] = useState<Seen | null>(readSeen)
  const isVisible = useIsPageVisible()
  const isPruned = useRef(false)

  useEffect(() => subscribeSeen(() => setSeen(readSeen())), [])

  useEffect(() => {
    if (!sessions) return
    // Another tab may have written since. In a browser that never showed the HUD, nothing is news.
    const stored = readSeen()
    const before = stored ?? markSeen({}, sessions)
    // Once per page load: a session deleted while the page is open may be restored, and is no news then.
    const kept = isPruned.current ? before : pruneSeen(before, sessions)
    isPruned.current = true
    const next = inView && isVisible ? markSeen(kept, [inView]) : kept
    if (next !== stored) writeSeen(next)
    setSeen(next)
  }, [inView, isVisible, sessions])

  return useMemo(
    () =>
      new Set(
        (sessions ?? [])
          .filter(
            (session) =>
              seen &&
              !session.closed &&
              isUnseen(session, seen) &&
              !(isVisible && session.sessionId === inView?.sessionId)
          )
          .map((session) => session.sessionId)
      ),
    [inView?.sessionId, isVisible, seen, sessions]
  )
}
