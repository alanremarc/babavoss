// Shell supervisor state: tracks process status per surface, bumps iframe restart keys on PID swaps, and handles 1-click restarts.
import { useCallback, useEffect, useRef, useState } from "react"
import type { SupervisedStatus } from "../../../runtime/supervisor.ts"
import type { NotificationInput } from "../../../../ui/notifications.ts"

export function useSupervisor({ notify, onSync }: { notify: (input: NotificationInput) => void; onSync: () => void }) {
  const [supervised, setSupervised] = useState<Record<string, SupervisedStatus>>({})
  const [restartKeys, setRestartKeys] = useState<Record<string, number>>({})
  const lastReadyPid = useRef<Record<string, number>>({})

  const applySupervised = useCallback((map: Record<string, SupervisedStatus>) => {
    setSupervised(map)
    for (const [name, status] of Object.entries(map)) {
      if (status.state === "ready") {
        const prev = lastReadyPid.current[name]

        if (prev !== undefined && prev !== status.pid) {
          setRestartKeys((cur) => ({ ...cur, [name]: (cur[name] ?? 0) + 1 }))
        }
        lastReadyPid.current[name] = status.pid
      }
    }
  }, [])

  const refreshSupervised = useCallback(() => {
    void fetch("/_/supervisor", { headers: { accept: "application/json" } })
      .then((res) => (res.ok ? res.json() : undefined))
      .then((data: Record<string, SupervisedStatus> | undefined) => {
        if (data) applySupervised(data)
      })
      .catch(() => {})
  }, [applySupervised])

  const restartSurface = useCallback(
    async (name: string) => {
      try {
        const res = await fetch(`/_/supervisor/${name}/restart`, { method: "POST" })

        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        setRestartKeys((cur) => ({ ...cur, [name]: (cur[name] ?? 0) + 1 }))
        refreshSupervised()
        onSync()
      } catch (err) {
        notify({ tone: "error", from: name, text: err instanceof Error ? err.message : String(err) })
      }
    },
    [notify, onSync, refreshSupervised]
  )

  useEffect(() => {
    refreshSupervised()
  }, [refreshSupervised])

  return { supervised, restartKeys, applySupervised, refreshSupervised, restartSurface }
}
