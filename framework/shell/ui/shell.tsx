// The shell page: the shell's view at / drives the horizontal rail (rail.tsx) and home (home.tsx); each tab, the home
// of one instance of a surface with its own state, shows its surface's component. Agent actions pulse a subtle
// notification dot on the touched tab (persistent on background tabs until visited) and show a 1s action bubble.
// The URL is the surface path: / for home, /NAME or /tabs/N for an open tab and its route.
import { Component, startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from "react"
import { isPerson } from "../../core/session.ts"
import type { Handle, SupervisedStatus, View } from "../../core/index.ts"
import { cn } from "../../kit/cn.ts"
import type { InspectorSnapshot } from "../../kit/inspector.ts"
import { Button } from "../../kit/components/button.tsx"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../../kit/components/dialog.tsx"
import { Input } from "../../kit/components/input.tsx"
import { Textarea } from "../../kit/components/textarea.tsx"
import { TooltipProvider } from "../../kit/components/tooltip.tsx"
import { call, changes, read } from "./client.ts"
import { Desktop, Foot } from "./home.tsx"
import { named, type SurfaceEntry } from "./home.ts"
import { SettingsModal } from "../settings/ui/modal.tsx"
import { useSettings } from "./appearance.ts"
import { commandOf } from "../settings/src/keys.ts"
import { choiceIn, nameOf, numbersOf, type Rail as Placed } from "../settings/src/settings.ts"
import { ALLOW_SHORTCUTS_MARK, mac, useShortcuts } from "./shortcuts.ts"
import { ChangesContext, ConventionsContext, Ready, ServicesContext, TabProvider, tabCache, type ShellServices } from "./tab.tsx"
import { boot, booted, servedAs } from "./boot.ts"
import { Overlay, PointedAlert, RefusedAlert, StatusAlert, useSaid, type Connected } from "./connection.tsx"
import { EditModeShell, type PreviewOverrides } from "./edit-mode.tsx"
import { iconFor } from "./icons.tsx"
import { IframeTab, type ForwardedShortcut } from "./iframe-tab.tsx"
import { cachesBy } from "./live.ts"
import { enqueueModal, settleFrontModal, type ConfirmOptions, type CustomModalOptions, type ModalEntry } from "./modals.ts"
import { ShellModals } from "./modals.tsx"
import { dismissNotification, pushNotification, type NotificationInput, type NotificationItem } from "./notifications.ts"
import { Notifications } from "./notifications.tsx"
import { arrival, HOME, placeOf, pointedSince, typingIn, type Pointed } from "./pointing.ts"
import { cycled, markOf, newestFirst, onScreen, openOrder, standing, successor, type Mark, type TabAction } from "./rail.ts"
import { Rail, type RailItem } from "./rail.tsx"
import { LoadingLine, TabBroken, TabContent, TabFailed, TabNoPage } from "./tabs.tsx"

/** Each surface's page module: its component (default export) and the icon shown on the rail and home. */
export type Registry = Record<string, { default: ComponentType; icon?: ReactNode }>
/** A tab as / lists it; `broken` says why its surface fails on what it keeps. */
type Row = { at: string; n: number; surface: string; title?: string; close?: Handle; broken?: string }
type RootView = {
  title: string
  missing?: string
  empty?: string
  surfaces: SurfaceEntry[]
  tabs: Row[]
  pointed?: Pointed
  create_surface?: Handle
  delete_surface?: Handle
}
/** A tab as the page draws it. */
type Tab = { row: Row; label: string; icon: ReactNode; mark?: Mark; why: string[]; fresh: boolean }

const parse = () => placeOf(location.pathname)
const urlOf = (key: string, route = "/") => (key === HOME ? "/" : key + (route === "/" ? "" : route))
/** The pages of the surfaces that come with the shell (none: settings and edit mode are shell features). */
const OWN: Registry = {}
const SIDES: Record<Placed["side"], string> = { top: "flex-col", bottom: "flex-col-reverse" }

class Failing extends Component<{ children: ReactNode }, { error?: string }> {
  state: { error?: string } = {}
  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
  render() {
    if (this.state.error === undefined) return this.props.children

    return <TabFailed error={this.state.error} retry={() => this.setState({ error: undefined })} />
  }
}

const EDITING_STORAGE_KEY = () => {
  const session = typeof document !== "undefined" ? document.querySelector<HTMLMetaElement>('meta[name="babavoss:session"]')?.content : undefined

  return `babavoss.editingTabs.${session || "default"}`
}

const readEditingTabs = (): Set<number> => {
  try {
    const raw = window.sessionStorage.getItem(EDITING_STORAGE_KEY())

    if (!raw) return new Set()
    const parsed: unknown = JSON.parse(raw)

    if (!Array.isArray(parsed)) return new Set()

    return new Set(parsed.filter((n): n is number => typeof n === "number" && Number.isInteger(n)))
  } catch {
    return new Set()
  }
}

const writeEditingTabs = (tabs: ReadonlySet<number>) => {
  try {
    const key = EDITING_STORAGE_KEY()

    if (!tabs.size) window.sessionStorage.removeItem(key)
    else window.sessionStorage.setItem(key, JSON.stringify([...tabs]))
  } catch {}
}

export function Shell({ surfaces: project }: { surfaces: Registry }) {
  const surfaces = useMemo(() => ({ ...project, ...OWN }), [project])
  const { settings, mode, conventions } = useSettings()
  const placed = settings.appearance.rail
  const [root, setRoot] = useState<RootView | undefined>(() => booted<RootView>("/"))
  const [error, setError] = useState("")
  const [connected, setConnected] = useState<Connected>("connecting")
  const lost = useSaid(connected)
  const [health, setHealth] = useState<string>()
  const [at, setAt] = useState(parse)
  const [routes, setRoutes] = useState<Record<string, string>>(() => (at.key.startsWith("/") ? { [at.key]: at.route } : {}))
  const [listeners] = useState(() => new Set<() => void>())
  const [pulses, setPulses] = useState<Record<string, number>>({})
  const [actions, setActions] = useState<Record<string, TabAction>>({})
  const [unread, setUnread] = useState<ReadonlySet<string>>(() => new Set())
  const [supervised, setSupervised] = useState<Record<string, SupervisedStatus>>({})
  const [restartKeys, setRestartKeys] = useState<Record<string, number>>({})
  const [openingSurface, setOpeningSurface] = useState<string>()
  const [loadingTabs, setLoadingTabs] = useState<ReadonlySet<string>>(() => new Set())
  const [toasts, setToasts] = useState<NotificationItem[]>([])
  const [modals, setModals] = useState<ModalEntry[]>([])
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [editingTabs, setEditingTabs] = useState<ReadonlySet<number>>(readEditingTabs)
  const [editOverrides, setEditOverrides] = useState<Record<number, PreviewOverrides>>({})
  const [frameEls, setFrameEls] = useState<Record<number, HTMLIFrameElement | null>>({})
  const [tabInspectors, setTabInspectors] = useState<Record<number, InspectorSnapshot[]>>({})
  const [createOpen, setCreateOpen] = useState(false)
  const [createName, setCreateName] = useState("")
  const [createDesc, setCreateDesc] = useState("")
  const [createError, setCreateError] = useState<string>()
  const [creating, setCreating] = useState(false)
  const pendingEditSurface = useRef<string>(undefined)
  const seq = useRef(1)
  const up = useRef(false)
  const [caches] = useState(() => cachesBy((address) => tabCache(address, boot().views)))

  const notify = useCallback((input: NotificationInput) => {
    setToasts((cur) => pushNotification(cur, input, seq.current++, Date.now()))
  }, [])

  const confirm = useCallback(
    (options: ConfirmOptions): Promise<boolean> =>
      new Promise<boolean>((resolve) => {
        setModals((cur) => enqueueModal(cur, { kind: "confirm", id: seq.current++, options, resolve }))
      }),
    []
  )

  const modal = useCallback((options: CustomModalOptions) => {
    setModals((cur) => enqueueModal(cur, { kind: "custom", id: seq.current++, options }))
  }, [])

  // Auto-dismiss shell notifications once their duration elapses.
  useEffect(() => {
    if (!toasts.length) return
    const timers = toasts.map((item) =>
      window.setTimeout(() => setToasts((cur) => dismissNotification(cur, item.id)), item.durationMs)
    )

    return () => {
      for (const timer of timers) clearTimeout(timer)
    }
  }, [toasts])

  useEffect(() => {
    writeEditingTabs(editingTabs)
  }, [editingTabs])

  // Load initial supervisor status snapshot (surfaces running in isolated OS processes).
  useEffect(() => {
    void fetch("/_/supervisor", { headers: { accept: "application/json" } })
      .then((res) => (res.ok ? res.json() : undefined))
      .then((data: unknown) => {
        if (data && typeof data === "object" && !Array.isArray(data)) setSupervised(data as Record<string, SupervisedStatus>)
      })
      .catch(() => {})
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
  const rows = root?.tabs ?? []
  const numbered = rows.find((r) => at.key === `/tabs/${r.n}` && r.at !== at.key)?.at
  const active = at.key === HOME || rows.some((r) => r.at === at.key) ? at.key : (numbered ?? HOME)
  const activeRef = useRef(active)

  activeRef.current = active
  const rowsRef = useRef(rows)

  rowsRef.current = rows
  const icons = useMemo(() => Object.fromEntries(Object.entries(surfaces).map(([name, s]) => [name, s.icon])), [surfaces])
  const ordered = useMemo(() => openOrder(rows), [rows])
  const newest = useMemo(() => newestFirst(rows), [rows])
  const [seen, setSeen] = useState<ReadonlySet<string> | undefined>(() => root && new Set([...root.tabs.map((r) => r.at), active]))
  const served = useRef(root !== undefined)

  useEffect(() => {
    const load = () => read<RootView>("/").then(setRoot, (e: unknown) => setError(e instanceof Error ? e.message : String(e)))

    let first = true
    let ever = false

    if (!served.current) void load()

    return changes(
      (change) => {
        const opening = first

        first = false
        if (servedAs(opening && served.current, change.version)) return
        caches.changed()
        void load()
        for (const fn of listeners) fn()
      },
      (isConnected, asleep) => {
        if (up.current !== isConnected && ever) for (const fn of listeners) fn()
        ever ||= isConnected
        up.current = isConnected
        setConnected((was) => (isConnected ? "up" : asleep ? "asleep" : was === "connecting" ? "connecting" : "lost"))
      },
      {
        onHealth: (next) => setHealth(next.text),
        onNotice: (notice) => {
          notify({
            text: notice.text,
            ...(notice.from && { from: notice.from }),
            ...(notice.at && { at: notice.at }),
            tone: notice.highlight ? "success" : "info",
          })
        },
        onSupervisor: (next) => {
          setSupervised((prev) => {
            for (const [name, st] of Object.entries(next)) {
              if (st.state === "broken" && prev[name]?.state !== "broken") {
                notify({ title: `${named(name)} stopped`, text: st.error, from: name, tone: "error" })
              }
            }

            return next
          })
        },
        onCall: (event) => {
          if (isPerson(event.actor) || event.refused) return

          const place = placeOf(event.path)
          const row = rowsRef.current.find((r) => r.at === place.key || `/tabs/${r.n}` === place.key)

          if (!row) return
          setPulses((prev) => ({ ...prev, [row.at]: (prev[row.at] ?? 0) + 1 }))
          if (activeRef.current !== row.at) {
            setUnread((prev) => (prev.has(row.at) ? prev : new Set([...prev, row.at])))
            setActions((prev) => ({ ...prev, [row.at]: { name: event.handle, seq: (prev[row.at]?.seq ?? 0) + 1 } }))
          }
        },
      }
    )
  }, [listeners, caches])

  // Clear unread indicator and any pending action bubble immediately when visiting a tab.
  useEffect(() => {
    if (unread.has(active)) {
      setUnread((prev) => {
        const next = new Set(prev)

        next.delete(active)

        return next
      })
    }
    setActions((prev) => {
      if (!(active in prev)) return prev
      const next = { ...prev }

      delete next[active]

      return next
    })
  }, [active, unread])

  useEffect(() => {
    if (!root) return

    const live = new Set(root.tabs.map((r) => r.at))
    const liveNums = new Set(root.tabs.map((r) => r.n))

    caches.keep([...live])
    setEditingTabs((prev) => {
      if (!prev.size) return prev
      let trimmed = false
      const next = new Set<number>()

      for (const n of prev) {
        if (liveNums.has(n)) next.add(n)
        else trimmed = true
      }

      return trimmed ? next : prev
    })
    setUnread((prev) => {
      let trimmed = false
      const next = new Set<string>()

      for (const k of prev) {
        if (live.has(k)) next.add(k)
        else trimmed = true
      }

      return trimmed ? next : prev
    })
    setActions((prev) => {
      const keys = Object.keys(prev)

      if (!keys.some((k) => !live.has(k))) return prev

      return Object.fromEntries(keys.filter((k) => live.has(k)).map((k) => [k, prev[k]!]))
    })
  }, [root, caches])

  // A tab's page is drawn once it is first shown, and kept: a tab not yet looked at reads nothing.
  const [drawn, setDrawn] = useState<ReadonlySet<string>>(() => new Set([at.key]))

  useEffect(() => {
    document.title = root?.title ?? "babavoss"
  }, [root?.title])

  useLayoutEffect(() => {
    const navigate = () => {
      const next = parse()

      if (next.key.startsWith("/")) setRoutes((previous) => ({ ...previous, [next.key]: next.route }))
      setAt(next)
    }

    window.addEventListener("popstate", navigate)

    return () => window.removeEventListener("popstate", navigate)
  }, [])

  useEffect(() => {
    if (root) setSeen((s) => (!s ? new Set([...root.tabs.map((r) => r.at), active]) : s.has(active) ? s : new Set([...s, active])))
  }, [root, active])

  useEffect(() => {
    setDrawn((d) => (d.has(active) ? d : new Set([...d, active])))
  }, [active])

  // Gently pre-mount other already-open tabs on idle so switching to them is 0ms instant with zero extra spawns.
  useEffect(() => {
    if (!rows.length) return
    const missing = rows.map((r) => r.at).filter((key) => !drawn.has(key))

    if (!missing.length) return
    const timer = window.setTimeout(() => {
      setDrawn((d) => {
        const next = new Set(d)

        for (const key of missing) next.add(key)

        return next.size === d.size ? d : next
      })
    }, 150)

    return () => clearTimeout(timer)
  }, [rows, drawn])

  useLayoutEffect(() => {
    if (!numbered) return
    setRoutes((previous) => ({ ...previous, [numbered]: at.route }))
    setAt({ key: numbered, route: at.route })
    history.replaceState(null, "", urlOf(numbered, at.route))
  }, [numbered])

  useEffect(() => {
    if (root && at.key !== active && !numbered) history.replaceState(null, "", urlOf(active, routes[active]))
  }, [root, at.key, active, routes, numbered])

  const go = (key: string, route?: string) => {
    const url = urlOf(key, route ?? routes[key])

    if (location.pathname !== url) history.pushState(null, "", url)

    const move = () => {
      if (route) setRoutes((previous) => ({ ...previous, [key]: route }))
      setAt({ key, route: route ?? routes[key] ?? "/" })
    }

    if (key === at.key) startTransition(move)
    else move()
  }
  const act = async (path: string, handle: Handle) => {
    setError("")
    try {
      const result = await call<RootView>(path, handle.name, handle.args)

      if (result.outcome === "refused") setError(result.reason)
      else {
        setRoot(result.view)

        return result.view
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  const open = async (handle: Handle, enterEdit = false) => {
    const surfaceName = typeof handle.args.surface === "string" ? handle.args.surface : undefined

    if (surfaceName) setOpeningSurface(surfaceName)
    try {
      const view = await act("/", handle)
      const opened = newestFirst(view?.tabs.filter((r) => r.surface === handle.args.surface) ?? [])[0]

      if (opened) {
        if (enterEdit) setEditingTabs((prev) => new Set([...prev, opened.n]))
        go(opened.at, "/")
      }
    } finally {
      setOpeningSurface((cur) => (cur === surfaceName ? undefined : cur))
    }
  }
  const openSurface = async (surface: string) => {
    const opened = newestFirst(rowsRef.current.filter((r) => r.surface === surface))[0]
    const handle = root?.surfaces.find((s) => s.name === surface)?.open

    if (opened) go(opened.at)
    else if (handle) await open(handle)
    else setError(`there is no surface ${surface} to open`)
  }

  // Once a surface created from the launcher registers in root.surfaces, open it immediately in Edit Mode.
  useEffect(() => {
    const pending = pendingEditSurface.current

    if (!pending || !root) return
    const entry = root.surfaces.find((s) => s.name === pending)

    if (!entry?.open) return
    pendingEditSurface.current = undefined
    void open(entry.open, true)
  }, [root])

  const submitCreateSurface = async () => {
    if (!root?.create_surface) return
    const name = createName.trim()

    setCreateError(undefined)
    setCreating(true)
    try {
      const result = await call<RootView>("/", root.create_surface.name, { name, description: createDesc.trim() })

      if (result.outcome === "refused") {
        setCreateError(result.reason)

        return
      }
      pendingEditSurface.current = name
      setCreateOpen(false)
      setCreateName("")
      setCreateDesc("")
      setRoot(result.view)
    } catch (e) {
      setCreateError(e instanceof Error ? e.message : String(e))
    } finally {
      setCreating(false)
    }
  }

  const deleteSurface = async (surfaceName: string) => {
    if (!root?.delete_surface) return
    const ok = await confirm({
      title: `Delete "${surfaceName}"?`,
      description: `Closes open tabs for "${surfaceName}" and deletes its project-local skill folder if local (never deletes global or external skills).`,
      confirmLabel: "Delete surface",
      destructive: true,
    })

    if (!ok) return
    await act("/", { ...root.delete_surface, args: { ...root.delete_surface.args, name: surfaceName } })
  }

  const toggleEdit = (n: number, tabAt: string) => {
    setEditingTabs((prev) => {
      const next = new Set(prev)

      if (next.has(n)) next.delete(n)
      else {
        next.add(n)
        if (activeRef.current !== tabAt) go(tabAt)
      }

      return next
    })
  }

  const now = useRef({ go, openSurface })

  now.current = { go, openSurface }

  const choice = choiceIn(settings.appearance, mode)
  const theme = nameOf(choice)
  const { hue, tint, vivid } = numbersOf(choice)
  const services = useMemo<ShellServices>(
    () => ({
      open: (surface) => now.current.openSurface(surface),
      go: (target) => now.current.go(placeOf(target).key, placeOf(target).route),
      notify,
      confirm,
      modal,
      appearance: { mode, theme, numbers: { hue, tint, vivid } },
    }),
    [mode, theme, hue, tint, vivid, notify, confirm, modal]
  )

  // Pointing: the agent's show moves `pointed` at /; the page goes there, or offers it while the person is busy.
  const [offer, setOffer] = useState<Pointed>()
  const pointedSeen = useRef<number>(undefined)
  const acted = useRef(0)
  const offered = offer && placeOf(offer.at)

  useEffect(() => {
    const mark = () => void (acted.current = Date.now())
    const kinds = ["pointerdown", "keydown", "wheel"] as const

    for (const kind of kinds) window.addEventListener(kind, mark, { capture: true, passive: true })

    return () => {
      for (const kind of kinds) window.removeEventListener(kind, mark, { capture: true })
    }
  }, [])

  useEffect(() => {
    if (!root) return

    const { seen, fresh } = pointedSince(pointedSeen.current, root.pointed)

    pointedSeen.current = seen
    if (!fresh) return

    const place = placeOf(fresh.at)

    if (!root.tabs.some((r) => r.at === place.key) || (place.key === at.key && place.route === at.route)) return setOffer(undefined)
    if (arrival({ typing: typingIn(document.activeElement), acted: acted.current }, Date.now()) === "go") {
      setOffer(undefined)
      go(place.key, place.route)
    } else setOffer(fresh)
  }, [root])

  useEffect(() => {
    if (offered && offered.key === at.key && offered.route === at.route) setOffer(undefined)
  }, [offered?.key, offered?.route, at.key, at.route])

  const close = async (row: Row) => {
    if (!row.close) return
    await act("/", row.close)
    if (active === row.at) go(successor(ordered, row.at) ?? HOME)
  }

  const restartSurface = useCallback(
    async (name: string) => {
      setSupervised((prev) => ({ ...prev, [name]: { state: "starting" } }))
      try {
        const res = await fetch(`/_/supervisor/${encodeURIComponent(name)}/restart`, {
          method: "POST",
          headers: { accept: "application/json" },
        })
        const next = (await res.json()) as SupervisedStatus

        setSupervised((prev) => ({ ...prev, [name]: next }))
        if (next.state === "ready") {
          setRestartKeys((prev) => ({ ...prev, [name]: (prev[name] ?? 0) + 1 }))
          notify({ text: `${named(name)} restarted`, from: name, tone: "success" })
        }
      } catch (e) {
        notify({ text: e instanceof Error ? e.message : String(e), from: name, tone: "error" })
      }
    },
    [notify]
  )

  const setTabLoading = useCallback((atKey: string, loading: boolean) => {
    setLoadingTabs((prev) => {
      const has = prev.has(atKey)

      if (has === loading) return prev
      const next = new Set(prev)

      if (loading) next.add(atKey)
      else next.delete(atKey)

      return next
    })
  }, [])

  const surfaceIcons = useMemo(
    () => Object.fromEntries((root?.surfaces ?? []).filter((s) => s.icon).map((s) => [s.name, s.icon!])),
    [root?.surfaces]
  )
  const iconOf = (name: string) => icons[name] ?? iconFor(surfaceIcons[name])

  const tabs: Tab[] = ordered.map((row) => {
    const fresh = !!seen && !seen.has(row.at) && row.at !== active
    const sup = supervised[row.surface]
    const broken = row.broken ?? (sup?.state === "broken" ? sup.error : undefined)
    const starting = sup?.state === "starting" || loadingTabs.has(row.at)
    const busy = sup?.state === "ready" && sup.working
    const marks = {
      ...(broken !== undefined && { broken }),
      ...(starting && { starting: true }),
      ...(busy && { busy: true }),
    }
    const mark = markOf(marks)

    return {
      row,
      label: row.title ?? `${named(row.surface)} ${row.n}`,
      icon: iconOf(row.surface),
      ...(mark && { mark }),
      why: standing(marks),
      fresh,
    }
  })
  const showLoadingLine = openingSurface !== undefined || loadingTabs.has(active)
  const title = root?.title ?? "babavoss"
  const order = onScreen(
    ordered.map((r) => r.at),
    HOME
  )

  const shortcutHandlers = useMemo(
    () => ({
      next: () => go(cycled(order, active, 1) ?? HOME),
      previous: () => go(cycled(order, active, -1) ?? HOME),
      newTab: () => {
        go(HOME)
        document.querySelector<HTMLElement>(`[${ALLOW_SHORTCUTS_MARK}]`)?.focus()
      },
    }),
    [order, active, go]
  )

  const modalBlocking = modals.length > 0 || settingsOpen || createOpen

  useShortcuts(settings.keys, shortcutHandlers, modalBlocking)

  const handleForwardedShortcut = useCallback(
    (shortcut: ForwardedShortcut) => {
      if (modalBlocking) return
      const command = commandOf(shortcut, settings.keys, mac)

      if (command) shortcutHandlers[command]?.()
    },
    [modalBlocking, settings.keys, shortcutHandlers]
  )

  const homeTabs = newest.map((row) => {
    const t = tabs.find((x) => x.row.at === row.at)!

    return { at: row.at, surface: row.surface, label: t.label, icon: t.icon, ...(t.mark && { mark: t.mark }), go: () => go(row.at) }
  })
  const railTabs: RailItem[] = tabs.map((t) => {
    const isSup = supervised[t.row.surface] !== undefined && !(t.row.surface in OWN)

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
      ...(isSup && { reload: () => void restartSurface(t.row.surface) }),
      ...(pulses[t.row.at] !== undefined && { pulse: pulses[t.row.at] }),
      ...(actions[t.row.at] !== undefined && { action: actions[t.row.at] }),
      ...(t.row.close && { close: () => void close(t.row) }),
    }
  })

  return (
    <ChangesContext.Provider value={stream}>
      <ServicesContext.Provider value={services}>
        <ConventionsContext.Provider value={conventions}>
          <TooltipProvider>
            <div className={cn("flex h-dvh min-h-64 overflow-hidden text-body", SIDES[placed.side])}>
            <Rail
              placed={placed}
              tabs={railTabs}
              homeId={HOME}
              active={active}
              select={(key) => go(key)}
              settingsOpen={settingsOpen}
              onOpenSettings={() => setSettingsOpen(true)}
            />
            <main className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
              <LoadingLine active={showLoadingLine} edge={placed.side} />
              <Overlay>
                {lost && <StatusAlert text={lost} />}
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
              <TabContent address={HOME} hidden={active !== HOME}>
                <Failing>
                  <Desktop
                    title={title}
                    {...((root?.missing ?? root?.empty) && { notice: root?.missing ?? root?.empty })}
                    surfaces={(root?.surfaces ?? []).map((s) => ({
                      name: s.name,
                      label: named(s.name),
                      description: s.description ?? "",
                      icon: iconOf(s.name),
                      ...(s.broken !== undefined && { broken: s.broken }),
                      ...(s.open && s.broken === undefined && { open: () => void open(s.open!) }),
                    }))}
                    tabs={homeTabs}
                    onCreateSurface={
                      root?.create_surface
                        ? (initialName) => {
                            setCreateError(undefined)
                            setCreateName(initialName ?? "")
                            setCreateDesc("")
                            setCreateOpen(true)
                          }
                        : undefined
                    }
                    foot={<Foot />}
                  />
                </Failing>
              </TabContent>
              {rows.map((row) => {
                const Page = surfaces[row.surface]?.default
                const sup = supervised[row.surface]
                const isSupervised = sup !== undefined && !(row.surface in OWN)
                const visible = active === row.at
                const editing = editingTabs.has(row.n)
                const overrides = editOverrides[row.n]
                const tabAppearance = overrides?.mode ? { ...services.appearance, mode: overrides.mode } : services.appearance
                const tabConventions =
                  overrides?.mode || overrides?.side
                    ? { ...conventions, ...(overrides.mode && { mode: overrides.mode }), ...(overrides.side && { side: overrides.side }) }
                    : conventions
                const surfaceEntry = root?.surfaces.find((s) => s.name === row.surface)
                const tabLabel = row.title ?? named(row.surface)

                return (
                  <TabContent key={`${row.at} ${row.n}`} address={row.at} hidden={!visible}>
                    {!visible && !drawn.has(row.at) ? null : (
                      <EditModeShell
                        editing={editing}
                        surface={row.surface}
                        label={tabLabel}
                        description={surfaceEntry?.description}
                        address={row.at}
                        route={routes[row.at] ?? "/"}
                        isSupervised={isSupervised}
                        iframeEl={frameEls[row.n] ?? null}
                        inspectors={tabInspectors[row.n]}
                        onExitEdit={() => toggleEdit(row.n, row.at)}
                        onReload={isSupervised ? () => void restartSurface(row.surface) : undefined}
                        onDeleteSurface={root?.delete_surface ? () => void deleteSurface(row.surface) : undefined}
                        onOverridesChange={(next) =>
                          setEditOverrides((prev) => {
                            const cur = prev[row.n]

                            if (cur?.mode === next.mode && cur?.side === next.side) return prev

                            return { ...prev, [row.n]: next }
                          })
                        }
                      >
                        {isSupervised ? (
                          <IframeTab
                            address={row.at}
                            surface={row.surface}
                            route={routes[row.at] ?? "/"}
                            active={visible}
                            appearance={tabAppearance}
                            conventions={tabConventions}
                            status={sup}
                            restartKey={restartKeys[row.surface] ?? 0}
                            onNavigate={(route) => go(row.at, route)}
                            onNotify={notify}
                            onConfirm={confirm}
                            onOpen={openSurface}
                            onGo={(target) => go(placeOf(target).key, placeOf(target).route)}
                            onShortcut={handleForwardedShortcut}
                            onRestart={() => void restartSurface(row.surface)}
                            onLoadingChange={(loading) => setTabLoading(row.at, loading)}
                            onFrameRef={(el) =>
                              setFrameEls((prev) => (prev[row.n] === el ? prev : { ...prev, [row.n]: el }))
                            }
                            onInspectors={(widgets) =>
                              setTabInspectors((prev) => ({ ...prev, [row.n]: widgets }))
                            }
                          />
                        ) : row.broken !== undefined ? (
                          <TabBroken why={row.broken} />
                        ) : Page ? (
                          <Failing>
                            <TabProvider
                              address={row.at}
                              surface={row.surface}
                              route={routes[row.at] ?? "/"}
                              active={visible}
                              navigate={(route) => go(row.at, route)}
                            >
                              <Ready>
                                <Page />
                              </Ready>
                            </TabProvider>
                          </Failing>
                        ) : (
                          <TabNoPage surface={row.surface} />
                        )}
                      </EditModeShell>
                    )}
                  </TabContent>
                )
              })}
            </main>
            <Notifications
              items={toasts}
              railSide={placed.side}
              onDismiss={(id) => setToasts((cur) => dismissNotification(cur, id))}
              onGo={(target) => go(placeOf(target).key, placeOf(target).route)}
            />
            <ShellModals active={modals[0]} onResolve={(confirmed) => setModals((cur) => settleFrontModal(cur, confirmed))} />
            <SettingsModal open={settingsOpen} onOpenChange={setSettingsOpen} settings={settings} />
            <Dialog open={createOpen} onOpenChange={setCreateOpen}>
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle>New surface</DialogTitle>
                  <DialogDescription>Scaffolds a clean-slate skill with a live surface in .agents/skills/ and opens it in Edit Mode.</DialogDescription>
                </DialogHeader>
                <form
                  className="flex flex-col gap-3"
                  onSubmit={(e) => {
                    e.preventDefault()
                    void submitCreateSurface()
                  }}
                >
                  <label className="flex flex-col gap-1">
                    <span className="text-meta font-medium text-foreground">Name (kebab-case)</span>
                    <Input
                      autoFocus
                      value={createName}
                      onChange={(e) => setCreateName(e.target.value)}
                      placeholder="e.g. review-queue"
                      className="font-mono"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-meta font-medium text-foreground">Description</span>
                    <Textarea
                      rows={2}
                      value={createDesc}
                      onChange={(e) => setCreateDesc(e.target.value)}
                      placeholder="What it does. Use when ..."
                    />
                  </label>
                  {createError && (
                    <p role="alert" className="text-meta text-destructive">
                      {createError}
                    </p>
                  )}
                  <DialogFooter>
                    <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                      Cancel
                    </Button>
                    <Button type="submit" disabled={!createName.trim() || creating}>
                      Create surface
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
            </div>
          </TooltipProvider>
        </ConventionsContext.Provider>
      </ServicesContext.Provider>
    </ChangesContext.Provider>
  )
}

export type { View }
