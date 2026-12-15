// The shell page: renders the rail on the side the person sets (every surface, open or not, then the members' faces and
// what waits on the person), hosts each open skill surface inside a warm same-origin iframe, multiplexes the single Shell SSE stream
// (targeted by surface when known) to iframes over postMessage, handles shell-level toasts, confirmations, Settings,
// Edit Mode, and agent `show` pointing, shows a calm waiting page when no tab is open, and each member's page at
// /members/NAME, root's at /members.
import { startTransition, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react"
import type { Handle, View } from "../../core/index.ts"
import type { SupervisedStatus } from "../../runtime/supervisor.ts"
import { isPerson } from "../../core/session.ts"
import { who } from "../src/members.ts"
import { cn } from "../../kit/cn.ts"
import { TooltipProvider } from "../../kit/components/tooltip.tsx"
import type { InspectorSnapshot } from "../../kit/inspector.ts"
import { useSettings } from "../../ui/appearance.ts"
import { booted, servedAs } from "../../ui/boot.ts"
import { call, changes, read, type Change } from "../../ui/client.ts"
import { nameOf, numbersOf } from "../../ui/conventions.ts"
import { enqueueModal, settleFrontModal, type ConfirmOptions, type ModalEntry } from "../../ui/modals.ts"
import { ShellModals } from "../../ui/modals.tsx"
import { dismissNotification, pushNotification, shouldToastNotice, type NotificationInput, type NotificationItem } from "../../ui/notifications.ts"
import { Notifications } from "../../ui/notifications.tsx"
import { commandOf, mac, useShortcuts } from "../../ui/shortcuts.ts"
import { ChangesContext, ConventionsContext, ServicesContext, type ShellServices } from "../../ui/tab.tsx"
import type { SettingsPage as SettingsPageOf } from "../settings/ui/page.tsx"
import { Overlay, PointedAlert, RefusedAlert, StatusAlert, useAway, useSaid, type Connected } from "./shell/connection.tsx"
import { EditModeShell, type PreviewOverrides } from "./edit/edit-mode.tsx"
import { named, type SurfaceEntry } from "./pages/home.ts"
import { Desktop, factsOf, Foot } from "./pages/home.tsx"
import { iconFor } from "./rail/icons.tsx"
import { later } from "./shell/later.ts"
import { IframeTab, type ForwardedShortcut } from "./shell/iframe-tab.tsx"
import { Faces, hues } from "../../ui/face.tsx"
import { others as besides, ROOT, stands, titled, waitingOn, waitsLine, type MembersView } from "./pages/members.ts"
import type { MembersPage as MembersPageOf } from "./pages/members.tsx"
import { faces, heard, nextChange, prune, type Presence } from "./shell/presence.ts"
import { arrival, HOME, MEMBERS, placeOf, SETTINGS, pointedSince, typingIn, type Pointed } from "./shell/pointing.ts"
import { cycled, markOf, standing, successor, type Mark } from "./rail/rail.ts"
import { Rail, tabId, type RailItem, type RailMember } from "./rail/rail.tsx"
import { addressOf } from "./pages/sessions.ts"
import { useSessions } from "./pages/sessions.tsx"
import { LoadingLine, TabBroken, TabContent } from "./shell/tabs.tsx"

type Row = { at: string; n: number; surface: string; title?: string; close?: Handle; broken?: string; skill?: string }
type RootView = {
  title: string
  agent?: string
  empty?: string
  surfaces: SurfaceEntry[]
  tabs: Row[]
  pointed?: Pointed
  arrange?: Handle
}
type Tab = { row: Row; label: string; icon: ReactNode; mark?: Mark; why: string[]; fresh: boolean }

// The shell's own pages, seldom the first one seen, load apart from its first frame.
const settingsPage = later(() => import("../settings/ui/page.tsx"))
const membersPage = later(() => import("./pages/members.tsx"))

function SettingsPage(props: ComponentProps<typeof SettingsPageOf>) {
  const { SettingsPage: Page } = settingsPage.use()

  return <Page {...props} />
}

function MembersPage(props: ComponentProps<typeof MembersPageOf>) {
  const { MembersPage: Page } = membersPage.use()

  return <Page {...props} />
}

/** How long the page gathers changes before it tells them: about a frame. */
const FRAME_MS = 16

const parse = () => placeOf(location.pathname)
const urlOf = (key: string, route = "/") =>
  key === HOME ? "/" : key === SETTINGS ? "/settings" : (key === MEMBERS ? "/members" : key) + (route === "/" ? "" : route)
/** The shell's own pages: home, the members' pages and the settings page, which are no surface's tab. */
const own = (key: string) => key === HOME || key === MEMBERS || key === SETTINGS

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
  const { settings, mode, conventions } = useSettings()
  const [root, setRoot] = useState<RootView | undefined>(() => booted<RootView>("/"))
  const [roster, setRoster] = useState<MembersView>()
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
  const [routes, setRoutes] = useState<Record<string, string>>(() => (at.key.startsWith("/") || at.key === MEMBERS ? { [at.key]: at.route } : {}))
  const [listeners] = useState(() => new Set<() => void>())
  const [tabChangeListeners] = useState(() => new Set<(surface?: string) => void>())
  // Who acts on each tab, and the time the page last drew it: a call or a face's fade moves both.
  const [presence, setPresence] = useState<Presence>({})
  const [drawnAt, setDrawnAt] = useState(() => Date.now())
  // How many calls each member has made while the page is open: its face on the rail pulses once with each.
  const [pulses, setPulses] = useState<Readonly<Record<string, number>>>({})
  const [unread, setUnread] = useState<ReadonlySet<string>>(() => new Set())
  const [supervised, setSupervised] = useState<Record<string, SupervisedStatus>>({})
  const [restartKeys, setRestartKeys] = useState<Record<string, number>>({})
  const lastReadyPid = useRef<Record<string, number>>({})
  const [loadingTabs, setLoadingTabs] = useState<ReadonlySet<string>>(() => new Set())
  const [editingTabs, setEditingTabs] = useState<ReadonlySet<number>>(readEditingTabs)
  const [editOverrides, setEditOverrides] = useState<Record<number, PreviewOverrides>>({})
  const [frameEls, setFrameEls] = useState<Record<number, HTMLIFrameElement | null>>({})
  const [tabInspectors, setTabInspectors] = useState<Record<number, InspectorSnapshot[]>>({})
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
  const seenPointed = useRef(root?.pointed?.n)
  const [offer, setOffer] = useState<string>()
  const actedAt = useRef(0)

  const setTabLoading = useCallback((address: string, loading: boolean) => {
    setLoadingTabs((prev) => {
      if (loading === prev.has(address)) return prev
      const next = new Set(prev)

      if (loading) next.add(address)
      else next.delete(address)

      return next
    })
  }, [])

  const applySupervised = useCallback((map: Record<string, SupervisedStatus>) => {
    setSupervised(map)
    for (const [name, status] of Object.entries(map)) {
      if (status.state === "ready") {
        const prev = lastReadyPid.current[name]

        if (prev !== undefined && prev !== status.pid) {
          setRestartKeys((cur) => ({ ...cur, [name]: (cur[name] ?? 0) + 1 }))
        }
        lastReadyPid.current[name] = status.pid
      }
    }
  }, [])

  // The members and the decisions that wait, for the rail's faces and the members' pages; a door before members were Tribe's has none.
  const readMembers = useCallback(() => {
    void read<MembersView>("/members")
      .then((next) => setRoster({ members: next.members ?? [], decisions: next.decisions ?? [] }))
      .catch(() => {})
  }, [])

  const sync = useCallback((members = true) => {
    void read("/")
      .then((next) => {
        const view = next as RootView

        setRoot(view)
        setError("")
        if (seenPointed.current === undefined) seenPointed.current = view.pointed?.n ?? 0
        if (!had.current.size && view.tabs.length) setKnown(new Set(view.tabs.map((t) => t.n)))
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
    if (members) readMembers()
  }, [readMembers])

  const refreshSupervised = useCallback(() => {
    void fetch("/_/supervisor", { headers: { accept: "application/json" } })
      .then((res) => (res.ok ? res.json() : undefined))
      .then((data: Record<string, SupervisedStatus> | undefined) => {
        if (data) applySupervised(data)
      })
      .catch(() => {})
  }, [applySupervised])

  const restartSurface = useCallback(
    async (name: string) => {
      try {
        const res = await fetch(`/_/supervisor/${name}/restart`, { method: "POST" })

        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        setRestartKeys((cur) => ({ ...cur, [name]: (cur[name] ?? 0) + 1 }))
        refreshSupervised()
        sync()
      } catch (err) {
        notify({ tone: "error", from: name, text: err instanceof Error ? err.message : String(err) })
      }
    },
    [notify, refreshSupervised, sync]
  )

  // How each surface's process stands is read once; the stream tells each change of it after.
  useEffect(() => {
    if (!root) sync()
    refreshSupervised()
  }, [])

  useEffect(readMembers, [readMembers])

  useEffect(() => {
    const onPop = () => {
      const next = parse()

      setAt(next)
      if (next.key.startsWith("/") || next.key === MEMBERS) setRoutes((r) => ({ ...r, [next.key]: next.route }))
    }

    window.addEventListener("popstate", onPop)

    return () => window.removeEventListener("popstate", onPop)
  }, [])

  useEffect(() => {
    const markActed = () => {
      actedAt.current = Date.now()
    }

    window.addEventListener("pointerdown", markActed, { capture: true })
    window.addEventListener("keydown", markActed, { capture: true })

    return () => {
      window.removeEventListener("pointerdown", markActed, { capture: true })
      window.removeEventListener("keydown", markActed, { capture: true })
    }
  }, [])

  const rows = root?.tabs ?? []
  // The rail's order is fixed, the surfaces' at /: the open tabs stand in it by their surface.
  const ordered = useMemo(() => {
    const names = (root?.surfaces ?? []).map((s) => s.name)
    const rank = (row: Row) => (names.includes(row.surface) ? names.indexOf(row.surface) : names.length)

    return [...rows].sort((a, b) => rank(a) - rank(b))
  }, [root?.surfaces, rows])
  const openSet = useMemo(() => new Set(rows.map((r) => r.at)), [rows])
  const active = own(at.key) ? at.key : openSet.has(at.key) ? at.key : (ordered[0]?.at ?? HOME)
  const activeRef = useRef(active)

  activeRef.current = active

  // A page once drawn stays drawn, kept warm behind the one shown.
  useEffect(() => {
    setDrawn((prev) => (prev.has(active) ? prev : new Set(prev).add(active)))
    if (own(active)) return
    setUnread((prev) => {
      if (!prev.has(active)) return prev
      const next = new Set(prev)

      next.delete(active)

      return next
    })
  }, [active])

  const go = useCallback(
    (key: string, route?: string) => {
      const nextRoute = route ?? routes[key] ?? "/"
      const url = urlOf(key, nextRoute)

      if (location.pathname !== url) history.pushState(null, "", url)
      startTransition(() => {
        setAt({ key, route: nextRoute })
        if (key.startsWith("/") || key === MEMBERS) setRoutes((r) => ({ ...r, [key]: nextRoute }))
        setOffer(undefined)
      })
    },
    [routes]
  )

  useEffect(() => {
    const { seen, fresh } = pointedSince(seenPointed.current, root?.pointed)

    seenPointed.current = seen
    if (!fresh) return

    const place = placeOf(fresh.at)

    if (arrival({ typing: typingIn(document.activeElement), acted: actedAt.current }, Date.now()) === "go") {
      go(place.key, place.route)
    } else {
      setOffer(fresh.at)
    }
  }, [root?.pointed, go])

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
      // A change on a surface leaves the members as they were.
      sync(targets.has(undefined))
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

          // A refused call did nothing, and shows nothing: no pulse, no dot, nothing unread.
          if (event.refused !== undefined) return
          // Each call a member makes, wherever it lands, pulses its face once.
          setPulses((cur) => ({ ...cur, [who(event.actor)]: (cur[who(event.actor)] ?? 0) + 1 }))
          if (!event.path.startsWith("/") || event.path === "/") return

          const tabKey = placeOf(event.path).key

          if (!tabKey.startsWith("/")) return
          const now = Date.now()

          // The tab it landed in shows a dot that pulses while its actor acts there.
          setPresence((cur) => heard(cur, { tab: tabKey, actor: event.actor }, now))
          setDrawnAt(now)
          if (tabKey !== activeRef.current) setUnread((cur) => new Set(cur).add(tabKey))
        },
        onHealth: (h) => setHealth(h.text),
        onSupervisor: applySupervised,
        onNotice: (notice) => {
          // On a member's page a notice about the members says what the page already draws, and a toast there lies over a pick.
          const drawn = activeRef.current === MEMBERS && !document.hidden && notice.at?.startsWith(`/${MEMBERS}`)

          if (shouldToastNotice(notice) && !drawn) {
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

  const openSurface = useCallback(
    async (name: string) => {
      const existing = rows.find((r) => r.surface === name)

      if (existing) {
        go(existing.at)

        return
      }

      const entry = root?.surfaces.find((s) => s.name === name)

      if (!entry?.open) return
      const res = await call("/", entry.open.name, { surface: name })

      if (res.outcome === "refused") {
        notify({ tone: "error", from: name, text: res.reason })

        return
      }
      const nextRoot = res.view as RootView | undefined
      const opened = nextRoot?.tabs?.find((t) => t.surface === name)

      if (nextRoot) setRoot(nextRoot)
      if (opened) go(opened.at)
      // The stream tells the rest, the change and how the new process stands; without it, the page asks.
      if (!up.current || !nextRoot) {
        refreshSupervised()
        sync()
      }
    },
    [go, notify, refreshSupervised, root?.surfaces, rows, sync]
  )

  // A drop on the rail sets the surfaces' order at /, which keeps it for the project; / answers with the new order.
  const arrange = useCallback(
    async (ids: string[]) => {
      if (!root?.arrange) return
      // Drawn in the new order at once, in the frame the drop ends, so the dropped icon never steps back to its old place.
      setRoot((was) => was && { ...was, surfaces: [...was.surfaces].sort((a, b) => ids.indexOf(`/${a.name}`) - ids.indexOf(`/${b.name}`)) })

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
      open: openSurface,
      go: (target) => {
        const place = placeOf(target)

        go(place.key, place.route)
      },
      notify,
      confirm,
      appearance: bridgeAppearance,
    }),
    [bridgeAppearance, confirm, go, notify, openSurface]
  )

  const surfaceMeta = useMemo(() => new Map((root?.surfaces ?? []).map((s) => [s.name, s])), [root?.surfaces])
  // Each icon is drawn once while it stays the same, so the rail's entries draw again only where what they show changed.
  const icons = useRef(new Map<string, { icon?: string; drawn: ReactNode }>())
  const iconOf = useCallback(
    (name: string) => {
      const icon = surfaceMeta.get(name)?.icon
      const kept = icons.current.get(name)

      if (kept && kept.icon === icon) return kept.drawn

      const drawn = iconFor(icon)

      icons.current.set(name, { icon, drawn })

      return drawn
    },
    [surfaceMeta]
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

  const order = useMemo(() => ordered.map((r) => r.at), [ordered])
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

        if (next.has(n)) next.delete(n)
        else {
          next.add(n)
          if (activeRef.current !== tabAt) go(tabAt)
        }

        return next
      })
    },
    [go]
  )

  // A face fades, then is gone, with no call to say so: the page draws again when the next one does.
  useEffect(() => {
    const at = nextChange(presence, drawnAt)

    if (at === undefined) return
    const timer = window.setTimeout(() => {
      const now = Date.now()

      setDrawnAt(now)
      setPresence((cur) => prune(cur, now))
    }, at - drawnAt)

    return () => clearTimeout(timer)
  }, [presence, drawnAt])

  // Every surface on the rail, in the order of /: an open one by its tab, one not open dimmed, opened by a click.
  const railTabs: RailItem[] = (root?.surfaces ?? []).map((s) => {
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
      reload: () => void restartSurface(t.row.surface),
      faces: faces(presence, t.row.at, drawnAt),
      ...(t.row.close && { close: () => void closeTab(t.row) }),
    }
  })

  // What waits on the person leads the title, so the browser's own tab strip carries it while another chat is in front.
  const waits = roster ? waitingOn(roster.decisions) : 0
  // The faces at the rail's foot, root first: root's opens the decisions and counts those that wait, each other's its sheet.
  const membersRoute = routes[MEMBERS] ?? "/"
  const railMembers: RailMember[] = roster
    ? [...roster.members.filter((member) => member.name === ROOT), ...besides(roster.members)].map((member) => {
        const root = member.name === ROOT
        const route = root ? "/" : `/${member.name}`
        const shown = active === MEMBERS && (root ? !besides(roster.members).some((it) => membersRoute === `/${it.name}`) : membersRoute === route)

        return {
          name: member.name,
          says: root ? (waits ? `Root · ${waitsLine(waits)}` : "Root · nothing waits on you") : `${titled(member.name)} · ${stands(member)}`,
          ...(root ? { id: tabId(MEMBERS), count: waits } : { state: member.state }),
          active: shown,
          pulse: pulses[member.name] ?? 0,
          open: () => go(MEMBERS, route),
        }
      })
    : []

  // Keyed by the names alone, so a member's state changing hands no new palette to every surface's page.
  const names = (roster?.members ?? []).map((member) => member.name).join(" ")
  const palette = useMemo(() => hues(names ? names.split(" ") : []), [names])
  const offered = offer ? placeOf(offer) : undefined
  const showLoadingLine = loadingTabs.has(active)
  const title = root?.title ?? "babavoss"
  const agent = root?.agent ?? factsOf().agent

  useEffect(() => {
    const named = agent ? `${agent} · ${title}` : title

    document.title = waits ? `(${waits}) ${named}` : named
  }, [agent, title, waits])

  return (
    <ChangesContext.Provider value={stream}>
      <ServicesContext.Provider value={services}>
        <ConventionsContext.Provider value={conventions}>
          <TooltipProvider>
            <Faces.Provider value={palette}>
              <div className={cn("flex h-dvh min-h-64 overflow-hidden text-body", conventions.side === "right" && "flex-row-reverse")}>
                <Rail
                  side={conventions.side}
                  members={railMembers}
                  tabs={railTabs}
                  {...(root?.arrange && { reorder: (ids: string[]) => void arrange(ids) })}
                  active={active}
                  select={(key) => (openSet.has(key) ? go(key) : void openSurface(key.slice(1)))}
                  settingsActive={active === SETTINGS}
                  onOpenSettings={() => go(SETTINGS)}
                  onNear={(what) => (what === "settings" ? settingsPage : membersPage).load()}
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
                        label={tabs.find((t) => t.row.at === offered.key)?.label ?? offered.key}
                        route={offered.route}
                        go={() => go(offered.key, offered.route)}
                        dismiss={() => setOffer(undefined)}
                      />
                    )}
                  </Overlay>
                  <TabContent address={MEMBERS} hidden={active !== MEMBERS}>
                    {(active === MEMBERS || drawn.has(MEMBERS)) && (
                      <Suspense>
                        <MembersPage
                          view={roster}
                          route={routes[MEMBERS] ?? "/"}
                          live={active === MEMBERS}
                          refuse={setError}
                          go={(name) => go(MEMBERS, name === ROOT ? "/" : `/${name}`)}
                        />
                      </Suspense>
                    )}
                  </TabContent>
                  <TabContent address={SETTINGS} hidden={active !== SETTINGS}>
                    {(active === SETTINGS || drawn.has(SETTINGS)) && (
                      <Suspense>
                        <SettingsPage live={active === SETTINGS} settings={settings} />
                      </Suspense>
                    )}
                  </TabContent>
                  <TabContent address={HOME} hidden={active !== HOME}>
                    <Desktop title={title} {...(root?.empty && { notice: root.empty })} foot={<Foot />} />
                  </TabContent>
                  {rows.map((row) => {
                    const sup = supervised[row.surface]
                    const visible = active === row.at
                    const editing = editingTabs.has(row.n)
                    const overrides = editOverrides[row.n]
                    const tabAppearance = overrides?.mode ? { ...bridgeAppearance, mode: overrides.mode } : bridgeAppearance
                    const tabConventions =
                      overrides?.mode || overrides?.side
                        ? { ...conventions, ...(overrides.mode && { mode: overrides.mode }), ...(overrides.side && { side: overrides.side }) }
                        : conventions
                    const tabLabel = row.title ?? named(row.surface)

                    return (
                      <TabContent key={`${row.at} ${row.n}`} address={row.at} hidden={!visible}>
                        {!visible && !drawn.has(row.at) ? null : (
                          <EditModeShell
                            editing={editing}
                            surface={row.surface}
                            label={tabLabel}
                            address={row.at}
                            route={routes[row.at] ?? "/"}
                            status={sup}
                            iframeEl={frameEls[row.n] ?? null}
                            inspectors={tabInspectors[row.n]}
                            onNavigate={(nextRoute) => go(row.at, nextRoute)}
                            onExitEdit={() => toggleEdit(row.n, row.at)}
                            onReload={() => void restartSurface(row.surface)}
                            onOverridesChange={(next) =>
                              setEditOverrides((prev) => {
                                const cur = prev[row.n]

                                if (cur?.mode === next.mode && cur?.side === next.side) return prev

                                return { ...prev, [row.n]: next }
                              })
                            }
                          >
                            {row.broken !== undefined ? (
                              <TabBroken why={row.broken} restart={() => void restartSurface(row.surface)} />
                            ) : (
                              <IframeTab
                                address={row.at}
                                surface={row.surface}
                                route={routes[row.at] ?? "/"}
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
                                onOpen={openSurface}
                                onGo={(target) => go(placeOf(target).key, placeOf(target).route)}
                                onShortcut={handleForwardedShortcut}
                                onRestart={() => void restartSurface(row.surface)}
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
            </Faces.Provider>
          </TooltipProvider>
        </ConventionsContext.Provider>
      </ServicesContext.Provider>
    </ChangesContext.Provider>
  )
}

export type { View }
