// Documents of the open babas, stacked and kept laid out so that a switch only changes which one is visible.
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react"
import { HOME_ID, type LibraryRecord } from "../contracts/library.ts"
import { connect, run } from "../adapters/player.ts"
import type { BridgeMessage, Installed } from "../adapters/player.ts"
import { address } from "../core/library.ts"
import { cn } from "../ui/cn.ts"
import { Mark } from "../ui/mark.tsx"

/** How long the previous screen may stay while the next one gets ready. */
const PATIENCE = 400
/** A document that has been on screen before still holds a usable view, so it waits less for fresh data. */
const RETURNING = 150
/** After loading, a slow source no longer holds back the view. The baba shows its own progress. */
const LOADED = 600

interface SurfaceProps {
  app: Installed
  /** The address bar belongs to this baba. */
  active: boolean
  visible: boolean
  url: string
  rows: LibraryRecord[]
  handle: (m: BridgeMessage, caller: string) => Promise<unknown>
  changed: () => void
  reveal: (id: string) => void
}

function Surface({ app, active, visible, url, rows, handle, changed, reveal }: SurfaceProps) {
  const ref = useRef<HTMLIFrameElement>(null)
  const bridge = useRef<ReturnType<typeof connect>>(null)
  const [loaded, setLoaded] = useState(false)
  const seen = useRef(false)
  const show = useEffectEvent(() => {
    if (!active) return
    seen.current = true
    reveal(app.id)
  })
  useLayoutEffect(() => {
    if (!ref.current) return
    const connection = connect(ref.current, address(app), (m) => handle(m, app.id), changed, show)
    bridge.current = connection
    return () => {
      connection.close()
      bridge.current = null
    }
  }, [app.path])
  useLayoutEffect(() => {
    bridge.current?.sync()
  }, [url, active])
  useLayoutEffect(() => {
    if (app.id === HOME_ID) bridge.current?.invalidateLibrary()
  }, [rows, app])
  // The stamp of the watched files as the document last read them. It survives while another baba is on screen.
  const files = useRef("")
  useEffect(() => {
    if (!active || !app.watches || !loaded) return
    const stop = new AbortController()
    async function follow() {
      while (!stop.signal.aborted) {
        if (document.hidden) {
          await new Promise((done) =>
            document.addEventListener("visibilitychange", done, { once: true, signal: stop.signal })
          )
          continue
        }
        const stamp = await run<string>("changes", { url: address(app), version: files.current }, stop.signal)
        if (files.current && stamp !== files.current) bridge.current?.filesChanged()
        files.current = stamp
      }
    }
    // A failure ends the watch. Refresh still works, and the next opening starts it again.
    follow().catch(() => {})
    return () => stop.abort()
  }, [active, loaded, app.path])
  useEffect(() => {
    if (!active || visible || !loaded) return
    // A page without the SDK is ready as soon as it has loaded.
    const wait = seen.current ? RETURNING : bridge.current?.connected() ? LOADED : 0
    const timer = setTimeout(show, wait)
    return () => clearTimeout(timer)
  }, [active, visible, loaded])
  // Keys belong to the baba that came on screen, unless the person is typing in the HUD.
  useEffect(() => {
    if (active && visible && !document.activeElement?.closest("input, textarea, [role=dialog], [role=menu]"))
      ref.current!.focus({ preventScroll: true })
  }, [active && visible])
  return (
    <iframe
      ref={ref}
      title={app.title}
      inert={!active}
      aria-busy={(active && !visible) || undefined}
      onLoad={() => setLoaded(true)}
      // Chrome slows a covered or fully transparent frame to a few pictures a second. The next screen
      // therefore gets ready on top, too faint to see. Idle ones are transparent rather than hidden,
      // because a hidden frame drops its picture and comes back empty.
      className={cn(
        "absolute inset-0 block h-full w-full border-0",
        visible ? "bg-background" : "pointer-events-none",
        !visible && (active ? "z-1 opacity-1" : "opacity-0")
      )}
      sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
      // A page that the baba shows, such as a player, plays and fills the screen on a click there.
      // Without an origin of its own a document is named by the star alone.
      allow="autoplay *; fullscreen *"
      src={app.src}
    />
  )
}

/** Shows the previous baba until the next one is ready, and that baba's mark when it takes longer. */
export function Surfaces({
  apps,
  current,
  open,
  ...shared
}: {
  apps: Installed[]
  current?: Installed
  open: ReadonlySet<string>
} & Pick<SurfaceProps, "url" | "rows" | "handle" | "changed">) {
  const [shown, setShown] = useState<string>()
  const [slow, setSlow] = useState(false)
  const waiting = !!current && shown !== current.id
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(() => setSlow(true), PATIENCE)
    return () => {
      clearTimeout(timer)
      setSlow(false)
    }
  }, [waiting, current?.id])
  // Other open babas load once this one is on screen. They get no frame and read nothing until opened.
  const [warm, setWarm] = useState(false)
  useEffect(() => {
    if (warm || waiting || !current) return
    const task = requestIdleCallback(() => setWarm(true), { timeout: 1000 })
    return () => cancelIdleCallback(task)
  }, [warm, waiting, current])
  const mounted = apps
    .filter((app) => app === current || app.id === shown || (warm && (app.id === HOME_ID || open.has(app.id))))
    // Moving a frame in the document reloads it, so its place never depends on discovery order.
    .sort((a, b) => (a.id < b.id ? -1 : 1))
  return (
    <>
      {mounted.map((app) => (
        <Surface
          key={app.id}
          {...shared}
          app={app}
          active={app === current}
          visible={!!current && !slow && app.id === shown}
          reveal={setShown}
        />
      ))}
      {waiting && slow && (
        <div
          role="status"
          aria-label={"Opening " + current.title}
          className="absolute inset-0 grid place-content-center bg-background"
        >
          <Mark
            id={current.id}
            className="size-10 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-500"
          />
        </div>
      )}
    </>
  )
}
