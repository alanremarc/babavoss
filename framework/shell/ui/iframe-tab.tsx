// Same-origin iframe host for a process-isolated surface tab inside the Shell.
// Keeps the iframe invisible until its first hydrated, themed frame signals `ready`, then reveals the entire surface
// at once (zero loading screens, zero partial paint flashes). Stays mounted across tab switches for instant swaps.
import { useCallback, useContext, useEffect, useRef, useState } from "react"
import type { SupervisedStatus } from "../../core/index.ts"
import { cn } from "../../kit/cn.ts"
import type { InspectorSnapshot } from "../../kit/inspector.ts"
import type { Conventions } from "../src/conventions.ts"
import { BRIDGE_VERSION, isChildMessage, type BridgeAppearance, type ParentMessage } from "./bridge.ts"
import type { ConfirmOptions } from "./modals.ts"
import type { NotificationInput } from "./notifications.ts"
import { ChangesContext } from "./tab.tsx"
import { TabBroken } from "./tabs.tsx"

export type ForwardedShortcut = {
  key: string
  code: string
  metaKey: boolean
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
}

export function IframeTab({
  address,
  surface,
  route,
  active,
  appearance,
  conventions,
  status,
  restartKey,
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
  appearance: BridgeAppearance
  conventions: Conventions
  status?: SupervisedStatus
  restartKey: number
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
  const frameRef = useRef<HTMLIFrameElement>(null)
  const initialRoute = useRef(route)
  const fallbackTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [ready, setReady] = useState(false)
  const latest = useRef({
    address,
    surface,
    route,
    active,
    appearance,
    conventions,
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
    appearance,
    conventions,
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

  const bindFrameRef = useCallback((el: HTMLIFrameElement | null) => {
    frameRef.current = el
    latest.current.onFrameRef?.(el)
  }, [])

  // Reset ready flag only when surface or restartKey changes.
  useEffect(() => {
    setReady(false)
    clearTimeout(fallbackTimer.current)

    return () => clearTimeout(fallbackTimer.current)
  }, [surface, restartKey])

  const broken = status?.state === "broken"
  const loading = !broken && (!ready || status?.state === "starting")

  useEffect(() => {
    latest.current.onLoadingChange?.(loading)

    return () => latest.current.onLoadingChange?.(false)
  }, [loading])

  const pushSync = () => {
    const win = frameRef.current?.contentWindow

    if (!win) return
    const cur = latest.current
    const msg: ParentMessage = {
      babaBridge: BRIDGE_VERSION,
      kind: "sync",
      address: cur.address,
      surface: cur.surface,
      route: cur.route,
      active: cur.active,
      appearance: cur.appearance,
      conventions: cur.conventions,
    }

    win.postMessage(msg, window.location.origin)
  }

  useEffect(() => {
    pushSync()
  }, [address, surface, route, active, appearance, conventions])

  // Forward Shell SSE changes to the embedded iframe over postMessage (1 SSE per Shell window, never per iframe).
  useEffect(
    () =>
      changes.subscribe(() => {
        const msg: ParentMessage = { babaBridge: BRIDGE_VERSION, kind: "change" }

        frameRef.current?.contentWindow?.postMessage(msg, window.location.origin)
      }),
    [changes]
  )

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return
      const win = frameRef.current?.contentWindow

      if (!win || event.source !== win || !isChildMessage(event.data)) return
      const msg = event.data

      if (msg.kind === "ready") {
        clearTimeout(fallbackTimer.current)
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
          const reply: ParentMessage = {
            babaBridge: BRIDGE_VERSION,
            kind: "confirm-result",
            requestId: msg.requestId,
            confirmed,
          }

          frameRef.current?.contentWindow?.postMessage(reply, window.location.origin)
        })
      }
    }

    window.addEventListener("message", onMessage)

    return () => window.removeEventListener("message", onMessage)
  }, [])

  if (broken) {
    return <TabBroken why={status.error} stderr={status.stderr} restart={onRestart} />
  }

  const src = `/_s/${surface}${initialRoute.current === "/" ? "/" : initialRoute.current}`

  return (
    <iframe
      key={`${surface}:${restartKey}`}
      ref={bindFrameRef}
      src={src}
      title={surface}
      onLoad={() => {
        pushSync()
        // Safety fallback for custom HTML surfaces that do not post a `babaBridge: ready` message.
        clearTimeout(fallbackTimer.current)
        fallbackTimer.current = setTimeout(() => setReady(true), 250)
      }}
      className={cn(
        "size-full min-h-0 flex-1 border-0 bg-background transition-opacity duration-100 motion-reduce:transition-none",
        ready ? "opacity-100" : "pointer-events-none opacity-0",
      )}
    />
  )
}
