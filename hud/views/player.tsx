// The trusted React HUD owns browser access, navigation and personal views.
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react"
import { setNonce } from "get-nonce"
import { createRoot } from "react-dom/client"
import { Bell, Star, Copy, LockKeyhole } from "lucide-react"
import { HOME_ID, type Baba, type LibraryRecord } from "../contracts/library.ts"
import type { Description } from "../contracts/sdk.ts"
import { applicationPath } from "../core/view-path.ts"
import { address, library } from "../core/library.ts"
import { homeShortcut, isHomeKey, isModifiedClick } from "../core/keys.ts"
import { connect, here, records, request, run } from "../adapters/player.ts"
import type { BridgeMessage, Installed } from "../adapters/player.ts"
import { followAppearance } from "../ui/appearance.ts"
import { FloatingHUD } from "../ui/floating-hud.tsx"
import { Hints } from "../ui/controls.tsx"
import type { MenuAction } from "../ui/controls.tsx"
import type { View } from "../core/library.ts"
import { Button } from "../ui/button.tsx"
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover.tsx"
import { Mark } from "../ui/mark.tsx"
import { cn } from "../ui/cn.ts"
import { ViewPicker, viewMenu, type ViewAction } from "../ui/view-picker.tsx"
import { Access, PinPanel, message } from "./player-panels.tsx"
import type { PinTarget } from "./player-panels.tsx"

const shortcut = homeShortcut(/Mac|iPhone|iPad/.test(navigator.platform))
const locked = new BroadcastChannel("voss-lock")
const control = "size-7 px-0 text-muted-foreground pointer-coarse:size-10"

function Player() {
  const [apps, setApps] = useState<Installed[] | null>()
  const [error, setError] = useState("")
  async function start() {
    try {
      const installed = await request<Installed[]>("/_/api/apps")
      setApps(installed)
    } catch (e) {
      setApps(null)
      if (!message(e).includes("Request access")) setError(message(e))
    }
  }
  useEffect(() => {
    void start()
    const reset = () => setApps(null)
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) location.reload()
    }
    window.addEventListener("voss:locked", reset)
    window.addEventListener("pageshow", restore)
    locked.onmessage = reset
    return () => {
      window.removeEventListener("voss:locked", reset)
      window.removeEventListener("pageshow", restore)
      locked.onmessage = null
    }
  }, [])
  if (apps === undefined) return null
  return apps ? (
    <Browser
      apps={apps}
      onDiscover={(installed) => setApps((current) => {
        if (!current) return current
        const known = new Set(current.map((app) => app.id))
        return [...current, ...installed.filter((app) => !known.has(app.id))]
      })}
      onLock={() => {
        locked.postMessage("lock")
        setApps(null)
        history.replaceState(null, "", "/")
        document.title = "Baba Voss"
      }}
    />
  ) : (
    <Access error={error} grant={start} />
  )
}

// Retained readers have separate channels. Mounting is lazy and never prefetches resources.
function Surface({
  app,
  active,
  url,
  handle,
  rows,
  changed,
}: {
  app: Installed
  active: boolean
  url: string
  handle: (m: BridgeMessage, caller: string) => Promise<unknown>
  rows: LibraryRecord[]
  changed: () => void
}) {
  const ref = useRef<HTMLIFrameElement>(null)
  const bridge = useRef<ReturnType<typeof connect>>(null)
  useLayoutEffect(() => {
    if (!ref.current) return
    const connection = connect(ref.current, address(app), (m) => handle(m, app.id), changed)
    bridge.current = connection
    return () => {
      connection.close()
      bridge.current = null
    }
  }, [app])
  useLayoutEffect(() => {
    bridge.current?.sync()
  }, [url, active])
  useLayoutEffect(() => {
    if (app.id === HOME_ID) bridge.current?.invalidateLibrary()
  }, [rows, app])
  return (
    <iframe
      ref={ref}
      title={app.title}
      hidden={!active}
      inert={!active}
      className="block h-full w-full border-0 in-[[inert]]:pointer-events-none"
      sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
      src={app.src}
    />
  )
}

function Browser({ apps, onLock, onDiscover }: {
  apps: Installed[]
  onLock: () => void
  onDiscover: (installed: Installed[]) => void
}) {
  const [rows, setRows] = useState<LibraryRecord[]>([])
  const [ready, setReady] = useState(false)
  const [url, setUrl] = useState(here)
  const [info, setInfo] = useState<Description>({ title: "" })
  const [switcher, showSwitcher] = useState(false)
  const [save, setSave] = useState<PinTarget>()
  const [notice, notify] = useState("")
  const dirty = useRef(false)
  const model = useMemo(() => library(apps, rows), [apps, rows])
  const view = model.view(url)
  const app = apps.find((a) => a.id === view.app?.id)
  const title = view.name || info.title || view.visit?.value.title || app?.title || "Find a view"
  // One entry per mounted reader, in activation order. Titles from pins resolve against the latest library.
  const [readers, setReaders] = useState(new Map<Installed, { url: string; title: string }>())
  useLayoutEffect(() => {
    if (!app?.retain) return
    setReaders((previous) => {
      const next = new Map(previous)
      next.delete(app)
      next.set(app, { url, title: info.title })
      return next
    })
  }, [app, url, info.title])
  const open = useMemo(() => Array.from(readers).reverse()
    .filter(([reader]) => reader !== app)
    .map(([, last]) => {
      const saved = model.view(last.url)
      return { ...saved, title: saved.name || last.title || saved.title }
    }), [app, readers, model])
  // The starting pin follows browser history, never a shared URL or a different baba.
  useLayoutEffect(() => {
    if (!ready || here() !== url) return
    if (view.pin) history.replaceState({ pin: url }, "")
    else if (history.state?.pin === url) history.replaceState(null, "")
  }, [url, view.pin, ready])
  function copy(path: string) {
    void navigator.clipboard.writeText(new URL(path, location.origin).href).then(
      () => notify("Link copied"),
      (e) => notify(message(e))
    )
  }
  async function perform(op: ViewAction, target: View) {
    switch (op) {
      case "open":
        return navigate(target.url)
      case "copy":
        return copy(target.url)
      case "editPin":
        if (!target.app) throw Error("View unavailable")
        showSwitcher(false)
        if (target.url === url) editPin()
        else setSave({ view: target, title: target.title })
        return
      case "observe":
      case "unpin":
        await action(op, target.url)
        return
    }
  }
  function viewActions(target: View): MenuAction[] {
    return viewMenu(target, url, (op) => {
      void perform(op, target).then(
        () => { if (op === "observe") notify("View refreshed") },
        (e) => notify(message(e))
      )
    })
  }
  function editPin() {
    const original = typeof history.state?.pin === "string" ? model.view(history.state.pin) : undefined
    setSave({ view, title, original: app && !view.pin && original?.pin && original.app === app ? original : undefined })
  }
  async function refresh() {
    setRows(await records())
  }
  useEffect(() => {
    refresh()
      .catch((e) => notify(message(e)))
      .finally(() => setReady(true))
  }, [])
  useEffect(() => {
    document.title = Array.from(new Set([title, app?.title, "Baba Voss"].filter(Boolean))).join(" · ")
  }, [app, title])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => notify(""), 4000)
    return () => clearTimeout(timer)
  }, [notice])
  function browse() {
    if (save) return
    showSwitcher(!switcher)
    if (!switcher) void refresh().catch((e) => notify(message(e)))
  }
  const changed = useEffectEvent(() => {
    setInfo({ title: "" })
    setUrl(here())
  })
  useLayoutEffect(() => {
    function restore() {
      changed()
      showSwitcher(false)
      setSave(undefined)
    }
    window.addEventListener("popstate", restore)
    return () => window.removeEventListener("popstate", restore)
  }, [])
  function navigate(value: string) {
    const next = new URL(value, location.href)
    const target = apps.find((a) => a.path === applicationPath(next.pathname))
    const path = next.pathname + next.search
    if (next.origin !== location.origin || !target) throw Error("Unknown baba")
    if (dirty.current || !target.retain || (app && !app.retain)) {
      location.assign(path)
      return
    }
    showSwitcher(false)
    if (path === here()) return
    history.pushState(null, "", path)
    setInfo({ title: "" })
    setUrl(path)
  }
  const handle = useEffectEvent(async (m: BridgeMessage, caller: string) => {
    if (app?.id !== caller) throw Error("Inactive baba")
    switch (m.op) {
      case "dirty":
        dirty.current = m.value === true
        return
      case "describe": {
        const value = m.value
        if (typeof value?.title !== "string") return false
        setInfo({
          title: value.title.slice(0, 200),
          attention: Array.isArray(value.attention)
            ? value.attention.filter((s) => typeof s?.reason === "string" && typeof s.url === "string")
            : [],
        })
        return true
      }
      case "open":
        return navigate(m.url)
      case "browse":
        return browse()
      case "storage.get":
      case "storage.set":
        return run(m.op, { name: m.name, value: m.value })
      case "read":
      case "write":
        if (caller === HOME_ID && m.op === "read" && m.name === "environment") {
          const env = await run<{ apps: Baba[] }>("resource", { name: m.name })
          // Asset handles stay in the HUD. Existing readers keep their identity and channels.
          if (env.apps.length > apps.length) onDiscover(await request<Installed[]>("/_/api/apps"))
          return env
        }
        if (caller === HOME_ID && m.op === "write") {
          if (m.name === "chooseProject" || m.name === "addProject") return run(m.name, { value: m.value })
          if (typeof m.value !== "string" || !m.value.startsWith("/") || m.value.startsWith("//")) throw Error("Invalid view")
          switch (m.name) {
            case "observe":
            case "unpin":
            case "copy":
            case "editPin":
              return perform(m.name, model.view(m.value))
            default:
              throw Error("Unknown view action")
          }
        }
        if ((m.name === "save") !== (m.op === "write")) throw Error("Invalid resource operation")
        return run("resource", { name: m.name, value: m.value })
      default:
        throw Error("Unknown SDK operation")
    }
  })
  useEffect(() => {
    if (!app || !ready || app.id === HOME_ID) return
    const timer = setTimeout(async () => {
      try {
        await run("visit", { url, title: info.title || app.title })
        if (view.observation && here() === url && !document.hidden)
          await run("seen", { url, value: view.observation.value })
      } catch (e) {
        notify(message(e))
      }
    }, 300)
    return () => clearTimeout(timer)
  }, [app, url, info.title, ready, view.observation])
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (isHomeKey(event)) {
      event.preventDefault()
      if (!event.repeat) browse()
    }
  })
  useEffect(() => {
    function beforeUnload(e: BeforeUnloadEvent) {
      if (dirty.current) {
        e.preventDefault()
        e.returnValue = true
      }
    }
    window.addEventListener("beforeunload", beforeUnload)
    window.addEventListener("keydown", onKey)
    return () => {
      window.removeEventListener("beforeunload", beforeUnload)
      window.removeEventListener("keydown", onKey)
    }
  }, [])
  async function action(op: "observe" | "unpin", url: string) {
    try {
      await run(op, { url })
    } finally {
      await refresh()
    }
  }
  async function lock() {
    if (dirty.current && !confirm("Discard unsaved changes and lock this workspace?")) return
    try {
      await request("/_/logout", {})
      onLock()
    } catch (e) {
      notify(message(e))
    }
  }
  const close = () => {
    showSwitcher(false)
    document.getElementById("switch")?.focus({ preventScroll: true })
  }
  return (
    <div
      className="flex h-dvh flex-col"
      onClick={(event) => {
        if (
          event.defaultPrevented ||
          event.button !== 0 ||
          isModifiedClick(event) ||
          !(event.target instanceof Element)
        )
          return
        const link = event.target.closest<HTMLAnchorElement>("a[href]")
        if (!link || link.target || link.origin !== location.origin) return
        if (!apps.some((a) => a.path === applicationPath(link.pathname))) return
        event.preventDefault()
        navigate(link.href)
      }}
    >
      {app && (
        <FloatingHUD
          babaId={app.id}
          identity={title === app.title ? title : app.title + " · " + title}
          shortcut={shortcut}
          attention={!!info.attention?.length}
          expanded={switcher || !!save}
          browse={browse}
          actions={() => [
            ...viewActions(view),
            { label: "Lock Voss", icon: LockKeyhole, divider: true, run: lock },
          ]}
        />
      )}
      <main className="relative min-h-0 flex-1" inert={switcher || !!save}>
        {apps.filter((a) => a === app || readers.has(a)).map((a) => (
          <Surface key={a.id} app={a} url={url} active={a === app} rows={rows} handle={handle} changed={changed} />
        ))}
        {!app && (
          <div className="grid h-full place-content-center gap-3 text-center">
            <p role="alert">View unavailable</p>
            <Button onClick={browse}>Find a view</Button>
          </div>
        )}
      </main>
      {switcher && (
        <ViewPicker
          viewActions={viewActions}
          current={url}
          model={model}
          open={open}
          action={action}
          close={close}
          footer={app && (
            <footer className="flex shrink-0 items-center gap-0.5 border-t border-border-subtle bg-muted/30 px-2 py-1.5">
              <Mark id={app.id} className="mx-1.5 size-4" />
              <div className="min-w-0 flex-1 px-1 text-sm">
                {title !== app.title && <div className="truncate text-xs text-muted-foreground">{app.title}</div>}
                <div id="label" className="truncate font-medium">{title}</div>
              </div>
              <Button
                id="pin"
                variant="ghost"
                className={control}
                disabled={!ready}
                hint={view.pin ? "Edit pin" : "Pin view"}
                aria-label={view.pin ? "Edit pin" : "Pin view"}
                aria-pressed={!!view.pin}
                onClick={() => perform("editPin", view)}
              >
                <Star className={cn("size-3.5", view.pin && "fill-amber-400 text-amber-500")} />
              </Button>
              {!!info.attention?.length && (
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="ghost" className={control} aria-label="Needs attention" hint="Needs attention">
                      <Bell className="text-selection" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent
                    align="end"
                    collisionPadding={8}
                    aria-label="Needs attention"
                    className="pane max-h-[70dvh] max-w-[calc(100vw-1rem)] gap-1"
                  >
                    <h2 className="px-2 py-1 font-semibold">Needs attention</h2>
                    {info.attention.map((signal) => (
                      <Button
                        key={signal.key}
                        variant="ghost"
                        className="h-auto justify-start py-2 text-left whitespace-normal [overflow-wrap:anywhere]"
                        onClick={() => navigate(signal.url)}
                      >
                        {signal.reason}
                      </Button>
                    ))}
                  </PopoverContent>
                </Popover>
              )}
              <Button
                id="copy"
                variant="ghost"
                className={control}
                hint="Copy link"
                aria-label="Copy link"
                onClick={() => {
                  close()
                  copy(url)
                }}
              >
                <Copy />
              </Button>
              <Button variant="ghost" className={control} id="lock" aria-label="Lock Voss" hint="Lock Voss" onClick={lock}>
                <LockKeyhole />
              </Button>
            </footer>
          )}
        />
      )}
      {save && <PinPanel target={save} close={() => setSave(undefined)} refresh={refresh} />}
      {notice && (
        <div
          role="status"
          className="pointer-events-none fixed bottom-18 left-1/2 z-[90] max-w-[90vw] -translate-x-1/2 rounded-lg bg-primary px-3 py-2 text-primary-foreground shadow-popover"
        >
          {notice}
        </div>
      )}
    </div>
  )
}
setNonce(document.currentScript?.nonce ?? "")
followAppearance()
createRoot(document.getElementById("root")!).render(
  <Hints>
    <Player />
  </Hints>
)
