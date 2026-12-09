// Same-origin iframe host for a process-isolated surface tab inside the Shell.
// Synchronizes appearance, conventions, active state, and route downward, and handles child-initiated navigation,
// notifications, shell-owned confirmations, cross-tab opens, and forwarded shell keyboard shortcuts.
import { useEffect, useRef } from "react"
import type { SupervisedStatus } from "../../core/index.ts"
import type { Conventions } from "../src/conventions.ts"
import { BRIDGE_VERSION, isChildMessage, type BridgeAppearance, type ParentMessage } from "./bridge.ts"
import type { ConfirmOptions } from "./modals.ts"
import type { NotificationInput } from "./notifications.ts"
import { TabBroken, TabStarting } from "./tabs.tsx"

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
}) {
  const frameRef = useRef<HTMLIFrameElement>(null)
  const initialRoute = useRef(route)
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
  }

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

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return
      const win = frameRef.current?.contentWindow

      if (!win || event.source !== win || !isChildMessage(event.data)) return
      const msg = event.data

      if (msg.kind === "ready") pushSync()
      else if (msg.kind === "navigate") latest.current.onNavigate(msg.route)
      else if (msg.kind === "notify") latest.current.onNotify(msg.input)
      else if (msg.kind === "open") void latest.current.onOpen(msg.surface)
      else if (msg.kind === "go") latest.current.onGo(msg.at)
      else if (msg.kind === "shortcut") latest.current.onShortcut(msg)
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

  if (status?.state === "broken") {
    return <TabBroken why={status.error} stderr={status.stderr} restart={onRestart} />
  }
  if (status?.state === "starting") {
    return <TabStarting surface={surface} />
  }

  const src = `/_s/${surface}${initialRoute.current === "/" ? "/" : initialRoute.current}`

  return (
    <iframe
      key={`${surface}:${restartKey}`}
      ref={frameRef}
      src={src}
      title={surface}
      onLoad={pushSync}
      className="size-full min-h-0 flex-1 border-0 bg-background"
    />
  )
}
