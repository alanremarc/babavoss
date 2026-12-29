// Mount a React baba against the host-injected SDK, keeping navigation and reads scoped to its document.
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react"
import type { Description, Frame, Patch } from "../contracts/sdk.ts"

export const voss = window.voss
export function useFrame(): Frame {
  const [frame, setFrame] = useState(() => voss.frame.current())
  useLayoutEffect(() => {
    return voss.frame.subscribe(() => setFrame(voss.frame.current()))
  }, [])
  return frame
}
export function field(frame: Frame, key: string) {
  const v = frame[key]
  return typeof v === "string" ? v : ""
}
export function update(patch: Patch, replace = false) {
  void voss.frame.update(patch, { replace })
}

export function useDescription(frame: Frame, value: Description) {
  const serialized = JSON.stringify(value)
  useEffect(() => {
    void voss.hud.describe(JSON.parse(serialized), frame)
  }, [frame, serialized])
}

interface Resource<T> {
  key: string
  data?: T
  error?: string
  busy: boolean
  waiting: boolean
}
export function useResource<T>(load: () => Promise<T>, key = "default") {
  const [reload, setReload] = useState(0)
  const [result, setResult] = useState<Resource<T>>({ key, busy: true, waiting: false })
  const read = useEffectEvent(load)
  const staleAt = useRef(Infinity)
  useEffect(() => {
    function resume() {
      if (Date.now() >= staleAt.current) setReload((n) => n + 1)
    }
    window.addEventListener("voss:resume", resume)
    return () => window.removeEventListener("voss:resume", resume)
  }, [])
  useEffect(() => {
    let current = true
    staleAt.current = Infinity
    setResult((old) =>
      old.key === key && old.busy
        ? old
        : { key, data: old.key === key ? old.data : undefined, busy: true, waiting: false }
    )
    // Controls reflect busy immediately. Only slower reads need a visible progress label.
    const timer = setTimeout(() => setResult((old) => ({ ...old, waiting: true })), 180)
    async function fetchResource() {
      try {
        const data = await read()
        if (!current) return
        staleAt.current = Date.now() + 30000
        setResult({ key, data, busy: false, waiting: false })
      } catch (err) {
        if (!current) return
        staleAt.current = 0
        const error = err instanceof Error ? err.message : String(err)
        setResult((old) => ({ ...old, error, busy: false, waiting: false }))
      } finally {
        clearTimeout(timer)
      }
    }
    void fetchResource()
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [key, reload])
  const state: Resource<T> = result.key === key ? result : { key, busy: true, waiting: false }
  return {
    data: state.data,
    error: state.error,
    busy: state.busy,
    waiting: state.waiting,
    refresh: () => setReload((n) => n + 1),
  }
}
