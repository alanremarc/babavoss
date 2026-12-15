// Shell presence & member call pulse tracking: records agent calls per tab, pulses rail faces, and schedules dot fade-outs.
import { useCallback, useEffect, useState } from "react"
import { agentNameOf } from "../../../core/session.ts"
import { heard, nextChange, prune, type Presence } from "./presence.ts"

const who = (actor: string) => agentNameOf(actor) ?? "root"

export function usePresence() {
  const [presence, setPresence] = useState<Presence>({})
  const [drawnAt, setDrawnAt] = useState(() => Date.now())
  const [pulses, setPulses] = useState<Readonly<Record<string, number>>>({})

  const pulseMember = useCallback((actor: string) => {
    setPulses((cur) => ({ ...cur, [who(actor)]: (cur[who(actor)] ?? 0) + 1 }))
  }, [])

  const markTabPresence = useCallback((tab: string, actor: string) => {
    const now = Date.now()

    setPresence((cur) => heard(cur, { tab, actor }, now))
    setDrawnAt(now)
  }, [])

  // A face fades, then is gone, with no call to say so: the page draws again when the next one does.
  useEffect(() => {
    const at = nextChange(presence, drawnAt)

    if (at === undefined) return

    const timer = window.setTimeout(() => {
      const now = Date.now()

      setDrawnAt(now)
      setPresence((cur) => prune(cur, now))
    }, at - drawnAt)

    return () => clearTimeout(timer)
  }, [presence, drawnAt])

  return { presence, drawnAt, pulses, pulseMember, markTabPresence }
}
