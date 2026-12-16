// The shell page, the root skill's baba as the person sees it: renders the rail on the side the person sets (the root
// first, pinned, under the eyes, leading to its own places, /skills and /settings; then every baba, open or not), hosts
// the root's places and each open skill's baba inside a warm same-origin iframe, multiplexes the single Shell SSE stream
// (targeted by baba when known) to iframes over postMessage, repaints when the settings file changes, handles
// shell-level toasts, confirmations, Edit Mode (whose Promptware stage frames the root's /skills at the edited tab's
// skill), and agent `show` pointing, and shows a calm waiting page where no tab is shown.
import { startTransition, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import type { Handle, View } from "../../../core/index.ts"
import { isPerson } from "../../../core/session.ts"
import { cn } from "../../../ui/kit/cn.ts"
import { TooltipProvider } from "../../../ui/kit/components/tooltip.tsx"
import type { InspectorSnapshot } from "../../../ui/kit/inspector.ts"
import { useSettings } from "../../../ui/appearance.ts"
import { booted, servedAs } from "../../../ui/boot.ts"
import { call, changes, read, type Change } from "../../../ui/client.ts"
import { nameOf, numbersOf } from "../../../ui/conventions.ts"
import { enqueueModal, settleFrontModal, type ConfirmOptions, type ModalEntry } from "../../../ui/modals.ts"
import { ShellModals } from "../../../ui/modals.tsx"
import { dismissNotification, pushNotification, shouldToastNotice, type NotificationInput, type NotificationItem } from "../../../ui/notifications.ts"
import { Notifications } from "../../../ui/notifications.tsx"
import { commandOf, mac, useShortcuts } from "../../../ui/shortcuts.ts"
import { ChangesContext, ConventionsContext, ServicesContext, type ShellServices } from "../../../ui/tab.tsx"
import { Overlay, PointedAlert, RefusedAlert, StatusAlert, useAway, useSaid, type Connected } from "./shell/connection.tsx"
import { EditModeShell, type PreviewOverrides } from "./edit/edit-mode.tsx"
import { named, type BabaEntry } from "./pages/home.ts"
import { Desktop, factsOf, Foot } from "./pages/home.tsx"
import { iconFor } from "./rail/icons.tsx"
import { IframeTab, type ForwardedShortcut } from "./shell/iframe-tab.tsx"
import { HOME, placeOf, ROOT, type Pointed } from "./shell/pointing.ts"
import { OWN_SKILL, PLACES } from "../../runtime/places.ts"
import { cycled, markOf, standing, successor, type Mark } from "./rail/rail.ts"
import { Rail, type RailItem } from "./rail/rail.tsx"
import { addressOf } from "./pages/sessions.ts"
import { useSessions } from "./pages/sessions.tsx"
import { LoadingLine, TabBroken, TabContent } from "./shell/tabs.tsx"
import { usePointing } from "./shell/use-pointing.ts"
import { useSupervisor } from "./shell/use-supervisor.ts"

type Row = { at: string; n: number; surface: string; title?: string; close?: Handle; broken?: string; skill?: string }
/** One of the root's own places, as / names it: its path, the root skill's baba that serves it, and its icon. */
type RootPlace = { at: string; surface: string; title: string; icon?: string }
type RootView = {
  title: string
  agent?: string
  empty?: string
  places?: RootPlace[]
  babas: BabaEntry[]
  tabs: Row[]
  pointed?: Pointed
  arrange?: Handle
}
type Tab = { row: Row; label: string; icon: ReactNode; mark?: Mark; why: string[]; fresh: boolean }

/** How long the page gathers changes before it tells them: about a frame. */
const FRAME_MS = 16

/** Edit Mode's Promptware stage: the root's page in a frame, said loading while it loads, as a tab's is. */
function Framed({ children }: { children: (onLoadingChange: (loading: boolean) => void) => ReactNode }) {
  const [loading, setLoading] = useState(true)

  return (
    <>
      <LoadingLine active={loading} />
      {children(setLoading)}
    </>
  )
}

const parse = () => placeOf(location.pathname)
const urlOf = (key: string, route = "/") => (key === HOME ? "/" : key === ROOT ? route : key + (route === "/" ? "" : route))
/** Where a place goes where it was never stood at: a tab at its own /, the root at its first place. */
const startOf = (key: string) => (key === ROOT ? PLACES[0].at : "/")
/** Whether a key is home, the shell's page at /, which is no baba's tab. */
const atHome = (key: string) => key === HOME

const editingStorageKey = () => {
  const session = typeof document !== "undefined" ? document.querySelector<HTMLMetaElement>('meta[name="babavoss:session"]')?.content : undefined

  return `babavoss.editingTabs.${session || "default"}`
}

const readEditingTabs = (): Set<number> => {
  try {
    const raw = window.sessionStorage.getItem(editingStorageKey())

    if (!raw) return new Set()
    const parsed: unknown = JSON.parse(raw)

    return Array.isArray(parsed) ? new Set(parsed.filter((n): n is number => typeof n === "number")) : new Set()
  } catch {
    return new Set()
  }
}

const writeEditingTabs = (tabs: ReadonlySet<number>) => {
  try {
    if (tabs.size === 0) window.sessionStorage.removeItem(editingStorageKey())
    else window.sessionStorage.setItem(editingStorageKey(), JSON.stringify([...tabs]))
  } catch {}
}

export function Shell() {
  const defaultChanges = useContext(ChangesContext)
  const { settings, mode, conventions, reread } = useSettings()
  const [root, setRoot] = useState<RootView | undefined>(() => booted<RootView>("/"))
  const [error, setError] = useState("")
  const [connected, setConnected] = useState<Connected>("connecting")
  // The other sessions, where the page is at the front door: there the person wakes a sleeping session from its page. Asked
  // once while the stream is up, and again while it is not, which is when the page says so.
  const others = useSessions(connected !== "up" && connected !== "connecting")
  const front = others.rows !== undefined
  const lost = useSaid(connected, front)
  const away = useAway(connected)
  const sessionName = others.rows?.find((row) => row.port === Number(location.port))?.name ?? ""
  const [health, setHealth] = useState<string>()
  const [at, setAt] = useState(parse)
  const [routes, setRoutes] = useState<Record<string, string>>(() => (at.key !== HOME ? { [at.key]: at.route } : {}))
  const [listeners] = useState(() => new Set<() => void>())
  const [tabChangeListeners] = useState(() => new Set<(baba?: string) => void>())
  const [unread, setUnread] = useState<ReadonlySet<string>>(() => new Set())
  const [loadingTabs, setLoadingTabs] = useState<ReadonlySet<string>>(() => new Set())
  const [editingTabs, setEditingTabs] = useState<ReadonlySet<number>>(readEditingTabs)
  const [editOverrides, setEditOverrides] = useState<Record<number, PreviewOverrides>>({})
  const [frameEls, setFrameEls] = useState<Record<number, HTMLIFrameElement | null>>({})
  const [tabInspectors, setTabInspectors] = useState<Record<number, InspectorSnapshot[]>>({})
  // Where each edited tab's framed baba page stands, its own route, kept while Edit Mode stays on that tab.
  const [framedRoutes, setFramedRoutes] = useState<Record<number, string>>({})
  const [toasts, setToasts] = useState<NotificationItem[]>([])
  const [modals, setModals] = useState<ModalEntry[]>([])
  const seq = useRef(1)
  const up = useRef(false)

  useEffect(() => {
    writeEditingTabs(editingTabs)
  }, [editingTabs])

  const notify = useCallback((input: NotificationInput) => {
    setToasts((cur) => pushNotification(cur, input, seq.current++, Date.now()))
  }, [])

  const confirm = useCallback(
    (options: ConfirmOptions): Promise<boolean> =>
      new Promise<boolean>((resolve) => {
        setModals((cur) => enqueueModal(cur, { id: seq.current++, options, resolve }))
      }),
    []
  )

  useEffect(() => {
    if (!toasts.length) return
    const timers = toasts.map((item) => window.setTimeout(() => setToasts((cur) => dismissNotification(cur, item.id)), item.durationMs))

    return () => {
      for (const timer of timers) clearTimeout(timer)
    }
  }, [toasts])

  const [known, setKnown] = useState<ReadonlySet<number>>(() => new Set((root?.tabs ?? []).map((t) => t.n)))
  const had = useRef(known)

  useEffect(() => {
    had.current = known
  }, [known])

  const [drawn, setDrawn] = useState<ReadonlySet<string>>(() => new Set())
  const seedPointedRef = useRef<(n: number | undefined) => void>(() => {})

  const setTabLoading = useCallback((address: string, loading: boolean) => {
    setLoadingTabs((prev) => {
      if (loading === prev.has(address)) return prev
      const next = new Set(prev)

      if (loading) next.add(address)
      else next.delete(address)

      return next
    })
  }, [])

  const sync = useCallback(() => {
    void read("/")
      .then((next) => {
        const view = next as RootView

        setRoot(view)
        setError("")
        seedPointedRef.current(view.pointed?.n)
        if (!had.current.size && view.tabs.length) setKnown(new Set(view.tabs.map((t) => t.n)))
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
  }, [])

  const { supervised, restartKeys, applySupervised, refreshSupervised, restartBaba } = useSupervisor({ notify, onSync: sync })

  // How each baba's process stands is read once; the stream tells each change of it after.
  useEffect(() => {
    if (!root) sync()
  }, [])

  useEffect(() => {
    const onPop = () => {
      const next = parse()

      setAt(next)
      if (next.key !== HOME) setRoutes((r) => ({ ...r, [next.key]: next.route }))
    }

    window.addEventListener("popstate", onPop)

    return () => window.removeEventListener("popstate", onPop)
  }, [])

  const rows = root?.tabs ?? []
  // The rail's order is fixed, the babas' at /: the open tabs stand in it by their baba.
  const ordered = useMemo(() => {
    const names = (root?.babas ?? []).map((s) => s.name)
    const rank = (row: Row) => (names.includes(row.surface) ? names.indexOf(row.surface) : names.length)

    return [...rows].sort((a, b) => rank(a) - rank(b))
  }, [root?.babas, rows])
  const openSet = useMemo(() => new Set(rows.map((r) => r.at)), [rows])
  // The root's own places, served by the root skill's baba as a tab is by its baba, but opened and closed by no one.
  const places = root?.places
  const rootRow = useMemo<Row | undefined>(
    () => (places?.length ? { at: ROOT, n: 0, surface: OWN_SKILL, title: named(OWN_SKILL) } : undefined),
    [places?.length]
  )
  const active = atHome(at.key) ? at.key : at.key === ROOT && rootRow ? ROOT : openSet.has(at.key) ? at.key : (ordered[0]?.at ?? HOME)
  const activeRef = useRef(active)

  activeRef.current = active

  // A page once drawn stays drawn, kept warm behind the one shown.
  useEffect(() => {
    setDrawn((prev) => (prev.has(active) ? prev : new Set(prev).add(active)))
    if (atHome(active)) return
    setUnread((prev) => {
      if (!prev.has(active)) return prev
      const next = new Set(prev)

      next.delete(active)

      return next
    })
  }, [active])

  const clearOfferRef = useRef<() => void>(() => {})
  const go = useCallback(
    (key: string, route?: string) => {
      const nextRoute = route ?? routes[key] ?? startOf(key)
      const url = urlOf(key, nextRoute)

      if (location.pathname !== url) history.pushState(null, "", url)
      startTransition(() => {
        setAt({ key, route: nextRoute })
        if (key !== HOME) setRoutes((r) => ({ ...r, [key]: nextRoute }))
        clearOfferRef.current()
      })
    },
    [routes]
  )

  const { offer, clearOffer, seedPointed } = usePointing({ pointed: root?.pointed, go })

  clearOfferRef.current = clearOffer
  seedPointedRef.current = seedPointed

  // Single SSE connection for the Shell window, forwarded to matching iframes (or all when unscoped) over postMessage.
  // Changes that land within a frame of each other are told once: one call can be heard as more than one change.
  useEffect(() => {
    let first = true
    let down = false
    let held: Set<string | undefined> | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const tell = () => {
      const targets = held ?? new Set()

      held = undefined
      timer = undefined
      // A change for every tab is told once to each, and says all one for a tab would.
      for (const target of targets.has(undefined) ? [undefined] : targets) for (const fn of tabChangeListeners) fn(target)
      for (const fn of listeners) fn()
      sync()
    }
    const stop = changes(
      (event) => {
        const opening = first
        const target = (event as Change & { surface?: string }).surface

        first = false
        up.current = true
        setConnected("up")
        if (servedAs(opening, event.version)) return
        ;(held ??= new Set()).add(target)
        timer ??= setTimeout(tell, FRAME_MS)
      },
      (online, asleep) => {
        // Back after a break, the processes may stand otherwise than the stream last said.
        if (online && down) refreshSupervised()
        down = !online
        up.current = online
        setConnected(online ? "up" : asleep ? "asleep" : "lost")
      },
      {
        onHeld: () => {
          up.current = false
          setConnected("held")
        },
        onCall: (event) => {
          if (isPerson(event.actor)) return

          // A refused call did nothing, and shows nothing: no dot, nothing unread.
          if (event.refused !== undefined) return
          if (!event.path.startsWith("/") || event.path === "/") return

          const tabKey = placeOf(event.path).key

          if (tabKey === HOME) return
          if (tabKey !== activeRef.current) setUnread((cur) => new Set(cur).add(tabKey))
        },
        onHealth: (h) => setHealth(h.text),
        // The person's settings file changed, by whoever wrote it: the page repaints as the file now says.
        onSettings: reread,
        onSupervisor: applySupervised,
        onNotice: (notice) => {
          if (shouldToastNotice(notice)) {
            notify({
              text: notice.text,
              from: notice.from,
              at: notice.at,
              tone: notice.highlight ? "warning" : "info",
            })
          }
        },
      }
    )

    return () => {
      stop()
      clearTimeout(timer)
      up.current = false
    }
  }, [applySupervised, listeners, notify, refreshSupervised, sync, tabChangeListeners])

  const subscribeTabChange = useCallback(
    (fn: (target?: string) => void) => {
      tabChangeListeners.add(fn)

      return () => void tabChangeListeners.delete(fn)
    },
    [tabChangeListeners]
  )

  // Opens a baba's tab and goes to it; with `stay`, the person stays where they are.
  const openBaba = useCallback(
    async (name: string, stay = false) => {
      const existing = rows.find((r) => r.surface === name)

      if (existing) {
        if (!stay) go(existing.at)

        return
      }

      const entry = root?.babas.find((s) => s.name === name)

      if (!entry?.open) return
      const res = await call("/", entry.open.name, { name })

      if (res.outcome === "refused") {
        notify({ tone: "error", from: name, text: res.reason })

        return
      }
      const nextRoot = res.view as RootView | undefined
      const opened = nextRoot?.tabs?.find((t) => t.surface === name)

      if (nextRoot) setRoot(nextRoot)
      if (opened && !stay) go(opened.at)
      // The stream tells the rest, the change and how the new process stands; without it, the page asks.
      if (!up.current || !nextRoot) {
        refreshSupervised()
        sync()
      }
    },
    [go, notify, refreshSupervised, root?.babas, rows, sync]
  )

  // A drop on the rail sets the babas' order at /, which keeps it for the project; / answers with the new order.
  const arrange = useCallback(
    async (ids: string[]) => {
      if (!root?.arrange) return
      // Drawn in the new order at once, in the frame the drop ends, so the dropped icon never steps back to its old place.
      setRoot((was) => was && { ...was, babas: [...was.babas].sort((a, b) => ids.indexOf(`/${a.name}`) - ids.indexOf(`/${b.name}`)) })

      const res = await call("/", root.arrange.name, { order: ids.map((id) => id.slice(1)).join(" ") })

      if (res.outcome === "refused") {
        notify({ tone: "error", text: res.reason })
        sync()

        return
      }
      if (res.view) setRoot(res.view as RootView)
    },
    [notify, root?.arrange, sync]
  )

  const closeTab = useCallback(
    async (row: Row) => {
      if (!row.close) return
      const next = active === row.at ? (successor(ordered, row.at) ?? HOME) : active
      const res = await call("/", row.close.name, { n: row.n })

      if (res.outcome === "refused") {
        setError(res.reason)

        return
      }
      if (active === row.at) go(next)
      if (!up.current) {
        sync()
        refreshSupervised()
      }
    },
    [active, go, ordered, refreshSupervised, sync]
  )

  const stream = useMemo(
    () => ({
      subscribe: (fn: () => void) => {
        listeners.add(fn)

        return () => void listeners.delete(fn)
      },
      connected: () => up.current,
      cacheOf: defaultChanges.cacheOf,
    }),
    [defaultChanges.cacheOf, listeners]
  )

  const bridgeAppearance = useMemo(
    () => ({
      mode,
      theme: nameOf(settings.appearance.theme),
      numbers: numbersOf(settings.appearance.theme),
    }),
    [mode, settings.appearance.theme]
  )

  const services = useMemo<ShellServices>(
    () => ({
      open: openBaba,
      go: (target) => {
        const place = placeOf(target)

        go(place.key, place.route)
      },
      notify,
      confirm,
      appearance: bridgeAppearance,
    }),
    [bridgeAppearance, confirm, go, notify, openBaba]
  )

  const babaMeta = useMemo(
    () =>
      new Map<string, { icon?: string }>([
        ...(places?.[0] ? [[OWN_SKILL, places[0]] as const] : []),
        ...(root?.babas ?? []).map((s) => [s.name, s] as const),
      ]),
    [places, root?.babas]
  )
  // Each icon is drawn once while it stays the same, so the rail's entries draw again only where what they show changed.
  const icons = useRef(new Map<string, { icon?: string; drawn: ReactNode }>())
  const iconOf = useCallback(
    (name: string) => {
      const icon = babaMeta.get(name)?.icon
      const kept = icons.current.get(name)

      if (kept && kept.icon === icon) return kept.drawn

      const drawn = iconFor(icon)

      icons.current.set(name, { icon, drawn })

      return drawn
    },
    [babaMeta]
  )

  const tabs: Tab[] = ordered.map((row) => {
    const sup = supervised[row.surface]
    const marks = {
      broken: row.broken ?? (sup?.state === "broken" ? sup.error : undefined),
      starting: sup?.state === "starting",
      busy: sup?.state === "ready" && sup.working,
    }
    const mark = markOf(marks)

    return {
      row,
      label: row.title ?? named(row.surface),
      icon: iconOf(row.surface),
      ...(mark && { mark }),
      why: standing(marks),
      fresh: !known.has(row.n),
    }
  })

  useEffect(() => {
    if (rows.some((r) => !known.has(r.n))) {
      setKnown((prev) => new Set([...prev, ...rows.map((r) => r.n)]))
    }
  }, [known, rows])

  const order = useMemo(() => [...(rootRow ? [ROOT] : []), ...ordered.map((r) => r.at)], [ordered, rootRow])
  const shortcutHandlers = useMemo(
    () => ({
      next: () => {
        const next = cycled(order, active, 1)

        if (next) go(next)
      },
      previous: () => {
        const prev = cycled(order, active, -1)

        if (prev) go(prev)
      },
    }),
    [active, go, order]
  )

  const modalBlocking = modals.length > 0

  useShortcuts(shortcutHandlers, modalBlocking)

  const handleForwardedShortcut = useCallback(
    (shortcut: ForwardedShortcut) => {
      if (modalBlocking) return
      const command = commandOf(shortcut, mac)

      if (command) shortcutHandlers[command]?.()
    },
    [modalBlocking, shortcutHandlers]
  )

  const toggleEdit = useCallback(
    (n: number, tabAt: string) => {
      setEditingTabs((prev) => {
        const next = new Set(prev)

        if (next.has(n)) {
          next.delete(n)
          setFramedRoutes(({ [n]: _, ...rest }) => rest)
        } else {
          next.add(n)
          if (activeRef.current !== tabAt) go(tabAt)
        }

        return next
      })
    },
    [go]
  )

  const rootStatus = supervised[OWN_SKILL]
  const rootMarks = { broken: rootStatus?.state === "broken" ? rootStatus.error : undefined, starting: rootStatus?.state === "starting" }
  // The root first, pinned, leading to its own places; it is opened and closed by no one.
  const rootItem: RailItem[] = rootRow
    ? [
        {
          id: ROOT,
          label: rootRow.title!,
          icon: iconOf(OWN_SKILL),
          pinned: true,
          ...(markOf(rootMarks) && { mark: markOf(rootMarks) }),
          why: standing(rootMarks),
          unread: unread.has(ROOT),
          editing: editingTabs.has(rootRow.n),
          toggleEdit: () => toggleEdit(rootRow.n, ROOT),
          reload: () => void restartBaba(OWN_SKILL),
        },
      ]
    : []
  // Every baba on the rail, in the order of /: an open one by its tab, one not open dimmed, opened by a click.
  const railTabs: RailItem[] = [...rootItem, ...(root?.babas ?? []).map((s): RailItem => {
    const t = tabs.find((tab) => tab.row.surface === s.name)

    if (!t) {
      const broken = s.broken !== undefined

      return {
        id: `/${s.name}`,
        label: named(s.name),
        icon: iconOf(s.name),
        unopened: true,
        ...(broken && { mark: "broken" as const, why: [s.broken!] }),
      }
    }

    return {
      id: t.row.at,
      label: t.label,
      icon: t.icon,
      ...(t.mark && { mark: t.mark }),
      why: t.why,
      fresh: t.fresh,
      unread: unread.has(t.row.at),
      editing: editingTabs.has(t.row.n),
      toggleEdit: () => toggleEdit(t.row.n, t.row.at),
      reload: () => void restartBaba(t.row.surface),
      ...(t.row.close && { close: () => void closeTab(t.row) }),
    }
  })]

  const offered = offer ? placeOf(offer) : undefined
  const showLoadingLine = loadingTabs.has(active)
  const title = root?.title ?? "babavoss"
  const agent = root?.agent ?? factsOf().agent

  useEffect(() => {
    document.title = agent ? `${agent} · ${title}` : title
  }, [agent, title])

  return (
    <ChangesContext.Provider value={stream}>
      <ServicesContext.Provider value={services}>
        <ConventionsContext.Provider value={conventions}>
          <TooltipProvider>
            <div className={cn("flex h-dvh min-h-64 overflow-hidden text-body", conventions.side === "right" && "flex-row-reverse")}>
              <Rail
                side={conventions.side}
                tabs={railTabs}
                {...(root?.arrange && { reorder: (ids: string[]) => void arrange(ids) })}
                active={active}
                select={(key) => (key === ROOT || openSet.has(key) ? go(key) : void openBaba(key.slice(1)))}
              />
              <main className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
                <LoadingLine active={showLoadingLine} />
                <Overlay>
                  {lost && (
                    <StatusAlert
                      text={lost}
                      {...(front && connected === "asleep" && { act: { label: "Wake", run: () => location.reload() } })}
                      {...(front && away && sessionName && { act: { label: "Find it", run: () => location.assign(addressOf({ name: sessionName }, others.front)) } })}
                    />
                  )}
                  {health && <StatusAlert text={health} dismiss={() => setHealth(undefined)} />}
                  {error && <RefusedAlert reason={error} dismiss={() => setError("")} />}
                  {offer && offered && (
                    <PointedAlert
                      label={offered.key === ROOT ? named(OWN_SKILL) : (tabs.find((t) => t.row.at === offered.key)?.label ?? offered.key)}
                      route={offered.route}
                      go={() => go(offered.key, offered.route)}
                      dismiss={clearOffer}
                    />
                  )}
                </Overlay>
                <TabContent address={HOME} hidden={active !== HOME}>
                  <Desktop title={title} {...(root?.empty && { notice: root.empty })} foot={<Foot />} />
                </TabContent>
                {[...(rootRow ? [rootRow] : []), ...rows].map((row) => {
                  const sup = supervised[row.surface]
                  const visible = active === row.at
                  // The root's places are its baba's own paths: its address is the root's, which adds nothing to them.
                  const address = row.at === ROOT ? "" : row.at
                  const editing = editingTabs.has(row.n)
                  const overrides = editOverrides[row.n]
                  const tabAppearance = overrides?.mode ? { ...bridgeAppearance, mode: overrides.mode } : bridgeAppearance
                  const tabConventions =
                    overrides?.mode || overrides?.side
                      ? { ...conventions, ...(overrides.mode && { mode: overrides.mode }), ...(overrides.side && { side: overrides.side }) }
                      : conventions
                  const tabLabel = row.title ?? named(row.surface)
                  // The root's /skills at this tab's skill, on the same bridge as any tab's, at a route of its own.
                  const framed = <Framed>
                    {(onLoadingChange) => (
                      <IframeTab
                        address=""
                        baba={OWN_SKILL}
                        route={framedRoutes[row.n] ?? `/skills/${row.surface}`}
                        active={visible}
                        editing={false}
                        connected={connected === "up"}
                        appearance={bridgeAppearance}
                        conventions={conventions}
                        status={supervised[OWN_SKILL]}
                        restartKey={restartKeys[OWN_SKILL] ?? 0}
                        subscribeChange={subscribeTabChange}
                        onNavigate={(route) => setFramedRoutes((prev) => ({ ...prev, [row.n]: route }))}
                        onNotify={notify}
                        onConfirm={confirm}
                        onOpen={openBaba}
                        onGo={(target) => go(placeOf(target).key, placeOf(target).route)}
                        onShortcut={handleForwardedShortcut}
                        onRestart={() => void restartBaba(OWN_SKILL)}
                        onLoadingChange={onLoadingChange}
                      />
                    )}
                  </Framed>

                  return (
                    <TabContent key={`${row.at} ${row.n}`} address={row.at} hidden={!visible}>
                      {!visible && !drawn.has(row.at) ? null : (
                        <EditModeShell
                          editing={editing}
                          baba={row.surface}
                          label={tabLabel}
                          address={address}
                          route={routes[row.at] ?? startOf(row.at)}
                          status={sup}
                          iframeEl={frameEls[row.n] ?? null}
                          inspectors={tabInspectors[row.n]}
                          onNavigate={(nextRoute) => go(row.at, nextRoute)}
                          onExitEdit={() => toggleEdit(row.n, row.at)}
                          framed={framed}
                          onReload={() => void restartBaba(row.surface)}
                          onOverridesChange={(next) =>
                            setEditOverrides((prev) => {
                              const cur = prev[row.n]

                              if (cur?.mode === next.mode && cur?.side === next.side) return prev

                              return { ...prev, [row.n]: next }
                            })
                          }
                        >
                          {row.broken !== undefined ? (
                            <TabBroken why={row.broken} restart={() => void restartBaba(row.surface)} />
                          ) : (
                            <IframeTab
                              address={address}
                              baba={row.surface}
                              route={routes[row.at] ?? startOf(row.at)}
                              active={visible}
                              editing={editing}
                              connected={connected === "up"}
                              appearance={tabAppearance}
                              conventions={tabConventions}
                              status={sup}
                              restartKey={restartKeys[row.surface] ?? 0}
                              subscribeChange={subscribeTabChange}
                              onNavigate={(route) => go(row.at, route)}
                              onNotify={notify}
                              onConfirm={confirm}
                              onOpen={openBaba}
                              onGo={(target) => go(placeOf(target).key, placeOf(target).route)}
                              onShortcut={handleForwardedShortcut}
                              onRestart={() => void restartBaba(row.surface)}
                              onLoadingChange={(loading) => setTabLoading(row.at, loading)}
                              onFrameRef={(el) => setFrameEls((prev) => (prev[row.n] === el ? prev : { ...prev, [row.n]: el }))}
                              onInspectors={(widgets) => setTabInspectors((prev) => ({ ...prev, [row.n]: widgets }))}
                            />
                          )}
                        </EditModeShell>
                      )}
                    </TabContent>
                  )
                })}
              </main>
              <Notifications
                items={toasts}
                onDismiss={(id) => setToasts((cur) => dismissNotification(cur, id))}
                onGo={(target) => go(placeOf(target).key, placeOf(target).route)}
              />
              <ShellModals active={modals[0]} onResolve={(confirmed) => setModals((cur) => settleFrontModal(cur, confirmed))} />
            </div>
          </TooltipProvider>
        </ConventionsContext.Provider>
      </ServicesContext.Provider>
    </ChangesContext.Provider>
  )
}

export type { View }
