// BabaShell main React shell: 44px icon rail, warm GPU-stacked cross-origin iframes, calm Home, and Salience GFM microscope

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { CircleAlertIcon, EyeIcon, XIcon } from "lucide-react"
import { Alert, AlertAction, AlertTitle, Button, cn } from "babavoss/ui"
import type {
  ApiOpenPageResponse,
  ApiPagesResponse,
  ApiPageSummary,
  ApiPermissionsResponse,
  ApiRestartResponse,
  ApiServiceActionResponse,
  ApiSkillsResponse,
  ApiSkillSummary,
  ApiStatusResponse,
  PendingPermissionAlert,
  ShellSettings,
  ShellSettingsPatch,
} from "../contracts/index.ts"
import { AuditPage } from "./audit.tsx"
import { ShellContext, type ShellBootstrap } from "./context.tsx"
import { HomePage } from "./home.tsx"
import { iconFor } from "./icons.tsx"
import { PermissionsPage } from "./permissions.tsx"
import { Rail, type RailEntry } from "./rail.tsx"
import { SettingsPage } from "./settings.tsx"
import { SkillsMicroscope } from "./skills/microscope.tsx"

const ORDER_KEY = "babashell.railOrder.v1"

function loadRailOrder(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(ORDER_KEY) || "[]") as unknown

    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : []
  } catch {
    return []
  }
}

function applyRootSettings(s: ShellSettings, prefersDark: boolean): boolean {
  const dark = s.mode === "dark" || (s.mode !== "light" && prefersDark)
  const root = document.documentElement
  root.classList.toggle("dark", dark)
  root.classList.toggle("light", !dark)
  root.style.colorScheme = dark ? "dark" : "light"
  root.dataset.theme = s.theme
  root.style.setProperty("--theme-hue", String(s.hue))
  root.style.setProperty("--theme-tint", String(s.tint))
  root.style.setProperty("--theme-vivid", String(s.vivid))
  root.dataset.mode = dark ? "dark" : "light"
  root.dataset.side = s.side
  root.dataset.motion = s.motion
  root.dataset.scale = String(s.scale)
  root.style.setProperty("--scale", String(s.scale))

  return dark
}

function routeKind(pathname: string): { kind: "home" } | { kind: "root"; place: "skills" | "permissions" | "audit" | "settings" } | { kind: "page"; pageId: string } {
  if (pathname.startsWith("/pages/")) {
    const pageId = decodeURIComponent(pathname.slice("/pages/".length).split("/")[0] ?? "")

    if (pageId) {
      return { kind: "page", pageId }
    }
  }
  if (pathname === "/skills" || pathname.startsWith("/skills/")) {
    return { kind: "root", place: "skills" }
  }
  if (pathname === "/permissions") {
    return { kind: "root", place: "permissions" }
  }
  if (pathname === "/audit") {
    return { kind: "root", place: "audit" }
  }
  if (pathname === "/settings") {
    return { kind: "root", place: "settings" }
  }

  return { kind: "home" }
}

export function Shell({ bootstrap }: { readonly bootstrap: ShellBootstrap }) {
  const [route, setRoute] = useState<string>(() => location.pathname || "/")
  const [lastRootRoute, setLastRootRoute] = useState<string>("/skills")
  const [skills, setSkills] = useState<readonly ApiSkillSummary[]>([])
  const [pages, setPages] = useState<readonly ApiPageSummary[]>([])
  const [status, setStatus] = useState<ApiStatusResponse | null>(null)
  const [pendingPermissions, setPendingPermissions] = useState<readonly PendingPermissionAlert[]>([])
  const [dismissedAlerts, setDismissedAlerts] = useState<ReadonlySet<string>>(() => new Set())
  const [settings, setSettings] = useState<ShellSettings>(() => bootstrap.settings)
  const [prefersDark, setPrefersDark] = useState<boolean>(() =>
    typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)").matches : true,
  )
  const [railOrder, setRailOrder] = useState<string[]>(loadRailOrder)
  const [warmPageIds, setWarmPageIds] = useState<string[]>([])
  const [loadingPages, setLoadingPages] = useState<ReadonlySet<string>>(() => new Set())
  const [unreadPages, setUnreadPages] = useState<ReadonlySet<string>>(() => new Set())
  const [lostConnection, setLostConnection] = useState(false)
  const [toasts, setToasts] = useState<Array<{ id: number; text: string }>>([])

  const pageGensRef = useRef<Map<string, number>>(new Map())
  const routeRef = useRef(route)
  routeRef.current = route
  const previewTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const localSettingsGuardUntilRef = useRef(0)
  const settingsEditSeqRef = useRef(0)
  const toastSeqRef = useRef(0)

  const resolvedDark = useMemo(() => applyRootSettings(settings, prefersDark), [settings, prefersDark])

  useEffect(() => {
    if (typeof matchMedia !== "function") {
      return
    }
    const mq = matchMedia("(prefers-color-scheme: dark)")
    const onChange = () => setPrefersDark(mq.matches)
    mq.addEventListener("change", onChange)

    return () => mq.removeEventListener("change", onChange)
  }, [])

  const notify = useCallback((text: string) => {
    toastSeqRef.current += 1
    const id = toastSeqRef.current
    setToasts((cur) => [...cur, { id, text }])
    setTimeout(() => {
      setToasts((cur) => cur.filter((t) => t.id !== id))
    }, 2600)
  }, [])

  const api = useCallback(
    async <T,>(path: string, init: RequestInit = {}): Promise<T> => {
      const headers = new Headers(init.headers)
      headers.set("authorization", `Bearer ${bootstrap.token}`)
      if (init.body && !headers.has("content-type")) {
        headers.set("content-type", "application/json")
      }
      const res = await fetch(path, { ...init, headers })

      return (await res.json()) as T
    },
    [bootstrap.token],
  )

  const navigate = useCallback((to: string) => {
    if (location.pathname !== to) {
      history.pushState(null, "", to)
    }
    setRoute(to)
    const parsed = routeKind(to)
    if (parsed.kind === "root") {
      setLastRootRoute(to)
    }
    if (parsed.kind === "page") {
      setUnreadPages((cur) => {
        if (!cur.has(parsed.pageId)) {
          return cur
        }
        const next = new Set(cur)
        next.delete(parsed.pageId)

        return next
      })
      setWarmPageIds((cur) => (cur.includes(parsed.pageId) ? cur : [...cur, parsed.pageId]))
    }
  }, [])

  useEffect(() => {
    const onPop = () => {
      const next = location.pathname || "/"
      setRoute(next)
      const parsed = routeKind(next)
      if (parsed.kind === "page") {
        setWarmPageIds((cur) => (cur.includes(parsed.pageId) ? cur : [...cur, parsed.pageId]))
      }
    }
    window.addEventListener("popstate", onPop)

    return () => window.removeEventListener("popstate", onPop)
  }, [])

  const refreshStatus = useCallback(async (): Promise<ApiStatusResponse | null> => {
    try {
      const next = await api<ApiStatusResponse>("/__api/status")
      setStatus(next)

      return next
    } catch {
      return null
    }
  }, [api])

  const waitForHostAndReload = useCallback(async () => {
    const deadline = Date.now() + 12_000
    await new Promise((r) => setTimeout(r, 450))

    while (Date.now() < deadline) {
      try {
        const res = await fetch("/", { cache: "no-store" })

        if (res.ok) {
          location.reload()

          return
        }
      } catch {
        // Still restarting
      }
      await new Promise((r) => setTimeout(r, 250))
    }
    setLostConnection(true)
  }, [])

  const installHostService = useCallback(async (): Promise<ApiServiceActionResponse> => {
    const res = await api<ApiServiceActionResponse & { error?: { message: string } }>("/__api/service/install", {
      method: "POST",
      headers: { "x-baba-consent": "user-confirmed" },
    })

    if (res.error) {
      throw new Error(res.error.message)
    }

    if (res.ok && res.handingOff) {
      notify("Switching to managed host daemon…")
      void waitForHostAndReload()
    } else if (res.ok) {
      notify("Auto-start host daemon installed")
      await refreshStatus()
    }

    return res
  }, [api, notify, refreshStatus, waitForHostAndReload])

  const removeHostService = useCallback(async (): Promise<ApiServiceActionResponse> => {
    const res = await api<ApiServiceActionResponse & { error?: { message: string } }>("/__api/service/remove", {
      method: "POST",
      headers: { "x-baba-consent": "user-confirmed" },
    })

    if (res.error) {
      throw new Error(res.error.message)
    }

    if (res.ok) {
      notify("Auto-start host daemon removed")
      await refreshStatus()
    }

    return res
  }, [api, notify, refreshStatus])

  const restartHost = useCallback(async () => {
    const res = await api<ApiRestartResponse & { error?: { message: string } }>("/__api/restart", {
      method: "POST",
    })

    if (res.error) {
      throw new Error(res.error.message)
    }

    notify(res.message || "Restarting host…")
    void waitForHostAndReload()
  }, [api, notify, waitForHostAndReload])

  const refreshCore = useCallback(async () => {
    try {
      const [skillsRes, pagesRes, permsRes, statusRes] = await Promise.all([
        api<ApiSkillsResponse>("/__api/skills"),
        api<ApiPagesResponse>("/__api/pages?all=1&peek=1"),
        api<ApiPermissionsResponse>("/__api/permissions"),
        api<ApiStatusResponse>("/__api/status"),
      ])
      const nextPages = pagesRes.pages ?? []
      const parsed = routeKind(routeRef.current)
      const focusedId = parsed.kind === "page" ? parsed.pageId : null

      for (const p of nextPages) {
        const prev = pageGensRef.current.get(p.pageId)

        if (prev !== undefined && p.gen > prev && p.runtime !== "closed" && p.pageId !== focusedId) {
          setUnreadPages((cur) => new Set(cur).add(p.pageId))
        }
        pageGensRef.current.set(p.pageId, p.gen)
      }

      setSkills(skillsRes.skills ?? [])
      setPages(nextPages)
      setPendingPermissions(permsRes.pending ?? [])
      setStatus(statusRes)
    } catch {
      // Ignore transient refresh errors
    }
  }, [api])

  const previewSettings = useCallback(
    (patch: ShellSettingsPatch) => {
      settingsEditSeqRef.current += 1
      localSettingsGuardUntilRef.current = Date.now() + 450
      setSettings((cur) => ({ ...cur, ...patch }))
      if (previewTimerRef.current) {
        clearTimeout(previewTimerRef.current)
      }
      previewTimerRef.current = setTimeout(() => {
        localSettingsGuardUntilRef.current = Date.now() + 450
        void api<ShellSettings>("/__api/settings/preview", {
          method: "POST",
          body: JSON.stringify(patch),
        }).catch(() => {})
      }, 40)
    },
    [api],
  )

  const updateSettings = useCallback(
    async (patch: ShellSettingsPatch) => {
      if (previewTimerRef.current) {
        clearTimeout(previewTimerRef.current)
      }
      const seq = settingsEditSeqRef.current + 1
      settingsEditSeqRef.current = seq
      localSettingsGuardUntilRef.current = Date.now() + 500
      setSettings((cur) => ({ ...cur, ...patch }))
      const saved = await api<ShellSettings>("/__api/settings", {
        method: "PATCH",
        body: JSON.stringify(patch),
      })
      if (settingsEditSeqRef.current === seq) {
        setSettings(saved)
      }
    },
    [api],
  )

  const openSkillPage = useCallback(
    async (skill: string, opts: { pageId?: string; headless?: boolean } = {}) => {
      const res = await api<ApiOpenPageResponse & { error?: { message: string } }>("/__api/open", {
        method: "POST",
        body: JSON.stringify({
          skill,
          ...(opts.pageId ? { pageId: opts.pageId } : {}),
          ...(opts.headless ? { headless: true } : {}),
        }),
      })
      if (res.error) {
        notify(res.error.message)

        return
      }
      await refreshCore()
      if (opts.headless) {
        notify(`Opened headless ${res.pageId} (${res.skill})`)
      } else {
        setLoadingPages((cur) => new Set(cur).add(res.pageId))
        navigate(`/pages/${encodeURIComponent(res.pageId)}`)
      }
    },
    [api, navigate, notify, refreshCore],
  )

  const closePage = useCallback(
    async (pageId: string) => {
      await api("/__api/close", {
        method: "POST",
        body: JSON.stringify({ pageId }),
      })
      setWarmPageIds((cur) => cur.filter((id) => id !== pageId))
      setLoadingPages((cur) => {
        const next = new Set(cur)
        next.delete(pageId)

        return next
      })
      await refreshCore()
      const parsed = routeKind(routeRef.current)
      if (parsed.kind === "page" && parsed.pageId === pageId) {
        navigate("/")
      }
    },
    [api, navigate, refreshCore],
  )

  const reloadPage = useCallback(
    async (pageId: string) => {
      setLoadingPages((cur) => new Set(cur).add(pageId))
      const res = await api<{ ok?: boolean; skill?: string; error?: { message: string } }>("/__api/reload", {
        method: "POST",
        body: JSON.stringify({ pageId }),
      })
      if (res.error) {
        setLoadingPages((cur) => {
          const next = new Set(cur)
          next.delete(pageId)

          return next
        })
        notify(res.error.message)
      } else {
        notify(`Reloaded ${res.skill ?? pageId}`)
      }
    },
    [api, notify],
  )

  const permitSkill = useCallback(
    async (skill: string) => {
      await api("/__api/permit", { method: "POST", body: JSON.stringify({ skill }) })
      notify(`Approved ${skill}`)
      await refreshCore()
    },
    [api, notify, refreshCore],
  )

  const revokeSkill = useCallback(
    async (skill: string) => {
      await api("/__api/revoke", { method: "POST", body: JSON.stringify({ skill }) })
      notify(`Revoked ${skill}`)
      await refreshCore()
    },
    [api, notify, refreshCore],
  )

  // SSE stream from BabaShell daemon
  useEffect(() => {
    void refreshCore()
    const es = new EventSource(`/__api/events?token=${encodeURIComponent(bootstrap.token)}`)
    let lostTimer: ReturnType<typeof setTimeout> | undefined
    let wasUp = false

    es.onopen = () => {
      wasUp = true
      if (lostTimer) {
        clearTimeout(lostTimer)
        lostTimer = undefined
      }
      setLostConnection(false)
    }
    es.onerror = () => {
      if (wasUp && !lostTimer) {
        lostTimer = setTimeout(() => setLostConnection(true), 700)
      }
    }
    es.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data) as { type: string; payload?: unknown }

        if (msg.type === "settings_changed" && msg.payload) {
          if (Date.now() >= localSettingsGuardUntilRef.current) {
            setSettings(msg.payload as ShellSettings)
          }
        } else if (msg.type === "permission_denied" && msg.payload) {
          const alert = msg.payload as PendingPermissionAlert
          setDismissedAlerts((cur) => {
            const next = new Set(cur)
            next.delete(`${alert.skill}:${alert.capability}`)

            return next
          })
          void refreshCore()
        } else if (msg.type === "page_reloaded" && msg.payload) {
          const info = msg.payload as { pageId: string; skill: string }
          setLoadingPages((cur) => {
            const next = new Set(cur)
            next.delete(info.pageId)

            return next
          })
          notify(`Live reloaded ${info.skill} (${info.pageId})`)
          void refreshCore()
        } else if (msg.type !== "audit_event") {
          void refreshCore()
        }
      } catch {
        // Ignore malformed SSE frame
      }
    }

    return () => {
      if (lostTimer) {
        clearTimeout(lostTimer)
      }
      es.close()
    }
  }, [bootstrap.token, notify, refreshCore])

  // Ensure initial /pages/<id> route mounts warm frame
  useEffect(() => {
    const parsed = routeKind(route)
    if (parsed.kind === "page") {
      setWarmPageIds((cur) => (cur.includes(parsed.pageId) ? cur : [...cur, parsed.pageId]))
    }
  }, [route])

  const parsedRoute = useMemo(() => routeKind(route), [route])

  useEffect(() => {
    if (parsedRoute.kind === "page") {
      const p = pages.find((x) => x.pageId === parsedRoute.pageId)
      document.title = p ? `${p.skill} · ${bootstrap.projectName}` : `${parsedRoute.pageId} · babavoss`
    } else if (parsedRoute.kind === "root") {
      document.title = `${parsedRoute.place} · ${bootstrap.projectName}`
    } else {
      document.title = `${bootstrap.projectName} · babavoss`
    }
  }, [parsedRoute, pages, bootstrap.projectName])

  // Build Rail items: pinned Eyes first, then open pages + unopened skills in saved order
  const railItems = useMemo<RailEntry[]>(() => {
    const activePages = pages.filter((p) => p.runtime !== "closed")
    const openSkills = new Set(activePages.map((p) => p.skill))
    const skillMap = new Map(skills.map((s) => [s.name, s]))

    const dynamicItems: RailEntry[] = []

    for (const p of activePages) {
      const sk = skillMap.get(p.skill)
      const isHeadless = p.runtime === "headless"
      dynamicItems.push({
        id: `page:${p.pageId}`,
        label: p.skill,
        tooltip: `${p.skill} · ${p.pageId}${isHeadless ? " · headless" : ""} · gen ${p.gen}`,
        icon: iconFor(sk?.icon),
        mark: isHeadless ? "headless" : unreadPages.has(p.pageId) ? "unread" : undefined,
        copyText: p.pageId,
        copyLabel: `Copy pageId (${p.pageId})`,
        popoutUrl: p.url,
        onSelect: () => navigate(`/pages/${encodeURIComponent(p.pageId)}`),
        onReload: () => void reloadPage(p.pageId),
        onNewSame: () => void openSkillPage(p.skill),
        onClose: () => void closePage(p.pageId),
      })
    }

    for (const s of skills) {
      if (!openSkills.has(s.name)) {
        dynamicItems.push({
          id: `skill:${s.name}`,
          label: s.name,
          tooltip: `${s.name} · Not open`,
          icon: iconFor(s.icon),
          unopened: true,
          onSelect: () => void openSkillPage(s.name),
          onOpenHeadless: () => void openSkillPage(s.name, { headless: true }),
        })
      }
    }

    const orderIdx = new Map(railOrder.map((id, i) => [id, i]))
    dynamicItems.sort((a, b) => {
      const ai = orderIdx.has(a.id) ? orderIdx.get(a.id)! : 10_000
      const bi = orderIdx.has(b.id) ? orderIdx.get(b.id)! : 10_000

      if (ai !== bi) {
        return ai - bi
      }
      if (Boolean(a.unopened) !== Boolean(b.unopened)) {
        return a.unopened ? 1 : -1
      }

      return a.label.localeCompare(b.label)
    })

    const rootItem: RailEntry = {
      id: "root",
      label: "babavoss",
      tooltip: "babavoss · Skills, Permissions, Audit & Settings",
      icon: <EyeIcon aria-hidden />,
      pinned: true,
      mark: pendingPermissions.length > 0 ? "alert" : undefined,
      onSelect: () => navigate(parsedRoute.kind === "root" ? "/" : lastRootRoute),
      rootNav: navigate,
    }

    return [rootItem, ...dynamicItems]
  }, [
    pages,
    skills,
    unreadPages,
    railOrder,
    pendingPermissions.length,
    parsedRoute.kind,
    lastRootRoute,
    navigate,
    reloadPage,
    openSkillPage,
    closePage,
  ])

  const activeRailId =
    parsedRoute.kind === "root"
      ? "root"
      : parsedRoute.kind === "page"
        ? `page:${parsedRoute.pageId}`
        : ""

  const showLoadingLine = parsedRoute.kind === "page" && loadingPages.has(parsedRoute.pageId)
  const visibleAlerts = pendingPermissions.filter((a) => !dismissedAlerts.has(`${a.skill}:${a.capability}`))

  const ctxValue = useMemo(
    () => ({
      bootstrap,
      route,
      navigate,
      skills,
      pages,
      status,
      pendingPermissions,
      settings,
      resolvedDark,
      api,
      previewSettings,
      updateSettings,
      openSkillPage,
      closePage,
      reloadPage,
      permitSkill,
      revokeSkill,
      refreshStatus,
      installHostService,
      removeHostService,
      restartHost,
      notify,
      refreshCore,
    }),
    [
      bootstrap,
      route,
      navigate,
      skills,
      pages,
      status,
      pendingPermissions,
      settings,
      resolvedDark,
      api,
      previewSettings,
      updateSettings,
      openSkillPage,
      closePage,
      reloadPage,
      permitSkill,
      revokeSkill,
      refreshStatus,
      installHostService,
      removeHostService,
      restartHost,
      notify,
      refreshCore,
    ],
  )

  return (
    <ShellContext.Provider value={ctxValue}>
      <div className={cn("flex h-dvh min-h-64 overflow-hidden bg-background text-body text-foreground", settings.side === "right" && "flex-row-reverse")}>
        <Rail
          items={railItems}
          activeId={activeRailId}
          side={settings.side}
          reducedMotion={settings.motion === "reduced"}
          onReorder={(ids) => {
            setRailOrder(ids)
            try {
              localStorage.setItem(ORDER_KEY, JSON.stringify(ids))
            } catch {
              // Ignore
            }
          }}
        />

        <main className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {showLoadingLine && (
            <div aria-hidden={false} data-slot="shell-loading-line" className="pointer-events-none absolute inset-x-0 top-0 z-40 h-0.5 overflow-hidden">
              <span className="baba-load-slide block h-full w-1/2 rounded-full bg-primary/70 motion-reduce:w-full" />
            </div>
          )}

          {(lostConnection || visibleAlerts.length > 0) && (
            <div className="pointer-events-none absolute inset-x-0 top-0 z-30 flex flex-col items-center gap-2 p-2 *:pointer-events-auto *:max-w-xl">
              {lostConnection && (
                <Alert className="w-auto shadow-md">
                  <CircleAlertIcon />
                  <AlertTitle>Reconnecting</AlertTitle>
                </Alert>
              )}
              {visibleAlerts.map((a) => {
                const key = `${a.skill}:${a.capability}`

                return (
                  <Alert key={key} className="flex w-auto items-center gap-2 shadow-md">
                    <CircleAlertIcon />
                    <AlertTitle className="min-w-0 flex-1 py-0.5">
                      {a.skill} requested <code className="font-mono">{a.capability}</code>
                    </AlertTitle>
                    <AlertAction className="static flex shrink-0 gap-1">
                      <Button size="sm" onClick={() => void permitSkill(a.skill)}>
                        Approve
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label="Dismiss"
                        onClick={() => setDismissedAlerts((cur) => new Set(cur).add(key))}
                      >
                        <XIcon />
                      </Button>
                    </AlertAction>
                  </Alert>
                )
              })}
            </div>
          )}

          {/* Home panel */}
          <section
            aria-hidden={parsedRoute.kind !== "home" || undefined}
            inert={parsedRoute.kind !== "home" || undefined}
            className={cn(
              "absolute inset-0 flex min-h-0 flex-col bg-background",
              parsedRoute.kind === "home" ? "visible z-10" : "pointer-events-none invisible z-0",
            )}
          >
            <HomePage />
          </section>

          {/* Root places panel (/skills microscope, /permissions, /audit, /settings) */}
          <section
            aria-hidden={parsedRoute.kind !== "root" || undefined}
            inert={parsedRoute.kind !== "root" || undefined}
            className={cn(
              "absolute inset-0 flex min-h-0 flex-col bg-background",
              parsedRoute.kind === "root" ? "visible z-10" : "pointer-events-none invisible z-0",
            )}
          >
            {parsedRoute.kind === "root" &&
              (parsedRoute.place === "skills" ? (
                <SkillsMicroscope />
              ) : parsedRoute.place === "permissions" ? (
                <PermissionsPage />
              ) : parsedRoute.place === "audit" ? (
                <AuditPage />
              ) : (
                <SettingsPage />
              ))}
          </section>

          {/* Warm GPU-stacked cross-origin iframe panels for open pages */}
          {warmPageIds.map((pid) => {
            const page = pages.find((p) => p.pageId === pid)
            const visible = parsedRoute.kind === "page" && parsedRoute.pageId === pid

            if (!page) {
              return null
            }

            return (
              <section
                key={pid}
                role="tabpanel"
                aria-hidden={!visible || undefined}
                inert={!visible || undefined}
                className={cn(
                  "absolute inset-0 flex min-h-0 flex-col bg-background",
                  visible ? "visible z-10" : "pointer-events-none invisible z-0",
                )}
              >
                <iframe
                  title={`${page.skill} (${page.pageId})`}
                  data-page-frame={pid}
                  src={page.url}
                  onLoad={() =>
                    setLoadingPages((cur) => {
                      if (!cur.has(pid)) {
                        return cur
                      }
                      const next = new Set(cur)
                      next.delete(pid)

                      return next
                    })
                  }
                  className="block h-full w-full flex-1 border-0 bg-background"
                />
              </section>
            )
          })}
        </main>

        {toasts.length > 0 && (
          <div className="pointer-events-none fixed right-3.5 bottom-3.5 z-50 flex flex-col gap-1.5">
            {toasts.map((t) => (
              <div
                key={t.id}
                className="pointer-events-auto rounded-md border border-border bg-popover px-3 py-1.5 text-meta text-popover-foreground shadow-md"
              >
                {t.text}
              </div>
            ))}
          </div>
        )}
      </div>
    </ShellContext.Provider>
  )
}
