// The screens of babas kept loaded in this tab: which there are, which are ready to show, and which load again

import { useCallback, useEffect, useRef, useState } from "react"
import { recall, remember } from "./session.ts"
import { useIds } from "./use-ids.ts"

const screensKey = (slug: string): string => `studio.screens.${slug}`

function loadScreenIds(slug: string): readonly string[] {
  try {
    const parsed = JSON.parse(recall(screensKey(slug)) ?? "[]") as unknown

    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string" && id.length > 0) : []
  } catch {
    return []
  }
}

export function useScreens({ slug, port }: { readonly slug: string; readonly port: number }) {
  /** In the order they were opened here. */
  const [screenIds, setScreenIds] = useState<readonly string[]>(() => loadScreenIds(slug))
  const [readyIds, addReady, dropReady] = useIds()
  const [loadingIds, addLoading, dropLoading] = useIds()

  const screensRef = useRef(screenIds)
  screensRef.current = screenIds
  const readyRef = useRef(readyIds)
  readyRef.current = readyIds
  const waiters = useRef(new Map<string, (() => void)[]>())
  const loadTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>())

  const keepScreen = useCallback((babaId: string) => setScreenIds((cur) => (cur.includes(babaId) ? cur : [...cur, babaId])), [])

  /** Drops every screen that `stays` does not name. */
  const keepScreens = useCallback((stays: (babaId: string) => boolean) => {
    setScreenIds((cur) => {
      const next = cur.filter(stays)

      return next.length === cur.length ? cur : next
    })
  }, [])

  const settle = useCallback((babaId: string) => {
    clearTimeout(loadTimers.current.get(babaId))
    loadTimers.current.delete(babaId)
    const done = waiters.current.get(babaId) ?? []
    waiters.current.delete(babaId)
    done.forEach((resolve) => resolve())
  }, [])

  const markReady = useCallback(
    (babaId: string) => {
      addReady(babaId)
      dropLoading(babaId)
      settle(babaId)
    },
    [addReady, dropLoading, settle],
  )

  /** Resolves when the baba's frame says it is ready, or after `timeoutMs`, whichever is first. */
  const whenReady = useCallback(
    (babaId: string, timeoutMs = 2_500): Promise<void> => {
      if (readyRef.current.has(babaId)) {
        return Promise.resolve()
      }

      return new Promise<void>((resolve) => {
        const timer = setTimeout(() => markReady(babaId), timeoutMs)
        const done = () => {
          clearTimeout(timer)
          resolve()
        }
        waiters.current.set(babaId, [...(waiters.current.get(babaId) ?? []), done])
      })
    },
    [markReady],
  )

  /** A screen that never announces itself counts as ready shortly after its document loaded. */
  const frameLoaded = useCallback(
    (babaId: string) => {
      if (readyRef.current.has(babaId)) {
        return
      }
      clearTimeout(loadTimers.current.get(babaId))
      loadTimers.current.set(babaId, setTimeout(() => markReady(babaId), 180))
    },
    [markReady],
  )

  const isReady = useCallback((babaId: string): boolean => readyRef.current.has(babaId), [])

  /** The baba has a screen here that can be shown at once. */
  const isAtHand = useCallback((babaId: string): boolean => screensRef.current.includes(babaId) && isReady(babaId), [isReady])

  /** Takes the screen of a baba out of this tab, and lets go whoever waits for it. */
  const dropScreen = useCallback(
    (babaId: string) => {
      settle(babaId)
      setScreenIds((cur) => cur.filter((id) => id !== babaId))
      dropReady(babaId)
      dropLoading(babaId)
    },
    [dropLoading, dropReady, settle],
  )

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      const allowed = ev.origin === location.origin || ev.origin.endsWith(`.localhost:${port}`)
      if (!allowed || !ev.data || typeof ev.data !== "object") {
        return
      }
      const msg = ev.data as { type?: unknown; babaId?: unknown }
      if (msg.type === "baba:ready" && typeof msg.babaId === "string" && msg.babaId.length > 0) {
        markReady(msg.babaId)
      }
    }
    window.addEventListener("message", onMessage)
    const timers = loadTimers.current

    return () => {
      window.removeEventListener("message", onMessage)
      timers.forEach((timer) => clearTimeout(timer))
      timers.clear()
    }
  }, [port, markReady])

  useEffect(() => remember(screensKey(slug), JSON.stringify(screenIds)), [slug, screenIds])

  return {
    screenIds,
    readyIds,
    loadingIds,
    addLoading,
    dropLoading,
    keepScreen,
    keepScreens,
    dropScreen,
    isReady,
    isAtHand,
    whenReady,
    frameLoaded,
  }
}
