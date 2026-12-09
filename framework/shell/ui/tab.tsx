// A surface's component runs inside a tab, the home of one instance of the surface with its own state: it knows its
// address, its route within, and reads, calls and watches below its address. What it reads live comes from its tab's
// cache (live.ts): a page is shown once its first reads are known, and keeps what it shows while a new path is read.
import { createContext, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react"
import type { Args, View } from "../../core/index.ts"
import type { PresetId, Theme } from "../../kit/theme.ts"
import { DEFAULTS } from "../settings/src/settings.ts"
import { conventionsOf, type Conventions } from "../src/conventions.ts"
import { call as callDoor, read as readDoor, type Answer } from "./client.ts"
import { cachesBy, liveCache, shownOf, type Entry, type LiveCache } from "./live.ts"
import type { ConfirmOptions, CustomModalOptions } from "./modals.ts"
import type { NotificationInput } from "./notifications.ts"

export type CallOptions = {
  /** Suppress the automatic shell error toast if the call is refused. */
  quiet?: boolean
}

export type TabContext = {
  /** /NAME or /tabs/N */
  address: string
  surface: string
  route: string
  active: boolean
  navigate: (route: string) => void
  read: <V = View>(path?: string) => Promise<V>
  call: <V = View>(path: string, handle: string, args: Args, options?: CallOptions) => Promise<Answer<V>>
  /** The view at `path` now and after every change; `onError` when there is none; `onConnected` as the page's stream goes up or down. Returns stop. */
  live: <V = View>(path: string, onView: (view: V) => void, onError?: (error: string) => void, onConnected?: (up: boolean) => void) => () => void
}

/**
 * Matches a tab `route` against a parameterized `pattern` (e.g. `"/files/:source/:name"`).
 * Returns decoded parameter values on match, or `null` when it does not match.
 */
export function matchRoute(route: string, pattern: string): Record<string, string> | null {
  const clean = (value: string) => value.replace(/^\/+|\/+$/g, "")
  const actual = clean(route)
  const expected = clean(pattern)

  if (!expected) return actual === "" ? {} : null

  const actualParts = actual ? actual.split("/") : []
  const expectedParts = expected.split("/")

  if (actualParts.length !== expectedParts.length) return null

  const params: Record<string, string> = {}

  for (let i = 0; i < expectedParts.length; i++) {
    const want = expectedParts[i]!
    const got = actualParts[i]!

    if (want.startsWith(":")) {
      try {
        params[want.slice(1)] = decodeURIComponent(got)
      } catch {
        params[want.slice(1)] = got
      }
    } else if (want !== got) {
      return null
    }
  }

  return params
}

/**
 * What a page may ask of the shell beyond its tab: `open` shows a tab of a surface, the one open or else a new one;
 * `go` goes to a place by its whole path, as `/queue/issues/3`; `notify` posts a shell-level toast; `confirm` opens a
 * shell-owned confirmation dialog; `modal` opens a shell-owned custom dialog; `appearance` is the person's mode and theme.
 */
export type ShellServices = {
  open: (surface: string) => Promise<void>
  go: (at: string) => void
  notify: (input: NotificationInput) => void
  confirm: (options: ConfirmOptions) => Promise<boolean>
  modal: (options: CustomModalOptions) => void
  appearance: { mode: "light" | "dark"; theme: PresetId | "dynamic"; numbers: Theme }
}

/** The shell's services as the shell gives them; a page drawn without the shell has them do nothing. */
export const ServicesContext = createContext<ShellServices>({
  open: async () => {},
  go: () => {},
  notify: () => {},
  confirm: async () => false,
  modal: () => {},
  appearance: { mode: "light", theme: "neutral", numbers: { hue: 0, tint: 0, vivid: 0 } },
})

/** The conventions as the shell hands them to every page; a page drawn without the shell has the defaults, in light. */
export const ConventionsContext = createContext<Conventions>(conventionsOf(DEFAULTS, { dark: false, reduced: false }))

/**
 * The conventions, kept current: how the person wants pages to be, which a page interprets by its own code. Following them
 * is expected and never checked; the same stand on the page's root as data-NAME and --NAME, for CSS and the kit.
 */
export const useConventions = (): Conventions => useContext(ConventionsContext)

/** The tab's context as the shell holds it: with its cache, which useLive reads. */
const Context = createContext<(TabContext & { cache: LiveCache }) | null>(null)

/** The shell gives the paths a view names under `at` whole; a surface's component works with its own, below its tab. */
export function own<V>(value: V, address: string): V {
  if (Array.isArray(value)) return value.map((v) => own(v, address)) as V
  if (!value || typeof value !== "object") return value

  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [
      k,
      k === "at" && typeof v === "string" && (v === address || v.startsWith(`${address}/`)) ? v.slice(address.length) || "/" : own(v, address),
    ])
  ) as V
}

/** A path of the tab as the door knows it: below its prefix (empty string for standalone root, or `/_s/NAME`, or `/NAME`). */
const fullPath = (prefix: string, path: string) => {
  if (!path.startsWith("/") || path.includes("?") || path.includes("#")) throw new Error("Tab paths start with / and carry no query or fragment")

  return prefix === "" ? path : prefix + (path === "/" ? "" : path)
}

/** A tab's cache of its views, read below `prefix`, seeded with what the page was served at its paths. */
export function tabCache(prefix: string, served: Record<string, unknown> = {}): LiveCache {
  const cache = liveCache(async (path) => (prefix ? own(await readDoor(fullPath(prefix, path)), prefix) : await readDoor(fullPath("", path))))

  for (const [at, view] of Object.entries(served)) {
    if (prefix === "") cache.seed(at, view)
    else if (at === prefix || at.startsWith(`${prefix}/`)) cache.seed(at.slice(prefix.length) || "/", own(view, prefix))
  }

  return cache
}

/** The page's one subscription to the surface's changes and its connection, and each tab's cache of views, by its address. */
export type Changes = { subscribe: (fn: () => void) => () => void; connected: () => boolean; cacheOf: (address: string) => LiveCache }

const unshelled = cachesBy((address) => tabCache(address))

export const ChangesContext = createContext<Changes>({
  subscribe: () => () => {},
  connected: () => false,
  cacheOf: unshelled.of,
})

/** A tab's way to its views and actions, below its address. */
export type Door = Pick<TabContext, "read" | "call" | "live"> & { cache: LiveCache }

export function doorOf(
  prefix: string,
  { subscribe, connected, cacheOf }: Changes,
  onRefused?: (reason: string) => void
): Door {
  const cache = cacheOf(prefix)

  return {
    cache,
    read: async (path = "/") => (prefix ? own(await readDoor(fullPath(prefix, path)), prefix) : await readDoor(fullPath("", path))) as never,
    call: async (path, handle, args, options) => {
      const answer = (prefix ? own(await callDoor(fullPath(prefix, path), handle, args), prefix) : await callDoor(fullPath("", path), handle, args)) as Answer<never>

      if (answer.outcome === "refused" && !options?.quiet) onRefused?.(answer.reason)

      return answer
    },
    live: (path, onView, onError, onConnected) => {
      let last: Entry | undefined
      const tell = () => {
        const entry = cache.get(path)

        if (!entry || entry === last) return
        last = entry
        if (entry.error !== undefined) onError?.(entry.error)
        else onView(entry.view as never)
      }
      const off = cache.subscribe(path, tell)
      const connection = onConnected && subscribe(() => onConnected(connected()))

      tell()
      onConnected?.(connected())

      return () => {
        off()
        connection?.()
      }
    },
  }
}

/** `reload`: a number the shell raises to have every view of the tab read again; `doorPrefix` overrides the HTTP prefix. */
export function TabProvider({
  address,
  surface,
  route,
  active,
  navigate,
  doorPrefix,
  reload = 0,
  children,
}: Omit<TabContext, "read" | "call" | "live"> & { doorPrefix?: string; reload?: number; children?: ReactNode }) {
  const changes = useContext(ChangesContext)
  const services = useContext(ServicesContext)
  const notifyRef = useRef(services.notify)

  notifyRef.current = services.notify
  const prefix = doorPrefix ?? address
  const door = useMemo(
    () => doorOf(prefix, changes, (reason) => notifyRef.current({ text: reason, from: surface, tone: "error" })),
    [prefix, changes, surface]
  )
  const value = useMemo<TabContext & { cache: LiveCache }>(() => ({ address, surface, route, active, navigate, ...door }), [address, surface, route, active, navigate, door])
  const reloaded = useRef(reload)

  // A reload reads every view the tab watches again, in place: what it shows stays until the new one lands.
  useEffect(() => {
    if (reloaded.current === reload) return
    reloaded.current = reload
    door.cache.changed()
  }, [door, reload])

  // The tab's own element, named by its surface: a surface's stylesheet is scoped to it, so it styles its tab alone.
  return (
    <Context.Provider value={value}>
      <div data-surface={surface} className="flex min-h-0 flex-1 flex-col">
        {children}
      </div>
    </Context.Provider>
  )
}

export function useTab(): TabContext {
  const tab = useContext(Context)

  if (!tab) throw new Error("useTab is for a surface's component inside the shell")

  return tab
}

/** The shell's services, for a page. */
export function useShell(): ShellServices {
  return useContext(ServicesContext)
}

/** The tab's cache of its views, which the shell's frame around the page reads too. */
export function useTabCache(): LiveCache {
  const tab = useContext(Context)

  if (!tab) throw new Error("useTabCache is for the shell's frame of a tab")

  return tab.cache
}

/** The view at a path of the tab, kept current, with no first read under way: a hook that reads the cache alone. */
export function useCached<V = View>(cache: LiveCache, path: string | undefined): Entry<V> | undefined {
  const subscribe = useCallback((fn: () => void) => (path === undefined ? () => {} : cache.subscribe(path, fn)), [cache, path])

  const get = () => (path === undefined ? undefined : cache.get(path))

  // The same on a server's render: what the cache holds, as a spec draws a first frame.
  return useSyncExternalStore(subscribe, get, get) as Entry<V> | undefined
}

/**
 * The view at a path under this tab, kept current. A first read waits: the page is not drawn until it is known, so it never
 * shows a state that is not true; its tab shows quiet ground meanwhile (Ready). A new path keeps the view of the old one
 * until its own lands, so a page that moves is never blank; a change replaces the view in place. `error` where the read
 * failed, beside the view it had.
 */
export function useLive<V = View>(path: string): { view?: V; error?: string } {
  const tab = useContext(Context)

  if (!tab) throw new Error("useLive is for a surface's component inside the shell")

  const { cache } = tab

  const entry = useCached<V>(cache, path)
  const before = useRef<Entry<V>>(undefined)
  const shown = shownOf(entry, before.current)

  if (!shown) throw cache.load(path)
  before.current = shown

  return shown
}

/** How long a tab waits on its first reads, quietly, before it says it is reading. */
export const QUIET_MS = 400

function Reading() {
  const [said, setSaid] = useState(false)

  useEffect(() => {
    const timer = setTimeout(() => setSaid(true), QUIET_MS)

    return () => clearTimeout(timer)
  }, [])

  return (
    <div className="flex min-h-0 flex-1 items-center justify-center" aria-busy="true">
      {said && <span className="animate-in text-meta text-muted-foreground duration-500 fade-in-0">Reading…</span>}
    </div>
  )
}

/** Where a tab's page is drawn: its ground alone until its first reads are known, then the page, once. */
export function Ready({ children }: { children: ReactNode }) {
  return <Suspense fallback={<Reading />}>{children}</Suspense>
}
