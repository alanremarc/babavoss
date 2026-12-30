// The trusted React HUD owns browser access, navigation and personal views.
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react"
import { setNonce } from "get-nonce"
import { createRoot } from "react-dom/client"
import { Bell, LockKeyhole } from "lucide-react"
import { HOME_ID, type Baba, type Directory, type LibraryRecord } from "../contracts/library.ts"
import type { Description } from "../contracts/sdk.ts"
import { activate, close, lastOpen, restoreOpen, type OpenBabas } from "../core/open-babas.ts"
import { withWorktrees } from "../core/directory.ts"
import { applicationPath, isPage } from "../core/view-path.ts"
import { library } from "../core/library.ts"
import { isHomeKey, isModifiedClick } from "../core/keys.ts"
import { here, records, request, run } from "../adapters/player.ts"
import type { BridgeMessage, Installed } from "../adapters/player.ts"
import { followAppearance } from "../ui/appearance.ts"
import { FloatingHUD, positionOf, type Position } from "../ui/floating-hud.tsx"
import { Hints } from "../ui/controls.tsx"
import type { MenuAction } from "../ui/menu.tsx"
import type { View } from "../core/library.ts"
import { Button } from "../ui/button.tsx"
import { viewMenu, type ViewAction } from "../ui/view-picker.tsx"
import { Surfaces } from "./surfaces.tsx"
import { Access, PinPanel, message } from "./player-panels.tsx"
import type { PinTarget } from "./player-panels.tsx"

const stackKey = "voss.open"
function readStack() {
  try {
    return restoreOpen(sessionStorage.getItem(stackKey))
  } catch {
    return restoreOpen(null)
  }
}
function persist(stack?: OpenBabas) {
  try {
    if (stack) sessionStorage.setItem(stackKey, JSON.stringify(stack))
    // Drafts and answers of babas wait in the tab too.
    else sessionStorage.clear()
  } catch {
    // The in-memory stack still works when storage is disabled.
  }
}
const locked = new BroadcastChannel("voss-lock")
/** Empty until the person has access. */
const granted = document.querySelector<HTMLMetaElement>('meta[name="voss-position"]')!.content
let avatar: Position = positionOf(JSON.parse(granted || "null"))
function Player() {
  const [locations, setLocations] = useState<Directory>({ projects: {} })
  function discover(next: Directory) {
    const { projects, checkouts } = next
    setLocations((old) =>
      JSON.stringify(old) === JSON.stringify({ projects, checkouts }) ? old : { projects, checkouts }
    )
  }
  const [apps, setApps] = useState<Installed[] | null>()
  const [error, setError] = useState("")
  async function start() {
    try {
      const installed = await request<Installed[]>("/_/api/apps")
      // The way in was asked for by a baba that is the page itself.
      if (isPage(location.pathname)) return location.reload()
      if (!granted) avatar = positionOf(await run("storage.get", { url: "/", name: "hud.position" }))
      // Home supplies the directory itself. A direct worktree link needs it before routing.
      if (applicationPath(location.pathname) !== "/" && location.pathname.includes("@")) {
        discover(await run<Directory>("directory"))
      }
      setApps(installed)
    } catch (e) {
      setApps(null)
      if (!message(e).includes("Request access")) setError(message(e))
    }
  }
  useEffect(() => {
    void start()
    const reset = () => {
      persist()
      setApps(null)
    }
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
      installed={apps}
      locations={locations}
      discover={discover}
      onDiscover={(installed) =>
        setApps((current) => {
          if (!current) return current
          const known = new Set(current.map((app) => app.id))
          return [...current, ...installed.filter((app) => !known.has(app.id))]
        })
      }
      onLock={() => {
        persist()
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

function Browser({
  installed,
  locations,
  discover,
  onLock,
  onDiscover,
}: {
  installed: Installed[]
  locations: Directory
  discover: (next: Directory) => void
  onLock: () => void
  onDiscover: (installed: Installed[]) => void
}) {
  const apps = useMemo(() => withWorktrees(installed, locations.checkouts), [installed, locations])
  const [rows, setRows] = useState<LibraryRecord[]>([])
  const [ready, setReady] = useState(false)
  const [url, setUrl] = useState(here)
  const [info, setInfo] = useState<Description>({ title: "" })
  const [switcher, showSwitcher] = useState(false)
  const [save, setSave] = useState<PinTarget>()
  const [notice, notify] = useState("")
  // Leaving a baba keeps its document, so unsaved edits only end with it.
  const dirty = useRef(new Set<string>())
  const model = useMemo(() => library(apps, rows), [apps, rows])
  const view = model.view(url)
  const app = apps.find((a) => a.id === view.app?.id)
  const title = view.name || info.title || view.visit?.value.title || app?.title || "Find a view"
  const [stack, setStack] = useState(readStack)
  useLayoutEffect(() => {
    if (app) setStack((old) => activate(old, url))
  }, [app, url])
  useLayoutEffect(() => persist(stack), [stack])
  const open = stack.views.map((v) => model.view(v.url)).filter((v) => v.app && v.app.id !== HOME_ID)
  const home = model.view(stack.home)
  function dismiss(target: View) {
    if (!target.app || target.app.id === HOME_ID) return
    const { id } = target.app
    const next = close(stack, target.url)
    // Views of one baba share its document. Closing the last of them releases it.
    if (dirty.current.has(id) && !next.views.some((v) => model.view(v.url).app?.id === id)) {
      if (!confirm("Discard unsaved changes and close this baba?")) return
      dirty.current.delete(id)
    }
    persist(next)
    setStack(next)
    if (target.url === url) navigate(lastOpen(next)?.url ?? home.url)
  }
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
        () => {
          if (op === "observe") notify("View refreshed")
        },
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
    if (app && app.id !== HOME_ID && !app.worktree) {
      void run<Directory>("directory")
        .then(discover)
        .catch((e) => notify(message(e)))
    }
    refresh()
      .catch((e) => notify(message(e)))
      .finally(() => setReady(true))
  }, [])
  useEffect(() => {
    document.title = Array.from(new Set([title, app?.title, app?.worktree?.name, "Baba Voss"].filter(Boolean))).join(
      " · "
    )
  }, [app, title])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => notify(""), 4000)
    return () => clearTimeout(timer)
  }, [notice])
  function browse() {
    if (!save) showSwitcher(!switcher)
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
    showSwitcher(false)
    if (path === here()) return
    history.pushState(null, "", path)
    setInfo({ title: "" })
    setUrl(path)
  }
  const handle = useEffectEvent(async (m: BridgeMessage, caller: string) => {
    if (m.op === "dirty") {
      if (m.value === true) dirty.current.add(caller)
      else dirty.current.delete(caller)
      return
    }
    if (app?.id !== caller) throw Error("Inactive baba")
    switch (m.op) {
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
      case "open": {
        const target = new URL(m.url, location.href)
        if (target.origin === location.origin) return navigate(m.url)
        if (!/^https?:$/.test(target.protocol)) throw Error("Only web pages can be opened")
        // The click in the document counts here too. Without one a baba could send people, or what it knows, away.
        if (!navigator.userActivation.isActive) throw Error("Another site opens on a click")
        window.open(target, "_blank", "noopener")
        return
      }
      case "browse":
        return browse()
      case "invoke":
        return run("invoke", { name: m.name, version: m.version, value: m.value })
      case "storage.get":
      case "storage.set":
        return run(m.op, { name: m.name, value: m.value })
      case "read":
      case "write":
        if (caller === HOME_ID && m.op === "read" && m.name === "projectFolder") {
          if (typeof m.value !== "string") throw Error("Invalid project address")
          return run("projectFolder", { url: m.value })
        }
        if (caller === HOME_ID && m.op === "read" && m.name === "environment") {
          const env = await run<Directory & { apps: Baba[] }>("resource", { name: m.name })
          // Asset handles stay in the HUD. Existing readers keep their identity and channels.
          discover(env)
          if (env.apps.length > installed.length) onDiscover(await request<Installed[]>("/_/api/apps"))
          return env
        }
        if (caller === HOME_ID && m.op === "write") {
          if (m.name === "chooseProject" || m.name === "addProject") return run(m.name, { value: m.value })
          if (typeof m.value !== "string" || !m.value.startsWith("/") || m.value.startsWith("//"))
            throw Error("Invalid view")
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
        if (caller !== HOME_ID) throw Error("Invalid resource operation")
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
      if (dirty.current.size) {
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
    if (dirty.current.size && !confirm("Discard unsaved changes and lock this workspace?")) return
    try {
      await request("/_/logout", {})
      onLock()
    } catch (e) {
      notify(message(e))
    }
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
          current={app}
          title={title}
          url={url}
          entries={[home, ...open]}
          attention={!!info.attention?.length}
          expanded={switcher}
          expand={showSwitcher}
          dismiss={dismiss}
          place={avatar}
          onPlace={(value) => {
            avatar = value
            run("storage.set", { url: "/", name: "hud.position", value }).catch((e) => notify(message(e)))
          }}
          actions={(entry) => [
            ...viewActions(entry ?? view),
            ...(!entry
              ? (info.attention ?? []).map((signal) => ({
                  label: signal.reason,
                  icon: Bell,
                  run: () => navigate(signal.url),
                }))
              : []),
            { label: "Lock Voss", icon: LockKeyhole, divider: true, run: lock },
          ]}
        />
      )}
      <main className="relative isolate min-h-0 flex-1" inert={!!save}>
        <Surfaces
          apps={apps}
          current={app}
          open={new Set(open.map((v) => v.app!.id))}
          url={url}
          rows={rows}
          handle={handle}
          changed={changed}
        />
        {!app && (
          <div className="relative grid h-full place-content-center gap-3 bg-background text-center">
            <p role="alert">{url.split("?")[0]?.includes("@") ? "Worktree view unavailable" : "View unavailable"}</p>
            <Button onClick={() => navigate("/")}>Home</Button>
          </div>
        )}
      </main>
      {save && <PinPanel target={save} close={() => setSave(undefined)} refresh={refresh} />}
      {notice && (
        <div
          role="status"
          className="pointer-events-none fixed bottom-18 left-1/2 z-[90] max-w-[90vw] -translate-x-1/2 rounded-full bg-primary px-4 py-2 text-primary-foreground shadow-popover"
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
