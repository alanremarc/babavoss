// Connection to the host daemon shared by the picker and the shell: authorized API calls, the event stream, and restart recovery

import { useCallback, useEffect, useRef, useState } from "react"
import type { StudioBootstrap } from "./context.tsx"

export type HostApi = <T>(path: string, init?: RequestInit) => Promise<T>

export interface HostEvent {
  readonly type: string
  readonly payload?: unknown
}

export interface HostConnection {
  readonly api: HostApi
  readonly lostConnection: boolean
  readonly recoverFromHostRestart: (opts?: { forceReload?: boolean; requireNewBoot?: boolean }) => Promise<void>
}

export interface HostListeners {
  /** The stream is up again. Whatever changed while it was down was not sent. */
  readonly onOpen: () => void
  readonly onEvent: (event: HostEvent) => void
}

/** With a workspace slug the event stream carries only that workspace. */
export function useHostConnection(
  bootstrap: StudioBootstrap,
  listeners: HostListeners,
  slug?: string,
): HostConnection {
  const [lostConnection, setLostConnection] = useState(false)
  const recoveryInFlightRef = useRef(false)
  const listenersRef = useRef(listeners)
  listenersRef.current = listeners

  const recoverFromHostRestart = useCallback(
    async (opts: { forceReload?: boolean; requireNewBoot?: boolean } = {}) => {
      if (recoveryInFlightRef.current) {
        return
      }
      recoveryInFlightRef.current = true
      setLostConnection(true)
      const deadline = Date.now() + 30_000

      if (opts.requireNewBoot) {
        await new Promise((r) => setTimeout(r, 350))
      }

      try {
        while (Date.now() < deadline) {
          try {
            const res = await fetch("/__api/ping", { cache: "no-store" })

            if (res.ok) {
              const body = (await res.json()) as { ok?: boolean; bootId?: string }
              const bootChanged = Boolean(bootstrap.bootId && body.bootId && body.bootId !== bootstrap.bootId)

              if (opts.requireNewBoot && !bootChanged && bootstrap.bootId) {
                // Old daemon has not finished exiting yet; wait for the new bootId
              } else if (opts.forceReload || bootChanged) {
                location.reload()

                return
              } else {
                setLostConnection(false)

                return
              }
            }
          } catch {
            // Daemon is still restarting
          }
          await new Promise((r) => setTimeout(r, 300))
        }
      } finally {
        recoveryInFlightRef.current = false
      }
    },
    [bootstrap.bootId],
  )

  const api = useCallback(
    async <T,>(path: string, init: RequestInit = {}): Promise<T> => {
      const headers = new Headers(init.headers)
      headers.set("authorization", `Bearer ${bootstrap.token}`)
      if (init.body && !headers.has("content-type")) {
        headers.set("content-type", "application/json")
      }
      const res = await fetch(path, { ...init, headers })

      if (res.status === 401) {
        void recoverFromHostRestart({ forceReload: true })
        throw new Error("Host session rotated; reloading studio")
      }

      const data = (await res.json()) as T

      if (res.status >= 500) {
        const msg =
          data && typeof data === "object" && "error" in data
            ? String((data as { error?: { message?: string } }).error?.message ?? `HTTP ${res.status}`)
            : `HTTP ${res.status}`
        throw new Error(msg)
      }

      return data
    },
    [bootstrap.token, recoverFromHostRestart],
  )

  useEffect(() => {
    const project = slug ? `&project=${encodeURIComponent(slug)}` : ""
    const es = new EventSource(`/__api/events?token=${encodeURIComponent(bootstrap.token)}${project}`)
    let lostTimer: ReturnType<typeof setTimeout> | undefined
    let wasUp = false

    es.onopen = () => {
      wasUp = true
      if (lostTimer) {
        clearTimeout(lostTimer)
        lostTimer = undefined
      }
      setLostConnection(false)
      listenersRef.current.onOpen()
    }
    es.onerror = () => {
      if (es.readyState === EventSource.CLOSED) {
        void recoverFromHostRestart({ forceReload: true })

        return
      }
      if (wasUp && !lostTimer) {
        lostTimer = setTimeout(() => {
          setLostConnection(true)
          void recoverFromHostRestart()
        }, 700)
      }
    }
    es.onmessage = (ev) => {
      try {
        listenersRef.current.onEvent(JSON.parse(ev.data) as HostEvent)
      } catch {
        // Ignore malformed SSE frame
      }
    }

    return () => {
      if (lostTimer) {
        clearTimeout(lostTimer)
      }
      es.close()
    }
  }, [bootstrap.token, recoverFromHostRestart, slug])

  return { api, lostConnection, recoverFromHostRestart }
}
