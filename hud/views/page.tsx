// The switcher inside the page of a baba. It keeps its styles and keys to itself and answers the SDK of the page.
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import { Bell, LockKeyhole } from "lucide-react"
import { HOME_ID, type LibraryRecord } from "../contracts/library.ts"
import type { Description } from "../contracts/sdk.ts"
import { activate, close, lastOpen, restoreOpen } from "../core/open-babas.ts"
import { applicationPath, pagePath, plainPath } from "../core/view-path.ts"
import { library } from "../core/library.ts"
import type { View } from "../core/library.ts"
import { isHomeKey, isModifiedClick } from "../core/keys.ts"
import { connect, here, records, request, run } from "../adapters/player.ts"
import type { BridgeMessage, Installed } from "../adapters/player.ts"
import { followAppearance } from "../ui/appearance.ts"
import { FloatingHUD, positionOf } from "../ui/floating-hud.tsx"
import { Hints } from "../ui/controls.tsx"
import { drawIn } from "../ui/layer.ts"
import type { MenuAction } from "../ui/menu.tsx"
import { viewMenu, type ViewAction } from "../ui/view-picker.tsx"
import { PinPanel, message, type PinTarget } from "./player-panels.tsx"

declare const vossPage: {
  id: string
  apps: Installed[]
  position: unknown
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
const { apps } = vossPage
const app = apps.find((a) => a.id === vossPage.id)!

function Page({ port, root }: { port?: MessagePort; root: ShadowRoot }) {
  const [rows, setRows] = useState<LibraryRecord[]>([])
  const [url, setUrl] = useState(here)
  const [info, setInfo] = useState<Description>({ title: "" })
  const [switcher, showSwitcher] = useState(false)
  const [save, setSave] = useState<PinTarget>()
  const [notice, notify] = useState("")
  const [stack, setStack] = useState(() => restoreOpen(sessionStorage.getItem(stackKey)))
  /** Drafts wait in the tab, so only leaving Voss asks. */
  const dirty = useRef(false)
  const staying = useRef(false)
  const bridge = useRef<ReturnType<typeof connect>>(null)
  const model = useMemo(() => library(apps, rows), [rows])
  const view = model.view(url)
  const title = view.name || info.title || view.visit?.value.title || app.title
  const home = model.view(stack.home)
  const open = stack.views.map((v) => model.view(v.url)).filter((v) => v.app && v.app.id !== HOME_ID)

  useLayoutEffect(() => setStack((old) => activate(old, url)), [url])
  useLayoutEffect(() => sessionStorage.setItem(stackKey, JSON.stringify(stack)), [stack])
  useLayoutEffect(() => bridge.current?.sync(), [url])
  useEffect(() => {
    document.title = [...new Set([title, app.title, "Baba Voss"])].join(" · ")
  }, [title])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => notify(""), 4000)
    return () => clearTimeout(timer)
  }, [notice])

  const refresh = async () => setRows(await records())
  function browse() {
    if (!save) showSwitcher(!switcher)
  }
  function navigate(value: string) {
    const next = new URL(value, location.origin + here())
    const plain = plainPath(next.pathname)
    const target = apps.find((a) => a.path === applicationPath(plain))
    if (next.origin !== location.origin || !target) throw Error("Unknown baba")
    showSwitcher(false)
    if (plain + next.search === here()) return
    if (target === app) {
      history.pushState(null, "", pagePath(plain) + next.search)
      changed()
      return
    }
    staying.current = true
    location.assign((target.id === HOME_ID ? plain : pagePath(plain)) + next.search)
  }
  function dismiss(target: View) {
    const next = close(stack, target.url)
    setStack(next)
    if (target.url !== url) return
    // The next page reads the stack before this one draws again.
    sessionStorage.setItem(stackKey, JSON.stringify(next))
    navigate(lastOpen(next)?.url ?? home.url)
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
        return setSave({ view: target, title: target.url === url ? title : target.title })
      case "observe":
      case "unpin":
        await run(op, { url: target.url }).finally(refresh)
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
      forget()
    } catch (e) {
      notify(message(e))
    }
  }

  const changed = useEffectEvent(() => {
    setInfo({ title: "" })
    setUrl(here())
  })
  const handle = useEffectEvent(async (m: BridgeMessage) => {
    switch (m.op) {
      case "dirty":
        dirty.current = m.value === true
        return
      case "describe":
        if (typeof m.value?.title !== "string") return false
        setInfo({ title: m.value.title.slice(0, 200), attention: m.value.attention ?? [] })
        return true
      case "open": {
        const target = new URL(m.url, location.origin + here())
        if (target.origin === location.origin) return navigate(m.url)
        if (!/^https?:$/.test(target.protocol)) throw Error("Only web pages can be opened")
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
      default:
        throw Error("Unknown SDK operation")
    }
  })
  const key = useEffectEvent((event: Event) => {
    if (event instanceof KeyboardEvent && event.type === "keydown" && isHomeKey(event)) {
      event.preventDefault()
      if (!event.repeat) browse()
    }
    event.stopPropagation()
  })
  const leave = useEffectEvent((event: BeforeUnloadEvent) => {
    if (dirty.current && !staying.current) event.preventDefault()
  })

  useLayoutEffect(() => {
    const connection = port && connect(port, app.path, handle, changed, vossPage.show)
    bridge.current = connection ?? null
    connection?.sync()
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
        const stamp = await run<string>("changes", { url: app.path, version: files }, signal)
        if (files && stamp !== files) connection?.filesChanged()
        files = stamp
      }
    }
    const start = () => {
      refresh().catch((e) => notify(message(e)))
      if (app.watches) follow((watch = new AbortController())).catch(() => {})
    }
    start()
    const moved = () => {
      changed()
      showSwitcher(false)
      setSave(undefined)
    }
    // The browser may bring the whole page back, after other babas have changed the stack.
    const back = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      staying.current = false
      setStack(restoreOpen(sessionStorage.getItem(stackKey)))
      start()
    }
    const stop = () => watch.abort()
    window.addEventListener("popstate", moved)
    window.addEventListener("pageshow", back)
    window.addEventListener("pagehide", stop)
    window.addEventListener("beforeunload", leave)
    window.addEventListener("voss:locked", forget)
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
    const timer = setTimeout(async () => {
      try {
        await run("visit", { url, title: info.title || app.title })
        if (view.observation && !document.hidden) await run("seen", { url, value: view.observation.value })
      } catch (e) {
        notify(message(e))
      }
    }, 300)
    return () => clearTimeout(timer)
  }, [url, info.title, view.observation])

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
          { label: "Lock Voss", icon: LockKeyhole, divider: true, run: lock },
        ]}
      />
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
  createRoot(content).render(
    <Hints>
      <Page port={port} root={root} />
    </Hints>
  )
}
const loaded = new Promise<undefined>((done) =>
  page.addEventListener("DOMContentLoaded", () => done(undefined), { once: true })
)
void Promise.race([vossPage.port, loaded]).then(mount)
