// Baba Studio main React studio: rail-first Activity Bar, singleton skill pages, warm GPU-stacked cross-origin iframes, snapshots, and Salience GFM microscope

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { CircleAlertIcon, XIcon } from "lucide-react"
import { Alert, AlertAction, AlertTitle, Button, cn } from "babavoss/ui"
import type {
  ApiListSnapshotsResponse,
  ApiOpenPageResponse,
  ApiPagesResponse,
  ApiPageSummary,
  ApiPermissionsResponse,
  ApiProjectsResponse,
  ApiProjectSummary,
  ApiResetPageResponse,
  ApiRestartResponse,
  ApiRestoreSnapshotResponse,
  ApiSaveSnapshotResponse,
  ApiServiceActionResponse,
  ApiSkillsResponse,
  ApiSkillSummary,
  ApiStatusResponse,
  ConfigLayer,
  LayeredSettingsSnapshot,
  PageSnapshotMeta,
  PendingPermissionAlert,
  StudioSettings,
  StudioSettingsPatch,
} from "../sdk/contracts/index.ts"
import { AuditPage } from "./audit.tsx"
import { StudioContext, type StudioBootstrap } from "./context.tsx"
import { iconFor } from "./icons.tsx"
import { PermissionsPage } from "./permissions.tsx"
import { Rail, type RailSkillEntry } from "./rail.tsx"
import { SettingsPage } from "./settings.tsx"
import { SkillsMicroscope } from "./skills/microscope.tsx"
import { StudioHeader, StudioHeaderContext, type StudioSlice } from "./studio-header.tsx"

const ORDER_KEY = "babastudio.railOrder.v1"
const SELECTED_PROJECT_KEY = "babastudio.selectedProject.v1"
const PROJECT_COOKIE = "baba_project"
const WARM_PAGES_KEY = "babastudio.warmPages.v1"

function writeProjectCookie(slug: string | null) {
  try {
    if (slug) {
      document.cookie = `${PROJECT_COOKIE}=${encodeURIComponent(slug)}; Path=/; SameSite=Lax; Max-Age=31536000`
    } else {
      document.cookie = `${PROJECT_COOKIE}=; Path=/; SameSite=Lax; Max-Age=0`
    }
  } catch {
    // Ignore cookie errors in non-DOM environments
  }
}

function loadWarmPageIds(): string[] {
  try {
    const raw = sessionStorage.getItem(WARM_PAGES_KEY)
    const parsed = raw ? (JSON.parse(raw) as unknown) : null

    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string" && id.length > 0) : []
  } catch {
    return []
  }
}

function loadSelectedProject(pathname: string, initialSlug?: string): string | null {
  const initial = routeKind(pathname)

  if ("projectSlug" in initial && initial.projectSlug) {
    return initial.projectSlug
  }
  try {
    const saved = sessionStorage.getItem(SELECTED_PROJECT_KEY)

    if (saved && saved.trim()) {
      return saved
    }
  } catch {
    // Ignore storage errors
  }

  return initialSlug && initialSlug.trim() ? initialSlug : null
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
    if (parts[2] === "skills") {
      return { kind: "skills", projectSlug }
    }

    return { kind: "home", projectSlug }
  }
  if (parts[0] === "pages" && parts[1]) {
    return { kind: "page", pageId: decodeURIComponent(parts[1]) }
  }
  if (parts[0] === "skills") {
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
  const [selectedProjectSlug, setSelectedProjectSlug] = useState<string | null>(() =>
    loadSelectedProject(location.pathname || "/", bootstrap.initial?.projectSlug),
  )
  const [projects, setProjects] = useState<readonly ApiProjectSummary[]>(() => bootstrap.initial?.projects ?? [])
  const [skills, setSkills] = useState<readonly ApiSkillSummary[]>(() => bootstrap.initial?.skills ?? [])
  const [pages, setPages] = useState<readonly ApiPageSummary[]>(() => bootstrap.initial?.pages ?? [])
  const [pagesLoaded, setPagesLoaded] = useState<boolean>(() => Boolean(bootstrap.initial?.pages))
  const [status, setStatus] = useState<ApiStatusResponse | null>(() => bootstrap.initial?.status ?? null)
  const [pendingPermissions, setPendingPermissions] = useState<readonly PendingPermissionAlert[]>(
    () => bootstrap.initial?.pendingPermissions ?? [],
  )
  const [dismissedAlerts, setDismissedAlerts] = useState<ReadonlySet<string>>(() => new Set())
  const [settings, setSettings] = useState<StudioSettings>(
    () => bootstrap.initial?.layeredSettings?.effective ?? bootstrap.settings,
  )
  const [layeredSettings, setLayeredSettings] = useState<LayeredSettingsSnapshot | null>(
    () => bootstrap.initial?.layeredSettings ?? null,
  )
  const [prefersDark, setPrefersDark] = useState<boolean>(() =>
    typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)").matches : true,
  )
  const [railOrder, setRailOrder] = useState<string[]>(loadRailOrder)
  const [warmPageIds, setWarmPageIds] = useState<string[]>(loadWarmPageIds)
  const [snapshotsBySkill, setSnapshotsBySkill] = useState<Record<string, readonly PageSnapshotMeta[]>>({})
  const [loadingPages, setLoadingPages] = useState<ReadonlySet<string>>(() => new Set())
  const [openingPages, setOpeningPages] = useState<ReadonlySet<string>>(() => new Set())
  const [unreadPages, setUnreadPages] = useState<ReadonlySet<string>>(() => new Set())
  const [lostConnection, setLostConnection] = useState(false)
  const [toasts, setToasts] = useState<Array<{ id: number; text: string }>>([])
  const [headerNavEl, setHeaderNavEl] = useState<HTMLDivElement | null>(null)
  const [headerToolsEl, setHeaderToolsEl] = useState<HTMLDivElement | null>(null)

  const rewarmedPagesRef = useRef<Set<string>>(new Set())
  const snapshotsCacheRef = useRef<Record<string, readonly PageSnapshotMeta[]>>({})
  snapshotsCacheRef.current = snapshotsBySkill

  const pageGensRef = useRef<Map<string, number>>(new Map())
  const pageGensSeededRef = useRef(false)
  if (!pageGensSeededRef.current) {
    pageGensSeededRef.current = true
    for (const p of bootstrap.initial?.pages ?? []) {
      pageGensRef.current.set(p.pageId, p.gen)
    }
  }
  const skippedInitialRefreshRef = useRef(false)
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
      writeProjectCookie(slug)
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
      // Normalize non-root routes to the Workspaces page when switching workspace
      if (cur.kind === "skills" || cur.kind === "page") {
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
      return projects.find((p) => p.slug === selectedProjectSlug) ?? projects[0] ?? null
    }

    return projects[0] ?? null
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
  const layeredSettingsRef = useRef<LayeredSettingsSnapshot | null>(null)
  layeredSettingsRef.current = layeredSettings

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
        setPagesLoaded(true)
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
      const layer = opts.layer ?? "user"
      if (Object.keys(patch).length > 0) {
        const snap = layeredSettingsRef.current
        const unshadowed: Record<string, unknown> = {}
        for (const [k, v] of Object.entries(patch)) {
          const projHas = snap?.layers.project && Object.prototype.hasOwnProperty.call(snap.layers.project, k)
          const localHas = snap?.layers.local && Object.prototype.hasOwnProperty.call(snap.layers.local, k)
          const shadowed =
            (layer === "user" && (projHas || localHas)) ||
            (layer === "project" && localHas)
          if (!shadowed) {
            unshadowed[k] = v
          }
        }
        if (Object.keys(unshadowed).length > 0) {
          setSettings((cur) => ({ ...cur, ...(unshadowed as StudioSettingsPatch) }))
        }
      }
      const project = opts.projectSlug ?? activeProjectSlugRef.current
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
    async (skill: string, opts: { headless?: boolean; projectSlug?: string } = {}) => {
      const targetProject = opts.projectSlug ?? activeProjectSlugRef.current
      if (!opts.headless) {
        const ownerProj = targetProject ? projects.find((p) => p.slug === targetProject) : undefined
        const existingLive = pages.find(
          (p) =>
            p.skill === skill &&
            p.runtime !== "closed" &&
            (!ownerProj || p.projectDir === ownerProj.path),
        )
        if (existingLive) {
          setWarmPageIds((cur) => (cur.includes(existingLive.pageId) ? cur : [...cur, existingLive.pageId]))
          setUnreadPages((cur) => {
            if (!cur.has(existingLive.pageId)) {
              return cur
            }
            const next = new Set(cur)
            next.delete(existingLive.pageId)

            return next
          })
          navigate(`/pages/${encodeURIComponent(existingLive.pageId)}`)

          return
        }
      }

      const res = await api<ApiOpenPageResponse & { error?: { message: string } }>("/__api/open", {
        method: "POST",
        body: JSON.stringify({
          skill,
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
        setWarmPageIds((cur) => (cur.includes(res.pageId) ? cur : [...cur, res.pageId]))
        setLoadingPages((cur) => new Set(cur).add(res.pageId))
        setOpeningPages((cur) => new Set(cur).add(res.pageId))
        setUnreadPages((cur) => {
          if (!cur.has(res.pageId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(res.pageId)

          return next
        })
        window.setTimeout(() => {
          setOpeningPages((cur) => {
            if (!cur.has(res.pageId)) {
              return cur
            }
            const next = new Set(cur)
            next.delete(res.pageId)

            return next
          })
        }, 4_000)
        navigate(`/pages/${encodeURIComponent(res.pageId)}`)
      }
    },
    [api, navigate, notify, pages, projects, refreshCore],
  )

  const snapshotCacheKey = useCallback(
    (skill: string, projSlug?: string) => `${projSlug ?? activeProjectSlugRef.current ?? "home"}:${skill}`,
    [],
  )

  const loadSnapshots = useCallback(
    async (skill: string): Promise<readonly PageSnapshotMeta[]> => {
      const projSlug = activeProjectSlugRef.current
      const query = projSlug ? `?project=${encodeURIComponent(projSlug)}` : ""
      try {
        const res = await api<ApiListSnapshotsResponse & { error?: { message: string } }>(
          `/__api/pages/${encodeURIComponent(skill)}/snapshots${query}`,
        )
        if (res && Array.isArray(res.snapshots)) {
          const key = snapshotCacheKey(skill, projSlug)
          setSnapshotsBySkill((cur) => ({ ...cur, [key]: res.snapshots }))

          return res.snapshots
        }
      } catch {
        // Ignore transient errors
      }

      return []
    },
    [api, snapshotCacheKey],
  )

  const saveSnapshot = useCallback(
    async (skill: string, label?: string): Promise<PageSnapshotMeta | null> => {
      const projSlug = activeProjectSlugRef.current
      const res = await api<ApiSaveSnapshotResponse & { error?: { message: string } }>(
        `/__api/pages/${encodeURIComponent(skill)}/snapshots`,
        {
          method: "POST",
          body: JSON.stringify({
            ...(label ? { label } : {}),
            ...(projSlug ? { project: projSlug } : {}),
          }),
        },
      )
      if (res?.error) {
        notify(res.error.message)

        return null
      }
      notify(res.snapshot.label ? `Saved snapshot "${res.snapshot.label}"` : `Saved snapshot for ${skill}`)
      await Promise.all([loadSnapshots(skill), refreshCore()])

      return res.snapshot
    },
    [api, loadSnapshots, notify, refreshCore],
  )

  const restoreSnapshot = useCallback(
    async (skill: string, snapshotId: string) => {
      const projSlug = activeProjectSlugRef.current
      const res = await api<ApiRestoreSnapshotResponse & { error?: { message: string } }>(
        `/__api/pages/${encodeURIComponent(skill)}/snapshots/${encodeURIComponent(snapshotId)}/restore`,
        {
          method: "POST",
          body: JSON.stringify({ ...(projSlug ? { project: projSlug } : {}) }),
        },
      )
      if (res?.error) {
        notify(res.error.message)

        return
      }
      notify(`Restored ${skill} (gen ${res.gen})`)
      await Promise.all([loadSnapshots(skill), refreshCore()])
      const parsed = routeKind(routeRef.current)
      if (parsed.kind !== "page" || parsed.pageId !== res.pageId) {
        await openSkillPage(skill, projSlug ? { projectSlug: projSlug } : undefined)
      } else {
        setLoadingPages((cur) => new Set(cur).add(res.pageId))
      }
    },
    [api, loadSnapshots, notify, openSkillPage, refreshCore],
  )

  const deleteSnapshot = useCallback(
    async (skill: string, snapshotId: string) => {
      const projSlug = activeProjectSlugRef.current
      const query = projSlug ? `?project=${encodeURIComponent(projSlug)}` : ""
      await api(
        `/__api/pages/${encodeURIComponent(skill)}/snapshots/${encodeURIComponent(snapshotId)}${query}`,
        { method: "DELETE" },
      )
      await Promise.all([loadSnapshots(skill), refreshCore()])
    },
    [api, loadSnapshots, refreshCore],
  )

  const resetPage = useCallback(
    async (skill: string) => {
      const projSlug = activeProjectSlugRef.current
      const res = await api<ApiResetPageResponse & { error?: { message: string } }>(
        `/__api/pages/${encodeURIComponent(skill)}/reset`,
        {
          method: "POST",
          body: JSON.stringify({ ...(projSlug ? { project: projSlug } : {}) }),
        },
      )
      if (res?.error) {
        notify(res.error.message)

        return
      }
      notify(res.autoSnapshot ? `Reset ${skill} (snapshot saved)` : `Reset ${skill}`)
      await Promise.all([loadSnapshots(skill), refreshCore()])
      const parsed = routeKind(routeRef.current)
      if (parsed.kind === "page" && parsed.pageId === res.pageId) {
        setLoadingPages((cur) => new Set(cur).add(res.pageId))
      }
    },
    [api, loadSnapshots, notify, refreshCore],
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
      const ownerPath = pages.find((p) => p.pageId === pageId)?.projectDir
      await refreshCore()
      const parsed = routeKind(routeRef.current)
      if (parsed.kind === "page" && parsed.pageId === pageId) {
        const fallback = pages.find(
          (p) =>
            p.pageId !== pageId &&
            p.runtime !== "closed" &&
            (!ownerPath || p.projectDir === ownerPath),
        )
        navigate(fallback ? `/pages/${encodeURIComponent(fallback.pageId)}` : "/")
      }
    },
    [api, navigate, pages, refreshCore],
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
            void refreshCore()
          }
        } else if (msg.type === "permission_denied" && msg.payload) {
          const alert = msg.payload as PendingPermissionAlert
          setDismissedAlerts((cur) => {
            const next = new Set(cur)
            next.delete(`${alert.skill}:${alert.capability}`)

            return next
          })
          void refreshCore()
        } else if (msg.type === "snapshots_changed" && msg.payload) {
          const info = msg.payload as { skill?: string }
          void refreshCore()
          if (info.skill) {
            const key = snapshotCacheKey(info.skill)
            if (Object.prototype.hasOwnProperty.call(snapshotsCacheRef.current, key)) {
              void loadSnapshots(info.skill)
            }
          }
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
  }, [bootstrap.token, loadSnapshots, notify, recoverFromHostRestart, refreshCore, snapshotCacheKey])

  // Ensure initial /pages/<id> route mounts warm frame & refresh skills when switching project
  useEffect(() => {
    const parsed = routeKind(route)
    if (parsed.kind === "page") {
      setWarmPageIds((cur) => (cur.includes(parsed.pageId) ? cur : [...cur, parsed.pageId]))
    }
  }, [route])

  useEffect(() => {
    if (activeProject?.slug) {
      writeProjectCookie(activeProject.slug)
    }
  }, [activeProject?.slug])

  useEffect(() => {
    if (!skippedInitialRefreshRef.current) {
      skippedInitialRefreshRef.current = true
      const hydrated = bootstrap.initial?.projects !== undefined
      const initialSlug = bootstrap.initial?.projectSlug ?? undefined
      if (hydrated && initialSlug === activeProject?.slug) {
        return
      }
    }
    void refreshCore()
  }, [activeProject?.slug, bootstrap.initial, refreshCore])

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

  // Build Rail items: all workspace UI skills + any running non-UI skill page, singleton per (workspace, skill)
  const railItems = useMemo<RailSkillEntry[]>(() => {
    const scopedPages = activeProject
      ? pages.filter((p) => p.projectDir === activeProject.path)
      : pages.filter(
          (p) => !projects.some((proj) => proj.path === p.projectDir) || skills.some((s) => s.name === p.skill),
        )
    const skillMap = new Map(skills.map((s) => [s.name, s]))

    const pageBySkill = new Map<string, ApiPageSummary>()
    for (const p of scopedPages) {
      const existing = pageBySkill.get(p.skill)
      if (!existing) {
        pageBySkill.set(p.skill, p)
      } else if (existing.runtime === "closed" && p.runtime !== "closed") {
        pageBySkill.set(p.skill, p)
      } else if (existing.runtime === p.runtime && p.updatedAt > existing.updatedAt) {
        pageBySkill.set(p.skill, p)
      }
    }

    const railSkillNames = new Set<string>()
    for (const sk of skills) {
      if (sk.hasUi) {
        railSkillNames.add(sk.name)
      }
    }
    for (const [skillName, p] of pageBySkill) {
      if (p.runtime !== "closed") {
        railSkillNames.add(skillName)
      }
    }

    const entries: RailSkillEntry[] = []
    for (const skillName of railSkillNames) {
      const sk = skillMap.get(skillName)
      const p = pageBySkill.get(skillName)
      const key = snapshotCacheKey(skillName, activeProject?.slug)
      const isLive = Boolean(p && p.runtime !== "closed")

      entries.push({
        id: `skill:${skillName}`,
        skill: skillName,
        title: p?.title?.trim() || skillName,
        description: sk?.description ?? "",
        icon: iconFor(sk?.icon),
        runtime: p?.runtime ?? "closed",
        hasSave: Boolean(p?.hasSave),
        gen: p?.gen ?? 0,
        updatedAt: p?.updatedAt,
        snapshotCount: p?.snapshotCount ?? 0,
        snapshots: snapshotsBySkill[key],
        unread: Boolean(p && unreadPages.has(p.pageId)),
        popoutUrl: isLive ? p?.url : undefined,
        onOpenUI: () => void openSkillPage(skillName, activeProject ? { projectSlug: activeProject.slug } : undefined),
        onOpenPromptware: () => navigate(`/skills/${encodeURIComponent(skillName)}`),
        onLoadSnapshots: () => void loadSnapshots(skillName),
        onSaveSnapshot: (label) => void saveSnapshot(skillName, label),
        onRestoreSnapshot: (snapshotId) => void restoreSnapshot(skillName, snapshotId),
        onDeleteSnapshot: (snapshotId) => void deleteSnapshot(skillName, snapshotId),
        onReset: () => void resetPage(skillName),
        onReload: isLive && p ? () => void reloadPage(p.pageId) : undefined,
        onSleep: isLive && p ? () => void closePage(p.pageId) : undefined,
      })
    }

    const orderIdx = new Map(railOrder.map((id, i) => [id, i]))
    entries.sort((a, b) => {
      const ai = orderIdx.has(a.id) ? orderIdx.get(a.id)! : 10_000
      const bi = orderIdx.has(b.id) ? orderIdx.get(b.id)! : 10_000
      if (ai !== bi) {
        return ai - bi
      }

      return a.skill.localeCompare(b.skill)
    })

    return entries
  }, [
    activeProject,
    projects,
    pages,
    skills,
    snapshotsBySkill,
    snapshotCacheKey,
    unreadPages,
    railOrder,
    openSkillPage,
    navigate,
    loadSnapshots,
    saveSnapshot,
    restoreSnapshot,
    deleteSnapshot,
    resetPage,
    reloadPage,
    closePage,
  ])

  useEffect(() => {
    try {
      sessionStorage.setItem(WARM_PAGES_KEY, JSON.stringify(warmPageIds))
    } catch {
      // Ignore storage errors
    }
  }, [warmPageIds])

  useEffect(() => {
    if (!pagesLoaded) {
      return
    }
    const openIds = new Set(pages.filter((p) => p.runtime !== "closed").map((p) => p.pageId))
    // Clear opening guard once the daemon reports the page as live
    setOpeningPages((cur) => {
      let changed = false
      const next = new Set(cur)
      for (const id of cur) {
        if (openIds.has(id)) {
          next.delete(id)
          changed = true
        }
      }

      return changed ? next : cur
    })
    setWarmPageIds((cur) => {
      const next = cur.filter((id) => openIds.has(id) || openingPages.has(id))

      return next.length === cur.length ? cur : next
    })
  }, [pagesLoaded, pages, openingPages])

  const hasActivePagePanel =
    parsedRoute.kind === "page" &&
    warmPageIds.includes(parsedRoute.pageId) &&
    pages.some((p) => p.pageId === parsedRoute.pageId && (p.runtime !== "closed" || openingPages.has(p.pageId)))

  useEffect(() => {
    if (!pagesLoaded || parsedRoute.kind !== "page" || openingPages.has(parsedRoute.pageId)) {
      return
    }
    const matched = pages.find((p) => p.pageId === parsedRoute.pageId)
    if (matched) {
      if (matched.runtime === "closed" && !rewarmedPagesRef.current.has(matched.pageId)) {
        rewarmedPagesRef.current.add(matched.pageId)
        void openSkillPage(matched.skill, activeProject ? { projectSlug: activeProject.slug } : undefined)
      }

      return
    }
    navigate("/")
  }, [pagesLoaded, parsedRoute, pages, openingPages, activeProject, openSkillPage, navigate])

  const showSkillsPage =
    parsedRoute.kind === "home" ||
    parsedRoute.kind === "skills" ||
    (parsedRoute.kind === "page" && !hasActivePagePanel)
  const activePage =
    hasActivePagePanel && parsedRoute.kind === "page"
      ? pages.find((p) => p.pageId === parsedRoute.pageId) ?? null
      : null
  const activeSkillId = activePage ? `skill:${activePage.skill}` : ""
  const activeSlice: StudioSlice =
    parsedRoute.kind === "root"
      ? parsedRoute.place === "audit"
        ? "audit"
        : "settings"
      : "skills"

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
      snapshotsBySkill,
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
      loadSnapshots,
      saveSnapshot,
      restoreSnapshot,
      deleteSnapshot,
      resetPage,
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
      snapshotsBySkill,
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
      loadSnapshots,
      saveSnapshot,
      restoreSnapshot,
      deleteSnapshot,
      resetPage,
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
          activeSkillId={activeSkillId}
          studioActive={!hasActivePagePanel}
          side={settings.side}
          reducedMotion={settings.motion === "reduced"}
          onNavigate={navigate}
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

          <StudioHeaderContext.Provider value={{ navEl: headerNavEl, toolsEl: headerToolsEl }}>
            <StudioHeader
              activeSlice={activeSlice}
              onNavEl={setHeaderNavEl}
              onToolsEl={setHeaderToolsEl}
            />

            <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
              {/* Persistent Studio view slices: Skills (default at `/`), Audit, Settings, Permissions */}
              <section
                aria-hidden={(!showSkillsPage && parsedRoute.kind !== "root") || undefined}
                inert={(!showSkillsPage && parsedRoute.kind !== "root") || undefined}
                className={cn(
                  "absolute inset-0 flex min-h-0 flex-col bg-background",
                  showSkillsPage || parsedRoute.kind === "root"
                    ? "visible z-10"
                    : "pointer-events-none invisible z-0",
                )}
              >
                {parsedRoute.kind === "root" ? (
                  parsedRoute.place === "permissions" ? (
                    <PermissionsPage />
                  ) : parsedRoute.place === "audit" ? (
                    <AuditPage />
                  ) : (
                    <SettingsPage />
                  )
                ) : (
                  <SkillsMicroscope />
                )}
              </section>
            </div>
          </StudioHeaderContext.Provider>

          {/* Warm GPU-stacked cross-origin iframe panels for open pages (full-bleed above Studio header) */}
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
                  visible ? "visible z-20" : "pointer-events-none invisible z-0",
                )}
              >
                <iframe
                  title={`${page.skill} (${page.pageId})`}
                  data-page-frame={pid}
                  src={page.url}
                  style={{ colorScheme: resolvedDark ? "dark" : "light" }}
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
