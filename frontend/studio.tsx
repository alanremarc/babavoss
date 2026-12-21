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
import { SkillsLauncher } from "./babavoss-page.tsx"
import { StudioContext, type StudioBootstrap } from "./context.tsx"
import { DesktopWallpaper } from "./desktop-wallpaper.tsx"
import { PermissionsPage } from "./permissions.tsx"
import { ProjectPicker } from "./project-picker.tsx"
import { SettingsPage } from "./settings.tsx"
import type { SkillEntry } from "./skill-entry.ts"
import { SkillsMicroscope } from "./skills/microscope.tsx"
import type { SkillsView, SkillSummary } from "./skills/salience/index.ts"
import { StudioHeader, type StripTab, type StripWorkspaceGroup } from "./studio-header.tsx"
import { StudioModal, type ModalScope } from "./studio-modal.tsx"

const SELECTED_PROJECT_KEY = "babastudio.selectedProject.v1"
const PROJECT_COOKIE = "baba_project"
const WARM_TASKS_KEY = "babastudio.warmTasks.v1"
const COLLAPSED_GROUPS_KEY = "babastudio.collapsedGroups.v1"

function loadCollapsedGroups(): ReadonlySet<string> {
  try {
    const raw = localStorage.getItem(COLLAPSED_GROUPS_KEY)
    if (!raw) {
      return new Set()
    }
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) {
      return new Set()
    }

    return new Set(parsed.filter((v): v is string => typeof v === "string" && v.length > 0))
  } catch {
    return new Set()
  }
}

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
  | { readonly kind: "new-workspace"; readonly initialQuery?: string }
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

function listSkillCapabilities(apiSkill?: ApiSkillSummary): readonly string[] {
  if (!apiSkill) {
    return []
  }
  const caps = apiSkill.capabilities
  const out: string[] = []
  if (caps["host.fs.read"]) {
    out.push("host.fs.read")
  }
  if (caps["host.fs.write"]) {
    out.push("host.fs.write")
  }
  if (caps["host.fs.watch"]) {
    out.push("host.fs.watch")
  }
  if (caps["host.exec"]) {
    out.push("host.exec")
  }
  if (caps["host.net"]) {
    out.push("host.net")
  }

  return out
}

function AboutRow({ label, value, mono = false }: { readonly label: string; readonly value: string; readonly mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-6 border-b border-border-subtle py-2.5 last:border-b-0">
      <span className="shrink-0 text-meta text-muted-foreground">{label}</span>
      <span className={cn("min-w-0 truncate text-right text-body text-foreground", mono && "font-mono text-meta")}>
        {value}
      </span>
    </div>
  )
}

function SkillSettingsPanel({
  skill,
  entry,
  apiSkill,
  hasSettings,
  port,
  projectSlug,
  resolvedDark,
}: {
  readonly skill: string
  readonly entry?: SkillEntry
  readonly apiSkill?: ApiSkillSummary
  readonly hasSettings: boolean
  readonly port: number
  readonly projectSlug?: string
  readonly resolvedDark: boolean
}) {
  const hostId = settingsHostIdFor(projectSlug)
  const query = projectSlug ? `&__project=${encodeURIComponent(projectSlug)}` : ""
  const src = `http://${encodeURIComponent(skill)}.${hostId}.localhost:${port}/?__view=settings${query}`

  if (hasSettings) {
    return (
      <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background">
        <iframe
          key={`${skill}:${projectSlug ?? "user"}`}
          title={`${skill} settings`}
          data-skill-settings-frame={skill}
          src={src}
          style={{ colorScheme: resolvedDark ? "dark" : "light" }}
          className="block h-full w-full flex-1 border-0 bg-background"
        />
      </div>
    )
  }

  const pw = entry?.promptware
  const title = entry?.title ?? skill
  const summary = apiSkill?.description || pw?.thesis || pw?.posture || entry?.description || ""
  const runtimeLabel = apiSkill
    ? apiSkill.hasUi
      ? `Task with UI (${apiSkill.mode})`
      : `Headless task (${apiSkill.mode})`
    : "Promptware only"
  const sourceLabel =
    apiSkill?.source === "global" || pw?.home ? "User (~)" : "Workspace"
  const caps = listSkillCapabilities(apiSkill)

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-background">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-5 py-7">
        <section aria-label="About skill" className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <h2 className="text-meta font-semibold text-muted-foreground">About</h2>
            {summary && <p className="text-body text-foreground/85">{summary}</p>}
          </div>

          <div className="border-t border-border-subtle">
            <AboutRow label="Name" value={title !== skill ? `${title} (${skill})` : skill} />
            {apiSkill?.version && <AboutRow label="Version" value={apiSkill.version} mono />}
            <AboutRow label="Runtime" value={runtimeLabel} />
            <AboutRow label="Source" value={sourceLabel} />
            {pw?.path && <AboutRow label="Path" value={pw.path} mono />}
            {pw && (
              <AboutRow
                label="Promptware"
                value={
                  pw.mapped
                    ? `Mapped · ${pw.budget.rootLines} root / ${pw.budget.gatedLines} gated lines`
                    : `Plain prose · ${pw.budget.rootLines} lines`
                }
              />
            )}
            {apiSkill?.bundleSha256 && (
              <AboutRow label="Bundle SHA-256" value={apiSkill.bundleSha256.slice(0, 16)} mono />
            )}
            {apiSkill && (
              <AboutRow
                label="Capabilities"
                value={caps.length > 0 ? caps.join(" · ") : "None declared"}
                mono={caps.length > 0}
              />
            )}
          </div>
        </section>

        <p className="text-meta text-subtle-foreground">
          This skill does not declare custom settings.
        </p>
      </div>
    </div>
  )
}

function routeKind(rawUrl: string): ParsedStudioRoute {
  const [pathname = "/", search = ""] = rawUrl.split("?")
  const parts = pathname.split("/").filter(Boolean)

  if (parts[0] === "workspaces" && parts[1] === "new") {
    const q = search ? new URLSearchParams(search).get("q") ?? undefined : undefined

    return { kind: "new-workspace", ...(q ? { initialQuery: q } : {}) }
  }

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
  const [collapsedGroups, setCollapsedGroups] = useState<ReadonlySet<string>>(() => loadCollapsedGroups())
  const [backgroundTaskId, setBackgroundTaskId] = useState<string | null>(null)
  const lastActiveTaskIdRef = useRef<string | null>(null)
  const lastFocusedTaskIdRef = useRef<string | null>(null)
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
    const to = rawTo || "/"

    if (`${location.pathname}${location.search}` !== to) {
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
      const next = `${location.pathname || "/"}${location.search || ""}`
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
      // Keep the active task or view open when browsing workspaces in the Start Menu; only normalize legacy /w/<slug>/ URLs.
      if (cur.kind === "root" && cur.projectSlug) {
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
        const existingLive = tasks.find((p) => p.taskId === opts.taskId && (p.runtime !== "closed" || p.open))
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
                (p.runtime !== "closed" || p.open) &&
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

        const [closeRes] = await Promise.all([
          api<{ ok?: boolean; saved?: boolean }>("/__api/close", {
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
        setTasks((cur) =>
          closeRes.saved
            ? cur.map((p) => (p.taskId === taskId ? { ...p, runtime: "closed", open: false, hasSave: true } : p))
            : cur.filter((p) => p.taskId !== taskId),
        )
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
                (p.runtime !== "closed" || p.open) &&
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
    } else if (parsedRoute.kind === "new-workspace") {
      document.title = "new workspace · babavoss"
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
      if (p.runtime !== "closed" || p.open || openingTasks.has(p.taskId) || warmIndex.has(p.taskId)) {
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
    try {
      localStorage.setItem(COLLAPSED_GROUPS_KEY, JSON.stringify([...collapsedGroups]))
    } catch {
      // Ignore storage errors
    }
  }, [collapsedGroups])

  useEffect(() => {
    if (!tasksLoaded) {
      return
    }
    const openIds = new Set(tasks.filter((p) => p.runtime !== "closed" || p.open).map((p) => p.taskId))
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

  const activeTask =
    parsedRoute.kind === "task" ? tasks.find((p) => p.taskId === parsedRoute.taskId) ?? null : null

  // Cross-workspace task strip: every open task across all workspaces, grouped by workspace in open order.
  const stripGroups = useMemo<readonly StripWorkspaceGroup[]>(() => {
    const warmIndex = new Map(warmTaskIds.map((id, i) => [id, i]))
    const titleBySkill = new Map((promptware?.skills ?? []).map((pw) => [pw.slug, pw.title]))
    const projectByPath = new Map(projects.map((proj) => [proj.path, proj]))
    const projectOrder = new Map(projects.map((proj, i) => [proj.path, i]))

    const live = tasks
      .filter((p) => p.runtime !== "closed" || p.open || openingTasks.has(p.taskId) || warmIndex.has(p.taskId))
      .sort((a, b) => {
        const ia = warmIndex.get(a.taskId) ?? 10_000
        const ib = warmIndex.get(b.taskId) ?? 10_000

        return ia !== ib ? ia - ib : a.taskId.localeCompare(b.taskId)
      })

    const grouped = new Map<string, { group: StripWorkspaceGroup; tabs: StripTab[]; order: number }>()
    for (const task of live) {
      const dir = task.projectDir || ""
      const proj = projectByPath.get(dir)
      const key = proj?.slug ?? (dir || "__global__")
      let bucket = grouped.get(key)
      if (!bucket) {
        const isCurrent = Boolean(proj && activeProject?.slug === proj.slug)
        const orphanWorktree = Boolean(proj?.isWorktree && proj.repoRoot)
        const name = proj
          ? orphanWorktree
            ? proj.repoRoot?.split("/").filter(Boolean).pop() || proj.name
            : proj.name
          : dir.split("/").filter(Boolean).pop() || "Workspace"
        bucket = {
          order: proj ? (projectOrder.get(proj.path) ?? 10_000) : 20_000,
          tabs: [],
          group: {
            key,
            projectDir: dir,
            ...(proj ? { projectSlug: proj.slug } : {}),
            name,
            icon: isCurrent ? (settings.workspaceIcon ?? proj?.icon) : proj?.icon,
            iconColor: isCurrent ? (settings.workspaceColor ?? proj?.iconColor) : proj?.iconColor,
            iconFgColor: isCurrent ? (settings.workspaceIconColor ?? proj?.iconFgColor) : proj?.iconFgColor,
            tabs: [],
          },
        }
        grouped.set(key, bucket)
      }
      bucket.tabs.push({ task, title: titleBySkill.get(task.skill) || task.skill })
    }

    return [...grouped.values()]
      .sort((a, b) => a.order - b.order || a.group.name.localeCompare(b.group.name))
      .map(({ group, tabs }) => ({ ...group, tabs }))
  }, [
    tasks,
    projects,
    activeProject?.slug,
    settings.workspaceIcon,
    settings.workspaceColor,
    settings.workspaceIconColor,
    promptware,
    openingTasks,
    warmTaskIds,
  ])

  const toggleStripGroup = useCallback(
    (groupKey: string) => {
      const collapsing = !collapsedGroups.has(groupKey)
      setCollapsedGroups((cur) => {
        const next = new Set(cur)
        if (next.has(groupKey)) {
          next.delete(groupKey)
        } else {
          next.add(groupKey)
        }

        return next
      })
      if (collapsing && parsedRoute.kind === "task") {
        const group = stripGroups.find((g) => g.key === groupKey)
        if (group?.tabs.some((t) => t.task.taskId === parsedRoute.taskId)) {
          navigate("/")
        }
      }
    },
    [collapsedGroups, parsedRoute, stripGroups, navigate],
  )

  // Auto-expand a workspace group only when focusing a different task inside it (never fighting manual collapse).
  useEffect(() => {
    const nextId = activeTask?.taskId ?? null
    if (!nextId || nextId === lastFocusedTaskIdRef.current) {
      lastFocusedTaskIdRef.current = nextId

      return
    }
    lastFocusedTaskIdRef.current = nextId
    const owner = stripGroups.find((g) => g.tabs.some((t) => t.task.taskId === nextId))
    if (owner) {
      setCollapsedGroups((cur) => {
        if (!cur.has(owner.key)) {
          return cur
        }
        const next = new Set(cur)
        next.delete(owner.key)

        return next
      })
    }
  }, [activeTask?.taskId, stripGroups])

  const modalScope: ModalScope | null =
    parsedRoute.kind === "root"
      ? { kind: "workspace", view: parsedRoute.place }
      : parsedRoute.kind === "skills" && !parsedRoute.skillSlug
        ? { kind: "workspace", view: "skills" }
        : parsedRoute.kind === "skill-audit"
          ? { kind: "skill", skillSlug: parsedRoute.skillSlug, view: "audit" }
          : parsedRoute.kind === "skill-settings"
            ? { kind: "skill", skillSlug: parsedRoute.skillSlug, view: "settings" }
            : parsedRoute.kind === "skills" && parsedRoute.skillSlug
              ? { kind: "skill", skillSlug: parsedRoute.skillSlug, view: "promptware" }
              : parsedRoute.kind === "new-workspace"
                ? { kind: "new-workspace" }
                : null

  const isModalRoute = modalScope !== null

  // Remember the active task behind shell modals and for toggling back from Desktop.
  useEffect(() => {
    if (parsedRoute.kind === "task") {
      setBackgroundTaskId(parsedRoute.taskId)
      lastActiveTaskIdRef.current = parsedRoute.taskId
    } else if (!isModalRoute) {
      setBackgroundTaskId(null)
    }
  }, [parsedRoute, isModalRoute])

  // Drop the background task reference if that task closes or disappears while a modal is open.
  useEffect(() => {
    if (!backgroundTaskId) {
      return
    }
    const stillOpen = tasks.some((t) => t.taskId === backgroundTaskId && t.runtime !== "closed")
    if (!stillOpen) {
      setBackgroundTaskId(null)
    }
  }, [backgroundTaskId, tasks])

  const closeModal = useCallback(() => {
    if (backgroundTaskId && tasks.some((t) => t.taskId === backgroundTaskId && t.runtime !== "closed")) {
      navigate(`/tasks/${encodeURIComponent(backgroundTaskId)}`)

      return
    }
    navigate("/")
  }, [backgroundTaskId, tasks, navigate])

  // Global Cmd/Ctrl+K shortcut opens or toggles the Skills Launcher modal (/skills).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault()
        const cur = routeKind(routeRef.current)
        if (cur.kind === "skills" && !cur.skillSlug) {
          closeModal()
        } else {
          navigate("/skills")
        }
      }
    }
    window.addEventListener("keydown", onKeyDown)

    return () => window.removeEventListener("keydown", onKeyDown)
  }, [closeModal, navigate])

  const visibleTaskId =
    parsedRoute.kind === "task"
      ? parsedRoute.taskId
      : isModalRoute
        ? backgroundTaskId
        : null

  const showBasePanel = !visibleTaskId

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

          <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
              {/* Base layer: Desktop wallpaper (default / behind modals) */}
              <section
                aria-hidden={!showBasePanel || undefined}
                inert={!showBasePanel || isModalRoute || undefined}
                className={cn(
                  "absolute inset-0 flex min-h-0 flex-col bg-background",
                  showBasePanel ? "visible z-10" : "pointer-events-none invisible z-0",
                )}
              >
                <DesktopWallpaper
                  onOpenLauncher={(projectSlug) => {
                    if (projectSlug && projectSlug !== activeProject?.slug) {
                      selectProject(projectSlug)
                    }
                    navigate("/skills")
                  }}
                />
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

              {/* Warm GPU-stacked cross-origin iframe panels for open tabs */}
              {warmTaskIds.map((pid) => {
                const task = tasks.find((p) => p.taskId === pid)
                const isTarget = visibleTaskId === pid
                const visible = isTarget && readyTaskIds.has(pid)

                if (!task) {
                  return null
                }

                return (
                  <section
                    key={pid}
                    role="tabpanel"
                    aria-hidden={!visible || undefined}
                    inert={!visible || isModalRoute || undefined}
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

              {/* Full-screen inset modal for all shell views (Skills Launcher, Audit, Settings, Permissions, Promptware, New Workspace) */}
              {modalScope && (
                <StudioModal
                  scope={modalScope}
                  onClose={closeModal}
                >
                  {modalScope.kind === "new-workspace" ? (
                    <div className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col px-5 py-6">
                      <ProjectPicker
                        key={parsedRoute.kind === "new-workspace" ? parsedRoute.initialQuery ?? "" : ""}
                        initialQuery={parsedRoute.kind === "new-workspace" ? parsedRoute.initialQuery ?? "" : ""}
                        existingProjects={projects}
                        autoFocus
                        canClose
                        fullHeight
                        onSelectExisting={(proj) => {
                          selectProject(proj.slug)
                          navigate("/skills")
                        }}
                        onAdded={(created) => {
                          selectProject(created.slug)
                          navigate("/skills")
                        }}
                        onClose={closeModal}
                      />
                    </div>
                  ) : modalScope.kind === "workspace" ? (
                    modalScope.view === "skills" ? (
                      <SkillsLauncher />
                    ) : modalScope.view === "permissions" ? (
                      <PermissionsPage />
                    ) : modalScope.view === "audit" ? (
                      <AuditPage />
                    ) : (
                      <SettingsPage />
                    )
                  ) : modalScope.view === "audit" ? (
                    <AuditPage skill={modalScope.skillSlug} />
                  ) : modalScope.view === "settings" ? (
                    <SkillSettingsPanel
                      skill={modalScope.skillSlug}
                      entry={skillEntries.find((e) => e.skill === modalScope.skillSlug)}
                      apiSkill={skills.find((s) => s.name === modalScope.skillSlug)}
                      hasSettings={Boolean(
                        skills.find((s) => s.name === modalScope.skillSlug)?.hasSettings,
                      )}
                      port={bootstrap.port}
                      projectSlug={activeProject?.slug}
                      resolvedDark={resolvedDark}
                    />
                  ) : (
                    <SkillsMicroscope />
                  )}
                </StudioModal>
              )}
            </div>

          <StudioHeader
            shellActive={parsedRoute.kind === "home"}
            groups={stripGroups}
            collapsedGroups={collapsedGroups}
            activeTaskId={activeTask?.taskId ?? null}
            onSelectShell={() => {
              if (parsedRoute.kind === "home") {
                const prevId = lastActiveTaskIdRef.current
                const prevTask = prevId
                  ? tasks.find((t) => t.taskId === prevId && (t.runtime !== "closed" || t.open))
                  : undefined
                if (prevTask) {
                  const owner = projects.find((p) => p.path === prevTask.projectDir)
                  if (owner && owner.slug !== activeProject?.slug) {
                    selectProject(owner.slug)
                  }
                  void prewarmAndFocus(prevTask.taskId)
                } else {
                  navigate("/skills")
                }

                return
              }
              setBackgroundTaskId(null)
              navigate("/")
            }}
            onToggleGroup={toggleStripGroup}
            onOpenWorkspace={(projectSlug) => {
              if (projectSlug) {
                selectProject(projectSlug)
              }
              navigate("/skills")
            }}
            onSelectTab={(taskId, projectSlug) => {
              if (parsedRoute.kind === "task" && parsedRoute.taskId === taskId) {
                navigate("/")

                return
              }
              if (projectSlug && projectSlug !== activeProject?.slug) {
                selectProject(projectSlug)
              }
              void prewarmAndFocus(taskId)
            }}
            onNewTab={(skillName, projectSlug) => {
              const targetSlug = projectSlug ?? activeProject?.slug
              void openSkillTask(skillName, targetSlug ? { projectSlug: targetSlug } : undefined)
            }}
            onShowInBabavoss={(skillName, projectSlug) => {
              if (projectSlug && projectSlug !== activeProject?.slug) {
                selectProject(projectSlug)
              }
              navigate(`/skills/${encodeURIComponent(skillName)}`)
            }}
            onClearSelection={() => {
              setBackgroundTaskId(null)
              if (parsedRoute.kind !== "home") {
                navigate("/")
              }
            }}
          />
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
          <div className="pointer-events-none fixed right-3.5 bottom-13 z-50 flex flex-col gap-1.5">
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
