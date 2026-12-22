// The shell of one workspace: its pages, warm GPU-stacked cross-origin task iframes, snapshots, and the task bar

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { CircleAlertIcon } from "lucide-react"
import {
  Alert,
  AlertTitle,
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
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
  ApiHeldCallsResponse,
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
  ApiSuspendWorkspaceResponse,
  ConfigLayer,
  LayeredSettingsSnapshot,
  TaskSnapshotMeta,
  StudioSettings,
  StudioSettingsPatch,
} from "../sdk/contracts/index.ts"
import { useAppearance } from "./appearance.ts"
import { AuditPage } from "./audit.tsx"
import { StudioContext, type StudioBootstrap } from "./context.tsx"
import { HeldCalls } from "./held-calls.tsx"
import { type HostEvent, useHostConnection } from "./host-connection.ts"
import { SettingsPage } from "./settings.tsx"
import type { SkillEntry } from "./skill-entry.ts"
import { SkillsMicroscope } from "./skills/microscope.tsx"
import type { SkillsView, SkillSummary } from "./skills/salience/index.ts"
import { TaskBar, type StripTab } from "./task-bar.tsx"
import { StudioPage, type PageScope } from "./studio-page.tsx"
import { placeLabel, placeOf, workspacePath } from "./workspaces.ts"

const warmTasksKey = (slug: string): string => `babastudio.warmTasks.v2.${slug}`
const lastTaskKey = (slug: string): string => `babastudio.lastTask.v1.${slug}`

function loadWarmTaskIds(slug: string): string[] {
  try {
    const raw = sessionStorage.getItem(warmTasksKey(slug))
    const parsed = raw ? (JSON.parse(raw) as unknown) : null

    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string" && id.length > 0) : []
  } catch {
    return []
  }
}

function loadLastTaskId(slug: string): string | null {
  try {
    return sessionStorage.getItem(lastTaskKey(slug))
  } catch {
    return null
  }
}

/** Every place below is written without the workspace segment: the shell adds and removes it at the address bar. */
type ParsedStudioRoute =
  | { readonly kind: "home" }
  | { readonly kind: "audit" }
  | { readonly kind: "skills"; readonly skillSlug: string }
  | { readonly kind: "skill-audit"; readonly skillSlug: string }
  | { readonly kind: "task"; readonly taskId: string }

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
                label="File access"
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

/** Whose settings an address asks for: the workspace's (`null` skill), one skill's, or none. */
function settingsScopeOf(address: string): { readonly skill: string | null } | null {
  const parts = address.split("?")[0]!.split("/").filter(Boolean)
  if (parts.length === 1 && parts[0] === "settings") {
    return { skill: null }
  }

  return parts.length === 3 && parts[0] === "skills" && parts[2] === "settings" ? { skill: decodeURIComponent(parts[1]!) } : null
}

function routeKind(rawUrl: string): ParsedStudioRoute {
  const [pathname = "/"] = rawUrl.split("?")
  const parts = pathname.split("/").filter(Boolean)

  if (parts[0] === "tasks" && parts[1]) {
    return { kind: "task", taskId: decodeURIComponent(parts[1]) }
  }
  if (parts[0] === "skills") {
    const skillSlug = parts[1] ? decodeURIComponent(parts[1]) : undefined
    if (skillSlug && parts[2] === "audit" && parts.length === 3) {
      return { kind: "skill-audit", skillSlug }
    }

    return skillSlug ? { kind: "skills", skillSlug } : { kind: "home" }
  }
  if (pathname === "/audit") {
    return { kind: "audit" }
  }

  return { kind: "home" }
}

export function Studio({
  bootstrap,
  initialWorkspace,
}: {
  readonly bootstrap: StudioBootstrap
  readonly initialWorkspace: ApiProjectSummary
}) {
  // One browser tab hosts one workspace. Moving to another one loads a new document, so the slug never changes here.
  const slug = initialWorkspace.slug
  const [workspace, setWorkspace] = useState(initialWorkspace)
  const [address, setAddress] = useState<string>(() => placeOf(slug, location.pathname))
  const settingsScope = settingsScopeOf(address)
  const settingsOpen = settingsScope !== null
  // Settings open over the page they were asked from, which stays as it was. On a fresh load that page is home.
  const [route, setRoute] = useState<string>(() => (settingsScope ? "/" : address))
  if (!settingsScope && route !== address) {
    setRoute(address)
  }
  const [skills, setSkills] = useState<readonly ApiSkillSummary[]>(() => bootstrap.initial?.skills ?? [])
  const [promptware, setPromptware] = useState<SkillsView | null>(() => bootstrap.initial?.promptware ?? null)
  const [tasks, setTasks] = useState<readonly ApiTaskSummary[]>(() => bootstrap.initial?.tasks ?? [])
  const [tasksLoaded, setTasksLoaded] = useState<boolean>(() => Boolean(bootstrap.initial?.tasks))
  const [status, setStatus] = useState<ApiStatusResponse | null>(() => bootstrap.initial?.status ?? null)
  const [held, setHeld] = useState<ApiHeldCallsResponse>(() => ({
    calls: bootstrap.initial?.heldCalls ?? [],
    elsewhere: bootstrap.initial?.callsElsewhere ?? 0,
  }))
  const heldCalls = held.calls
  const [settings, setSettings] = useState<StudioSettings>(
    () => bootstrap.initial?.layeredSettings?.effective ?? bootstrap.settings,
  )
  const [layeredSettings, setLayeredSettings] = useState<LayeredSettingsSnapshot | null>(
    () => bootstrap.initial?.layeredSettings ?? null,
  )
  const [warmTaskIds, setWarmTaskIds] = useState<string[]>(() => {
    const saved = loadWarmTaskIds(slug)
    const initial = routeKind(route)

    return initial.kind === "task" && !saved.includes(initial.taskId) ? [...saved, initial.taskId] : saved
  })
  const lastActiveTaskIdRef = useRef<string | null>(loadLastTaskId(slug))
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
  const [leaving, setLeaving] = useState<"asking" | "saving" | null>(null)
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
  const routeRef = useRef(route)
  routeRef.current = route
  const previewTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const localSettingsGuardUntilRef = useRef(0)
  const settingsEditSeqRef = useRef(0)
  const toastSeqRef = useRef(0)

  const resolvedDark = useAppearance(settings)

  const notify = useCallback((text: string) => {
    toastSeqRef.current += 1
    const id = toastSeqRef.current
    setToasts((cur) => [...cur, { id, text }])
    setTimeout(() => {
      setToasts((cur) => cur.filter((t) => t.id !== id))
    }, 2600)
  }, [])

  const onHostEventRef = useRef<(event: HostEvent) => void>(() => {})
  const { api, lostConnection, recoverFromHostRestart } = useHostConnection(
    bootstrap,
    {
      onOpen: () => {
        void api<ApiHeldCallsResponse>(`/__api/calls?project=${encodeURIComponent(slug)}`).then(
          (res) => res.calls && setHeld(res),
          () => {},
        )
      },
      onEvent: (event) => onHostEventRef.current(event),
    },
    slug,
  )

  /** `rawTo` is a place inside this workspace, such as "/skills/review". */
  const navigate = useCallback((rawTo: string, { replace = false }: { readonly replace?: boolean } = {}) => {
    const to = rawTo || "/"
    const url = workspacePath(slug, to)

    if (location.pathname !== url) {
      history[replace ? "replaceState" : "pushState"](null, "", url)
    }
    setAddress(to)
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
  }, [slug])

  useEffect(() => {
    const onPop = () => {
      const next = placeOf(slug, location.pathname)
      setAddress(next)
      const parsed = routeKind(next)
      if (parsed.kind === "task") {
        setWarmTaskIds((cur) => (cur.includes(parsed.taskId) ? cur : [...cur, parsed.taskId]))
      }
    }
    window.addEventListener("popstate", onPop)

    return () => window.removeEventListener("popstate", onPop)
  }, [slug])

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

  const parsedRoute = useMemo(() => routeKind(route), [route])

  const layeredSettingsRef = useRef<LayeredSettingsSnapshot | null>(null)
  layeredSettingsRef.current = layeredSettings

  const refreshCore = useCallback(async () => {
    try {
      const project = `project=${encodeURIComponent(slug)}`
      const [projectsRes, skillsRes, pwRes, tasksRes, statusRes, layeredRes] = await Promise.all([
        api<ApiProjectsResponse>(`/__api/projects?${project}`),
        api<ApiSkillsResponse>(`/__api/skills?${project}&scope=project`),
        api<SkillsView & { error?: unknown }>(`/__api/promptware?${project}&scope=project`),
        api<ApiTasksResponse>(`/__api/tasks?all=1&peek=1&${project}`),
        api<ApiStatusResponse>("/__api/status"),
        api<LayeredSettingsSnapshot>(`/__api/settings?${project}&layered=1`),
      ])
      if (!projectsRes?.projects?.[0]) {
        // This workspace was removed, so the same address now shows the picker.
        location.reload()

        return
      }
      setWorkspace(projectsRes.projects[0])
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
  }, [api, slug])

  const previewSettings = useCallback(
    (patch: StudioSettingsPatch) => {
      settingsEditSeqRef.current += 1
      localSettingsGuardUntilRef.current = Date.now() + 450
      setSettings((cur) => ({ ...cur, ...patch }))
      if (previewTimerRef.current) {
        clearTimeout(previewTimerRef.current)
      }
      previewTimerRef.current = setTimeout(() => {
        localSettingsGuardUntilRef.current = Date.now() + 450
        void api<StudioSettings>("/__api/settings/preview", {
          method: "POST",
          body: JSON.stringify({ ...patch, project: slug }),
        }).catch(() => {})
      }, 40)
    },
    [api],
  )

  const updateSettings = useCallback(
    async (
      patch: StudioSettingsPatch,
      opts: { readonly layer?: ConfigLayer; readonly resetKeys?: readonly string[] } = {},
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
      const saved = await api<LayeredSettingsSnapshot>("/__api/settings?layered=1", {
        method: "PATCH",
        body: JSON.stringify({
          ...patch,
          layer,
          project: slug,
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
    async (skill: string, opts: { taskId?: string; headless?: boolean } = {}) => {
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
            project: slug,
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
              projectDir: workspace.path,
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
    [api, navigate, notify, tasks, prewarmAndFocus, refreshCore, slug, waitForTaskReady, workspace.path],
  )

  const loadSnapshots = useCallback(
    async (taskId: string): Promise<readonly TaskSnapshotMeta[]> => {
      const query = `?project=${encodeURIComponent(slug)}`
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
      const res = await api<ApiSaveSnapshotResponse & { error?: { message: string } }>(
        `/__api/tasks/${encodeURIComponent(taskId)}/snapshots`,
        {
          method: "POST",
          body: JSON.stringify({
            ...(label ? { label } : {}),
            project: slug,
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
      const res = await api<ApiRestoreSnapshotResponse & { error?: { message: string } }>(
        `/__api/tasks/${encodeURIComponent(taskId)}/snapshots/${encodeURIComponent(snapshotId)}/restore`,
        {
          method: "POST",
          body: JSON.stringify({ project: slug }),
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
        await openSkillTask(res.skill, { taskId: res.taskId })
      } else {
        setLoadingTasks((cur) => new Set(cur).add(res.taskId))
      }
    },
    [api, loadSnapshots, notify, openSkillTask, refreshCore],
  )

  const deleteSnapshot = useCallback(
    async (taskId: string, snapshotId: string) => {
      const query = `?project=${encodeURIComponent(slug)}`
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
      const res = await api<ApiResetTaskResponse & { error?: { message: string } }>(
        `/__api/tasks/${encodeURIComponent(taskId)}/reset`,
        {
          method: "POST",
          body: JSON.stringify({ project: slug }),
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
      const currentRoute = routeKind(routeRef.current)
      const isViewingClosed = currentRoute.kind === "task" && currentRoute.taskId === taskId
      const candidates =
        isViewingClosed && closing
          ? tasks.filter(
              (p) =>
                p.taskId !== taskId &&
                p.skill === closing.skill &&
                (p.runtime !== "closed" || p.open) &&
                !closingTabIdsRef.current.has(p.taskId),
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
      const currentRoute = routeKind(routeRef.current)
      const isViewingDeleted = currentRoute.kind === "task" && currentRoute.taskId === taskId
      const candidates =
        isViewingDeleted && deleting
          ? tasks.filter(
              (p) =>
                p.taskId !== taskId &&
                p.skill === deleting.skill &&
                (p.runtime !== "closed" || p.open) &&
                !closingTabIdsRef.current.has(p.taskId),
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

  onHostEventRef.current = (msg) => {
    if (msg.type === "settings_changed") {
      if (Date.now() >= localSettingsGuardUntilRef.current) {
        void refreshCore()
      }
    } else if (msg.type === "calls_changed" && msg.payload) {
      setHeld(msg.payload as ApiHeldCallsResponse)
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
  }

  /** Saves every live task, then loads the picker in this tab. The tasks stay open for the next visit. */
  const leaveWorkspace = useCallback(async () => {
    setLeaving("saving")
    // If the host cannot save now, each task keeps its last save, which holds every acknowledged change.
    await api<ApiSuspendWorkspaceResponse>("/__api/suspend", {
      method: "POST",
      body: JSON.stringify({ project: slug }),
    }).catch(() => null)
    location.assign("/")
  }, [api, slug])

  // Unloading a task drops the host call it is waiting on; a headless task is not in this tab, so its call keeps waiting.
  const callsLostOnLeave = heldCalls.filter((call) =>
    tasks.some((task) => task.taskId === call.taskId && task.runtime === "browser"),
  ).length

  const requestLeave = () => {
    if (callsLostOnLeave > 0) {
      setLeaving("asking")
    } else {
      void leaveWorkspace()
    }
  }

  // Ensure initial /tasks/<id> route mounts warm frame
  useEffect(() => {
    const parsed = routeKind(route)
    if (parsed.kind === "task") {
      setWarmTaskIds((cur) => (cur.includes(parsed.taskId) ? cur : [...cur, parsed.taskId]))
    }
  }, [route])

  useEffect(() => {
    // The page arrives with this workspace's state, so the first read is only needed without it.
    if (!bootstrap.initial) {
      void refreshCore()
    }
  }, [bootstrap.initial, refreshCore])

  useEffect(() => {
    const scopeName = placeLabel(workspace)

    if (parsedRoute.kind === "task") {
      const p = tasks.find((x) => x.taskId === parsedRoute.taskId)
      document.title = p ? `${p.skill} · ${scopeName}` : `${parsedRoute.taskId} · ${scopeName}`
    } else if (parsedRoute.kind === "skill-audit") {
      document.title = `${parsedRoute.skillSlug} audit · ${scopeName}`
    } else if (parsedRoute.kind === "skills") {
      document.title = parsedRoute.skillSlug ? `${parsedRoute.skillSlug} · ${scopeName}` : `Skills · ${scopeName}`
    } else if (parsedRoute.kind === "audit") {
      document.title = `Audit · ${scopeName}`
    } else {
      document.title = scopeName
    }
  }, [parsedRoute, tasks, workspace])

  // One entry per workspace skill for the babavoss skill list: promptware, runtime facets, open and saved tabs
  const skillEntries = useMemo<SkillEntry[]>(() => {
    const skillMap = new Map(skills.map((s) => [s.name, s]))
    const pwMap = new Map<string, SkillSummary>((promptware?.skills ?? []).map((s) => [s.slug, s]))

    const warmIndex = new Map(warmTaskIds.map((id, i) => [id, i]))
    const openBySkill = new Map<string, ApiTaskSummary[]>()
    const savedBySkill = new Map<string, ApiTaskSummary[]>()
    for (const p of tasks) {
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
  }, [tasks, skills, promptware, warmTaskIds, openingTasks])

  useEffect(() => {
    try {
      sessionStorage.setItem(warmTasksKey(slug), JSON.stringify(warmTaskIds))
    } catch {
      // Ignore storage errors
    }
  }, [slug, warmTaskIds])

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
        void openSkillTask(matched.skill, { taskId: matched.taskId })
      }

      return
    }
    navigate("/")
  }, [tasksLoaded, parsedRoute, tasks, openingTasks, closingTabIds, openSkillTask, navigate])

  const activeTask =
    parsedRoute.kind === "task" ? tasks.find((p) => p.taskId === parsedRoute.taskId) ?? null : null

  // The task bar: every open task of this workspace, in the order they were opened here.
  const stripTabs = useMemo<readonly StripTab[]>(() => {
    const warmIndex = new Map(warmTaskIds.map((id, i) => [id, i]))
    const titleBySkill = new Map((promptware?.skills ?? []).map((pw) => [pw.slug, pw.title]))

    return tasks
      .filter((p) => p.runtime !== "closed" || p.open || openingTasks.has(p.taskId) || warmIndex.has(p.taskId))
      .sort((a, b) => {
        const ia = warmIndex.get(a.taskId) ?? 10_000
        const ib = warmIndex.get(b.taskId) ?? 10_000

        return ia !== ib ? ia - ib : a.taskId.localeCompare(b.taskId)
      })
      .map((task) => ({ task, title: titleBySkill.get(task.skill) || task.skill }))
  }, [tasks, promptware, openingTasks, warmTaskIds])

  // The shell page in view; null while a task is.
  const pageScope = useMemo<PageScope | null>(() => {
    switch (parsedRoute.kind) {
      case "task":
        return null
      case "audit":
        return { kind: "workspace", view: "audit" }
      case "skill-audit":
        return { kind: "skill", skillSlug: parsedRoute.skillSlug, view: "audit" }
      case "skills":
        return { kind: "skill", skillSlug: parsedRoute.skillSlug, view: "promptware" }
      default:
        return { kind: "workspace", view: "skills" }
    }
  }, [parsedRoute])

  // Remember the task last in view, for toggling back to it from home.
  useEffect(() => {
    if (parsedRoute.kind === "task") {
      lastActiveTaskIdRef.current = parsedRoute.taskId
      try {
        sessionStorage.setItem(lastTaskKey(slug), parsedRoute.taskId)
      } catch {
        // Ignore storage errors
      }
    }
  }, [parsedRoute, slug])

  /** Goes on with the skill's task that changed last, or starts its first one. */
  const continueSkill = useCallback(
    (entry: SkillEntry) => {
      const latest = [...entry.openTabs, ...entry.savedTabs].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
      void openSkillTask(entry.skill, latest ? { taskId: latest.taskId } : {})
    },
    [openSkillTask],
  )

  // Home and back: from home it returns to the task last in view, from anywhere else it goes home.
  const toggleHome = useCallback(() => {
    if (settingsOpen || routeKind(routeRef.current).kind !== "home") {
      navigate("/")

      return
    }
    const prevId = lastActiveTaskIdRef.current
    if (prevId && tasks.some((t) => t.taskId === prevId && (t.runtime !== "closed" || t.open))) {
      void prewarmAndFocus(prevId)
    }
  }, [navigate, prewarmAndFocus, settingsOpen, tasks])

  // Global Cmd/Ctrl+K toggles home.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault()
        toggleHome()
      }
    }
    window.addEventListener("keydown", onKeyDown)

    return () => window.removeEventListener("keydown", onKeyDown)
  }, [toggleHome])

  const settingsSkill = settingsScope?.skill ? skills.find((s) => s.name === settingsScope.skill) : undefined
  const settingsEntry = settingsScope?.skill ? skillEntries.find((e) => e.skill === settingsScope.skill) : undefined

  const visibleTaskId = parsedRoute.kind === "task" ? parsedRoute.taskId : null

  const showLoadingLine = parsedRoute.kind === "task" && loadingTasks.has(parsedRoute.taskId)

  const requestSaveSnapshot = useCallback((taskId: string) => {
    setSaveLabel("")
    setSaveDialogTaskId(taskId)
  }, [])

  const ctxValue = useMemo(
    () => ({
      bootstrap,
      route,
      navigate,
      workspace,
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
      heldCalls,
      settings,
      layeredSettings,
      resolvedDark,
      api,
      previewSettings,
      updateSettings,
      openSkillTask,
      continueSkill,
      loadSnapshots,
      requestSaveSnapshot,
      saveSnapshot,
      restoreSnapshot,
      deleteSnapshot,
      resetTask,
      closeTask,
      deleteTask,
      reloadTask,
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
      workspace,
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
      heldCalls,
      settings,
      layeredSettings,
      resolvedDark,
      api,
      previewSettings,
      updateSettings,
      openSkillTask,
      continueSkill,
      loadSnapshots,
      requestSaveSnapshot,
      saveSnapshot,
      restoreSnapshot,
      deleteSnapshot,
      resetTask,
      closeTask,
      deleteTask,
      reloadTask,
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

          {(lostConnection || heldCalls.length > 0) && (
            <div className="pointer-events-none absolute inset-x-0 top-0 z-30 flex flex-col items-center gap-2 p-2 *:pointer-events-auto *:max-w-xl">
              {lostConnection && (
                <Alert className="w-auto shadow-md">
                  <CircleAlertIcon />
                  <AlertTitle>Reconnecting</AlertTitle>
                </Alert>
              )}
              <HeldCalls calls={heldCalls} />
            </div>
          )}

          <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
              {/* Skills (home), audit, and one skill's views are pages of their own; settings open over them */}
              {pageScope && (
                <section className="absolute inset-0 z-10 flex min-h-0 flex-col bg-background">
                  <StudioPage
                    scope={pageScope}
                    exiting={leaving === "saving"}
                    callsElsewhere={held.elsewhere ?? 0}
                    onExit={requestLeave}
                  >
                    {pageScope.view === "audit" ? (
                      <AuditPage key={pageScope.kind} skill={pageScope.kind === "skill" ? pageScope.skillSlug : undefined} />
                    ) : (
                      <SkillsMicroscope />
                    )}
                  </StudioPage>
                </section>
              )}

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

          <TaskBar
            homeActive={parsedRoute.kind === "home"}
            tabs={stripTabs}
            activeTaskId={activeTask?.taskId ?? null}
            workspace={workspace}
            callsElsewhere={held.elsewhere ?? 0}
            onSelectHome={() => navigate("/")}
            onSelectTab={(taskId) => {
              if (parsedRoute.kind === "task" && parsedRoute.taskId === taskId) {
                navigate("/")

                return
              }
              void prewarmAndFocus(taskId)
            }}
            onNewTab={(skillName) => void openSkillTask(skillName)}
            onShowSkill={(skillName) => navigate(`/skills/${encodeURIComponent(skillName)}`)}
            onExit={requestLeave}
          />
        </main>

        {settingsScope && (
          <Dialog open onOpenChange={(open) => !open && navigate(route, { replace: true })}>
            <DialogContent
              data-slot="settings-dialog"
              aria-describedby={undefined}
              className="flex h-[min(42rem,calc(100dvh-4rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl"
            >
              <DialogHeader className="h-11 shrink-0 justify-center px-5">
                <DialogTitle>{settingsScope.skill ? `${settingsEntry?.title ?? settingsScope.skill} settings` : "Settings"}</DialogTitle>
              </DialogHeader>
              {settingsScope.skill ? (
                <SkillSettingsPanel
                  skill={settingsScope.skill}
                  entry={settingsEntry}
                  apiSkill={settingsSkill}
                  hasSettings={Boolean(settingsSkill?.hasSettings)}
                  port={bootstrap.port}
                  projectSlug={slug}
                  resolvedDark={resolvedDark}
                />
              ) : (
                <SettingsPage />
              )}
            </DialogContent>
          </Dialog>
        )}

        <Dialog open={leaving === "asking"} onOpenChange={(open) => !open && setLeaving(null)}>
          <DialogContent className="max-w-sm p-4" data-slot="leave-dialog">
            <DialogHeader>
              <DialogTitle className="text-body font-semibold">
                {callsLostOnLeave === 1 ? "A call is waiting for you" : `${callsLostOnLeave} calls are waiting for you`}
              </DialogTitle>
              <DialogDescription>
                Leaving {placeLabel(workspace)} unloads its tasks, and a call waiting in one of them fails.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button size="sm" variant="ghost" onClick={() => setLeaving(null)}>
                Stay
              </Button>
              <Button size="sm" onClick={() => void leaveWorkspace()}>
                Leave anyway
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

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
