// Standalone surface page host (`mountSurface`) used inside a surface package's bundled UI (whether mounted inside
// the Shell's same-origin iframe or opened standalone). Connects to `/_/events`, provides TabProvider, Conventions,
// TooltipProvider, and ServicesContext, and bridges theme/conventions/route/shortcuts/notifications/modals with the
// parent Shell via same-origin postMessage.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType } from "react"
import { createRoot } from "react-dom/client"
import { TooltipProvider } from "../../kit/components/tooltip.tsx"
import { invokeInspectorControl, snapshotInspectors, subscribeInspectors } from "../../kit/inspector.ts"
import { choiceIn, DEFAULTS, nameOf, numbersOf } from "../settings/src/settings.ts"
import { conventionsOf, type Conventions } from "../src/conventions.ts"
import { applyConventions, given, paintTheme } from "./appearance.ts"
import { boot } from "./boot.ts"
import { BRIDGE_VERSION, isParentMessage, type BridgeAppearance, type ChildMessage } from "./bridge.ts"
import { cachesBy } from "./live.ts"
import { enqueueModal, settleFrontModal, type ConfirmOptions, type CustomModalOptions, type ModalEntry } from "./modals.ts"
import { ShellModals } from "./modals.tsx"
import { dismissNotification, pushNotification, type NotificationInput, type NotificationItem } from "./notifications.ts"
import { Notifications } from "./notifications.tsx"
import { yields } from "./shortcuts.ts"
import { ChangesContext, ConventionsContext, Ready, ServicesContext, TabProvider, tabCache, type ShellServices } from "./tab.tsx"

const metaBase = (): string => document.querySelector<HTMLMetaElement>('meta[name="babavoss:base"]')?.content?.replace(/\/$/, "") ?? ""

const routeFromLocation = (base: string): string => {
  const path = location.pathname
  const stripped = base && path.startsWith(base) ? path.slice(base.length) || "/" : path

  return stripped.startsWith("/") ? stripped : `/${stripped}`
}

const applyBridgeAppearance = (appearance: BridgeAppearance) => {
  const root = document.documentElement

  root.classList.toggle("dark", appearance.mode === "dark")
  root.dataset.theme = appearance.theme
  root.style.colorScheme = appearance.mode
  paintTheme(appearance.numbers, root)
}

function SurfaceHost({ Page }: { Page: ComponentType }) {
  const base = useMemo(metaBase, [])
  const embedded = typeof window !== "undefined" && window.parent !== window
  const initialSettings = useMemo(given, [])
  const initialMode = typeof document !== "undefined" && document.documentElement.classList.contains("dark") ? ("dark" as const) : ("light" as const)
  const initialChoice = choiceIn(initialSettings.appearance, initialMode)

  const [address, setAddress] = useState<string>(() => (base.startsWith("/_s/") ? `/${base.slice(4)}` : "/"))
  const [surface, setSurface] = useState<string>(() => (base.startsWith("/_s/") ? base.slice(4) : "surface"))
  const [route, setRoute] = useState<string>(() => routeFromLocation(base))
  const [active, setActive] = useState(true)
  const [appearance, setAppearance] = useState<BridgeAppearance>(() => ({
    mode: initialMode,
    theme: nameOf(initialChoice),
    numbers: numbersOf(initialChoice),
  }))
  const [conventions, setConventions] = useState<Conventions>(() =>
    conventionsOf(initialSettings, { dark: initialMode === "dark", reduced: false })
  )

  const [listeners] = useState(() => new Set<() => void>())
  const [caches] = useState(() => cachesBy((prefix) => tabCache(prefix, boot().views)))
  const up = useRef(false)
  const [toasts, setToasts] = useState<NotificationItem[]>([])
  const [modals, setModals] = useState<ModalEntry[]>([])
  const seq = useRef(1)
  const pendingConfirms = useRef(new Map<string, (confirmed: boolean) => void>())

  const postToParent = useCallback(
    (msg: ChildMessage) => {
      if (!embedded) return
      window.parent.postMessage(msg, window.location.origin)
    },
    [embedded]
  )

  // Standalone mode connects directly to this surface's `/_/events` SSE stream. When embedded inside the Shell
  // iframe, the Shell's single SSE stream forwards `change` messages over postMessage so open tabs never exhaust
  // Chromium's 6-connection-per-origin HTTP/1.1 pool.
  useEffect(() => {
    if (embedded) {
      up.current = true

      return
    }
    const source = new EventSource(`${base}/_/events`)
    let first = true

    source.addEventListener("change", () => {
      const opening = first

      first = false
      up.current = true
      if (!opening) caches.changed()
      for (const fn of listeners) fn()
    })
    source.onerror = () => {
      up.current = false
      for (const fn of listeners) fn()
    }

    return () => source.close()
  }, [base, caches, embedded, listeners])

  // Receive live theme, conventions, route, active state, change ticks, and confirmation results from the parent Shell.
  useEffect(() => {
    if (!embedded) return
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || !isParentMessage(event.data)) return
      const msg = event.data

      if (msg.kind === "sync") {
        setAddress(msg.address)
        setSurface(msg.surface)
        setRoute(msg.route)
        setActive(msg.active)
        setAppearance(msg.appearance)
        setConventions(msg.conventions)
      } else if (msg.kind === "change") {
        up.current = true
        caches.changed()
        for (const fn of listeners) fn()
      } else if (msg.kind === "confirm-result") {
        const resolve = pendingConfirms.current.get(msg.requestId)

        if (resolve) {
          pendingConfirms.current.delete(msg.requestId)
          resolve(msg.confirmed)
        }
      } else if (msg.kind === "inspect-request") {
        postToParent({ babaBridge: BRIDGE_VERSION, kind: "inspectors", widgets: snapshotInspectors() })
      } else if (msg.kind === "inspector-control") {
        invokeInspectorControl(msg.widgetId, msg.controlId, msg.value)
      }
    }

    const unsubInspectors = subscribeInspectors(() => {
      postToParent({ babaBridge: BRIDGE_VERSION, kind: "inspectors", widgets: snapshotInspectors() })
    })

    window.addEventListener("message", onMessage)
    // Wait until the first themed, data-hydrated frame commits so the parent Shell reveals the whole view at once.
    const raf = window.requestAnimationFrame(() => {
      postToParent({ babaBridge: BRIDGE_VERSION, kind: "ready" })
      postToParent({ babaBridge: BRIDGE_VERSION, kind: "inspectors", widgets: snapshotInspectors() })
    })

    return () => {
      unsubInspectors()
      window.cancelAnimationFrame(raf)
      window.removeEventListener("message", onMessage)
    }
  }, [embedded, postToParent])

  useLayoutEffect(() => {
    applyBridgeAppearance(appearance)
    applyConventions(conventions)
  }, [appearance, conventions])

  // Forward shell modifier shortcuts to the parent Shell when not typing in an input.
  useEffect(() => {
    if (!embedded) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.metaKey && !event.ctrlKey && !event.altKey) return
      const el = document.activeElement
      const focused = el
        ? {
            tagName: el.tagName,
            type: (el as HTMLInputElement).type,
            isContentEditable: (el as HTMLElement).isContentEditable,
            marked: (name: string) => !!el.closest(`[${name}]`),
          }
        : undefined

      if (yields(focused)) return
      postToParent({
        babaBridge: BRIDGE_VERSION,
        kind: "shortcut",
        key: event.key,
        code: event.code,
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
      })
    }

    window.addEventListener("keydown", onKeyDown, { capture: true })

    return () => window.removeEventListener("keydown", onKeyDown, { capture: true })
  }, [embedded, postToParent])

  // Auto-dismiss standalone notifications.
  useEffect(() => {
    if (!toasts.length) return
    const timers = toasts.map((item) =>
      window.setTimeout(() => setToasts((cur) => dismissNotification(cur, item.id)), item.durationMs)
    )

    return () => {
      for (const t of timers) clearTimeout(t)
    }
  }, [toasts])

  const navigate = useCallback(
    (nextRoute: string) => {
      const normalized = nextRoute.startsWith("/") ? nextRoute : `/${nextRoute}`

      setRoute(normalized)
      if (embedded) {
        postToParent({ babaBridge: BRIDGE_VERSION, kind: "navigate", route: normalized })
      } else {
        const nextUrl = `${base}${normalized === "/" ? "" : normalized}` || "/"

        if (location.pathname !== nextUrl) history.pushState(null, "", nextUrl)
      }
    },
    [base, embedded, postToParent]
  )

  const notify = useCallback(
    (input: NotificationInput) => {
      if (embedded) return postToParent({ babaBridge: BRIDGE_VERSION, kind: "notify", input: { from: surface, ...input } })
      setToasts((cur) => pushNotification(cur, { from: surface, ...input }, seq.current++, Date.now()))
    },
    [embedded, postToParent, surface]
  )

  const confirm = useCallback(
    (options: ConfirmOptions): Promise<boolean> => {
      if (embedded) {
        return new Promise<boolean>((resolve) => {
          const requestId = `c-${seq.current++}`

          pendingConfirms.current.set(requestId, resolve)
          postToParent({ babaBridge: BRIDGE_VERSION, kind: "confirm", requestId, options })
        })
      }

      return new Promise<boolean>((resolve) => {
        setModals((cur) => enqueueModal(cur, { kind: "confirm", id: seq.current++, options, resolve }))
      })
    },
    [embedded, postToParent]
  )

  const modal = useCallback((options: CustomModalOptions) => {
    setModals((cur) => enqueueModal(cur, { kind: "custom", id: seq.current++, options }))
  }, [])

  const stream = useMemo(
    () => ({
      subscribe: (fn: () => void) => {
        listeners.add(fn)

        return () => void listeners.delete(fn)
      },
      connected: () => up.current,
      cacheOf: caches.of,
    }),
    [listeners, caches]
  )

  const services = useMemo<ShellServices>(
    () => ({
      open: async (name) => postToParent({ babaBridge: BRIDGE_VERSION, kind: "open", surface: name }),
      go: (target) => {
        if (embedded) postToParent({ babaBridge: BRIDGE_VERSION, kind: "go", at: target })
        else navigate(target)
      },
      notify,
      confirm,
      modal,
      appearance,
    }),
    [appearance, confirm, embedded, modal, navigate, notify, postToParent]
  )

  return (
    <ChangesContext.Provider value={stream}>
      <ServicesContext.Provider value={services}>
        <ConventionsContext.Provider value={conventions}>
          <TooltipProvider>
            <div className="flex h-dvh min-h-64 flex-col overflow-hidden bg-background text-body text-foreground">
              <TabProvider address={address} doorPrefix={base} surface={surface} route={route} active={active} navigate={navigate}>
                <Ready>
                  <Page />
                </Ready>
              </TabProvider>
              {!embedded && (
                <Notifications
                  items={toasts}
                  railSide={DEFAULTS.appearance.rail.side}
                  onDismiss={(id) => setToasts((cur) => dismissNotification(cur, id))}
                  onGo={navigate}
                />
              )}
              <ShellModals active={modals[0]} onResolve={(confirmed) => setModals((cur) => settleFrontModal(cur, confirmed))} />
            </div>
          </TooltipProvider>
        </ConventionsContext.Provider>
      </ServicesContext.Provider>
    </ChangesContext.Provider>
  )
}

/** Mounts a standalone surface React component into `#root` with live SSE, theme sync, and shell bridge support. */
export function mountSurface(Page: ComponentType): void {
  const target = document.getElementById("root")

  if (!target) throw new Error("Surface page has no #root element")
  createRoot(target).render(<SurfaceHost Page={Page} />)
}
