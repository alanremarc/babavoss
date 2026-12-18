// Baba Studio main React studio: 44px icon rail, warm GPU-stacked cross-origin iframes, calm Home, and Salience GFM microscope

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { CircleAlertIcon, EyeIcon, XIcon } from "lucide-react"
import { Alert, AlertAction, AlertTitle, Button, cn } from "babavoss/ui"
import type {
  ApiOpenPageResponse,
  ApiPagesResponse,
  ApiPageSummary,
  ApiPermissionsResponse,
  ApiProjectsResponse,
  ApiProjectSummary,
  ApiRestartResponse,
  ApiServiceActionResponse,
  ApiSkillsResponse,
  ApiSkillSummary,
  ApiStatusResponse,
  ConfigLayer,
  LayeredSettingsSnapshot,
  PendingPermissionAlert,
  StudioSettings,
  StudioSettingsPatch,
} from "../sdk/contracts/index.ts"
import { AuditPage } from "./audit.tsx"
import { StudioContext, type StudioBootstrap } from "./context.tsx"
import { HomePage } from "./home.tsx"
import { iconFor, ProjectMonogram } from "./icons.tsx"
import { PermissionsPage } from "./permissions.tsx"
import { Rail, type RailEntry } from "./rail.tsx"
import { SettingsPage } from "./settings.tsx"
import { SkillsMicroscope } from "./skills/microscope.tsx"

const ORDER_KEY = "babastudio.railOrder.v1"
const SELECTED_PROJECT_KEY = "babastudio.selectedProject.v1"

function loadSelectedProject(pathname: string): string | null {
  const initial = routeKind(pathname)

  if ("projectSlug" in initial && initial.projectSlug) {
    return initial.projectSlug
  }
  try {
    const saved = sessionStorage.getItem(SELECTED_PROJECT_KEY)

    return saved && saved.trim() ? saved : null
  } catch {
    return null
  }
}

function loadRailOrder(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(ORDER_KEY) || "[]") as unknown

    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : []
  } catch {
    return []
  }
}

function applyRootSettings(s: StudioSettings, prefersDark: boolean): boolean {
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

type ParsedStudioRoute =
  | { readonly kind: "home"; readonly projectSlug?: string }
  | { readonly kind: "root"; readonly place: "permissions" | "audit" | "settings"; readonly projectSlug?: string }
  | { readonly kind: "skills"; readonly projectSlug?: string }
  | { readonly kind: "page"; readonly pageId: string; readonly projectSlug?: string }

function routeKind(pathname: string): ParsedStudioRoute {
  const parts = pathname.split("/").filter(Boolean)

  if (parts[0] === "w" && parts[1]) {
    const projectSlug = decodeURIComponent(parts[1])

    if (parts[2] === "pages" && parts[3]) {
      return { kind: "page", projectSlug, pageId: decodeURIComponent(parts[3]) }
    }
    if (parts[2] === "permissions" || parts[2] === "audit" || parts[2] === "settings") {
      return { kind: "root", place: parts[2], projectSlug }
    }
    if (parts[2] === "skills" && parts[3]) {
      return { kind: "skills", projectSlug }
    }

    return { kind: "home", projectSlug }
  }
  if (parts[0] === "pages" && parts[1]) {
    return { kind: "page", pageId: decodeURIComponent(parts[1]) }
  }
  if (parts[0] === "skills" && parts[1]) {
    return { kind: "skills" }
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

export function Studio({ bootstrap }: { readonly bootstrap: StudioBootstrap }) {
  const [route, setRoute] = useState<string>(() => location.pathname || "/")
  const [selectedProjectSlug, setSelectedProjectSlug] = useState<string | null>(() => loadSelectedProject(location.pathname || "/"))
  const [projects, setProjects] = useState<readonly ApiProjectSummary[]>([])
  const [skills, setSkills] = useState<readonly ApiSkillSummary[]>([])
  const [pages, setPages] = useState<readonly ApiPageSummary[]>([])
  const [status, setStatus] = useState<ApiStatusResponse | null>(null)
  const [pendingPermissions, setPendingPermissions] = useState<readonly PendingPermissionAlert[]>([])
  const [dismissedAlerts, setDismissedAlerts] = useState<ReadonlySet<string>>(() => new Set())
  const [settings, setSettings] = useState<StudioSettings>(() => bootstrap.settings)
  const [layeredSettings, setLayeredSettings] = useState<LayeredSettingsSnapshot | null>(null)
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
  const recoveryInFlightRef = useRef(false)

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

  const recoverFromHostRestart = useCallback(
    async (opts: { forceReload?: boolean; requireNewBoot?: boolean } = {}) => {
      if (recoveryInFlightRef.current) {
        return
      }
      recoveryInFlightRef.current = true
      setLostConnection(true)
      const deadline = Date.now() + 30_000

      if (opts.requireNewBoot) {
        await new Promise((r) => setTimeout(r, 350))
      }

      try {
        while (Date.now() < deadline) {
          try {
            const res = await fetch("/__api/ping", { cache: "no-store" })

            if (res.ok) {
              const body = (await res.json()) as { ok?: boolean; bootId?: string }
              const bootChanged = Boolean(bootstrap.bootId && body.bootId && body.bootId !== bootstrap.bootId)

              if (opts.requireNewBoot && !bootChanged && bootstrap.bootId) {
                // Old daemon has not finished exiting yet; wait for the new bootId
              } else if (opts.forceReload || bootChanged) {
                location.reload()

                return
              } else {
                setLostConnection(false)

                return
              }
            }
          } catch {
            // Daemon is still restarting
          }
          await new Promise((r) => setTimeout(r, 300))
        }
      } finally {
        recoveryInFlightRef.current = false
      }
    },
    [bootstrap.bootId],
  )

  const api = useCallback(
    async <T,>(path: string, init: RequestInit = {}): Promise<T> => {
      const headers = new Headers(init.headers)
      headers.set("authorization", `Bearer ${bootstrap.token}`)
      if (init.body && !headers.has("content-type")) {
        headers.set("content-type", "application/json")
      }
      const res = await fetch(path, { ...init, headers })

      if (res.status === 401) {
        void recoverFromHostRestart({ forceReload: true })
        throw new Error("Host session rotated; reloading studio")
      }

      const data = (await res.json()) as T

      if (res.status >= 500) {
        const msg =
          data && typeof data === "object" && "error" in data
            ? String((data as { error?: { message?: string } }).error?.message ?? `HTTP ${res.status}`)
            : `HTTP ${res.status}`
        throw new Error(msg)
      }

      return data
    },
    [bootstrap.token, recoverFromHostRestart],
  )

  const navigate = useCallback((rawTo: string) => {
    const to = rawTo === "/skills" ? "/" : rawTo

    if (location.pathname !== to) {
      history.pushState(null, "", to)
    }
    setRoute(to)
    const parsed = routeKind(to)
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
      const next = await api<ApiStatusResponse & { error?: unknown }>("/__api/status")

      if (!next || typeof next !== "object" || "error" in next || !next.service || !next.health) {
        return null
      }
      setStatus(next)

      return next
    } catch {
      return null
    }
  }, [api])

  const waitForHostAndReload = useCallback(async () => {
    await recoverFromHostRestart({ forceReload: true, requireNewBoot: true })
  }, [recoverFromHostRestart])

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

  const selectProject = useCallback(
    (slug: string | null) => {
      setSelectedProjectSlug(slug)
      try {
        if (slug) {
          sessionStorage.setItem(SELECTED_PROJECT_KEY, slug)
        } else {
          sessionStorage.removeItem(SELECTED_PROJECT_KEY)
        }
      } catch {
        // Ignore storage errors
      }
      const cur = routeKind(routeRef.current)
      // If zoomed into a skill detail or on a /w/<other>/... URL, normalize cleanly to the unified route
      if (cur.kind === "skills") {
        navigate("/")
      } else if (cur.kind === "root" && cur.projectSlug) {
        navigate(`/${cur.place}`)
      } else if (cur.kind === "home" && cur.projectSlug) {
        navigate("/")
      }
    },
    [navigate],
  )

  const parsedRoute = useMemo(() => routeKind(route), [route])

  const activeProject = useMemo<ApiProjectSummary | null>(() => {
    if ("projectSlug" in parsedRoute && parsedRoute.projectSlug) {
      const bySlug = projects.find((p) => p.slug === parsedRoute.projectSlug)

      if (bySlug) {
        return bySlug
      }
    }
    if (parsedRoute.kind === "page") {
      const page = pages.find((x) => x.pageId === parsedRoute.pageId)

      if (page) {
        return projects.find((p) => p.path === page.projectDir) ?? null
      }
    }
    if (selectedProjectSlug) {
      return projects.find((p) => p.slug === selectedProjectSlug) ?? null
    }

    return null
  }, [parsedRoute, projects, pages, selectedProjectSlug])

  useEffect(() => {
    if ("projectSlug" in parsedRoute && parsedRoute.projectSlug) {
      if (selectedProjectSlug !== parsedRoute.projectSlug) {
        setSelectedProjectSlug(parsedRoute.projectSlug)
        try {
          sessionStorage.setItem(SELECTED_PROJECT_KEY, parsedRoute.projectSlug)
        } catch {
          // Ignore
        }
      }
    } else if (parsedRoute.kind === "page") {
      const page = pages.find((x) => x.pageId === parsedRoute.pageId)
      const owner = page ? projects.find((p) => p.path === page.projectDir) : undefined

      if (owner && selectedProjectSlug !== owner.slug) {
        setSelectedProjectSlug(owner.slug)
        try {
          sessionStorage.setItem(SELECTED_PROJECT_KEY, owner.slug)
        } catch {
          // Ignore
        }
      }
    }
  }, [parsedRoute, pages, projects, selectedProjectSlug])

  const activeProjectSlugRef = useRef<string | undefined>(undefined)
  activeProjectSlugRef.current =
    activeProject?.slug ??
    ("projectSlug" in parsedRoute ? parsedRoute.projectSlug : undefined) ??
    selectedProjectSlug ??
    undefined

  const refreshCore = useCallback(async () => {
    try {
      const projSlug = activeProjectSlugRef.current
      const skillsQuery = projSlug ? `?project=${encodeURIComponent(projSlug)}&scope=project` : "?scope=user"
      const permsQuery = projSlug ? `?project=${encodeURIComponent(projSlug)}` : ""
      const settingsQuery = projSlug ? `?project=${encodeURIComponent(projSlug)}&layered=1` : "?layered=1"
      const [projectsRes, skillsRes, pagesRes, permsRes, statusRes, layeredRes] = await Promise.all([
        api<ApiProjectsResponse>("/__api/projects"),
        api<ApiSkillsResponse>(`/__api/skills${skillsQuery}`),
        api<ApiPagesResponse>("/__api/pages?all=1&peek=1"),
        api<ApiPermissionsResponse>(`/__api/permissions${permsQuery}`),
        api<ApiStatusResponse>("/__api/status"),
        api<LayeredSettingsSnapshot>(`/__api/settings${settingsQuery}`),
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

      if (Array.isArray(projectsRes?.projects)) {
        setProjects(projectsRes.projects)
      }
      if (Array.isArray(skillsRes?.skills)) {
        setSkills(skillsRes.skills)
      }
      if (Array.isArray(pagesRes?.pages)) {
        setPages(nextPages)
      }
      if (Array.isArray(permsRes?.pending)) {
        setPendingPermissions(permsRes.pending)
      }
      if (statusRes && typeof statusRes === "object" && !("error" in statusRes) && statusRes.service && statusRes.health) {
        setStatus(statusRes)
      }
      if (layeredRes && typeof layeredRes === "object" && !("error" in layeredRes) && layeredRes.effective) {
        setLayeredSettings(layeredRes)
        if (Date.now() >= localSettingsGuardUntilRef.current) {
          setSettings(layeredRes.effective)
        }
      }
    } catch {
      // Ignore transient refresh errors
    }
  }, [api])

  const addProject = useCallback(
    async (path: string, name?: string): Promise<ApiProjectSummary> => {
      const res = await api<ApiProjectSummary & { error?: { message: string } }>("/__api/projects", {
        method: "POST",
        body: JSON.stringify({ path, ...(name ? { name } : {}) }),
      })

      if (res.error) {
        throw new Error(res.error.message)
      }
      notify(`Added project ${res.name}`)
      await refreshCore()

      return res
    },
    [api, notify, refreshCore],
  )

  const removeProject = useCallback(
    async (slug: string) => {
      await api(`/__api/projects/${encodeURIComponent(slug)}`, { method: "DELETE" })
      notify(`Removed project ${slug}`)
      if (selectedProjectSlug === slug) {
        selectProject(null)
      }
      await refreshCore()
      const parsed = routeKind(routeRef.current)

      if ("projectSlug" in parsed && parsed.projectSlug === slug) {
        navigate("/")
      }
    },
    [api, navigate, notify, refreshCore, selectedProjectSlug, selectProject],
  )

  const previewSettings = useCallback(
    (patch: StudioSettingsPatch, projectSlug?: string) => {
      settingsEditSeqRef.current += 1
      localSettingsGuardUntilRef.current = Date.now() + 450
      setSettings((cur) => ({ ...cur, ...patch }))
      if (previewTimerRef.current) {
        clearTimeout(previewTimerRef.current)
      }
      const targetProject = projectSlug ?? activeProjectSlugRef.current
      previewTimerRef.current = setTimeout(() => {
        localSettingsGuardUntilRef.current = Date.now() + 450
        void api<StudioSettings>("/__api/settings/preview", {
          method: "POST",
          body: JSON.stringify({ ...patch, ...(targetProject ? { project: targetProject } : {}) }),
        }).catch(() => {})
      }, 40)
    },
    [api],
  )

  const updateSettings = useCallback(
    async (
      patch: StudioSettingsPatch,
      opts: { readonly layer?: ConfigLayer; readonly projectSlug?: string; readonly resetKeys?: readonly string[] } = {},
    ) => {
      if (previewTimerRef.current) {
        clearTimeout(previewTimerRef.current)
      }
      const seq = settingsEditSeqRef.current + 1
      settingsEditSeqRef.current = seq
      localSettingsGuardUntilRef.current = Date.now() + 500
      if (Object.keys(patch).length > 0) {
        setSettings((cur) => ({ ...cur, ...patch }))
      }
      const layer = opts.layer ?? "user"
      const project = opts.projectSlug ?? (layer !== "user" ? activeProjectSlugRef.current : undefined)
      const saved = await api<LayeredSettingsSnapshot>("/__api/settings?layered=1", {
        method: "PATCH",
        body: JSON.stringify({
          ...patch,
          layer,
          ...(project ? { project } : {}),
          ...(opts.resetKeys !== undefined ? { resetKeys: opts.resetKeys } : {}),
          layered: true,
        }),
      })
      if (settingsEditSeqRef.current === seq && saved?.effective) {
        setLayeredSettings(saved)
        setSettings(saved.effective)
      }
    },
    [api],
  )

  const openSkillPage = useCallback(
    async (skill: string, opts: { pageId?: string; headless?: boolean; projectSlug?: string } = {}) => {
      const targetProject = opts.projectSlug ?? activeProjectSlugRef.current
      const res = await api<ApiOpenPageResponse & { error?: { message: string } }>("/__api/open", {
        method: "POST",
        body: JSON.stringify({
          skill,
          ...(opts.pageId ? { pageId: opts.pageId } : {}),
          ...(opts.headless ? { headless: true } : {}),
          ...(targetProject ? { project: targetProject } : {}),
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

  const deletePage = useCallback(
    async (pageId: string) => {
      await api(`/__api/pages/${encodeURIComponent(pageId)}`, { method: "DELETE" })
      setWarmPageIds((cur) => cur.filter((id) => id !== pageId))
      setLoadingPages((cur) => {
        const next = new Set(cur)
        next.delete(pageId)

        return next
      })
      notify(`Deleted saved page ${pageId}`)
      await refreshCore()
      const parsed = routeKind(routeRef.current)
      if (parsed.kind === "page" && parsed.pageId === pageId) {
        navigate("/")
      }
    },
    [api, navigate, notify, refreshCore],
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
    async (skill: string, opts: { readonly layer?: ConfigLayer; readonly projectSlug?: string } = {}) => {
      const targetProject = opts.projectSlug ?? (opts.layer !== "user" ? activeProjectSlugRef.current : undefined)
      const res = await api<{ error?: { message: string }; layer?: ConfigLayer }>("/__api/permit", {
        method: "POST",
        body: JSON.stringify({
          skill,
          ...(opts.layer ? { layer: opts.layer } : {}),
          ...(targetProject ? { project: targetProject } : {}),
        }),
      })
      if (res?.error) {
        notify(res.error.message)

        return
      }
      const layerNote = res?.layer ? ` (${res.layer})` : ""
      notify(`Approved ${skill}${layerNote}`)
      await refreshCore()
    },
    [api, notify, refreshCore],
  )

  const revokeSkill = useCallback(
    async (
      skill: string,
      opts: { readonly layer?: ConfigLayer; readonly projectSlug?: string; readonly resetLocal?: boolean } = {},
    ) => {
      const targetProject = opts.projectSlug ?? (opts.layer !== "user" ? activeProjectSlugRef.current : undefined)
      await api("/__api/revoke", {
        method: "POST",
        body: JSON.stringify({
          skill,
          ...(opts.layer ? { layer: opts.layer } : {}),
          ...(targetProject ? { project: targetProject } : {}),
          ...(opts.resetLocal ? { resetLocal: true } : {}),
        }),
      })
      notify(opts.resetLocal ? `Reset local override for ${skill}` : `Revoked ${skill}`)
      await refreshCore()
    },
    [api, notify, refreshCore],
  )

  // SSE stream from Baba Studio daemon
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
      if (es.readyState === EventSource.CLOSED) {
        void recoverFromHostRestart({ forceReload: true })

        return
      }
      if (wasUp && !lostTimer) {
        lostTimer = setTimeout(() => {
          setLostConnection(true)
          void recoverFromHostRestart()
        }, 700)
      }
    }
    es.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data) as { type: string; payload?: unknown }

        if (msg.type === "settings_changed" && msg.payload) {
          if (Date.now() >= localSettingsGuardUntilRef.current) {
            setSettings(msg.payload as StudioSettings)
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
  }, [bootstrap.token, notify, recoverFromHostRestart, refreshCore])

  // Ensure initial /pages/<id> route mounts warm frame & refresh skills when switching project
  useEffect(() => {
    const parsed = routeKind(route)
    if (parsed.kind === "page") {
      setWarmPageIds((cur) => (cur.includes(parsed.pageId) ? cur : [...cur, parsed.pageId]))
    }
  }, [route])

  useEffect(() => {
    void refreshCore()
  }, [activeProject?.slug, refreshCore])

  useEffect(() => {
    const scopeName = activeProject?.name ?? "babavoss"

    if (parsedRoute.kind === "page") {
      const p = pages.find((x) => x.pageId === parsedRoute.pageId)
      document.title = p ? `${p.skill} · ${scopeName}` : `${parsedRoute.pageId} · babavoss`
    } else if (parsedRoute.kind === "skills") {
      document.title = `Skills · ${scopeName}`
    } else if (parsedRoute.kind === "root") {
      document.title = `${parsedRoute.place} · ${scopeName}`
    } else {
      document.title = activeProject ? `${activeProject.name} · babavoss` : "babavoss"
    }
  }, [parsedRoute, pages, activeProject])

  // Build Rail items: single pinned scope icon (ProjectMonogram when a project is active, Eye when User-level) + active scope's live & unopened pages
  const railItems = useMemo<RailEntry[]>(() => {
    const activePages = pages.filter((p) => p.runtime !== "closed")
    const scopedPages = activeProject
      ? activePages.filter((p) => p.projectDir === activeProject.path)
      : activePages.filter(
          (p) => !projects.some((proj) => proj.path === p.projectDir) || skills.some((s) => s.name === p.skill),
        )
    const openSkills = new Set(scopedPages.map((p) => p.skill))
    const skillMap = new Map(skills.map((s) => [s.name, s]))

    const dynamicItems: RailEntry[] = []

    for (const p of scopedPages) {
      const sk = skillMap.get(p.skill)
      const owner = projects.find((proj) => proj.path === p.projectDir)
      const isHeadless = p.runtime === "headless"
      const pagePath = `/pages/${encodeURIComponent(p.pageId)}`

      dynamicItems.push({
        id: `page:${p.pageId}`,
        label: p.skill,
        tooltip: `${p.skill} · ${p.pageId}${isHeadless ? " · headless" : ""} · gen ${p.gen}`,
        icon: iconFor(sk?.icon),
        mark: isHeadless ? "headless" : unreadPages.has(p.pageId) ? "unread" : undefined,
        copyText: p.pageId,
        copyLabel: `Copy pageId (${p.pageId})`,
        popoutUrl: p.url,
        onSelect: () => navigate(pagePath),
        onReload: () => void reloadPage(p.pageId),
        onNewSame: () => void openSkillPage(p.skill, owner ? { projectSlug: owner.slug } : undefined),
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
          onSelect: () => void openSkillPage(s.name, activeProject ? { projectSlug: activeProject.slug } : undefined),
          onOpenHeadless: () =>
            void openSkillPage(s.name, activeProject ? { headless: true, projectSlug: activeProject.slug } : { headless: true }),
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
      label: activeProject ? activeProject.name : "babavoss",
      tooltip: activeProject ? `${activeProject.name} · babavoss` : "User-level · babavoss",
      icon: activeProject ? <ProjectMonogram name={activeProject.name} /> : <EyeIcon aria-hidden />,
      pinned: true,
      mark: pendingPermissions.length > 0 ? "alert" : undefined,
      onSelect: () => navigate("/"),
      rootNav: navigate,
    }

    return [rootItem, ...dynamicItems]
  }, [
    activeProject,
    projects,
    pages,
    skills,
    unreadPages,
    railOrder,
    pendingPermissions.length,
    navigate,
    reloadPage,
    openSkillPage,
    closePage,
  ])

  const activeRailId =
    parsedRoute.kind === "page" ? `page:${parsedRoute.pageId}` : "root"

  const showLoadingLine = parsedRoute.kind === "page" && loadingPages.has(parsedRoute.pageId)
  const visibleAlerts = pendingPermissions.filter((a) => !dismissedAlerts.has(`${a.skill}:${a.capability}`))

  const ctxValue = useMemo(
    () => ({
      bootstrap,
      route,
      navigate,
      projects,
      activeProject,
      selectProject,
      skills,
      pages,
      status,
      pendingPermissions,
      settings,
      layeredSettings,
      resolvedDark,
      api,
      previewSettings,
      updateSettings,
      addProject,
      removeProject,
      openSkillPage,
      closePage,
      deletePage,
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
      projects,
      activeProject,
      selectProject,
      skills,
      pages,
      status,
      pendingPermissions,
      settings,
      layeredSettings,
      resolvedDark,
      api,
      previewSettings,
      updateSettings,
      addProject,
      removeProject,
      openSkillPage,
      closePage,
      deletePage,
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
    <StudioContext.Provider value={ctxValue}>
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
            <div aria-hidden={false} data-slot="studio-loading-line" className="pointer-events-none absolute inset-x-0 top-0 z-40 h-0.5 overflow-hidden">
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
                      <Button
                        size="sm"
                        onClick={() => {
                          const owner = a.projectDir ? projects.find((p) => p.path === a.projectDir) : undefined
                          void permitSkill(a.skill, {
                            layer: a.source === "global" ? "user" : "local",
                            ...(owner ? { projectSlug: owner.slug } : {}),
                          })
                        }}
                      >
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

          {/* Scoped studio places (/permissions, /audit, /settings) & Salience GFM skill detail (/skills/<slug>/...) */}
          <section
            aria-hidden={(parsedRoute.kind !== "root" && parsedRoute.kind !== "skills") || undefined}
            inert={(parsedRoute.kind !== "root" && parsedRoute.kind !== "skills") || undefined}
            className={cn(
              "absolute inset-0 flex min-h-0 flex-col bg-background",
              parsedRoute.kind === "root" || parsedRoute.kind === "skills"
                ? "visible z-10"
                : "pointer-events-none invisible z-0",
            )}
          >
            {parsedRoute.kind === "skills" ? (
              <SkillsMicroscope />
            ) : parsedRoute.kind === "root" ? (
              parsedRoute.place === "permissions" ? (
                <PermissionsPage />
              ) : parsedRoute.place === "audit" ? (
                <AuditPage />
              ) : (
                <SettingsPage />
              )
            ) : null}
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
    </StudioContext.Provider>
  )
}
