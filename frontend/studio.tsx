// Baba Studio main React studio: header tab strip (babavoss tab + live skill tabs), warm GPU-stacked cross-origin iframes, snapshots, and the babavoss page

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { CircleAlertIcon, XIcon } from "lucide-react"
import {
  Alert,
  AlertAction,
  AlertTitle,
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from "babavoss/ui"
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
import { BabavossPage, type HomeView } from "./babavoss-page.tsx"
import { StudioContext, type StudioBootstrap } from "./context.tsx"
import { skillIconOrMonogram } from "./icons.tsx"
import { PermissionsPage } from "./permissions.tsx"
import { SettingsPage } from "./settings.tsx"
import type { SkillEntry } from "./skill-entry.ts"
import { SkillsMicroscope } from "./skills/microscope.tsx"
import type { SkillsView, SkillSummary } from "./skills/salience/index.ts"
import { StudioHeader, type StripTab } from "./studio-header.tsx"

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
  | { readonly kind: "skills"; readonly projectSlug?: string; readonly skillSlug?: string }
  | { readonly kind: "skill-audit"; readonly projectSlug?: string; readonly skillSlug: string }
  | { readonly kind: "skill-settings"; readonly projectSlug?: string; readonly skillSlug: string }
  | { readonly kind: "page"; readonly pageId: string; readonly projectSlug?: string }

function settingsHostIdFor(projectSlug?: string): string {
  if (!projectSlug) {
    return "baba-settings"
  }
  const clean = projectSlug
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 49)

  return clean ? `baba-settings-${clean}` : "baba-settings"
}

function SkillSettingsPanel({
  skill,
  hasSettings,
  port,
  projectSlug,
  resolvedDark,
}: {
  readonly skill: string
  readonly hasSettings: boolean
  readonly port: number
  readonly projectSlug?: string
  readonly resolvedDark: boolean
}) {
  const hostId = settingsHostIdFor(projectSlug)
  const query = projectSlug ? `&__project=${encodeURIComponent(projectSlug)}` : ""
  const src = `http://${encodeURIComponent(skill)}.${hostId}.localhost:${port}/?__view=settings${query}`

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background">
      {hasSettings ? (
        <iframe
          key={`${skill}:${projectSlug ?? "user"}`}
          title={`${skill} settings`}
          data-skill-settings-frame={skill}
          src={src}
          style={{ colorScheme: resolvedDark ? "dark" : "light" }}
          className="block h-full w-full flex-1 border-0 bg-background"
        />
      ) : (
        <div className="flex flex-1 items-center justify-center p-6 text-body text-muted-foreground">
          No settings component registered for {skill}.
        </div>
      )}
    </div>
  )
}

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
      const skillSlug = parts[3] ? decodeURIComponent(parts[3]) : undefined
      if (skillSlug && parts[4] === "audit" && parts.length === 5) {
        return { kind: "skill-audit", projectSlug, skillSlug }
      }
      if (skillSlug && parts[4] === "settings" && parts.length === 5) {
        return { kind: "skill-settings", projectSlug, skillSlug }
      }

      return { kind: "skills", projectSlug, skillSlug }
    }

    return { kind: "home", projectSlug }
  }
  if (parts[0] === "pages" && parts[1]) {
    return { kind: "page", pageId: decodeURIComponent(parts[1]) }
  }
  if (parts[0] === "skills") {
    const skillSlug = parts[1] ? decodeURIComponent(parts[1]) : undefined
    if (skillSlug && parts[2] === "audit" && parts.length === 3) {
      return { kind: "skill-audit", skillSlug }
    }
    if (skillSlug && parts[2] === "settings" && parts.length === 3) {
      return { kind: "skill-settings", skillSlug }
    }

    return { kind: "skills", skillSlug }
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
  const [promptware, setPromptware] = useState<SkillsView | null>(() => bootstrap.initial?.promptware ?? null)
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
  const [warmPageIds, setWarmPageIds] = useState<string[]>(() => {
    const saved = loadWarmPageIds()
    const initial = routeKind(location.pathname || "/")

    return initial.kind === "page" && !saved.includes(initial.pageId) ? [...saved, initial.pageId] : saved
  })
  const [readyPageIds, setReadyPageIds] = useState<ReadonlySet<string>>(() => new Set())
  const [pendingTabIds, setPendingTabIds] = useState<ReadonlySet<string>>(() => new Set())
  const [closingTabIds, setClosingTabIds] = useState<ReadonlySet<string>>(() => new Set())
  const [openingSkills, setOpeningSkills] = useState<ReadonlySet<string>>(() => new Set())
  const [snapshotsByPageId, setSnapshotsByPageId] = useState<Record<string, readonly PageSnapshotMeta[]>>({})
  const [saveDialogPageId, setSaveDialogPageId] = useState<string | null>(null)
  const [saveLabel, setSaveLabel] = useState("")
  const [loadingPages, setLoadingPages] = useState<ReadonlySet<string>>(() => new Set())
  const [openingPages, setOpeningPages] = useState<ReadonlySet<string>>(() => new Set())
  const [unreadPages, setUnreadPages] = useState<ReadonlySet<string>>(() => new Set())
  const [lostConnection, setLostConnection] = useState(false)
  const [toasts, setToasts] = useState<Array<{ id: number; text: string }>>([])

  const rewarmedPagesRef = useRef<Set<string>>(new Set())
  const snapshotsCacheRef = useRef<Record<string, readonly PageSnapshotMeta[]>>({})
  snapshotsCacheRef.current = snapshotsByPageId
  const warmPageIdsRef = useRef(warmPageIds)
  warmPageIdsRef.current = warmPageIds
  const readyPageIdsRef = useRef(readyPageIds)
  readyPageIdsRef.current = readyPageIds
  const closingTabIdsRef = useRef(closingTabIds)
  closingTabIdsRef.current = closingTabIds
  const readyWaitersRef = useRef<Map<string, Array<() => void>>>(new Map())
  const loadFallbackTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())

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
      const promptwareQuery = projSlug ? `?project=${encodeURIComponent(projSlug)}&scope=project` : "?scope=home"
      const permsQuery = projSlug ? `?project=${encodeURIComponent(projSlug)}` : ""
      const settingsQuery = projSlug ? `?project=${encodeURIComponent(projSlug)}&layered=1` : "?layered=1"
      const [projectsRes, skillsRes, pwRes, pagesRes, permsRes, statusRes, layeredRes] = await Promise.all([
        api<ApiProjectsResponse>("/__api/projects"),
        api<ApiSkillsResponse>(`/__api/skills${skillsQuery}`),
        api<SkillsView & { error?: unknown }>(`/__api/promptware${promptwareQuery}`),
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
      if (pwRes && typeof pwRes === "object" && !("error" in pwRes) && Array.isArray(pwRes.skills)) {
        setPromptware(pwRes)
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

  const clearFallbackTimer = useCallback((pageId: string) => {
    const timer = loadFallbackTimersRef.current.get(pageId)
    if (timer !== undefined) {
      clearTimeout(timer)
      loadFallbackTimersRef.current.delete(pageId)
    }
  }, [])

  const resolveReadyWaiters = useCallback((pageId: string) => {
    const waiters = readyWaitersRef.current.get(pageId)
    if (!waiters) {
      return
    }
    readyWaitersRef.current.delete(pageId)
    for (const done of waiters) {
      done()
    }
  }, [])

  const markPageReady = useCallback(
    (pageId: string) => {
      clearFallbackTimer(pageId)
      setReadyPageIds((cur) => {
        if (cur.has(pageId)) {
          return cur
        }
        const next = new Set(cur)
        next.add(pageId)

        return next
      })
      setLoadingPages((cur) => {
        if (!cur.has(pageId)) {
          return cur
        }
        const next = new Set(cur)
        next.delete(pageId)

        return next
      })
      resolveReadyWaiters(pageId)
    },
    [clearFallbackTimer, resolveReadyWaiters],
  )

  const waitForPageReady = useCallback(
    (pageId: string, timeoutMs = 2_500): Promise<void> => {
      if (readyPageIdsRef.current.has(pageId)) {
        return Promise.resolve()
      }

      return new Promise<void>((resolve) => {
        let settled = false
        const finish = () => {
          if (settled) {
            return
          }
          settled = true
          clearTimeout(timer)
          resolve()
        }
        const timer = setTimeout(() => {
          markPageReady(pageId)
          finish()
        }, timeoutMs)
        const list = readyWaitersRef.current.get(pageId) ?? []
        list.push(finish)
        readyWaitersRef.current.set(pageId, list)
      })
    },
    [markPageReady],
  )

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      const originAllowed =
        ev.origin === location.origin || ev.origin.endsWith(`.localhost:${bootstrap.port}`)
      if (!originAllowed || !ev.data || typeof ev.data !== "object") {
        return
      }
      const msg = ev.data as { type?: unknown; pageId?: unknown }
      if (msg.type === "baba:page:ready" && typeof msg.pageId === "string" && msg.pageId.length > 0) {
        markPageReady(msg.pageId)
      }
    }
    window.addEventListener("message", onMessage)

    return () => {
      window.removeEventListener("message", onMessage)
      for (const timer of loadFallbackTimersRef.current.values()) {
        clearTimeout(timer)
      }
      loadFallbackTimersRef.current.clear()
    }
  }, [bootstrap.port, markPageReady])

  const prewarmAndFocus = useCallback(
    async (pageId: string) => {
      if (warmPageIdsRef.current.includes(pageId) && readyPageIdsRef.current.has(pageId)) {
        setUnreadPages((cur) => {
          if (!cur.has(pageId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(pageId)

          return next
        })
        navigate(`/pages/${encodeURIComponent(pageId)}`)

        return
      }

      setPendingTabIds((cur) => new Set(cur).add(pageId))
      setWarmPageIds((cur) => (cur.includes(pageId) ? cur : [...cur, pageId]))
      try {
        await waitForPageReady(pageId)
      } finally {
        setPendingTabIds((cur) => {
          if (!cur.has(pageId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(pageId)

          return next
        })
      }
      setUnreadPages((cur) => {
        if (!cur.has(pageId)) {
          return cur
        }
        const next = new Set(cur)
        next.delete(pageId)

        return next
      })
      navigate(`/pages/${encodeURIComponent(pageId)}`)
    },
    [navigate, waitForPageReady],
  )

  const openSkillPage = useCallback(
    async (skill: string, opts: { pageId?: string; headless?: boolean; projectSlug?: string } = {}) => {
      const targetProject = opts.projectSlug ?? activeProjectSlugRef.current
      if (!opts.headless && opts.pageId) {
        const existingLive = pages.find((p) => p.pageId === opts.pageId && p.runtime !== "closed")
        if (existingLive) {
          await prewarmAndFocus(existingLive.pageId)

          return
        }
      }

      if (!opts.headless) {
        if (opts.pageId) {
          setPendingTabIds((cur) => new Set(cur).add(opts.pageId!))
        } else {
          setOpeningSkills((cur) => new Set(cur).add(skill))
        }
      }

      let openedPageId: string | null = null
      try {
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

        if (opts.headless) {
          await refreshCore()
          notify(`Opened headless ${res.pageId} (${res.skill})`)

          return
        }

        openedPageId = res.pageId
        const ownerDir =
          (targetProject ? projects.find((p) => p.slug === targetProject)?.path : undefined) ??
          bootstrap.projectDir
        const nowIso = new Date().toISOString()

        setPages((cur) => {
          const existing = cur.find((p) => p.pageId === res.pageId)
          if (existing) {
            return cur.map((p) =>
              p.pageId === res.pageId
                ? {
                    ...p,
                    runtime: "browser",
                    gen: res.gen,
                    url: res.url,
                    studioUrl: res.studioUrl,
                    updatedAt: nowIso,
                  }
                : p,
            )
          }

          return [
            ...cur,
            {
              pageId: res.pageId,
              skill: res.skill,
              projectDir: ownerDir,
              runtime: "browser",
              gen: res.gen,
              route: "/",
              url: res.url,
              studioUrl: res.studioUrl,
              updatedAt: nowIso,
              hasSave: res.resumed,
            },
          ]
        })
        setOpeningPages((cur) => new Set(cur).add(res.pageId))
        setWarmPageIds((cur) => (cur.includes(res.pageId) ? cur : [...cur, res.pageId]))
        setLoadingPages((cur) => new Set(cur).add(res.pageId))
        void refreshCore()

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

        await waitForPageReady(res.pageId)
        setUnreadPages((cur) => {
          if (!cur.has(res.pageId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(res.pageId)

          return next
        })
        navigate(`/pages/${encodeURIComponent(res.pageId)}`)
      } finally {
        if (!opts.headless) {
          if (opts.pageId) {
            setPendingTabIds((cur) => {
              if (!cur.has(opts.pageId!)) {
                return cur
              }
              const next = new Set(cur)
              next.delete(opts.pageId!)

              return next
            })
          } else {
            setOpeningSkills((cur) => {
              if (!cur.has(skill)) {
                return cur
              }
              const next = new Set(cur)
              next.delete(skill)

              return next
            })
          }
        }
        if (openedPageId && !opts.headless) {
          setPendingTabIds((cur) => {
            if (!cur.has(openedPageId!)) {
              return cur
            }
            const next = new Set(cur)
            next.delete(openedPageId!)

            return next
          })
        }
      }
    },
    [api, bootstrap.projectDir, navigate, notify, pages, prewarmAndFocus, projects, refreshCore, waitForPageReady],
  )

  const loadSnapshots = useCallback(
    async (pageId: string): Promise<readonly PageSnapshotMeta[]> => {
      const projSlug = activeProjectSlugRef.current
      const query = projSlug ? `?project=${encodeURIComponent(projSlug)}` : ""
      try {
        const res = await api<ApiListSnapshotsResponse & { error?: { message: string } }>(
          `/__api/pages/${encodeURIComponent(pageId)}/snapshots${query}`,
        )
        if (res && Array.isArray(res.snapshots)) {
          setSnapshotsByPageId((cur) => ({ ...cur, [pageId]: res.snapshots }))

          return res.snapshots
        }
      } catch {
        // Ignore transient errors
      }

      return []
    },
    [api],
  )

  const saveSnapshot = useCallback(
    async (pageId: string, label?: string): Promise<PageSnapshotMeta | null> => {
      const projSlug = activeProjectSlugRef.current
      const res = await api<ApiSaveSnapshotResponse & { error?: { message: string } }>(
        `/__api/pages/${encodeURIComponent(pageId)}/snapshots`,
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
      notify(res.snapshot.label ? `Saved snapshot "${res.snapshot.label}"` : `Saved snapshot for ${pageId}`)
      await Promise.all([loadSnapshots(pageId), refreshCore()])

      return res.snapshot
    },
    [api, loadSnapshots, notify, refreshCore],
  )

  const restoreSnapshot = useCallback(
    async (pageId: string, snapshotId: string) => {
      const projSlug = activeProjectSlugRef.current
      const res = await api<ApiRestoreSnapshotResponse & { error?: { message: string } }>(
        `/__api/pages/${encodeURIComponent(pageId)}/snapshots/${encodeURIComponent(snapshotId)}/restore`,
        {
          method: "POST",
          body: JSON.stringify({ ...(projSlug ? { project: projSlug } : {}) }),
        },
      )
      if (res?.error) {
        notify(res.error.message)

        return
      }
      notify(`Restored ${res.pageId} (gen ${res.gen})`)
      await Promise.all([loadSnapshots(pageId), refreshCore()])
      const parsed = routeKind(routeRef.current)
      if (parsed.kind !== "page" || parsed.pageId !== res.pageId) {
        await openSkillPage(res.skill, {
          pageId: res.pageId,
          ...(projSlug ? { projectSlug: projSlug } : {}),
        })
      } else {
        setLoadingPages((cur) => new Set(cur).add(res.pageId))
      }
    },
    [api, loadSnapshots, notify, openSkillPage, refreshCore],
  )

  const deleteSnapshot = useCallback(
    async (pageId: string, snapshotId: string) => {
      const projSlug = activeProjectSlugRef.current
      const query = projSlug ? `?project=${encodeURIComponent(projSlug)}` : ""
      await api(
        `/__api/pages/${encodeURIComponent(pageId)}/snapshots/${encodeURIComponent(snapshotId)}${query}`,
        { method: "DELETE" },
      )
      await Promise.all([loadSnapshots(pageId), refreshCore()])
    },
    [api, loadSnapshots, refreshCore],
  )

  const resetPage = useCallback(
    async (pageId: string) => {
      const projSlug = activeProjectSlugRef.current
      const res = await api<ApiResetPageResponse & { error?: { message: string } }>(
        `/__api/pages/${encodeURIComponent(pageId)}/reset`,
        {
          method: "POST",
          body: JSON.stringify({ ...(projSlug ? { project: projSlug } : {}) }),
        },
      )
      if (res?.error) {
        notify(res.error.message)

        return
      }
      notify(res.autoSnapshot ? `Reset ${res.pageId} (snapshot saved)` : `Reset ${res.pageId}`)
      await Promise.all([loadSnapshots(pageId), refreshCore()])
      const parsed = routeKind(routeRef.current)
      if (parsed.kind === "page" && parsed.pageId === res.pageId) {
        setLoadingPages((cur) => new Set(cur).add(res.pageId))
      }
    },
    [api, loadSnapshots, notify, refreshCore],
  )

  const closePage = useCallback(
    async (pageId: string) => {
      if (closingTabIdsRef.current.has(pageId)) {
        return
      }
      setClosingTabIds((cur) => new Set(cur).add(pageId))

      const closing = pages.find((p) => p.pageId === pageId)
      const ownerPath = closing?.projectDir
      const currentRoute = routeKind(routeRef.current)
      const isViewingClosed = currentRoute.kind === "page" && currentRoute.pageId === pageId
      const candidates =
        isViewingClosed && closing
          ? pages.filter(
              (p) =>
                p.pageId !== pageId &&
                p.skill === closing.skill &&
                p.runtime !== "closed" &&
                !closingTabIdsRef.current.has(p.pageId) &&
                (!ownerPath || p.projectDir === ownerPath),
            )
          : []
      const sibling =
        candidates.find((p) => warmPageIdsRef.current.includes(p.pageId) && readyPageIdsRef.current.has(p.pageId)) ??
        candidates[0]

      try {
        const siblingWarm =
          sibling && !readyPageIdsRef.current.has(sibling.pageId)
            ? (() => {
                setWarmPageIds((cur) => (cur.includes(sibling.pageId) ? cur : [...cur, sibling.pageId]))

                return waitForPageReady(sibling.pageId)
              })()
            : Promise.resolve()

        await Promise.all([
          api("/__api/close", {
            method: "POST",
            body: JSON.stringify({ pageId }),
          }),
          siblingWarm,
        ])

        const nowRoute = routeKind(routeRef.current)
        if (nowRoute.kind === "page" && nowRoute.pageId === pageId) {
          navigate(sibling ? `/pages/${encodeURIComponent(sibling.pageId)}` : "/")
        }
        clearFallbackTimer(pageId)
        resolveReadyWaiters(pageId)
        setPages((cur) => cur.map((p) => (p.pageId === pageId ? { ...p, runtime: "closed", hasSave: true } : p)))
        setWarmPageIds((cur) => cur.filter((id) => id !== pageId))
        setReadyPageIds((cur) => {
          if (!cur.has(pageId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(pageId)

          return next
        })
        setOpeningPages((cur) => {
          if (!cur.has(pageId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(pageId)

          return next
        })
        setLoadingPages((cur) => {
          if (!cur.has(pageId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(pageId)

          return next
        })
        void refreshCore()
      } finally {
        setClosingTabIds((cur) => {
          if (!cur.has(pageId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(pageId)

          return next
        })
      }
    },
    [api, clearFallbackTimer, navigate, pages, refreshCore, resolveReadyWaiters, waitForPageReady],
  )

  const deletePage = useCallback(
    async (pageId: string) => {
      if (closingTabIdsRef.current.has(pageId)) {
        return
      }
      setClosingTabIds((cur) => new Set(cur).add(pageId))

      const deleting = pages.find((p) => p.pageId === pageId)
      const ownerPath = deleting?.projectDir
      const currentRoute = routeKind(routeRef.current)
      const isViewingDeleted = currentRoute.kind === "page" && currentRoute.pageId === pageId
      const candidates =
        isViewingDeleted && deleting
          ? pages.filter(
              (p) =>
                p.pageId !== pageId &&
                p.skill === deleting.skill &&
                p.runtime !== "closed" &&
                !closingTabIdsRef.current.has(p.pageId) &&
                (!ownerPath || p.projectDir === ownerPath),
            )
          : []
      const sibling =
        candidates.find((p) => warmPageIdsRef.current.includes(p.pageId) && readyPageIdsRef.current.has(p.pageId)) ??
        candidates[0]

      try {
        const siblingWarm =
          sibling && !readyPageIdsRef.current.has(sibling.pageId)
            ? (() => {
                setWarmPageIds((cur) => (cur.includes(sibling.pageId) ? cur : [...cur, sibling.pageId]))

                return waitForPageReady(sibling.pageId)
              })()
            : Promise.resolve()

        await Promise.all([
          api(`/__api/pages/${encodeURIComponent(pageId)}`, { method: "DELETE" }),
          siblingWarm,
        ])

        const nowRoute = routeKind(routeRef.current)
        if (nowRoute.kind === "page" && nowRoute.pageId === pageId) {
          navigate(sibling ? `/pages/${encodeURIComponent(sibling.pageId)}` : "/")
        }
        clearFallbackTimer(pageId)
        resolveReadyWaiters(pageId)
        setPages((cur) => cur.filter((p) => p.pageId !== pageId))
        setWarmPageIds((cur) => cur.filter((id) => id !== pageId))
        setReadyPageIds((cur) => {
          if (!cur.has(pageId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(pageId)

          return next
        })
        setOpeningPages((cur) => {
          if (!cur.has(pageId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(pageId)

          return next
        })
        setSnapshotsByPageId((cur) => {
          if (!(pageId in cur)) {
            return cur
          }
          const next = { ...cur }
          delete next[pageId]

          return next
        })
        setLoadingPages((cur) => {
          if (!cur.has(pageId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(pageId)

          return next
        })
        notify(`Deleted saved page ${pageId}`)
        void refreshCore()
      } finally {
        setClosingTabIds((cur) => {
          if (!cur.has(pageId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(pageId)

          return next
        })
      }
    },
    [api, clearFallbackTimer, navigate, notify, pages, refreshCore, resolveReadyWaiters, waitForPageReady],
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
          const info = msg.payload as { pageId?: string }
          void refreshCore()
          if (info.pageId && Object.prototype.hasOwnProperty.call(snapshotsCacheRef.current, info.pageId)) {
            void loadSnapshots(info.pageId)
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
  }, [bootstrap.token, loadSnapshots, notify, recoverFromHostRestart, refreshCore])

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
    } else if (parsedRoute.kind === "skill-audit") {
      document.title = `${parsedRoute.skillSlug} audit · ${scopeName}`
    } else if (parsedRoute.kind === "skill-settings") {
      document.title = `${parsedRoute.skillSlug} settings · ${scopeName}`
    } else if (parsedRoute.kind === "skills") {
      document.title = parsedRoute.skillSlug ? `${parsedRoute.skillSlug} · ${scopeName}` : `Skills · ${scopeName}`
    } else if (parsedRoute.kind === "root") {
      document.title = `${parsedRoute.place} · ${scopeName}`
    } else {
      document.title = activeProject ? `${activeProject.name} · babavoss` : "babavoss"
    }
  }, [parsedRoute, pages, activeProject])

  // One entry per workspace skill for the babavoss skill list: promptware, runtime facets, open and saved tabs
  const skillEntries = useMemo<SkillEntry[]>(() => {
    const scopedPages = activeProject
      ? pages.filter((p) => p.projectDir === activeProject.path)
      : pages.filter(
          (p) => !projects.some((proj) => proj.path === p.projectDir) || skills.some((s) => s.name === p.skill),
        )
    const skillMap = new Map(skills.map((s) => [s.name, s]))
    const pwMap = new Map<string, SkillSummary>((promptware?.skills ?? []).map((s) => [s.slug, s]))

    const warmIndex = new Map(warmPageIds.map((id, i) => [id, i]))
    const openBySkill = new Map<string, ApiPageSummary[]>()
    const savedBySkill = new Map<string, ApiPageSummary[]>()
    for (const p of scopedPages) {
      if (p.runtime !== "closed" || openingPages.has(p.pageId) || warmIndex.has(p.pageId)) {
        const list = openBySkill.get(p.skill) ?? []
        list.push(p)
        openBySkill.set(p.skill, list)
      } else if (p.hasSave) {
        const list = savedBySkill.get(p.skill) ?? []
        list.push(p)
        savedBySkill.set(p.skill, list)
      }
    }
    for (const list of openBySkill.values()) {
      list.sort((a, b) => {
        const ia = warmIndex.has(a.pageId) ? warmIndex.get(a.pageId)! : 10_000
        const ib = warmIndex.has(b.pageId) ? warmIndex.get(b.pageId)! : 10_000
        return ia !== ib ? ia - ib : a.pageId.localeCompare(b.pageId)
      })
    }
    for (const list of savedBySkill.values()) {
      list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    }

    const skillNames = new Set<string>()
    for (const name of [
      ...skills.map((sk) => sk.name),
      ...(promptware?.skills ?? []).map((pw) => pw.slug),
      ...openBySkill.keys(),
      ...savedBySkill.keys(),
    ]) {
      skillNames.add(name)
    }

    const entries: SkillEntry[] = []
    for (const skillName of skillNames) {
      const sk = skillMap.get(skillName)
      const pw = pwMap.get(skillName)
      const openTabs = openBySkill.get(skillName) ?? []
      const savedTabs = savedBySkill.get(skillName) ?? []
      const hasBaba = Boolean(sk || pw?.hasBaba)

      entries.push({
        skill: skillName,
        title: pw?.title || skillName,
        description: sk?.description || pw?.posture || pw?.thesis || "",
        icon: skillIconOrMonogram(sk?.icon, skillName),
        hasUi: Boolean(sk?.hasUi || openTabs.length > 0 || savedTabs.length > 0),
        hasBaba,
        hasSettings: Boolean(sk?.hasSettings),
        promptware: pw,
        openTabs,
        savedTabs,
      })
    }

    // Skills you can open come first, then other runtime skills, then promptware-only ones.
    const tierOf = (entry: SkillEntry): number => (entry.hasUi ? 0 : entry.hasBaba ? 1 : 2)
    entries.sort((a, b) => tierOf(a) - tierOf(b) || a.skill.localeCompare(b.skill))

    return entries
  }, [activeProject, projects, pages, skills, promptware, warmPageIds, openingPages])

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
    // Clear the opening guard once the frame has loaded and the daemon reports the page as live. The optimistic
    // "browser" runtime set on open is not proof: a refresh racing the open can still report the page closed.
    setOpeningPages((cur) => {
      let changed = false
      const next = new Set(cur)
      for (const id of cur) {
        if (openIds.has(id) && readyPageIds.has(id)) {
          next.delete(id)
          changed = true
        }
      }

      return changed ? next : cur
    })
    setWarmPageIds((cur) => {
      const next = cur.filter(
        (id) =>
          openIds.has(id) ||
          openingPages.has(id) ||
          pendingTabIds.has(id) ||
          closingTabIds.has(id),
      )

      return next.length === cur.length ? cur : next
    })
  }, [pagesLoaded, pages, openingPages, pendingTabIds, closingTabIds, readyPageIds])

  useEffect(() => {
    if (!pagesLoaded || parsedRoute.kind !== "page" || openingPages.has(parsedRoute.pageId) || closingTabIds.has(parsedRoute.pageId)) {
      return
    }
    const matched = pages.find((p) => p.pageId === parsedRoute.pageId)
    if (matched) {
      if (matched.runtime === "closed" && !rewarmedPagesRef.current.has(matched.pageId)) {
        rewarmedPagesRef.current.add(matched.pageId)
        void openSkillPage(matched.skill, {
          pageId: matched.pageId,
          ...(activeProject ? { projectSlug: activeProject.slug } : {}),
        })
      }

      return
    }
    navigate("/")
  }, [pagesLoaded, parsedRoute, pages, openingPages, closingTabIds, activeProject, openSkillPage, navigate])

  const showSkillsPage = parsedRoute.kind === "home" || parsedRoute.kind === "skills"
  const activePage =
    parsedRoute.kind === "page" ? pages.find((p) => p.pageId === parsedRoute.pageId) ?? null : null
  // The home tab shows the skills column (or one skill's promptware), an audit, or settings.
  const homeView: HomeView =
    parsedRoute.kind === "skill-audit" || (parsedRoute.kind === "root" && parsedRoute.place === "audit")
      ? "audit"
      : parsedRoute.kind === "skill-settings" || parsedRoute.kind === "root"
        ? "settings"
        : "skills"
  const homeSkillSlug =
    parsedRoute.kind === "skill-audit" || parsedRoute.kind === "skill-settings" ? parsedRoute.skillSlug : null
  const homeSkill = homeSkillSlug
    ? { slug: homeSkillSlug, title: skillEntries.find((e) => e.skill === homeSkillSlug)?.title ?? homeSkillSlug }
    : null

  // Header strip: every live page of the workspace in view, in the order this browser tab opened them.
  const stripTabs = useMemo<readonly StripTab[]>(() => {
    const targetDir = activePage?.projectDir ?? activeProject?.path
    const warmIndex = new Map(warmPageIds.map((id, i) => [id, i]))
    const runtimeBySkill = new Map(skills.map((sk) => [sk.name, sk]))
    const titleBySkill = new Map((promptware?.skills ?? []).map((pw) => [pw.slug, pw.title]))
    const live = pages
      .filter(
        (p) =>
          (targetDir
            ? p.projectDir === targetDir
            : !projects.some((proj) => proj.path === p.projectDir) || runtimeBySkill.has(p.skill)) &&
          (p.runtime !== "closed" || openingPages.has(p.pageId) || warmIndex.has(p.pageId)),
      )
      .sort((a, b) => {
        const ia = warmIndex.get(a.pageId) ?? 10_000
        const ib = warmIndex.get(b.pageId) ?? 10_000

        return ia !== ib ? ia - ib : a.pageId.localeCompare(b.pageId)
      })
    return live.map((page) => ({ page, title: titleBySkill.get(page.skill) || page.skill }))
  }, [activePage?.projectDir, activeProject?.path, openingPages, pages, projects, promptware, skills, warmPageIds])

  const showStudioPanel =
    showSkillsPage ||
    parsedRoute.kind === "root" ||
    parsedRoute.kind === "skill-audit" ||
    parsedRoute.kind === "skill-settings"

  const showLoadingLine = parsedRoute.kind === "page" && loadingPages.has(parsedRoute.pageId)
  const visibleAlerts = pendingPermissions.filter((a) => !dismissedAlerts.has(`${a.skill}:${a.capability}`))

  const requestSaveSnapshot = useCallback((pageId: string) => {
    setSaveLabel("")
    setSaveDialogPageId(pageId)
  }, [])

  const ctxValue = useMemo(
    () => ({
      bootstrap,
      route,
      navigate,
      projects,
      activeProject,
      selectProject,
      skills,
      promptware,
      skillEntries,
      pages,
      unreadPages,
      pendingTabIds,
      closingTabIds,
      openingSkills,
      snapshotsByPageId,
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
      requestSaveSnapshot,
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
      promptware,
      skillEntries,
      pages,
      unreadPages,
      pendingTabIds,
      closingTabIds,
      openingSkills,
      snapshotsByPageId,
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
      requestSaveSnapshot,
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
      <div className="flex h-dvh min-h-64 overflow-hidden bg-background text-body text-foreground">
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

          <StudioHeader
            shellActive={!activePage && parsedRoute.kind !== "page"}
            tabs={stripTabs}
            activePageId={activePage?.pageId ?? null}
            onSelectShell={() => navigate("/")}
            onSelectTab={(pageId) => void prewarmAndFocus(pageId)}
            onNewTab={(skillName) =>
              void openSkillPage(skillName, activeProject ? { projectSlug: activeProject.slug } : undefined)
            }
            onShowInBabavoss={(skillName) => navigate(`/skills/${encodeURIComponent(skillName)}`)}
          />

          <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
              {/* The home tab: workspace list beside the skills column, an audit, or settings */}
              <section
                aria-hidden={!showStudioPanel || undefined}
                inert={!showStudioPanel || undefined}
                className={cn(
                  "absolute inset-0 flex min-h-0 flex-col bg-background",
                  showStudioPanel ? "visible z-10" : "pointer-events-none invisible z-0",
                )}
              >
                <BabavossPage view={homeView} skill={homeSkill}>
                {parsedRoute.kind === "root" ? (
                  parsedRoute.place === "permissions" ? (
                    <PermissionsPage />
                  ) : parsedRoute.place === "audit" ? (
                    <AuditPage />
                  ) : (
                    <SettingsPage />
                  )
                ) : parsedRoute.kind === "skill-audit" ? (
                  <AuditPage skill={parsedRoute.skillSlug} />
                ) : parsedRoute.kind === "skill-settings" ? (
                  <SkillSettingsPanel
                    skill={parsedRoute.skillSlug}
                    hasSettings={Boolean(
                      skills.find((s) => s.name === parsedRoute.skillSlug)?.hasSettings,
                    )}
                    port={bootstrap.port}
                    projectSlug={activeProject?.slug}
                    resolvedDark={resolvedDark}
                  />
                ) : (
                  <SkillsMicroscope />
                )}
                </BabavossPage>
              </section>

              {/* Cold-load placeholder only when directly navigating/refreshing onto an unready page URL */}
              {parsedRoute.kind === "page" && !readyPageIds.has(parsedRoute.pageId) && (
                <div
                  aria-busy="true"
                  className="absolute inset-0 z-[15] flex items-center justify-center bg-background"
                >
                  <div className="baba-shimmer h-1.5 w-32 rounded-full bg-foreground/[0.06]" />
                </div>
              )}

              {/* Warm GPU-stacked cross-origin iframe panels for open tabs (below persistent Studio header) */}
              {warmPageIds.map((pid) => {
                const page = pages.find((p) => p.pageId === pid)
                const isRouteTarget = parsedRoute.kind === "page" && parsedRoute.pageId === pid
                const visible = isRouteTarget && readyPageIds.has(pid)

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
                      visible ? "z-20 opacity-100" : "pointer-events-none z-0 opacity-0",
                    )}
                  >
                    <iframe
                      title={`${page.skill} (${page.pageId})`}
                      data-page-frame={pid}
                      src={page.url}
                      style={{ colorScheme: resolvedDark ? "dark" : "light" }}
                      onLoad={() => {
                        if (readyPageIdsRef.current.has(pid)) {
                          return
                        }
                        clearFallbackTimer(pid)
                        loadFallbackTimersRef.current.set(
                          pid,
                          setTimeout(() => markPageReady(pid), 180),
                        )
                      }}
                      className="block h-full w-full flex-1 border-0 bg-background"
                    />
                  </section>
                )
              })}
            </div>
        </main>

        <Dialog open={saveDialogPageId !== null} onOpenChange={(open) => !open && setSaveDialogPageId(null)}>
          <DialogContent className="max-w-sm p-4">
            <DialogHeader>
              <DialogTitle className="text-body font-semibold">
                Save snapshot · {saveDialogPageId}
              </DialogTitle>
            </DialogHeader>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (!saveDialogPageId) {
                  return
                }
                const trimmed = saveLabel.trim()
                void saveSnapshot(saveDialogPageId, trimmed || undefined)
                setSaveDialogPageId(null)
                setSaveLabel("")
              }}
              className="flex flex-col gap-3"
            >
              <Input
                autoFocus
                value={saveLabel}
                onChange={(e) => setSaveLabel(e.target.value)}
                placeholder="Optional label (e.g. Before refactor)"
              />
              <DialogFooter>
                <Button type="button" size="sm" variant="ghost" onClick={() => setSaveDialogPageId(null)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm">
                  Save snapshot
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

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
