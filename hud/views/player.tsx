// The trusted React HUD owns browser access, navigation and personal views.
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react"
import { setNonce } from "get-nonce"
import { createRoot } from "react-dom/client"
import { Bell, Star, ChevronDown, Copy, LockKeyhole } from "lucide-react"
import type { LibraryRecord } from "../contracts/library.ts"
import type { Description } from "../contracts/sdk.ts"
import { address, library } from "../core/library.ts"
import { homeShortcut, isHomeKey } from "../core/keys.ts"
import { connect, here, records, request, run } from "../adapters/player.ts"
import type { BridgeMessage, Installed } from "../adapters/player.ts"
import { followAppearance } from "../ui/appearance.ts"
import { Button } from "../ui/button.tsx"
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover.tsx"
import { Mark } from "../ui/mark.tsx"
import { cn } from "../ui/cn.ts"
import { ViewPicker } from "./view-picker.tsx"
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
      setApps(await request<Installed[]>("/api/apps"))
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

function Browser({ apps, onLock }: { apps: Installed[]; onLock: () => void }) {
  const [rows, setRows] = useState<LibraryRecord[]>([])
  const [ready, setReady] = useState(false)
  const [url, setUrl] = useState(here)
  const [info, setInfo] = useState<Description>({ title: "" })
  const [switcher, showSwitcher] = useState(false)
  const [save, setSave] = useState<PinTarget>()
  const [notice, notify] = useState("")
  const dirty = useRef(false)
  const iframe = useRef<HTMLIFrameElement>(null)
  const model = useMemo(() => library(apps, rows), [apps, rows])
  const app = apps.find((a) => address(a) === location.pathname)
  const view = model.view(url)
  const title = view.name || info.title || app?.title || "Find a view"
  // The starting pin follows browser history, never a shared URL or a different baba.
  useLayoutEffect(() => {
    if (!ready || here() !== url) return
    if (view.pin) history.replaceState({ pin: url }, "")
    else if (history.state?.pin === url) history.replaceState(null, "")
  }, [url, view.pin, ready])
  function editPin() {
    const original = typeof history.state?.pin === "string" ? model.view(history.state.pin) : undefined
    setSave({ view, title, original: !view.pin && original?.pin && original.app === app ? original : undefined })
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
    if (!app) {
      document.querySelector<HTMLInputElement>("main input[type=search]")?.select()
      return
    }
    showSwitcher(!switcher)
    if (!switcher) void refresh().catch((e) => notify(message(e)))
  }
  function navigate(value: string) {
    const next = new URL(value, location.href)
    if (next.origin !== location.origin || !apps.some((a) => address(a) === next.pathname)) throw Error("Unknown baba")
    location.assign(next.pathname + next.search)
  }
  const handle = useEffectEvent(async (m: BridgeMessage) => {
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
        if ((m.name === "save") !== (m.op === "write")) throw Error("Invalid resource operation")
        return run("resource", { name: m.name, value: m.value })
      default:
        throw Error("Unknown SDK operation")
    }
  })
  useLayoutEffect(() => {
    if (!app || !iframe.current) return
    return connect(iframe.current, handle, () => {
      setInfo({ title: "" })
      setUrl(here())
    })
  }, [app])
  useEffect(() => {
    if (!app || !ready) return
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
      await request("/logout", {})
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
    <div className="flex h-dvh flex-col">
      {app && (
        <header className="flex h-9 shrink-0 items-center gap-0.5 border-b border-border-subtle px-1.5 select-none max-sm:h-11 pointer-coarse:h-12">
          <Button
            id="switch"
            variant="ghost"
            className="h-7 min-w-0 shrink justify-start gap-2 px-2 pointer-coarse:h-10"
            title={"Switch view · " + shortcut}
            aria-label={"Switch view · " + app.title + " · " + title}
            aria-expanded={switcher}
            aria-haspopup="dialog"
            onClick={browse}
          >
            <Mark id={app.id} className="size-4" />
            {title !== app.title && (
              <>
                <span className="shrink-0 text-muted-foreground max-sm:hidden">{app.title}</span>
                <span className="text-subtle-foreground max-sm:hidden">/</span>
              </>
            )}
            <span id="label" className="min-w-0 truncate text-base font-medium">
              {title}
            </span>
            <ChevronDown className="size-3.5 text-subtle-foreground" />
          </Button>
          <Button
            id="pin"
            variant="ghost"
            className={control}
            disabled={!ready}
            title={view.pin ? "Edit pin" : "Pin view"}
            aria-label={view.pin ? "Edit pin" : "Pin view"}
            aria-pressed={!!view.pin}
            onClick={editPin}
          >
            <Star className={cn("size-3.5", view.pin && "fill-amber-400 text-amber-500")} />
          </Button>
          <span className="flex-1" />
          {!!info.attention?.length && (
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label="Needs attention" title="Needs attention">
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
            title="Copy link"
            aria-label="Copy link"
            onClick={() =>
              navigator.clipboard.writeText(location.href).then(
                () => notify("Link copied"),
                (e) => notify(message(e))
              )
            }
          >
            <Copy />
          </Button>
          <Button variant="ghost" className={control} id="lock" aria-label="Lock Voss" title="Lock Voss" onClick={lock}>
            <LockKeyhole />
          </Button>
        </header>
      )}
      <main className="relative min-h-0 flex-1">
        {app ? (
          <iframe
            className="block h-full w-full border-0"
            title={app.title}
            ref={iframe}
            sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
            src={app.src}
          />
        ) : (
          <div className="flex h-full flex-col items-center overflow-auto bg-well px-3 pt-[min(14dvh,140px)]">
            {location.pathname !== "/" && (
              <p role="alert" className="mb-4 text-muted-foreground">
                Baba unavailable
              </p>
            )}
            {ready && (
              <div className="w-full max-w-[480px] rounded-xl border shadow-popover">
                <ViewPicker model={model} action={action} lock={lock} />
              </div>
            )}
          </div>
        )}
      </main>
      {switcher && <ViewPicker current={url} model={model} action={action} close={close} />}
      {save && <PinPanel target={save} close={() => setSave(undefined)} refresh={refresh} />}
      {notice && (
        <div
          role="status"
          className="fixed bottom-4 left-1/2 z-50 max-w-[90vw] -translate-x-1/2 rounded-lg bg-primary px-3 py-2 text-primary-foreground shadow-popover"
        >
          {notice}
        </div>
      )}
    </div>
  )
}
setNonce(document.currentScript?.nonce ?? "")
followAppearance()
createRoot(document.getElementById("root")!).render(<Player />)
