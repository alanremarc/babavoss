// Mount a React baba against the host-injected SDK, keeping navigation and reads scoped to its document.
import { useEffect, useRef, useState } from "react"
import type { Description, Frame, Patch } from "../contracts/sdk.ts"

export const voss = window.voss
export function useFrame(): Frame {
  const [frame, setFrame] = useState(() => voss.frame.current())
  useEffect(() => {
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

export function useResource<T>(load: () => Promise<T>, key = "default") {
  const [reload, setReload] = useState(0)
  const [result, setResult] = useState<{ key: string; data?: T; error?: string; busy: boolean }>({ key, busy: true })
  const reader = useRef(load)
  reader.current = load
  useEffect(() => {
    let current = true
    setResult((old) => ({ key, data: old.key === key ? old.data : undefined, busy: true }))
    reader.current().then(
      (data) => {
        if (current) setResult({ key, data, busy: false })
      },
      (err: unknown) => {
        if (current)
          setResult((old) => ({ ...old, error: err instanceof Error ? err.message : String(err), busy: false }))
      }
    )
    return () => {
      current = false
    }
  }, [key, reload])
  return {
    ...(result.key === key ? result : { busy: true, data: undefined, error: undefined }),
    refresh: () => setReload((n) => n + 1),
  }
}
