// Same-origin iframe host for a process-isolated surface tab inside the Shell.
// Keeps the iframe invisible until its first hydrated, themed frame, drawn from its first views, signals `ready`, then
// reveals the entire surface at once, with no fade. Preserves the current route across reloads, forwards targeted SSE
// changes, connection state, and Edit Mode inspection over postMessage, and renders clean feedback if the surface UI
// fails to build or start.
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react"
import type { SupervisedStatus } from "../../core/runtime/supervisor.ts"
import { cn } from "../../kit/cn.ts"
import type { InspectorSnapshot } from "../../kit/inspector.ts"
import { BRIDGE_VERSION, isChildMessage, type BridgeAppearance, type ParentMessage } from "../../ui/bridge.ts"
import type { Conventions } from "../../ui/conventions.ts"
import type { ConfirmOptions } from "../../ui/modals.ts"
import type { NotificationInput } from "../../ui/notifications.ts"
import { Faces } from "../../ui/face.tsx"
import { ChangesContext } from "../../ui/tab.tsx"
import { TabBroken } from "./tabs.tsx"

export type ForwardedShortcut = {
  key: string
  code: string
  metaKey: boolean
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
}

type FrameError = {
  title: string
  why: string
  stderr?: string
}

/** Detects plain-text 500 UI build errors or JSON proxy errors inside a same-origin iframe document. */
export function inspectFrameError(doc: Document | null | undefined): FrameError | undefined {
  if (!doc) return undefined
  const type = doc.contentType?.toLowerCase() ?? ""
  const text = doc.body?.textContent?.trim() ?? ""

  if (type.startsWith("application/json") && text) {
    try {
      const parsed = JSON.parse(text) as { error?: unknown; stderr?: unknown }

      if (typeof parsed.error === "string" && parsed.error) {
        return {
          title: "Surface failed to load",
          why: parsed.error,
          ...(typeof parsed.stderr === "string" && parsed.stderr.trim() ? { stderr: parsed.stderr.trim() } : {}),
        }
      }
    } catch {}
  }

  if (type.startsWith("text/plain") && text) {
    const lines = text.split("\n")
    const first = lines[0]?.trim() || "Surface UI build failed"

    return {
      title: "Surface UI failed to build",
      why: first,
      ...(lines.length > 1 && { stderr: text }),
    }
  }

  return undefined
}

export function IframeTab({
  address,
  surface,
  route,
  active,
  editing,
  connected,
  appearance,
  conventions,
  status,
  restartKey,
  subscribeChange,
  onNavigate,
  onNotify,
  onConfirm,
  onOpen,
  onGo,
  onShortcut,
  onRestart,
  onLoadingChange,
  onFrameRef,
  onInspectors,
}: {
  address: string
  surface: string
  route: string
  active: boolean
  editing: boolean
  connected: boolean
  appearance: BridgeAppearance
  conventions: Conventions
  status?: SupervisedStatus
  restartKey: number
  subscribeChange?: (fn: (target?: string) => void) => () => void
  onNavigate: (route: string) => void
  onNotify: (input: NotificationInput) => void
  onConfirm: (options: ConfirmOptions) => Promise<boolean>
  onOpen: (surface: string) => Promise<void>
  onGo: (at: string) => void
  onShortcut: (shortcut: ForwardedShortcut) => void
  onRestart: () => void
  onLoadingChange?: (loading: boolean) => void
  onFrameRef?: (el: HTMLIFrameElement | null) => void
  onInspectors?: (widgets: InspectorSnapshot[]) => void
}) {
  const changes = useContext(ChangesContext)
  const faces = useContext(Faces)
  const frameRef = useRef<HTMLIFrameElement>(null)
  const fallbackTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [ready, setReady] = useState(false)
  const [frameError, setFrameError] = useState<FrameError>()
  // Re-evaluated only when the iframe remounts (surface or restartKey changes), keeping the live route on reload.
  const mountRoute = useMemo(() => route, [surface, restartKey])
  const latest = useRef({
    address,
    surface,
    route,
    active,
    editing,
    connected,
    appearance,
    conventions,
    faces,
    onNavigate,
    onNotify,
    onConfirm,
    onOpen,
    onGo,
    onShortcut,
    onLoadingChange,
    onFrameRef,
    onInspectors,
  })

  latest.current = {
    address,
    surface,
    route,
    active,
    editing,
    connected,
    appearance,
    conventions,
    faces,
    onNavigate,
    onNotify,
    onConfirm,
    onOpen,
    onGo,
    onShortcut,
    onLoadingChange,
    onFrameRef,
    onInspectors,
  }

  const post = (msg: ParentMessage) => {
    frameRef.current?.contentWindow?.postMessage(msg, window.location.origin)
  }

  const bindFrameRef = useCallback((el: HTMLIFrameElement | null) => {
    frameRef.current = el
    latest.current.onFrameRef?.(el)
  }, [])

  useEffect(() => {
    setReady(false)
    setFrameError(undefined)
    clearTimeout(fallbackTimer.current)

    return () => clearTimeout(fallbackTimer.current)
  }, [surface, restartKey])

  const broken = status?.state === "broken"
  const loading = !broken && !frameError && (!ready || status?.state === "starting")

  useEffect(() => {
    latest.current.onLoadingChange?.(loading)

    return () => latest.current.onLoadingChange?.(false)
  }, [loading])

  const pushSync = () => {
    const cur = latest.current

    post({
      babaBridge: BRIDGE_VERSION,
      kind: "sync",
      address: cur.address,
      surface: cur.surface,
      route: cur.route,
      active: cur.active,
      appearance: cur.appearance,
      conventions: cur.conventions,
      faces: Object.fromEntries(cur.faces),
    })
    post({ babaBridge: BRIDGE_VERSION, kind: "inspect-mode", active: cur.editing })
    post({ babaBridge: BRIDGE_VERSION, kind: "connection", connected: cur.connected })
  }

  useEffect(() => {
    pushSync()
  }, [address, surface, route, active, appearance, conventions, faces])

  useEffect(() => {
    post({ babaBridge: BRIDGE_VERSION, kind: "inspect-mode", active: editing })
  }, [editing])

  useEffect(() => {
    post({ babaBridge: BRIDGE_VERSION, kind: "connection", connected })
  }, [connected])

  useEffect(() => {
    const forward = (target?: string) => {
      if (target && target !== latest.current.surface) return
      post({ babaBridge: BRIDGE_VERSION, kind: "change" })
    }

    return subscribeChange ? subscribeChange(forward) : changes.subscribe(() => forward())
  }, [changes, subscribeChange])

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return
      const win = frameRef.current?.contentWindow

      if (!win || event.source !== win || !isChildMessage(event.data)) return
      const msg = event.data

      if (msg.kind === "ready") {
        clearTimeout(fallbackTimer.current)
        setFrameError(undefined)
        pushSync()
        setReady(true)
      } else if (msg.kind === "navigate") latest.current.onNavigate(msg.route)
      else if (msg.kind === "notify") latest.current.onNotify(msg.input)
      else if (msg.kind === "open") void latest.current.onOpen(msg.surface)
      else if (msg.kind === "go") latest.current.onGo(msg.at)
      else if (msg.kind === "shortcut") latest.current.onShortcut(msg)
      else if (msg.kind === "inspectors") latest.current.onInspectors?.(msg.widgets)
      else if (msg.kind === "confirm") {
        void latest.current.onConfirm(msg.options).then((confirmed) => {
          post({ babaBridge: BRIDGE_VERSION, kind: "confirm-result", requestId: msg.requestId, confirmed })
        })
      }
    }

    window.addEventListener("message", onMessage)

    return () => window.removeEventListener("message", onMessage)
  }, [])

  if (broken) return <TabBroken why={status.error} stderr={status.stderr} restart={onRestart} />
  if (frameError) return <TabBroken title={frameError.title} why={frameError.why} stderr={frameError.stderr} restart={onRestart} />

  const src = `/_s/${surface}${mountRoute === "/" ? "/" : mountRoute}`

  return (
    <iframe
      key={`${surface}:${restartKey}`}
      ref={bindFrameRef}
      src={src}
      title={surface}
      onLoad={() => {
        try {
          const detected = inspectFrameError(frameRef.current?.contentDocument)

          if (detected) {
            clearTimeout(fallbackTimer.current)
            setFrameError(detected)

            return
          }
        } catch {}

        pushSync()
        clearTimeout(fallbackTimer.current)
        fallbackTimer.current = setTimeout(() => {
          try {
            const doc = frameRef.current?.contentDocument
            const rootEl = doc?.getElementById("root")

            if (doc && rootEl && rootEl.childElementCount === 0 && !rootEl.textContent?.trim()) {
              setFrameError({
                title: "Surface UI failed to start",
                why: `The ${latest.current.surface} UI loaded an empty page and did not signal ready.`,
              })

              return
            }
          } catch {}
          setReady(true)
        }, 2500)
      }}
      className={cn(
        "size-full min-h-0 flex-1 border-0 bg-background",
        ready ? "opacity-100" : "pointer-events-none opacity-0"
      )}
    />
  )
}
