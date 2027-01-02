// The HUD in the page of a baba: the switcher, navigation and personal views. It keeps its styles and keys to itself.
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import { Bell, LockKeyhole } from "lucide-react"
import { HOME_ID, type Baba, type Checkout, type Directory, type LibraryRecord } from "../contracts/library.ts"
import type { Description } from "../contracts/sdk.ts"
import { activate, close, lastOpen, restoreOpen } from "../core/open-babas.ts"
import { withWorktrees } from "../core/directory.ts"
import { message } from "../core/failures.ts"
import { applicationPath } from "../core/view-path.ts"
import { library } from "../core/library.ts"
import type { View } from "../core/library.ts"
import { isHomeKey, isModifiedClick } from "../core/keys.ts"
import { changeFrame, connect, here, records, request, run } from "../adapters/player.ts"
import type { BridgeMessage } from "../adapters/player.ts"
import { followAppearance } from "../ui/appearance.ts"
import { Button } from "../ui/button.tsx"
import { FloatingHUD, positionOf } from "../ui/floating-hud.tsx"
import { Hints } from "../ui/controls.tsx"
import { drawIn } from "../ui/layer.ts"
import { followScrollbars } from "../ui/scrollbars.ts"
import type { MenuAction } from "../ui/menu.tsx"
import { viewMenu, type ViewAction } from "../ui/view-picker.tsx"
import { PinPanel, type PinTarget } from "./pin-panel.tsx"

declare const vossPage: {
  /** The scoped path of a static baba framed by another page. */
  embedded?: string
  /** Empty when the address leads to no baba. */
  id?: string
  apps: Baba[]
  /** Comes with the address of a checkout. */
  checkouts?: Checkout[]
  position: unknown
  /** The page is at the tailnet address, where the device opens Voss and there is nothing to lock. */
  device: boolean
  port: Promise<MessagePort>
  /** Ends the wait for the first view. */
  show: () => void
  /** The build asks these in place of the document, which does not see the focus inside the switcher. */
  activeElement?: Element | null
  listen?: typeof document.addEventListener
  unlisten?: typeof document.removeEventListener
}
declare const vossStyles: string

const stackKey = "voss.open"
const keptBy = (app: Baba) => ["voss.drafts " + app.path, "voss.answers " + app.path] as const
const locked = new BroadcastChannel("voss-lock")
const atHome = vossPage.id === HOME_ID

function Player({ port, root }: { port?: MessagePort; root: ShadowRoot }) {
  const [known, setKnown] = useState<{ apps: Baba[]; checkouts?: Checkout[] }>(vossPage)
  function discover(next: { apps?: Baba[]; checkouts?: Checkout[] }) {
    setKnown((old) => {
      const now = { apps: next.apps ?? old.apps, checkouts: next.checkouts }
      return JSON.stringify([old.apps, old.checkouts]) === JSON.stringify([now.apps, now.checkouts]) ? old : now
    })
  }
  const apps = useMemo(() => withWorktrees(known.apps, known.checkouts), [known])
  const app = apps.find((a) => a.id === vossPage.id)
  const [rows, setRows] = useState<LibraryRecord[]>([])
  const [ready, setReady] = useState(false)
  const [url, setUrl] = useState(here)
  const [info, setInfo] = useState<Description>({ title: "" })
  const [switcher, showSwitcher] = useState(false)
  const [save, setSave] = useState<PinTarget>()
  const [notice, notify] = useState("")
  const [stack, setStack] = useState(() => restoreOpen(sessionStorage.getItem(stackKey)))
  const dirty = useRef(false)
  /** What is not saved waits in the tab, so going on to another baba does not ask. */
  const kept = useRef(false)
  const bridge = useRef<ReturnType<typeof connect>>(null)
  const model = useMemo(() => library(apps, rows), [apps, rows])
  const view = model.view(url)
  const title = view.name || info.title || view.visit?.value.title || app?.title || "Find a view"
  const home = model.view(stack.home)
  const open = stack.views.map((v) => model.view(v.url)).filter((v) => v.app && v.app.id !== HOME_ID)

  useLayoutEffect(() => {
    if (app && !vossPage.embedded) setStack((old) => activate(old, url))
  }, [app, url])
  useLayoutEffect(() => {
    if (!vossPage.embedded) sessionStorage.setItem(stackKey, JSON.stringify(stack))
  }, [stack])
  useEffect(() => {
    if (vossPage.embedded && parent !== window) parent.postMessage({ type: "voss:frame", url }, location.origin)
  }, [url])
  useEffect(() => {
    const names = [title, app?.title, app?.worktree?.name, "Baba Voss"]
    document.title = [...new Set(names.filter(Boolean))].join(" · ")
  }, [app, title])
  // The starting pin follows browser history, never a shared URL or a different baba.
  useLayoutEffect(() => {
    if (!ready || here() !== url) return
    if (view.pin) history.replaceState({ pin: url }, "")
    else if (history.state?.pin === url) history.replaceState(null, "")
  }, [url, view.pin, ready])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => notify(""), 4000)
    return () => clearTimeout(timer)
  }, [notice])

  async function refresh() {
    setRows(await records())
  }
  /** After a change made here, which Home shows too. */
  async function refreshed() {
    await refresh()
    if (atHome) bridge.current?.libraryChanged()
  }
  function browse() {
    if (!save) showSwitcher(!switcher)
  }
  function leaveFor(path: string) {
    kept.current = !window.dispatchEvent(new Event("voss:leave", { cancelable: true }))
    location.assign(path)
  }
  function navigate(value: string) {
    const next = new URL(value, location.href)
    const target = apps.find((a) => a.path === applicationPath(next.pathname))
    const path = next.pathname + next.search
    if (next.origin !== location.origin || !target) throw Error("Unknown baba")
    showSwitcher(false)
    if (path === here()) return
    if (target !== app) {
      if (!vossPage.embedded) return leaveFor(path)
      if (!navigator.userActivation.isActive) throw Error("Another baba opens on a click")
      window.open(path, "_blank", "noopener")
      return
    }
    history.pushState(null, "", path)
    changed()
  }
  function dismiss(target: View) {
    if (!target.app || target.app.id === HOME_ID) return
    const next = close(stack, target.url)
    // Views of one baba share what is not saved. It ends with the last of them.
    if (!next.views.some((v) => model.view(v.url).app?.id === target.app!.id)) {
      const own = target.app === app
      const [drafts, answers] = keptBy(target.app)
      if (
        (own ? dirty.current : sessionStorage.getItem(drafts)) &&
        !confirm("Discard unsaved changes and close this baba?")
      )
        return
      if (own) {
        dirty.current = false
        window.dispatchEvent(new Event("voss:forget"))
      }
      for (const key of [drafts, answers]) sessionStorage.removeItem(key)
    }
    setStack(next)
    if (target.url !== url) return
    // The next page reads the stack before this one draws again.
    sessionStorage.setItem(stackKey, JSON.stringify(next))
    navigate(lastOpen(next)?.url ?? home.url)
  }
  function editPin() {
    const original = typeof history.state?.pin === "string" ? model.view(history.state.pin) : undefined
    setSave({ view, title, original: app && !view.pin && original?.pin && original.app === app ? original : undefined })
  }
  async function perform(op: ViewAction, target: View) {
    switch (op) {
      case "open":
        return navigate(target.url)
      case "copy":
        await navigator.clipboard.writeText(location.origin + target.url)
        return notify("Link copied")
      case "editPin":
        showSwitcher(false)
        if (!target.app) throw Error("View unavailable")
        if (target.url === url) return editPin()
        return setSave({ view: target, title: target.title })
      case "observe":
      case "unpin":
        await run(op, { url: target.url }).finally(refreshed)
        if (op === "observe") notify("View refreshed")
    }
  }
  const viewActions = (target: View): MenuAction[] =>
    viewMenu(target, url, (op) => void perform(op, target).catch((e) => notify(message(e))))
  function forget() {
    dirty.current = false
    window.dispatchEvent(new Event("voss:forget"))
    sessionStorage.clear()
    location.reload()
  }
  async function lock() {
    if (dirty.current && !confirm("Discard unsaved changes and lock this workspace?")) return
    try {
      await request("/_/logout", {})
      locked.postMessage("lock")
      history.replaceState(null, "", "/")
      forget()
    } catch (e) {
      notify(message(e))
    }
  }

  const changed = useEffectEvent(() => {
    setInfo({ title: "" })
    setUrl(here())
    // Back can come before the last change is drawn. The address is then what was drawn before, and only the baba is behind.
    bridge.current?.sync()
  })
  const handle = useEffectEvent(async (m: BridgeMessage) => {
    switch (m.op) {
      case "dirty":
        dirty.current = m.value === true
        return
      case "describe":
        if (typeof m.value?.title !== "string") return false
        setInfo({
          title: m.value.title.slice(0, 200),
          attention: Array.isArray(m.value.attention)
            ? m.value.attention.filter((s) => typeof s?.reason === "string" && typeof s.url === "string")
            : [],
        })
        return true
      case "update":
        if (changeFrame(m.patch, m.replace)) changed()
        return
      case "open": {
        const target = new URL(m.url, location.href)
        if (target.origin === location.origin) return navigate(m.url)
        if (!/^https?:$/.test(target.protocol)) throw Error("Only web pages can be opened")
        // Without a click a baba could send people, or what it knows, away.
        if (!navigator.userActivation.isActive) throw Error("Another site opens on a click")
        window.open(target, "_blank", "noopener")
        return
      }
      case "browse":
        return browse()
      case "invoke":
        return run("invoke", { name: m.name, version: m.version, value: m.value })
      case "state":
        return run(m.op, { name: m.name })
      case "storage.get":
      case "storage.set":
        return run(m.op, { name: m.name, value: m.value })
      case "read":
      case "write":
        if (!atHome) throw Error("Invalid resource operation")
        return serveHome(m.op, m.name, m.value)
      default:
        throw Error("Unknown SDK operation")
    }
  })
  /** What Home asks for beyond a baba. */
  async function serveHome(op: "read" | "write", name: string, value: unknown) {
    if (op === "read" && name === "folder") return run(name, { value })
    if (op === "write" && (name === "chooseProject" || name === "addProject")) return run(name, { value })
    if (op === "read" && name === "environment") {
      const env = await run<Directory & { apps: Baba[] }>("resource", { name })
      discover(env)
      return env
    }
    if (op === "read" && name !== "projectFolder") return run("resource", { name, value })
    if (typeof value !== "string" || !/^\/(?!\/)/.test(value)) throw Error("Invalid view")
    switch (name) {
      case "projectFolder":
        return run(name, { url: value })
      case "observe":
      case "unpin":
      case "copy":
      case "editPin":
        return perform(name, model.view(value))
      default:
        throw Error("Unknown view action")
    }
  }
  const key = useEffectEvent((event: Event) => {
    if (event instanceof KeyboardEvent && event.type === "keydown" && isHomeKey(event)) {
      event.preventDefault()
      if (!event.repeat) browse()
    }
    event.stopPropagation()
  })
  const leave = useEffectEvent((event: BeforeUnloadEvent) => {
    if (dirty.current && !kept.current) event.preventDefault()
  })

  useLayoutEffect(() => {
    const connection = port && connect(port, handle, vossPage.show)
    bridge.current = connection ?? null
    // A page without the SDK is ready as soon as it has loaded.
    if (!port) vossPage.show()
    // Keys and focus in the switcher are not for the baba.
    const own = ["keydown", "keyup", "keypress", "focusin", "focusout"]
    for (const type of own) root.addEventListener(type, key)
    let watch = new AbortController()
    let files = ""
    async function follow({ signal }: AbortController) {
      while (!signal.aborted) {
        if (document.hidden) {
          await new Promise((done) => document.addEventListener("visibilitychange", done, { once: true, signal }))
          continue
        }
        const stamp = await run<string>("changes", { url: app!.path, version: files }, signal)
        if (files && stamp !== files) connection?.filesChanged()
        files = stamp
      }
    }
    const start = () => {
      if (!vossPage.embedded)
        refresh()
          .catch((e) => notify(message(e)))
          .finally(() => setReady(true))
      if (app?.watches) follow((watch = new AbortController())).catch(() => {})
    }
    start()
    // Home reads the directory for itself.
    if (app && !atHome && !vossPage.checkouts && !vossPage.embedded) {
      run<Directory>("directory").then(
        ({ checkouts }) => discover({ checkouts }),
        (e) => notify(message(e))
      )
    }
    const moved = () => {
      changed()
      showSwitcher(false)
      setSave(undefined)
    }
    // The browser may bring the whole page back, after other babas have changed the stack.
    const back = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      kept.current = false
      connection?.sync(true)
      setStack(restoreOpen(sessionStorage.getItem(stackKey)))
      start()
    }
    const stop = () => watch.abort()
    window.addEventListener("popstate", moved)
    window.addEventListener("pageshow", back)
    window.addEventListener("pagehide", stop)
    window.addEventListener("beforeunload", leave)
    window.addEventListener("voss:locked", forget)
    locked.onmessage = forget
    return () => {
      for (const type of own) root.removeEventListener(type, key)
      window.removeEventListener("popstate", moved)
      window.removeEventListener("pageshow", back)
      window.removeEventListener("pagehide", stop)
      window.removeEventListener("beforeunload", leave)
      window.removeEventListener("voss:locked", forget)
      stop()
      connection?.close()
    }
  }, [])
  useEffect(() => {
    if (!app || !ready || atHome) return
    const timer = setTimeout(async () => {
      try {
        await run("visit", { url, title: info.title || app.title })
        if (view.observation && !document.hidden) await run("seen", { url, value: view.observation.value })
      } catch (e) {
        notify(message(e))
      }
    }, 300)
    return () => clearTimeout(timer)
  }, [app, url, info.title, ready, view.observation])

  if (vossPage.embedded) return null
  return (
    <div
      onClick={(event) => {
        if (event.defaultPrevented || event.button !== 0 || isModifiedClick(event)) return
        const link = event.target instanceof Element && event.target.closest<HTMLAnchorElement>("a[href]")
        if (!link || link.target || link.origin !== location.origin) return
        event.preventDefault()
        navigate(link.href)
      }}
    >
      {!app && (
        <div className="pointer-events-auto fixed inset-0 grid place-content-center gap-3 bg-background text-center">
          <p role="alert">{location.pathname.includes("@") ? "Worktree view unavailable" : "View unavailable"}</p>
          <Button onClick={() => leaveFor("/")}>Home</Button>
        </div>
      )}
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
          place={positionOf(vossPage.position)}
          onPlace={(value) => {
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
            ...(vossPage.device ? [] : [{ label: "Lock Voss", icon: LockKeyhole, divider: true, run: lock }]),
          ]}
        />
      )}
      {save && <PinPanel target={save} close={() => setSave(undefined)} refresh={refreshed} />}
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

function sheet(css: string) {
  const styles = new CSSStyleSheet()
  styles.replaceSync(css)
  return styles
}
const page = window.document
const focused = Object.getOwnPropertyDescriptor(Document.prototype, "activeElement")!.get!
function mount(port?: MessagePort) {
  const host = document.createElement("voss-switcher")
  // Over everything in the baba, as the frame around it would be, and beside the body, which a dialog can turn off.
  host.style.cssText = "all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none"
  const root = host.attachShadow({ mode: "open" })
  // Fonts and typed properties count for the document only.
  const shared = vossStyles.match(/@(?:property|font-face)[^{]*\{[^}]*\}/g) ?? []
  document.adoptedStyleSheets.push(sheet(shared.join("\n")))
  const own = vossStyles.replaceAll(":root", ":host").replace(/(^|[},])body\{/g, "$1[data-root]{")
  root.adoptedStyleSheets = [sheet(own), sheet("[data-root]{display:contents}[data-layer]>*{pointer-events:auto}")]
  const place = document.createElement("div")
  place.dataset.root = ""
  const [content, layer] = [document.createElement("div"), document.createElement("div")]
  layer.dataset.layer = ""
  place.append(content, layer)
  root.append(place)
  document.documentElement.append(host)
  Object.defineProperty(vossPage, "activeElement", { get: () => root.activeElement ?? focused.call(document) })
  const targets = (type: string) => (type.startsWith("focus") ? [root, page] : [page])
  vossPage.listen = (type: string, ...rest: [EventListener]) => {
    for (const target of targets(type)) target.addEventListener(type, ...rest)
  }
  vossPage.unlisten = (type: string, ...rest: [EventListener]) => {
    for (const target of targets(type)) target.removeEventListener(type, ...rest)
  }
  drawIn(layer)
  followAppearance(place)
  followScrollbars(root, place)
  createRoot(content).render(
    <Hints>
      <Player port={port} root={root} />
    </Hints>
  )
}
const parsed = new Promise<void>((done) => page.addEventListener("DOMContentLoaded", () => done(), { once: true }))
// A page may do without the SDK. One that has it is on its way to say so.
void parsed.then(() => (window.voss ? vossPage.port : undefined)).then(mount)
// The base address of a page is that of its files, so a link inside the page would leave it.
page.addEventListener("click", (e) => {
  const link = e.target instanceof Element && e.target.closest("a[href^='#']")
  if (!link || e.defaultPrevented) return
  e.preventDefault()
  page.getElementById(decodeURIComponent(link.getAttribute("href")!.slice(1)))?.scrollIntoView()
})
