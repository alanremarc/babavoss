// React Surface bridge hook (`useSurface`) and zero-boilerplate page mounter (`mountBabaUi`) for opt-in kit skills

import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react"
import { createRoot } from "react-dom/client"
import type { ViewSnapshot } from "../contracts/index.ts"
import {
  connectSurface,
  createFollowerBridge,
  getPageId,
  type FollowerBridge,
  type PersonActResponse,
  type SurfaceLeaseRole,
} from "../client/index.ts"
import { TooltipProvider } from "./components/tooltip.tsx"

export interface UseSurfaceState {
  readonly view: ViewSnapshot | null
  readonly gen: number
  readonly role: SurfaceLeaseRole
  readonly pageId: string | undefined
  readonly offered: ReadonlySet<string>
  readonly error: string | null
  readonly clearError: () => void
  readonly refresh: (route?: string) => Promise<void>
  readonly act: (handle: string, payload?: unknown, route?: string) => Promise<PersonActResponse>
  readonly stealLease: () => void
}

export function useSurface(route = "/"): UseSurfaceState {
  const bridgeRef = useRef<FollowerBridge | null>(null)

  if (!bridgeRef.current) {
    bridgeRef.current = createFollowerBridge(connectSurface())
  }
  const bridge = bridgeRef.current

  const [view, setView] = useState<ViewSnapshot | null>(null)
  const [gen, setGen] = useState<number>(() => bridge.getGen())
  const [role, setRole] = useState<SurfaceLeaseRole>(() => bridge.getRole())
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const offView = bridge.onView((ev) => {
      setGen(ev.gen)
      setView(ev.view)
    })
    const offRole = bridge.onRole((ev) => {
      setRole(ev.role)
      setGen(ev.gen)
    })

    let cancelled = false
    void bridge.refresh(route).then((res) => {
      if (!cancelled) {
        setGen(res.gen)
        setView(res.view)
      }
    }).catch((err: unknown) => {
      if (!cancelled) {
        setError(err instanceof Error ? err.message : String(err))
      }
    })

    return () => {
      cancelled = true
      offView()
      offRole()
    }
  }, [bridge, route])

  const refresh = useCallback(
    async (nextRoute = route) => {
      const res = await bridge.refresh(nextRoute)
      setGen(res.gen)
      setView(res.view)
    },
    [bridge, route],
  )

  const act = useCallback(
    async (handle: string, payload?: unknown, nextRoute = route): Promise<PersonActResponse> => {
      setError(null)
      const res = await bridge.dispatch(handle, payload, nextRoute)

      if (!res.result.ok) {
        setError(res.result.reason)
      }
      if (res.view) {
        setGen(res.gen)
        setView(res.view)
      }

      return res
    },
    [bridge, route],
  )

  const offered = useMemo<ReadonlySet<string>>(
    () => new Set((view?.handles ?? []).map((h) => h.name)),
    [view],
  )

  return {
    view,
    gen,
    role,
    pageId: getPageId(),
    offered,
    error,
    clearError: () => setError(null),
    refresh,
    act,
    stealLease: () => bridge.stealLease(),
  }
}

export function mountBabaUi(Page: ComponentType, rootId = "app"): void {
  const host = document.getElementById(rootId) ?? document.getElementById("root")

  if (!host) {
    return
  }

  createRoot(host).render(
    <TooltipProvider>
      <Page />
    </TooltipProvider>,
  )
}
