// React hooks (`useBaba`, `useSkillSettings`) and zero-boilerplate UI mounter (`mountBabaUi`) for opt-in kit skills

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentType } from "react"
import { createRoot } from "react-dom/client"
import type {
  ConfigLayer,
  LayeredSkillSettingsSnapshot,
  SettingsLayerOrigin,
  SkillSettingsValues,
  BabaView,
} from "../contracts/index.ts"
import {
  connectSkillSettings,
  connectBaba,
  createFollowerBridge,
  getBabaId,
  getBabaView,
  type FollowerBridge,
  type PersonActResponse,
  type LeaseRole,
} from "../client/index.ts"
import { TooltipProvider } from "./components/tooltip.tsx"

export interface UseBabaState {
  readonly view: BabaView | null
  readonly gen: number
  readonly role: LeaseRole
  readonly babaId: string | undefined
  readonly offered: ReadonlySet<string>
  readonly error: string | null
  readonly clearError: () => void
  readonly refresh: (route?: string) => Promise<void>
  readonly act: (action: string, payload?: unknown, route?: string) => Promise<PersonActResponse>
  readonly stealLease: () => void
}

export interface UseSkillSettingsState<T extends Record<string, unknown>> {
  readonly effective: T
  readonly snapshot: LayeredSkillSettingsSnapshot | null
  readonly originOf: (key: keyof T & string) => SettingsLayerOrigin
  readonly isHomeScoped: boolean
  /** @deprecated Use `isHomeScoped`. */
  readonly isProjectScoped: boolean
  readonly patch: (layer: ConfigLayer, values: Partial<T>) => Promise<LayeredSkillSettingsSnapshot>
  readonly reset: (layer: ConfigLayer, keys?: readonly (keyof T & string)[]) => Promise<LayeredSkillSettingsSnapshot>
  readonly refresh: () => Promise<LayeredSkillSettingsSnapshot>
}

export interface BabaUiOptions {
  readonly settings?: ComponentType
  readonly rootId?: string
}

export function useSkillSettings<T extends Record<string, unknown>>(defaults: T): UseSkillSettingsState<T> {
  const bridgeRef = useRef(connectSkillSettings())
  const bridge = bridgeRef.current

  const subscribe = useCallback((fn: () => void) => bridge.subscribe(fn), [bridge])
  const getSnapshot = useCallback(() => bridge.getSnapshot(), [bridge])
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)

  const effective = useMemo<T>(() => {
    const merged: Record<string, unknown> = { ...defaults }
    if (snapshot?.effective) {
      for (const [k, v] of Object.entries(snapshot.effective)) {
        if (k in defaults && v !== undefined && v !== null) {
          merged[k] = v
        }
      }
    }

    return merged as T
  }, [defaults, snapshot])

  const originOf = useCallback(
    (key: keyof T & string): SettingsLayerOrigin => snapshot?.origins[key] ?? "default",
    [snapshot],
  )

  const patch = useCallback(
    (layer: ConfigLayer, values: Partial<T>) => bridge.patch(layer, values as SkillSettingsValues),
    [bridge],
  )

  const reset = useCallback(
    (layer: ConfigLayer, keys?: readonly (keyof T & string)[]) => bridge.reset(layer, keys),
    [bridge],
  )

  const refresh = useCallback(() => bridge.refresh(), [bridge])

  return {
    effective,
    snapshot,
    originOf,
    isHomeScoped: Boolean(snapshot?.files.home),
    isProjectScoped: Boolean(snapshot?.files.home),
    patch,
    reset,
    refresh,
  }
}

export function useBaba(route = "/"): UseBabaState {
  const bridgeRef = useRef<FollowerBridge | null>(null)

  if (!bridgeRef.current) {
    bridgeRef.current = createFollowerBridge(connectBaba())
  }
  const bridge = bridgeRef.current

  const [view, setView] = useState<BabaView | null>(null)
  const [gen, setGen] = useState<number>(() => bridge.getGen())
  const [role, setRole] = useState<LeaseRole>(() => bridge.getRole())
  const [error, setError] = useState<string | null>(null)
  const readyPostedRef = useRef(false)
  const refreshSeqRef = useRef(0)

  useEffect(() => {
    if (view === null || readyPostedRef.current) {
      return
    }
    readyPostedRef.current = true
    let inner = 0
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => {
        if (typeof window !== "undefined" && window.parent && window.parent !== window) {
          window.parent.postMessage({ type: "baba:ready", babaId: getBabaId() }, "*")
        }
      })
    })

    return () => {
      cancelAnimationFrame(outer)
      if (inner) {
        cancelAnimationFrame(inner)
      }
    }
  }, [view])

  useEffect(() => {
    let cancelled = false

    const syncOwnRoute = (targetRoute: string): void => {
      const seq = ++refreshSeqRef.current
      void bridge.refresh(targetRoute).then((res) => {
        if (!cancelled && seq === refreshSeqRef.current) {
          setGen(res.gen)
          setView(res.view)
        }
      }).catch((err: unknown) => {
        if (!cancelled && seq === refreshSeqRef.current) {
          setError(err instanceof Error ? err.message : String(err))
        }
      })
    }

    const offView = bridge.onView((ev) => {
      setGen(ev.gen)
      if (ev.view.route === route) {
        refreshSeqRef.current += 1
        setView(ev.view)
      } else {
        // Keep the UI pinned to its own route when an agent reads or acts on a scoped route.
        syncOwnRoute(route)
      }
    })
    const offRole = bridge.onRole((ev) => {
      setRole(ev.role)
      setGen(ev.gen)
    })

    syncOwnRoute(route)

    return () => {
      cancelled = true
      offView()
      offRole()
    }
  }, [bridge, route])

  const refresh = useCallback(
    async (nextRoute = route) => {
      const seq = ++refreshSeqRef.current
      const res = await bridge.refresh(nextRoute)
      if (seq === refreshSeqRef.current) {
        setGen(res.gen)
        setView(res.view)
      }
    },
    [bridge, route],
  )

  const act = useCallback(
    async (action: string, payload?: unknown, nextRoute = route): Promise<PersonActResponse> => {
      setError(null)
      const res = await bridge.dispatch(action, payload, nextRoute)

      if (!res.result.ok) {
        setError(res.result.reason)
      }
      if (res.view) {
        setGen(res.gen)
        if (res.view.route === route) {
          refreshSeqRef.current += 1
          setView(res.view)
        } else {
          const seq = ++refreshSeqRef.current
          void bridge.refresh(route).then((own) => {
            if (seq === refreshSeqRef.current) {
              setGen(own.gen)
              setView(own.view)
            }
          }).catch(() => {})
        }
      }

      return res
    },
    [bridge, route],
  )

  const offered = useMemo<ReadonlySet<string>>(
    () => new Set((view?.actions ?? []).map((h) => h.name)),
    [view],
  )

  return {
    view,
    gen,
    role,
    babaId: getBabaId(),
    offered,
    error,
    clearError: () => setError(null),
    refresh,
    act,
    stealLease: () => bridge.stealLease(),
  }
}

export function mountBabaUi(Page: ComponentType, options?: string | BabaUiOptions): void {
  const rootId = typeof options === "string" ? options : (options?.rootId ?? "app")
  const Settings = typeof options === "string" ? undefined : options?.settings
  const host = document.getElementById(rootId) ?? document.getElementById("root")

  if (!host) {
    return
  }

  if (getBabaView() === "settings") {
    createRoot(host).render(
      <TooltipProvider>
        {Settings ? (
          <Settings />
        ) : (
          <div className="flex h-dvh items-center justify-center bg-background p-6 text-body text-muted-foreground">
            No settings component registered for this skill.
          </div>
        )}
      </TooltipProvider>,
    )

    return
  }

  createRoot(host).render(
    <TooltipProvider>
      <Page />
    </TooltipProvider>,
  )
}
