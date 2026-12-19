// Baba Studio main React studio: header tab strip (babavoss tab + live skill tabs), warm GPU-stacked cross-origin iframes, snapshots, and the home tab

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
  ApiOpenTaskResponse,
  ApiTasksResponse,
  ApiTaskSummary,
  ApiPermissionsResponse,
  ApiProjectsResponse,
  ApiProjectSummary,
  ApiResetTaskResponse,
  ApiRestartResponse,
  ApiRestoreSnapshotResponse,
  ApiSaveSnapshotResponse,
  ApiServiceActionResponse,
  ApiSkillsResponse,
  ApiSkillSummary,
  ApiStatusResponse,
  ConfigLayer,
  LayeredSettingsSnapshot,
  TaskSnapshotMeta,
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
const WARM_TASKS_KEY = "babastudio.warmTasks.v1"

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

function loadWarmTaskIds(): string[] {
  try {
    const raw = sessionStorage.getItem(WARM_TASKS_KEY)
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
  | { readonly kind: "task"; readonly taskId: string; readonly projectSlug?: string }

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

    if (parts[2] === "tasks" && parts[3]) {
      return { kind: "task", projectSlug, taskId: decodeURIComponent(parts[3]) }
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
  if (parts[0] === "tasks" && parts[1]) {
    return { kind: "task", taskId: decodeURIComponent(parts[1]) }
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
  const [tasks, setTasks] = useState<readonly ApiTaskSummary[]>(() => bootstrap.initial?.tasks ?? [])
  const [tasksLoaded, setTasksLoaded] = useState<boolean>(() => Boolean(bootstrap.initial?.tasks))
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
  const [warmTaskIds, setWarmTaskIds] = useState<string[]>(() => {
    const saved = loadWarmTaskIds()
    const initial = routeKind(location.pathname || "/")

    return initial.kind === "task" && !saved.includes(initial.taskId) ? [...saved, initial.taskId] : saved
  })
  const [readyTaskIds, setReadyTaskIds] = useState<ReadonlySet<string>>(() => new Set())
  const [pendingTabIds, setPendingTabIds] = useState<ReadonlySet<string>>(() => new Set())
  const [closingTabIds, setClosingTabIds] = useState<ReadonlySet<string>>(() => new Set())
  const [openingSkills, setOpeningSkills] = useState<ReadonlySet<string>>(() => new Set())
  const [snapshotsByTaskId, setSnapshotsByTaskId] = useState<Record<string, readonly TaskSnapshotMeta[]>>({})
  const [saveDialogTaskId, setSaveDialogTaskId] = useState<string | null>(null)
  const [saveLabel, setSaveLabel] = useState("")
  const [loadingTasks, setLoadingTasks] = useState<ReadonlySet<string>>(() => new Set())
  const [openingTasks, setOpeningTasks] = useState<ReadonlySet<string>>(() => new Set())
  const [unreadTasks, setUnreadTasks] = useState<ReadonlySet<string>>(() => new Set())
  const [lostConnection, setLostConnection] = useState(false)
  const [toasts, setToasts] = useState<Array<{ id: number; text: string }>>([])

  const rewarmedTasksRef = useRef<Set<string>>(new Set())
  const snapshotsCacheRef = useRef<Record<string, readonly TaskSnapshotMeta[]>>({})
  snapshotsCacheRef.current = snapshotsByTaskId
  const warmTaskIdsRef = useRef(warmTaskIds)
  warmTaskIdsRef.current = warmTaskIds
  const readyTaskIdsRef = useRef(readyTaskIds)
  readyTaskIdsRef.current = readyTaskIds
  const closingTabIdsRef = useRef(closingTabIds)
  closingTabIdsRef.current = closingTabIds
  const readyWaitersRef = useRef<Map<string, Array<() => void>>>(new Map())
  const loadFallbackTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())

  const taskGensRef = useRef<Map<string, number>>(new Map())
  const taskGensSeededRef = useRef(false)
  if (!taskGensSeededRef.current) {
    taskGensSeededRef.current = true
    for (const p of bootstrap.initial?.tasks ?? []) {
      taskGensRef.current.set(p.taskId, p.gen)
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
    if (parsed.kind === "task") {
      setUnreadTasks((cur) => {
        if (!cur.has(parsed.taskId)) {
          return cur
        }
        const next = new Set(cur)
        next.delete(parsed.taskId)

        return next
      })
      setWarmTaskIds((cur) => (cur.includes(parsed.taskId) ? cur : [...cur, parsed.taskId]))
    }
  }, [])

  useEffect(() => {
    const onPop = () => {
      const next = location.pathname || "/"
      setRoute(next)
      const parsed = routeKind(next)
      if (parsed.kind === "task") {
        setWarmTaskIds((cur) => (cur.includes(parsed.taskId) ? cur : [...cur, parsed.taskId]))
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
      // Normalize non-root routes to the skills column when switching workspace
      if (cur.kind === "skills" || cur.kind === "task") {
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
    if (parsedRoute.kind === "task") {
      const task = tasks.find((x) => x.taskId === parsedRoute.taskId)

      if (task) {
        return projects.find((p) => p.path === task.projectDir) ?? null
      }
    }
    if (selectedProjectSlug) {
      return projects.find((p) => p.slug === selectedProjectSlug) ?? projects[0] ?? null
    }

    return projects[0] ?? null
  }, [parsedRoute, projects, tasks, selectedProjectSlug])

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
    } else if (parsedRoute.kind === "task") {
      const task = tasks.find((x) => x.taskId === parsedRoute.taskId)
      const owner = task ? projects.find((p) => p.path === task.projectDir) : undefined

      if (owner && selectedProjectSlug !== owner.slug) {
        setSelectedProjectSlug(owner.slug)
        try {
          sessionStorage.setItem(SELECTED_PROJECT_KEY, owner.slug)
        } catch {
          // Ignore
        }
      }
    }
  }, [parsedRoute, tasks, projects, selectedProjectSlug])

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
      const [projectsRes, skillsRes, pwRes, tasksRes, permsRes, statusRes, layeredRes] = await Promise.all([
        api<ApiProjectsResponse>("/__api/projects"),
        api<ApiSkillsResponse>(`/__api/skills${skillsQuery}`),
        api<SkillsView & { error?: unknown }>(`/__api/promptware${promptwareQuery}`),
        api<ApiTasksResponse>("/__api/tasks?all=1&peek=1"),
        api<ApiPermissionsResponse>(`/__api/permissions${permsQuery}`),
        api<ApiStatusResponse>("/__api/status"),
        api<LayeredSettingsSnapshot>(`/__api/settings${settingsQuery}`),
      ])
      const nextTasks = tasksRes.tasks ?? []
      const parsed = routeKind(routeRef.current)
      const focusedId = parsed.kind === "task" ? parsed.taskId : null

      for (const p of nextTasks) {
        const prev = taskGensRef.current.get(p.taskId)

        if (prev !== undefined && p.gen > prev && p.runtime !== "closed" && p.taskId !== focusedId) {
          setUnreadTasks((cur) => new Set(cur).add(p.taskId))
        }
        taskGensRef.current.set(p.taskId, p.gen)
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
      if (Array.isArray(tasksRes?.tasks)) {
        setTasks(nextTasks)
        setTasksLoaded(true)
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

  const clearFallbackTimer = useCallback((taskId: string) => {
    const timer = loadFallbackTimersRef.current.get(taskId)
    if (timer !== undefined) {
      clearTimeout(timer)
      loadFallbackTimersRef.current.delete(taskId)
    }
  }, [])

  const resolveReadyWaiters = useCallback((taskId: string) => {
    const waiters = readyWaitersRef.current.get(taskId)
    if (!waiters) {
      return
    }
    readyWaitersRef.current.delete(taskId)
    for (const done of waiters) {
      done()
    }
  }, [])

  const markTaskReady = useCallback(
    (taskId: string) => {
      clearFallbackTimer(taskId)
      setReadyTaskIds((cur) => {
        if (cur.has(taskId)) {
          return cur
        }
        const next = new Set(cur)
        next.add(taskId)

        return next
      })
      setLoadingTasks((cur) => {
        if (!cur.has(taskId)) {
          return cur
        }
        const next = new Set(cur)
        next.delete(taskId)

        return next
      })
      resolveReadyWaiters(taskId)
    },
    [clearFallbackTimer, resolveReadyWaiters],
  )

  const waitForTaskReady = useCallback(
    (taskId: string, timeoutMs = 2_500): Promise<void> => {
      if (readyTaskIdsRef.current.has(taskId)) {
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
          markTaskReady(taskId)
          finish()
        }, timeoutMs)
        const list = readyWaitersRef.current.get(taskId) ?? []
        list.push(finish)
        readyWaitersRef.current.set(taskId, list)
      })
    },
    [markTaskReady],
  )

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      const originAllowed =
        ev.origin === location.origin || ev.origin.endsWith(`.localhost:${bootstrap.port}`)
      if (!originAllowed || !ev.data || typeof ev.data !== "object") {
        return
      }
      // Bundles built before pages were renamed to tasks announce themselves as `baba:page:ready` with a `pageId`.
      const msg = ev.data as { type?: unknown; taskId?: unknown; pageId?: unknown }
      const readyId = msg.type === "baba:task:ready" ? msg.taskId : msg.type === "baba:page:ready" ? msg.pageId : undefined
      if (typeof readyId === "string" && readyId.length > 0) {
        markTaskReady(readyId)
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
  }, [bootstrap.port, markTaskReady])

  const prewarmAndFocus = useCallback(
    async (taskId: string) => {
      if (warmTaskIdsRef.current.includes(taskId) && readyTaskIdsRef.current.has(taskId)) {
        setUnreadTasks((cur) => {
          if (!cur.has(taskId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(taskId)

          return next
        })
        navigate(`/tasks/${encodeURIComponent(taskId)}`)

        return
      }

      setPendingTabIds((cur) => new Set(cur).add(taskId))
      setWarmTaskIds((cur) => (cur.includes(taskId) ? cur : [...cur, taskId]))
      try {
        await waitForTaskReady(taskId)
      } finally {
        setPendingTabIds((cur) => {
          if (!cur.has(taskId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(taskId)

          return next
        })
      }
      setUnreadTasks((cur) => {
        if (!cur.has(taskId)) {
          return cur
        }
        const next = new Set(cur)
        next.delete(taskId)

        return next
      })
      navigate(`/tasks/${encodeURIComponent(taskId)}`)
    },
    [navigate, waitForTaskReady],
  )

  const openSkillTask = useCallback(
    async (skill: string, opts: { taskId?: string; headless?: boolean; projectSlug?: string } = {}) => {
      const targetProject = opts.projectSlug ?? activeProjectSlugRef.current
      if (!opts.headless && opts.taskId) {
        const existingLive = tasks.find((p) => p.taskId === opts.taskId && p.runtime !== "closed")
        if (existingLive) {
          await prewarmAndFocus(existingLive.taskId)

          return
        }
      }

      if (!opts.headless) {
        if (opts.taskId) {
          setPendingTabIds((cur) => new Set(cur).add(opts.taskId!))
        } else {
          setOpeningSkills((cur) => new Set(cur).add(skill))
        }
      }

      let openedTaskId: string | null = null
      try {
        const res = await api<ApiOpenTaskResponse & { error?: { message: string } }>("/__api/open", {
          method: "POST",
          body: JSON.stringify({
            skill,
            ...(opts.taskId ? { taskId: opts.taskId } : {}),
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
          notify(`Opened headless ${res.taskId} (${res.skill})`)

          return
        }

        openedTaskId = res.taskId
        const ownerDir =
          (targetProject ? projects.find((p) => p.slug === targetProject)?.path : undefined) ??
          bootstrap.projectDir
        const nowIso = new Date().toISOString()

        setTasks((cur) => {
          const existing = cur.find((p) => p.taskId === res.taskId)
          if (existing) {
            return cur.map((p) =>
              p.taskId === res.taskId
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
              taskId: res.taskId,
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
        setOpeningTasks((cur) => new Set(cur).add(res.taskId))
        setWarmTaskIds((cur) => (cur.includes(res.taskId) ? cur : [...cur, res.taskId]))
        setLoadingTasks((cur) => new Set(cur).add(res.taskId))
        void refreshCore()

        window.setTimeout(() => {
          setOpeningTasks((cur) => {
            if (!cur.has(res.taskId)) {
              return cur
            }
            const next = new Set(cur)
            next.delete(res.taskId)

            return next
          })
        }, 4_000)

        await waitForTaskReady(res.taskId)
        setUnreadTasks((cur) => {
          if (!cur.has(res.taskId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(res.taskId)

          return next
        })
        navigate(`/tasks/${encodeURIComponent(res.taskId)}`)
      } finally {
        if (!opts.headless) {
          if (opts.taskId) {
            setPendingTabIds((cur) => {
              if (!cur.has(opts.taskId!)) {
                return cur
              }
              const next = new Set(cur)
              next.delete(opts.taskId!)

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
        if (openedTaskId && !opts.headless) {
          setPendingTabIds((cur) => {
            if (!cur.has(openedTaskId!)) {
              return cur
            }
            const next = new Set(cur)
            next.delete(openedTaskId!)

            return next
          })
        }
      }
    },
    [api, bootstrap.projectDir, navigate, notify, tasks, prewarmAndFocus, projects, refreshCore, waitForTaskReady],
  )

  const loadSnapshots = useCallback(
    async (taskId: string): Promise<readonly TaskSnapshotMeta[]> => {
      const projSlug = activeProjectSlugRef.current
      const query = projSlug ? `?project=${encodeURIComponent(projSlug)}` : ""
      try {
        const res = await api<ApiListSnapshotsResponse & { error?: { message: string } }>(
          `/__api/tasks/${encodeURIComponent(taskId)}/snapshots${query}`,
        )
        if (res && Array.isArray(res.snapshots)) {
          setSnapshotsByTaskId((cur) => ({ ...cur, [taskId]: res.snapshots }))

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
    async (taskId: string, label?: string): Promise<TaskSnapshotMeta | null> => {
      const projSlug = activeProjectSlugRef.current
      const res = await api<ApiSaveSnapshotResponse & { error?: { message: string } }>(
        `/__api/tasks/${encodeURIComponent(taskId)}/snapshots`,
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
      notify(res.snapshot.label ? `Saved snapshot "${res.snapshot.label}"` : `Saved snapshot for ${taskId}`)
      await Promise.all([loadSnapshots(taskId), refreshCore()])

      return res.snapshot
    },
    [api, loadSnapshots, notify, refreshCore],
  )

  const restoreSnapshot = useCallback(
    async (taskId: string, snapshotId: string) => {
      const projSlug = activeProjectSlugRef.current
      const res = await api<ApiRestoreSnapshotResponse & { error?: { message: string } }>(
        `/__api/tasks/${encodeURIComponent(taskId)}/snapshots/${encodeURIComponent(snapshotId)}/restore`,
        {
          method: "POST",
          body: JSON.stringify({ ...(projSlug ? { project: projSlug } : {}) }),
        },
      )
      if (res?.error) {
        notify(res.error.message)

        return
      }
      notify(`Restored ${res.taskId} (gen ${res.gen})`)
      await Promise.all([loadSnapshots(taskId), refreshCore()])
      const parsed = routeKind(routeRef.current)
      if (parsed.kind !== "task" || parsed.taskId !== res.taskId) {
        await openSkillTask(res.skill, {
          taskId: res.taskId,
          ...(projSlug ? { projectSlug: projSlug } : {}),
        })
      } else {
        setLoadingTasks((cur) => new Set(cur).add(res.taskId))
      }
    },
    [api, loadSnapshots, notify, openSkillTask, refreshCore],
  )

  const deleteSnapshot = useCallback(
    async (taskId: string, snapshotId: string) => {
      const projSlug = activeProjectSlugRef.current
      const query = projSlug ? `?project=${encodeURIComponent(projSlug)}` : ""
      await api(
        `/__api/tasks/${encodeURIComponent(taskId)}/snapshots/${encodeURIComponent(snapshotId)}${query}`,
        { method: "DELETE" },
      )
      await Promise.all([loadSnapshots(taskId), refreshCore()])
    },
    [api, loadSnapshots, refreshCore],
  )

  const resetTask = useCallback(
    async (taskId: string) => {
      const projSlug = activeProjectSlugRef.current
      const res = await api<ApiResetTaskResponse & { error?: { message: string } }>(
        `/__api/tasks/${encodeURIComponent(taskId)}/reset`,
        {
          method: "POST",
          body: JSON.stringify({ ...(projSlug ? { project: projSlug } : {}) }),
        },
      )
      if (res?.error) {
        notify(res.error.message)

        return
      }
      notify(res.autoSnapshot ? `Reset ${res.taskId} (snapshot saved)` : `Reset ${res.taskId}`)
      await Promise.all([loadSnapshots(taskId), refreshCore()])
      const parsed = routeKind(routeRef.current)
      if (parsed.kind === "task" && parsed.taskId === res.taskId) {
        setLoadingTasks((cur) => new Set(cur).add(res.taskId))
      }
    },
    [api, loadSnapshots, notify, refreshCore],
  )

  const closeTask = useCallback(
    async (taskId: string) => {
      if (closingTabIdsRef.current.has(taskId)) {
        return
      }
      setClosingTabIds((cur) => new Set(cur).add(taskId))

      const closing = tasks.find((p) => p.taskId === taskId)
      const ownerPath = closing?.projectDir
      const currentRoute = routeKind(routeRef.current)
      const isViewingClosed = currentRoute.kind === "task" && currentRoute.taskId === taskId
      const candidates =
        isViewingClosed && closing
          ? tasks.filter(
              (p) =>
                p.taskId !== taskId &&
                p.skill === closing.skill &&
                p.runtime !== "closed" &&
                !closingTabIdsRef.current.has(p.taskId) &&
                (!ownerPath || p.projectDir === ownerPath),
            )
          : []
      const sibling =
        candidates.find((p) => warmTaskIdsRef.current.includes(p.taskId) && readyTaskIdsRef.current.has(p.taskId)) ??
        candidates[0]

      try {
        const siblingWarm =
          sibling && !readyTaskIdsRef.current.has(sibling.taskId)
            ? (() => {
                setWarmTaskIds((cur) => (cur.includes(sibling.taskId) ? cur : [...cur, sibling.taskId]))

                return waitForTaskReady(sibling.taskId)
              })()
            : Promise.resolve()

        await Promise.all([
          api("/__api/close", {
            method: "POST",
            body: JSON.stringify({ taskId }),
          }),
          siblingWarm,
        ])

        const nowRoute = routeKind(routeRef.current)
        if (nowRoute.kind === "task" && nowRoute.taskId === taskId) {
          navigate(sibling ? `/tasks/${encodeURIComponent(sibling.taskId)}` : "/")
        }
        clearFallbackTimer(taskId)
        resolveReadyWaiters(taskId)
        setTasks((cur) => cur.map((p) => (p.taskId === taskId ? { ...p, runtime: "closed", hasSave: true } : p)))
        setWarmTaskIds((cur) => cur.filter((id) => id !== taskId))
        setReadyTaskIds((cur) => {
          if (!cur.has(taskId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(taskId)

          return next
        })
        setOpeningTasks((cur) => {
          if (!cur.has(taskId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(taskId)

          return next
        })
        setLoadingTasks((cur) => {
          if (!cur.has(taskId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(taskId)

          return next
        })
        void refreshCore()
      } finally {
        setClosingTabIds((cur) => {
          if (!cur.has(taskId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(taskId)

          return next
        })
      }
    },
    [api, clearFallbackTimer, navigate, tasks, refreshCore, resolveReadyWaiters, waitForTaskReady],
  )

  const deleteTask = useCallback(
    async (taskId: string) => {
      if (closingTabIdsRef.current.has(taskId)) {
        return
      }
      setClosingTabIds((cur) => new Set(cur).add(taskId))

      const deleting = tasks.find((p) => p.taskId === taskId)
      const ownerPath = deleting?.projectDir
      const currentRoute = routeKind(routeRef.current)
      const isViewingDeleted = currentRoute.kind === "task" && currentRoute.taskId === taskId
      const candidates =
        isViewingDeleted && deleting
          ? tasks.filter(
              (p) =>
                p.taskId !== taskId &&
                p.skill === deleting.skill &&
                p.runtime !== "closed" &&
                !closingTabIdsRef.current.has(p.taskId) &&
                (!ownerPath || p.projectDir === ownerPath),
            )
          : []
      const sibling =
        candidates.find((p) => warmTaskIdsRef.current.includes(p.taskId) && readyTaskIdsRef.current.has(p.taskId)) ??
        candidates[0]

      try {
        const siblingWarm =
          sibling && !readyTaskIdsRef.current.has(sibling.taskId)
            ? (() => {
                setWarmTaskIds((cur) => (cur.includes(sibling.taskId) ? cur : [...cur, sibling.taskId]))

                return waitForTaskReady(sibling.taskId)
              })()
            : Promise.resolve()

        await Promise.all([
          api(`/__api/tasks/${encodeURIComponent(taskId)}`, { method: "DELETE" }),
          siblingWarm,
        ])

        const nowRoute = routeKind(routeRef.current)
        if (nowRoute.kind === "task" && nowRoute.taskId === taskId) {
          navigate(sibling ? `/tasks/${encodeURIComponent(sibling.taskId)}` : "/")
        }
        clearFallbackTimer(taskId)
        resolveReadyWaiters(taskId)
        setTasks((cur) => cur.filter((p) => p.taskId !== taskId))
        setWarmTaskIds((cur) => cur.filter((id) => id !== taskId))
        setReadyTaskIds((cur) => {
          if (!cur.has(taskId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(taskId)

          return next
        })
        setOpeningTasks((cur) => {
          if (!cur.has(taskId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(taskId)

          return next
        })
        setSnapshotsByTaskId((cur) => {
          if (!(taskId in cur)) {
            return cur
          }
          const next = { ...cur }
          delete next[taskId]

          return next
        })
        setLoadingTasks((cur) => {
          if (!cur.has(taskId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(taskId)

          return next
        })
        notify(`Deleted saved task ${taskId}`)
        void refreshCore()
      } finally {
        setClosingTabIds((cur) => {
          if (!cur.has(taskId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(taskId)

          return next
        })
      }
    },
    [api, clearFallbackTimer, navigate, notify, tasks, refreshCore, resolveReadyWaiters, waitForTaskReady],
  )

  const reloadTask = useCallback(
    async (taskId: string) => {
      setLoadingTasks((cur) => new Set(cur).add(taskId))
      const res = await api<{ ok?: boolean; skill?: string; error?: { message: string } }>("/__api/reload", {
        method: "POST",
        body: JSON.stringify({ taskId }),
      })
      if (res.error) {
        setLoadingTasks((cur) => {
          const next = new Set(cur)
          next.delete(taskId)

          return next
        })
        notify(res.error.message)
      } else {
        notify(`Reloaded ${res.skill ?? taskId}`)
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
          const info = msg.payload as { taskId?: string }
          void refreshCore()
          if (info.taskId && Object.prototype.hasOwnProperty.call(snapshotsCacheRef.current, info.taskId)) {
            void loadSnapshots(info.taskId)
          }
        } else if (msg.type === "task_reloaded" && msg.payload) {
          const info = msg.payload as { taskId: string; skill: string }
          setLoadingTasks((cur) => {
            const next = new Set(cur)
            next.delete(info.taskId)

            return next
          })
          notify(`Live reloaded ${info.skill} (${info.taskId})`)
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

  // Ensure initial /tasks/<id> route mounts warm frame & refresh skills when switching project
  useEffect(() => {
    const parsed = routeKind(route)
    if (parsed.kind === "task") {
      setWarmTaskIds((cur) => (cur.includes(parsed.taskId) ? cur : [...cur, parsed.taskId]))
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

    if (parsedRoute.kind === "task") {
      const p = tasks.find((x) => x.taskId === parsedRoute.taskId)
      document.title = p ? `${p.skill} · ${scopeName}` : `${parsedRoute.taskId} · babavoss`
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
  }, [parsedRoute, tasks, activeProject])

  // One entry per workspace skill for the babavoss skill list: promptware, runtime facets, open and saved tabs
  const skillEntries = useMemo<SkillEntry[]>(() => {
    const scopedTasks = activeProject
      ? tasks.filter((p) => p.projectDir === activeProject.path)
      : tasks.filter(
          (p) => !projects.some((proj) => proj.path === p.projectDir) || skills.some((s) => s.name === p.skill),
        )
    const skillMap = new Map(skills.map((s) => [s.name, s]))
    const pwMap = new Map<string, SkillSummary>((promptware?.skills ?? []).map((s) => [s.slug, s]))

    const warmIndex = new Map(warmTaskIds.map((id, i) => [id, i]))
    const openBySkill = new Map<string, ApiTaskSummary[]>()
    const savedBySkill = new Map<string, ApiTaskSummary[]>()
    for (const p of scopedTasks) {
      if (p.runtime !== "closed" || openingTasks.has(p.taskId) || warmIndex.has(p.taskId)) {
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
        const ia = warmIndex.has(a.taskId) ? warmIndex.get(a.taskId)! : 10_000
        const ib = warmIndex.has(b.taskId) ? warmIndex.get(b.taskId)! : 10_000
        return ia !== ib ? ia - ib : a.taskId.localeCompare(b.taskId)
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
  }, [activeProject, projects, tasks, skills, promptware, warmTaskIds, openingTasks])

  useEffect(() => {
    try {
      sessionStorage.setItem(WARM_TASKS_KEY, JSON.stringify(warmTaskIds))
    } catch {
      // Ignore storage errors
    }
  }, [warmTaskIds])

  useEffect(() => {
    if (!tasksLoaded) {
      return
    }
    const openIds = new Set(tasks.filter((p) => p.runtime !== "closed").map((p) => p.taskId))
    // Clear the opening guard once the frame has loaded and the daemon reports the task as live. The optimistic
    // "browser" runtime set on open is not proof: a refresh racing the open can still report the task closed.
    setOpeningTasks((cur) => {
      let changed = false
      const next = new Set(cur)
      for (const id of cur) {
        if (openIds.has(id) && readyTaskIds.has(id)) {
          next.delete(id)
          changed = true
        }
      }

      return changed ? next : cur
    })
    setWarmTaskIds((cur) => {
      const next = cur.filter(
        (id) =>
          openIds.has(id) ||
          openingTasks.has(id) ||
          pendingTabIds.has(id) ||
          closingTabIds.has(id),
      )

      return next.length === cur.length ? cur : next
    })
  }, [tasksLoaded, tasks, openingTasks, pendingTabIds, closingTabIds, readyTaskIds])

  useEffect(() => {
    if (!tasksLoaded || parsedRoute.kind !== "task" || openingTasks.has(parsedRoute.taskId) || closingTabIds.has(parsedRoute.taskId)) {
      return
    }
    const matched = tasks.find((p) => p.taskId === parsedRoute.taskId)
    if (matched) {
      if (matched.runtime === "closed" && !rewarmedTasksRef.current.has(matched.taskId)) {
        rewarmedTasksRef.current.add(matched.taskId)
        void openSkillTask(matched.skill, {
          taskId: matched.taskId,
          ...(activeProject ? { projectSlug: activeProject.slug } : {}),
        })
      }

      return
    }
    navigate("/")
  }, [tasksLoaded, parsedRoute, tasks, openingTasks, closingTabIds, activeProject, openSkillTask, navigate])

  const showSkillsPage = parsedRoute.kind === "home" || parsedRoute.kind === "skills"
  const activeTask =
    parsedRoute.kind === "task" ? tasks.find((p) => p.taskId === parsedRoute.taskId) ?? null : null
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

  // Header strip: every live task of the workspace in view, in the order this browser tab opened them.
  const stripTabs = useMemo<readonly StripTab[]>(() => {
    const targetDir = activeTask?.projectDir ?? activeProject?.path
    const warmIndex = new Map(warmTaskIds.map((id, i) => [id, i]))
    const runtimeBySkill = new Map(skills.map((sk) => [sk.name, sk]))
    const titleBySkill = new Map((promptware?.skills ?? []).map((pw) => [pw.slug, pw.title]))
    const live = tasks
      .filter(
        (p) =>
          (targetDir
            ? p.projectDir === targetDir
            : !projects.some((proj) => proj.path === p.projectDir) || runtimeBySkill.has(p.skill)) &&
          (p.runtime !== "closed" || openingTasks.has(p.taskId) || warmIndex.has(p.taskId)),
      )
      .sort((a, b) => {
        const ia = warmIndex.get(a.taskId) ?? 10_000
        const ib = warmIndex.get(b.taskId) ?? 10_000

        return ia !== ib ? ia - ib : a.taskId.localeCompare(b.taskId)
      })
    return live.map((task) => ({ task, title: titleBySkill.get(task.skill) || task.skill }))
  }, [activeTask?.projectDir, activeProject?.path, openingTasks, tasks, projects, promptware, skills, warmTaskIds])

  const showStudioPanel =
    showSkillsPage ||
    parsedRoute.kind === "root" ||
    parsedRoute.kind === "skill-audit" ||
    parsedRoute.kind === "skill-settings"

  const showLoadingLine = parsedRoute.kind === "task" && loadingTasks.has(parsedRoute.taskId)
  const visibleAlerts = pendingPermissions.filter((a) => !dismissedAlerts.has(`${a.skill}:${a.capability}`))

  const requestSaveSnapshot = useCallback((taskId: string) => {
    setSaveLabel("")
    setSaveDialogTaskId(taskId)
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
      tasks,
      unreadTasks,
      pendingTabIds,
      closingTabIds,
      openingSkills,
      snapshotsByTaskId,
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
      openSkillTask,
      loadSnapshots,
      requestSaveSnapshot,
      saveSnapshot,
      restoreSnapshot,
      deleteSnapshot,
      resetTask,
      closeTask,
      deleteTask,
      reloadTask,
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
      tasks,
      unreadTasks,
      pendingTabIds,
      closingTabIds,
      openingSkills,
      snapshotsByTaskId,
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
      openSkillTask,
      loadSnapshots,
      requestSaveSnapshot,
      saveSnapshot,
      restoreSnapshot,
      deleteSnapshot,
      resetTask,
      closeTask,
      deleteTask,
      reloadTask,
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
            shellActive={!activeTask && parsedRoute.kind !== "task"}
            tabs={stripTabs}
            activeTaskId={activeTask?.taskId ?? null}
            onSelectShell={() => navigate("/")}
            onSelectTab={(taskId) => void prewarmAndFocus(taskId)}
            onNewTab={(skillName) =>
              void openSkillTask(skillName, activeProject ? { projectSlug: activeProject.slug } : undefined)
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

              {/* Cold-load placeholder only when directly navigating/refreshing onto an unready task URL */}
              {parsedRoute.kind === "task" && !readyTaskIds.has(parsedRoute.taskId) && (
                <div
                  aria-busy="true"
                  className="absolute inset-0 z-[15] flex items-center justify-center bg-background"
                >
                  <div className="baba-shimmer h-1.5 w-32 rounded-full bg-foreground/[0.06]" />
                </div>
              )}

              {/* Warm GPU-stacked cross-origin iframe panels for open tabs (below persistent Studio header) */}
              {warmTaskIds.map((pid) => {
                const task = tasks.find((p) => p.taskId === pid)
                const isRouteTarget = parsedRoute.kind === "task" && parsedRoute.taskId === pid
                const visible = isRouteTarget && readyTaskIds.has(pid)

                if (!task) {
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
                      title={`${task.skill} (${task.taskId})`}
                      data-task-frame={pid}
                      src={task.url}
                      style={{ colorScheme: resolvedDark ? "dark" : "light" }}
                      onLoad={() => {
                        if (readyTaskIdsRef.current.has(pid)) {
                          return
                        }
                        clearFallbackTimer(pid)
                        loadFallbackTimersRef.current.set(
                          pid,
                          setTimeout(() => markTaskReady(pid), 180),
                        )
                      }}
                      className="block h-full w-full flex-1 border-0 bg-background"
                    />
                  </section>
                )
              })}
            </div>
        </main>

        <Dialog open={saveDialogTaskId !== null} onOpenChange={(open) => !open && setSaveDialogTaskId(null)}>
          <DialogContent className="max-w-sm p-4">
            <DialogHeader>
              <DialogTitle className="text-body font-semibold">
                Save snapshot · {saveDialogTaskId}
              </DialogTitle>
            </DialogHeader>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (!saveDialogTaskId) {
                  return
                }
                const trimmed = saveLabel.trim()
                void saveSnapshot(saveDialogTaskId, trimmed || undefined)
                setSaveDialogTaskId(null)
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
                <Button type="button" size="sm" variant="ghost" onClick={() => setSaveDialogTaskId(null)}>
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
