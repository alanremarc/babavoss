// React hooks (`useBaba`, `useSkillSettings`) and `mountScreen`, which renders a page of a baba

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
  getBabaId,
  getPageKind,
  type BabaScreen,
  type ActAnswer,
} from "../client/index.ts"
import { TooltipProvider } from "./components/tooltip.tsx"

export interface UseBabaState {
  readonly view: BabaView | null
  readonly gen: number
  readonly babaId: string | undefined
  readonly offered: ReadonlySet<string>
  readonly error: string | null
  readonly clearError: () => void
  readonly refresh: (route?: string) => Promise<void>
  readonly act: (action: string, payload?: unknown, route?: string) => Promise<ActAnswer>
}

export interface UseSkillSettingsState<T extends Record<string, unknown>> {
  readonly effective: T
  readonly snapshot: LayeredSkillSettingsSnapshot | null
  readonly originOf: (key: keyof T & string) => SettingsLayerOrigin
  readonly isHomeScoped: boolean
  readonly patch: (layer: ConfigLayer, values: Partial<T>) => Promise<LayeredSkillSettingsSnapshot>
  readonly reset: (layer: ConfigLayer, keys?: readonly (keyof T & string)[]) => Promise<LayeredSkillSettingsSnapshot>
  readonly refresh: () => Promise<LayeredSkillSettingsSnapshot>
}

export interface ScreenOptions {
  /** The page of the skill's settings. */
  readonly settings?: ComponentType
  readonly rootId?: string
}

export function useSkillSettings<T extends Record<string, unknown>>(defaults: T): UseSkillSettingsState<T> {
  const connectionRef = useRef(connectSkillSettings())
  const connection = connectionRef.current

  const subscribe = useCallback((fn: () => void) => connection.subscribe(fn), [connection])
  const getSnapshot = useCallback(() => connection.getSnapshot(), [connection])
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
    (layer: ConfigLayer, values: Partial<T>) => connection.patch(layer, values as SkillSettingsValues),
    [connection],
  )

  const reset = useCallback(
    (layer: ConfigLayer, keys?: readonly (keyof T & string)[]) => connection.reset(layer, keys),
    [connection],
  )

  const refresh = useCallback(() => connection.refresh(), [connection])

  return {
    effective,
    snapshot,
    originOf,
    isHomeScoped: Boolean(snapshot?.files.home),
    patch,
    reset,
    refresh,
  }
}

export function useBaba(route = "/"): UseBabaState {
  const screenRef = useRef<BabaScreen | null>(null)

  if (!screenRef.current) {
    screenRef.current = connectBaba()
  }
  const screen = screenRef.current

  const [view, setView] = useState<BabaView | null>(null)
  const [gen, setGen] = useState<number>(() => screen.gen)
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
      void screen.view(targetRoute).then((res) => {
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

    const offView = screen.subscribe((ev) => {
      setGen(ev.gen)
      if (ev.view.route === route) {
        refreshSeqRef.current += 1
        setView(ev.view)
      } else {
        // Keep the UI pinned to its own route when an agent reads or acts on a scoped route.
        syncOwnRoute(route)
      }
    })
    syncOwnRoute(route)

    return () => {
      cancelled = true
      offView()
    }
  }, [screen, route])

  const refresh = useCallback(
    async (nextRoute = route) => {
      const seq = ++refreshSeqRef.current
      const res = await screen.view(nextRoute)
      if (seq === refreshSeqRef.current) {
        setGen(res.gen)
        setView(res.view)
      }
    },
    [screen, route],
  )

  const act = useCallback(
    async (action: string, payload?: unknown, nextRoute = route): Promise<ActAnswer> => {
      setError(null)
      const res = await screen.act(action, payload, nextRoute)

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
          void screen.view(route).then((own) => {
            if (seq === refreshSeqRef.current) {
              setGen(own.gen)
              setView(own.view)
            }
          }).catch(() => {})
        }
      }

      return res
    },
    [screen, route],
  )

  const offered = useMemo<ReadonlySet<string>>(
    () => new Set((view?.actions ?? []).map((action) => action.name)),
    [view],
  )

  return {
    view,
    gen,
    babaId: getBabaId(),
    offered,
    error,
    clearError: () => setError(null),
    refresh,
    act,
  }
}

export function mountScreen(Page: ComponentType, options?: string | ScreenOptions): void {
  const rootId = typeof options === "string" ? options : (options?.rootId ?? "app")
  const Settings = typeof options === "string" ? undefined : options?.settings
  const root = document.getElementById(rootId) ?? document.getElementById("root")

  if (!root) {
    return
  }

  if (getPageKind() === "settings") {
    createRoot(root).render(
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

  createRoot(root).render(
    <TooltipProvider>
      <Page />
    </TooltipProvider>,
  )
}
