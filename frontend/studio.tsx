// The shell of one home: its pages, warm GPU-stacked cross-origin baba iframes, and the baba bar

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
} from "babavoss/ui"
import type {
  ApiOpenBabaResponse,
  ApiBabasResponse,
  ApiUndoResetResponse,
  ApiBabaSummary,
  ApiHeldCallsResponse,
  ApiHomesResponse,
  ApiHomeSummary,
  ApiResetBabaResponse,
  ApiRestartResponse,
  ApiServiceActionResponse,
  ApiSkillsResponse,
  ApiSkillSummary,
  ApiStatusResponse,
  ApiSuspendHomeResponse,
  ConfigLayer,
  LayeredSettingsSnapshot,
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
import { BabaBar, type StripTab } from "./baba-bar.tsx"
import { StudioPage, type PageScope } from "./studio-page.tsx"
import { placeLabel, placeOf, homePath } from "./homes.ts"

const warmBabasKey = (slug: string): string => `babastudio.warmBabas.v2.${slug}`
const lastBabaKey = (slug: string): string => `babastudio.lastBaba.v1.${slug}`

function loadWarmBabaIds(slug: string): string[] {
  try {
    const raw = sessionStorage.getItem(warmBabasKey(slug))
    const parsed = raw ? (JSON.parse(raw) as unknown) : null

    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string" && id.length > 0) : []
  } catch {
    return []
  }
}

function loadLastBabaId(slug: string): string | null {
  try {
    return sessionStorage.getItem(lastBabaKey(slug))
  } catch {
    return null
  }
}

/** Every place below is written without the home segment: the shell adds and removes it at the address bar. */
type ParsedStudioRoute =
  | { readonly kind: "home" }
  | { readonly kind: "audit" }
  | { readonly kind: "skills"; readonly skillSlug: string }
  | { readonly kind: "skill-audit"; readonly skillSlug: string }
  | { readonly kind: "baba"; readonly babaId: string }

function settingsHostIdFor(homeSlug?: string): string {
  if (!homeSlug) {
    return "baba-settings"
  }
  const clean = homeSlug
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
  homeSlug,
  resolvedDark,
}: {
  readonly skill: string
  readonly entry?: SkillEntry
  readonly apiSkill?: ApiSkillSummary
  readonly hasSettings: boolean
  readonly port: number
  readonly homeSlug?: string
  readonly resolvedDark: boolean
}) {
  const hostId = settingsHostIdFor(homeSlug)
  const query = homeSlug ? `&__home=${encodeURIComponent(homeSlug)}` : ""
  const src = `http://${encodeURIComponent(skill)}.${hostId}.localhost:${port}/?__view=settings${query}`

  if (hasSettings) {
    return (
      <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background">
        <iframe
          key={`${skill}:${homeSlug ?? "user"}`}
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
      ? `Baba with UI (${apiSkill.mode})`
      : `Headless baba (${apiSkill.mode})`
    : "Promptware only"
  const sourceLabel =
    apiSkill?.source === "global" || pw?.userHome ? "User (~)" : "Home"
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

/** Whose settings an address asks for: the home's (`null` skill), one skill's, or none. */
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

  if (parts[0] === "babas" && parts[1]) {
    return { kind: "baba", babaId: decodeURIComponent(parts[1]) }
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
  initialHome,
}: {
  readonly bootstrap: StudioBootstrap
  readonly initialHome: ApiHomeSummary
}) {
  // One browser tab hosts one home. Moving to another one loads a new document, so the slug never changes here.
  const slug = initialHome.slug
  const [home, setHome] = useState(initialHome)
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
  const [babas, setBabas] = useState<readonly ApiBabaSummary[]>(() => bootstrap.initial?.babas ?? [])
  const [babasLoaded, setBabasLoaded] = useState<boolean>(() => Boolean(bootstrap.initial?.babas))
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
  const [warmBabaIds, setWarmBabaIds] = useState<string[]>(() => {
    const saved = loadWarmBabaIds(slug)
    const initial = routeKind(route)

    return initial.kind === "baba" && !saved.includes(initial.babaId) ? [...saved, initial.babaId] : saved
  })
  const lastActiveBabaIdRef = useRef<string | null>(loadLastBabaId(slug))
  const [readyBabaIds, setReadyBabaIds] = useState<ReadonlySet<string>>(() => new Set())
  const [pendingTabIds, setPendingTabIds] = useState<ReadonlySet<string>>(() => new Set())
  const [closingTabIds, setClosingTabIds] = useState<ReadonlySet<string>>(() => new Set())
  const [openingSkills, setOpeningSkills] = useState<ReadonlySet<string>>(() => new Set())
  const [loadingBabas, setLoadingBabas] = useState<ReadonlySet<string>>(() => new Set())
  const [openingBabas, setOpeningBabas] = useState<ReadonlySet<string>>(() => new Set())
  const [unreadBabas, setUnreadBabas] = useState<ReadonlySet<string>>(() => new Set())
  const [leaving, setLeaving] = useState<"asking" | "saving" | null>(null)
  const [toasts, setToasts] = useState<Array<{ id: number; text: string }>>([])

  const rewarmedBabasRef = useRef<Set<string>>(new Set())
  const warmBabaIdsRef = useRef(warmBabaIds)
  warmBabaIdsRef.current = warmBabaIds
  const readyBabaIdsRef = useRef(readyBabaIds)
  readyBabaIdsRef.current = readyBabaIds
  const closingTabIdsRef = useRef(closingTabIds)
  closingTabIdsRef.current = closingTabIds
  const readyWaitersRef = useRef<Map<string, Array<() => void>>>(new Map())
  const loadFallbackTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())

  const babaGensRef = useRef<Map<string, number>>(new Map())
  const babaGensSeededRef = useRef(false)
  if (!babaGensSeededRef.current) {
    babaGensSeededRef.current = true
    for (const p of bootstrap.initial?.babas ?? []) {
      babaGensRef.current.set(p.babaId, p.gen)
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
        void api<ApiHeldCallsResponse>(`/__api/calls?home=${encodeURIComponent(slug)}`).then(
          (res) => res.calls && setHeld(res),
          () => {},
        )
      },
      onEvent: (event) => onHostEventRef.current(event),
    },
    slug,
  )

  /** `rawTo` is a place inside this home, such as "/skills/review". */
  const navigate = useCallback((rawTo: string, { replace = false }: { readonly replace?: boolean } = {}) => {
    const to = rawTo || "/"
    const url = homePath(slug, to)

    if (location.pathname !== url) {
      history[replace ? "replaceState" : "pushState"](null, "", url)
    }
    setAddress(to)
    const parsed = routeKind(to)
    if (parsed.kind === "baba") {
      setUnreadBabas((cur) => {
        if (!cur.has(parsed.babaId)) {
          return cur
        }
        const next = new Set(cur)
        next.delete(parsed.babaId)

        return next
      })
      setWarmBabaIds((cur) => (cur.includes(parsed.babaId) ? cur : [...cur, parsed.babaId]))
    }
  }, [slug])

  useEffect(() => {
    const onPop = () => {
      const next = placeOf(slug, location.pathname)
      setAddress(next)
      const parsed = routeKind(next)
      if (parsed.kind === "baba") {
        setWarmBabaIds((cur) => (cur.includes(parsed.babaId) ? cur : [...cur, parsed.babaId]))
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
      const home = `home=${encodeURIComponent(slug)}`
      const [homesRes, skillsRes, pwRes, babasRes, statusRes, layeredRes] = await Promise.all([
        api<ApiHomesResponse>(`/__api/homes?${home}`),
        api<ApiSkillsResponse>(`/__api/skills?${home}&scope=home`),
        api<SkillsView & { error?: unknown }>(`/__api/promptware?${home}&scope=home`),
        api<ApiBabasResponse>(`/__api/babas?all=1&peek=1&${home}`),
        api<ApiStatusResponse>("/__api/status"),
        api<LayeredSettingsSnapshot>(`/__api/settings?${home}&layered=1`),
      ])
      if (!homesRes?.homes?.[0]) {
        // This home was removed, so the same address now shows the picker.
        location.reload()

        return
      }
      setHome(homesRes.homes[0])
      const nextBabas = babasRes.babas ?? []
      const parsed = routeKind(routeRef.current)
      const focusedId = parsed.kind === "baba" ? parsed.babaId : null

      for (const p of nextBabas) {
        const prev = babaGensRef.current.get(p.babaId)

        if (prev !== undefined && p.gen > prev && p.runtime !== "closed" && p.babaId !== focusedId) {
          setUnreadBabas((cur) => new Set(cur).add(p.babaId))
        }
        babaGensRef.current.set(p.babaId, p.gen)
      }

      if (Array.isArray(skillsRes?.skills)) {
        setSkills(skillsRes.skills)
      }
      if (pwRes && typeof pwRes === "object" && !("error" in pwRes) && Array.isArray(pwRes.skills)) {
        setPromptware(pwRes)
      }
      if (Array.isArray(babasRes?.babas)) {
        setBabas(nextBabas)
        setBabasLoaded(true)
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
          body: JSON.stringify({ ...patch, home: slug }),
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
          const projHas = snap?.layers.home && Object.prototype.hasOwnProperty.call(snap.layers.home, k)
          const localHas = snap?.layers.local && Object.prototype.hasOwnProperty.call(snap.layers.local, k)
          const shadowed =
            (layer === "user" && (projHas || localHas)) ||
            (layer === "home" && localHas)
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
          home: slug,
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

  const clearFallbackTimer = useCallback((babaId: string) => {
    const timer = loadFallbackTimersRef.current.get(babaId)
    if (timer !== undefined) {
      clearTimeout(timer)
      loadFallbackTimersRef.current.delete(babaId)
    }
  }, [])

  const resolveReadyWaiters = useCallback((babaId: string) => {
    const waiters = readyWaitersRef.current.get(babaId)
    if (!waiters) {
      return
    }
    readyWaitersRef.current.delete(babaId)
    for (const done of waiters) {
      done()
    }
  }, [])

  const markBabaReady = useCallback(
    (babaId: string) => {
      clearFallbackTimer(babaId)
      setReadyBabaIds((cur) => {
        if (cur.has(babaId)) {
          return cur
        }
        const next = new Set(cur)
        next.add(babaId)

        return next
      })
      setLoadingBabas((cur) => {
        if (!cur.has(babaId)) {
          return cur
        }
        const next = new Set(cur)
        next.delete(babaId)

        return next
      })
      resolveReadyWaiters(babaId)
    },
    [clearFallbackTimer, resolveReadyWaiters],
  )

  const waitForBabaReady = useCallback(
    (babaId: string, timeoutMs = 2_500): Promise<void> => {
      if (readyBabaIdsRef.current.has(babaId)) {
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
          markBabaReady(babaId)
          finish()
        }, timeoutMs)
        const list = readyWaitersRef.current.get(babaId) ?? []
        list.push(finish)
        readyWaitersRef.current.set(babaId, list)
      })
    },
    [markBabaReady],
  )

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      const originAllowed =
        ev.origin === location.origin || ev.origin.endsWith(`.localhost:${bootstrap.port}`)
      if (!originAllowed || !ev.data || typeof ev.data !== "object") {
        return
      }
      // Older bundles announce themselves as `baba:task:ready` or `baba:page:ready`.
      const msg = ev.data as { type?: unknown; babaId?: unknown; taskId?: unknown; pageId?: unknown }
      const readyId = msg.type === "baba:ready" ? msg.babaId : msg.type === "baba:task:ready" ? msg.taskId : msg.type === "baba:page:ready" ? msg.pageId : undefined
      if (typeof readyId === "string" && readyId.length > 0) {
        markBabaReady(readyId)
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
  }, [bootstrap.port, markBabaReady])

  const prewarmAndFocus = useCallback(
    async (babaId: string) => {
      if (warmBabaIdsRef.current.includes(babaId) && readyBabaIdsRef.current.has(babaId)) {
        setUnreadBabas((cur) => {
          if (!cur.has(babaId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(babaId)

          return next
        })
        navigate(`/babas/${encodeURIComponent(babaId)}`)

        return
      }

      setPendingTabIds((cur) => new Set(cur).add(babaId))
      setWarmBabaIds((cur) => (cur.includes(babaId) ? cur : [...cur, babaId]))
      try {
        await waitForBabaReady(babaId)
      } finally {
        setPendingTabIds((cur) => {
          if (!cur.has(babaId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(babaId)

          return next
        })
      }
      setUnreadBabas((cur) => {
        if (!cur.has(babaId)) {
          return cur
        }
        const next = new Set(cur)
        next.delete(babaId)

        return next
      })
      navigate(`/babas/${encodeURIComponent(babaId)}`)
    },
    [navigate, waitForBabaReady],
  )

  const openSkillBaba = useCallback(
    async (skill: string, opts: { babaId?: string; headless?: boolean } = {}) => {
      if (!opts.headless && opts.babaId) {
        const existingLive = babas.find((p) => p.babaId === opts.babaId && (p.runtime !== "closed" || p.open))
        if (existingLive) {
          await prewarmAndFocus(existingLive.babaId)

          return
        }
      }

      if (!opts.headless) {
        if (opts.babaId) {
          setPendingTabIds((cur) => new Set(cur).add(opts.babaId!))
        } else {
          setOpeningSkills((cur) => new Set(cur).add(skill))
        }
      }

      let openedBabaId: string | null = null
      try {
        const res = await api<ApiOpenBabaResponse & { error?: { message: string } }>("/__api/open", {
          method: "POST",
          body: JSON.stringify({
            skill,
            ...(opts.babaId ? { babaId: opts.babaId } : {}),
            ...(opts.headless ? { headless: true } : {}),
            home: slug,
          }),
        })
        if (res.error) {
          notify(res.error.message)

          return
        }

        if (opts.headless) {
          await refreshCore()
          notify(`Opened headless ${res.babaId} (${res.skill})`)

          return
        }

        openedBabaId = res.babaId
        const nowIso = new Date().toISOString()

        setBabas((cur) => {
          const existing = cur.find((p) => p.babaId === res.babaId)
          if (existing) {
            return cur.map((p) =>
              p.babaId === res.babaId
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
              babaId: res.babaId,
              skill: res.skill,
              homeDir: home.path,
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
        setOpeningBabas((cur) => new Set(cur).add(res.babaId))
        setWarmBabaIds((cur) => (cur.includes(res.babaId) ? cur : [...cur, res.babaId]))
        setLoadingBabas((cur) => new Set(cur).add(res.babaId))
        void refreshCore()

        window.setTimeout(() => {
          setOpeningBabas((cur) => {
            if (!cur.has(res.babaId)) {
              return cur
            }
            const next = new Set(cur)
            next.delete(res.babaId)

            return next
          })
        }, 4_000)

        await waitForBabaReady(res.babaId)
        setUnreadBabas((cur) => {
          if (!cur.has(res.babaId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(res.babaId)

          return next
        })
        navigate(`/babas/${encodeURIComponent(res.babaId)}`)
      } finally {
        if (!opts.headless) {
          if (opts.babaId) {
            setPendingTabIds((cur) => {
              if (!cur.has(opts.babaId!)) {
                return cur
              }
              const next = new Set(cur)
              next.delete(opts.babaId!)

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
        if (openedBabaId && !opts.headless) {
          setPendingTabIds((cur) => {
            if (!cur.has(openedBabaId!)) {
              return cur
            }
            const next = new Set(cur)
            next.delete(openedBabaId!)

            return next
          })
        }
      }
    },
    [api, navigate, notify, babas, prewarmAndFocus, refreshCore, slug, waitForBabaReady, home.path],
  )

  const resetBaba = useCallback(
    async (babaId: string) => {
      const res = await api<ApiResetBabaResponse & { error?: { message: string } }>(
        `/__api/babas/${encodeURIComponent(babaId)}/reset`,
        {
          method: "POST",
          body: JSON.stringify({ home: slug }),
        },
      )
      if (res?.error) {
        notify(res.error.message)

        return
      }
      notify(res.canUndo ? `Reset ${res.babaId}. Undo is in its menu` : `Reset ${res.babaId}`)
      await refreshCore()
      const parsed = routeKind(routeRef.current)
      if (parsed.kind === "baba" && parsed.babaId === res.babaId) {
        setLoadingBabas((cur) => new Set(cur).add(res.babaId))
      }
    },
    [api, notify, refreshCore],
  )

  const undoReset = useCallback(
    async (babaId: string) => {
      const res = await api<ApiUndoResetResponse & { error?: { message: string } }>(
        `/__api/babas/${encodeURIComponent(babaId)}/undo`,
        {
          method: "POST",
          body: JSON.stringify({ home: slug }),
        },
      )
      if (res?.error) {
        notify(res.error.message)

        return
      }
      notify(res.canUndo ? `Undid the reset of ${res.babaId}. Undo again returns to the newer work` : `Undid the reset of ${res.babaId}`)
      await refreshCore()
      const parsed = routeKind(routeRef.current)
      if (parsed.kind === "baba" && parsed.babaId === res.babaId) {
        setLoadingBabas((cur) => new Set(cur).add(res.babaId))
      }
    },
    [api, notify, refreshCore],
  )

  const closeBaba = useCallback(
    async (babaId: string) => {
      if (closingTabIdsRef.current.has(babaId)) {
        return
      }
      setClosingTabIds((cur) => new Set(cur).add(babaId))

      const closing = babas.find((p) => p.babaId === babaId)
      const currentRoute = routeKind(routeRef.current)
      const isViewingClosed = currentRoute.kind === "baba" && currentRoute.babaId === babaId
      const candidates =
        isViewingClosed && closing
          ? babas.filter(
              (p) =>
                p.babaId !== babaId &&
                p.skill === closing.skill &&
                (p.runtime !== "closed" || p.open) &&
                !closingTabIdsRef.current.has(p.babaId),
            )
          : []
      const sibling =
        candidates.find((p) => warmBabaIdsRef.current.includes(p.babaId) && readyBabaIdsRef.current.has(p.babaId)) ??
        candidates[0]

      try {
        const siblingWarm =
          sibling && !readyBabaIdsRef.current.has(sibling.babaId)
            ? (() => {
                setWarmBabaIds((cur) => (cur.includes(sibling.babaId) ? cur : [...cur, sibling.babaId]))

                return waitForBabaReady(sibling.babaId)
              })()
            : Promise.resolve()

        const [closeRes] = await Promise.all([
          api<{ ok?: boolean; saved?: boolean }>("/__api/close", {
            method: "POST",
            body: JSON.stringify({ babaId }),
          }),
          siblingWarm,
        ])

        const nowRoute = routeKind(routeRef.current)
        if (nowRoute.kind === "baba" && nowRoute.babaId === babaId) {
          navigate(sibling ? `/babas/${encodeURIComponent(sibling.babaId)}` : "/")
        }
        clearFallbackTimer(babaId)
        resolveReadyWaiters(babaId)
        setBabas((cur) =>
          closeRes.saved
            ? cur.map((p) => (p.babaId === babaId ? { ...p, runtime: "closed", open: false, hasSave: true } : p))
            : cur.filter((p) => p.babaId !== babaId),
        )
        setWarmBabaIds((cur) => cur.filter((id) => id !== babaId))
        setReadyBabaIds((cur) => {
          if (!cur.has(babaId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(babaId)

          return next
        })
        setOpeningBabas((cur) => {
          if (!cur.has(babaId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(babaId)

          return next
        })
        setLoadingBabas((cur) => {
          if (!cur.has(babaId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(babaId)

          return next
        })
        void refreshCore()
      } finally {
        setClosingTabIds((cur) => {
          if (!cur.has(babaId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(babaId)

          return next
        })
      }
    },
    [api, clearFallbackTimer, navigate, babas, refreshCore, resolveReadyWaiters, waitForBabaReady],
  )

  const deleteBaba = useCallback(
    async (babaId: string) => {
      if (closingTabIdsRef.current.has(babaId)) {
        return
      }
      setClosingTabIds((cur) => new Set(cur).add(babaId))

      const deleting = babas.find((p) => p.babaId === babaId)
      const currentRoute = routeKind(routeRef.current)
      const isViewingDeleted = currentRoute.kind === "baba" && currentRoute.babaId === babaId
      const candidates =
        isViewingDeleted && deleting
          ? babas.filter(
              (p) =>
                p.babaId !== babaId &&
                p.skill === deleting.skill &&
                (p.runtime !== "closed" || p.open) &&
                !closingTabIdsRef.current.has(p.babaId),
            )
          : []
      const sibling =
        candidates.find((p) => warmBabaIdsRef.current.includes(p.babaId) && readyBabaIdsRef.current.has(p.babaId)) ??
        candidates[0]

      try {
        const siblingWarm =
          sibling && !readyBabaIdsRef.current.has(sibling.babaId)
            ? (() => {
                setWarmBabaIds((cur) => (cur.includes(sibling.babaId) ? cur : [...cur, sibling.babaId]))

                return waitForBabaReady(sibling.babaId)
              })()
            : Promise.resolve()

        await Promise.all([
          api(`/__api/babas/${encodeURIComponent(babaId)}`, { method: "DELETE" }),
          siblingWarm,
        ])

        const nowRoute = routeKind(routeRef.current)
        if (nowRoute.kind === "baba" && nowRoute.babaId === babaId) {
          navigate(sibling ? `/babas/${encodeURIComponent(sibling.babaId)}` : "/")
        }
        clearFallbackTimer(babaId)
        resolveReadyWaiters(babaId)
        setBabas((cur) => cur.filter((p) => p.babaId !== babaId))
        setWarmBabaIds((cur) => cur.filter((id) => id !== babaId))
        setReadyBabaIds((cur) => {
          if (!cur.has(babaId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(babaId)

          return next
        })
        setOpeningBabas((cur) => {
          if (!cur.has(babaId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(babaId)

          return next
        })
        setLoadingBabas((cur) => {
          if (!cur.has(babaId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(babaId)

          return next
        })
        notify(`Deleted saved baba ${babaId}`)
        void refreshCore()
      } finally {
        setClosingTabIds((cur) => {
          if (!cur.has(babaId)) {
            return cur
          }
          const next = new Set(cur)
          next.delete(babaId)

          return next
        })
      }
    },
    [api, clearFallbackTimer, navigate, notify, babas, refreshCore, resolveReadyWaiters, waitForBabaReady],
  )

  const reloadBaba = useCallback(
    async (babaId: string) => {
      setLoadingBabas((cur) => new Set(cur).add(babaId))
      const res = await api<{ ok?: boolean; skill?: string; error?: { message: string } }>("/__api/reload", {
        method: "POST",
        body: JSON.stringify({ babaId }),
      })
      if (res.error) {
        setLoadingBabas((cur) => {
          const next = new Set(cur)
          next.delete(babaId)

          return next
        })
        notify(res.error.message)
      } else {
        notify(`Reloaded ${res.skill ?? babaId}`)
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
    } else if (msg.type === "baba_reloaded" && msg.payload) {
      const info = msg.payload as { babaId: string; skill: string }
      setLoadingBabas((cur) => {
        const next = new Set(cur)
        next.delete(info.babaId)

        return next
      })
      notify(`Live reloaded ${info.skill} (${info.babaId})`)
      void refreshCore()
    } else if (msg.type !== "audit_event") {
      void refreshCore()
    }
  }

  /** Saves every live baba, then loads the picker in this tab. The babas stay open for the next visit. */
  const leaveHome = useCallback(async () => {
    setLeaving("saving")
    // If the host cannot save now, each baba keeps its last save, which holds every acknowledged change.
    await api<ApiSuspendHomeResponse>("/__api/suspend", {
      method: "POST",
      body: JSON.stringify({ home: slug }),
    }).catch(() => null)
    location.assign("/")
  }, [api, slug])

  // Unloading a baba drops the host call it is waiting on; a headless baba is not in this tab, so its call keeps waiting.
  const callsLostOnLeave = heldCalls.filter((call) =>
    babas.some((baba) => baba.babaId === call.babaId && baba.runtime === "browser"),
  ).length

  const requestLeave = () => {
    if (callsLostOnLeave > 0) {
      setLeaving("asking")
    } else {
      void leaveHome()
    }
  }

  // Ensure initial /babas/<id> route mounts warm frame
  useEffect(() => {
    const parsed = routeKind(route)
    if (parsed.kind === "baba") {
      setWarmBabaIds((cur) => (cur.includes(parsed.babaId) ? cur : [...cur, parsed.babaId]))
    }
  }, [route])

  useEffect(() => {
    // The page arrives with this home's state, so the first read is only needed without it.
    if (!bootstrap.initial) {
      void refreshCore()
    }
  }, [bootstrap.initial, refreshCore])

  useEffect(() => {
    const scopeName = placeLabel(home)

    if (parsedRoute.kind === "baba") {
      const p = babas.find((x) => x.babaId === parsedRoute.babaId)
      document.title = p ? `${p.skill} · ${scopeName}` : `${parsedRoute.babaId} · ${scopeName}`
    } else if (parsedRoute.kind === "skill-audit") {
      document.title = `${parsedRoute.skillSlug} audit · ${scopeName}`
    } else if (parsedRoute.kind === "skills") {
      document.title = parsedRoute.skillSlug ? `${parsedRoute.skillSlug} · ${scopeName}` : `Skills · ${scopeName}`
    } else if (parsedRoute.kind === "audit") {
      document.title = `Audit · ${scopeName}`
    } else {
      document.title = scopeName
    }
  }, [parsedRoute, babas, home])

  // One entry per home skill for the babavoss skill list: promptware, runtime facets, open and saved tabs
  const skillEntries = useMemo<SkillEntry[]>(() => {
    const skillMap = new Map(skills.map((s) => [s.name, s]))
    const pwMap = new Map<string, SkillSummary>((promptware?.skills ?? []).map((s) => [s.slug, s]))

    const warmIndex = new Map(warmBabaIds.map((id, i) => [id, i]))
    const openBySkill = new Map<string, ApiBabaSummary[]>()
    const savedBySkill = new Map<string, ApiBabaSummary[]>()
    for (const p of babas) {
      if (p.runtime !== "closed" || p.open || openingBabas.has(p.babaId) || warmIndex.has(p.babaId)) {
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
        const ia = warmIndex.has(a.babaId) ? warmIndex.get(a.babaId)! : 10_000
        const ib = warmIndex.has(b.babaId) ? warmIndex.get(b.babaId)! : 10_000
        return ia !== ib ? ia - ib : a.babaId.localeCompare(b.babaId)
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
  }, [babas, skills, promptware, warmBabaIds, openingBabas])

  useEffect(() => {
    try {
      sessionStorage.setItem(warmBabasKey(slug), JSON.stringify(warmBabaIds))
    } catch {
      // Ignore storage errors
    }
  }, [slug, warmBabaIds])

  useEffect(() => {
    if (!babasLoaded) {
      return
    }
    const openIds = new Set(babas.filter((p) => p.runtime !== "closed" || p.open).map((p) => p.babaId))
    // Clear the opening guard once the frame has loaded and the daemon reports the baba as live. The optimistic
    // "browser" runtime set on open is not proof: a refresh racing the open can still report the baba closed.
    setOpeningBabas((cur) => {
      let changed = false
      const next = new Set(cur)
      for (const id of cur) {
        if (openIds.has(id) && readyBabaIds.has(id)) {
          next.delete(id)
          changed = true
        }
      }

      return changed ? next : cur
    })
    setWarmBabaIds((cur) => {
      const next = cur.filter(
        (id) =>
          openIds.has(id) ||
          openingBabas.has(id) ||
          pendingTabIds.has(id) ||
          closingTabIds.has(id),
      )

      return next.length === cur.length ? cur : next
    })
  }, [babasLoaded, babas, openingBabas, pendingTabIds, closingTabIds, readyBabaIds])

  useEffect(() => {
    if (!babasLoaded || parsedRoute.kind !== "baba" || openingBabas.has(parsedRoute.babaId) || closingTabIds.has(parsedRoute.babaId)) {
      return
    }
    const matched = babas.find((p) => p.babaId === parsedRoute.babaId)
    if (matched) {
      if (matched.runtime === "closed" && !rewarmedBabasRef.current.has(matched.babaId)) {
        rewarmedBabasRef.current.add(matched.babaId)
        void openSkillBaba(matched.skill, { babaId: matched.babaId })
      }

      return
    }
    navigate("/")
  }, [babasLoaded, parsedRoute, babas, openingBabas, closingTabIds, openSkillBaba, navigate])

  const activeBaba =
    parsedRoute.kind === "baba" ? babas.find((p) => p.babaId === parsedRoute.babaId) ?? null : null

  // The baba bar: every open baba of this home, in the order they were opened here.
  const stripTabs = useMemo<readonly StripTab[]>(() => {
    const warmIndex = new Map(warmBabaIds.map((id, i) => [id, i]))
    const titleBySkill = new Map((promptware?.skills ?? []).map((pw) => [pw.slug, pw.title]))

    return babas
      .filter((p) => p.runtime !== "closed" || p.open || openingBabas.has(p.babaId) || warmIndex.has(p.babaId))
      .sort((a, b) => {
        const ia = warmIndex.get(a.babaId) ?? 10_000
        const ib = warmIndex.get(b.babaId) ?? 10_000

        return ia !== ib ? ia - ib : a.babaId.localeCompare(b.babaId)
      })
      .map((baba) => ({ baba, title: titleBySkill.get(baba.skill) || baba.skill }))
  }, [babas, promptware, openingBabas, warmBabaIds])

  // The shell page in view; null while a baba is.
  const pageScope = useMemo<PageScope | null>(() => {
    switch (parsedRoute.kind) {
      case "baba":
        return null
      case "audit":
        return { kind: "home", view: "audit" }
      case "skill-audit":
        return { kind: "skill", skillSlug: parsedRoute.skillSlug, view: "audit" }
      case "skills":
        return { kind: "skill", skillSlug: parsedRoute.skillSlug, view: "promptware" }
      default:
        return { kind: "home", view: "skills" }
    }
  }, [parsedRoute])

  // Remember the baba last in view, for toggling back to it from home.
  useEffect(() => {
    if (parsedRoute.kind === "baba") {
      lastActiveBabaIdRef.current = parsedRoute.babaId
      try {
        sessionStorage.setItem(lastBabaKey(slug), parsedRoute.babaId)
      } catch {
        // Ignore storage errors
      }
    }
  }, [parsedRoute, slug])

  /** Goes on with the skill's baba that changed last, or starts its first one. */
  const continueSkill = useCallback(
    (entry: SkillEntry) => {
      const latest = [...entry.openTabs, ...entry.savedTabs].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
      void openSkillBaba(entry.skill, latest ? { babaId: latest.babaId } : {})
    },
    [openSkillBaba],
  )

  // Home and back: from home it returns to the baba last in view, from anywhere else it goes home.
  const toggleHome = useCallback(() => {
    if (settingsOpen || routeKind(routeRef.current).kind !== "home") {
      navigate("/")

      return
    }
    const prevId = lastActiveBabaIdRef.current
    if (prevId && babas.some((t) => t.babaId === prevId && (t.runtime !== "closed" || t.open))) {
      void prewarmAndFocus(prevId)
    }
  }, [navigate, prewarmAndFocus, settingsOpen, babas])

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

  const visibleBabaId = parsedRoute.kind === "baba" ? parsedRoute.babaId : null

  const showLoadingLine = parsedRoute.kind === "baba" && loadingBabas.has(parsedRoute.babaId)

  const ctxValue = useMemo(
    () => ({
      bootstrap,
      route,
      navigate,
      home,
      skills,
      promptware,
      skillEntries,
      babas,
      unreadBabas,
      pendingTabIds,
      closingTabIds,
      openingSkills,
      status,
      heldCalls,
      settings,
      layeredSettings,
      resolvedDark,
      api,
      previewSettings,
      updateSettings,
      openSkillBaba,
      continueSkill,
      resetBaba,
      undoReset,
      closeBaba,
      deleteBaba,
      reloadBaba,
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
      home,
      skills,
      promptware,
      skillEntries,
      babas,
      unreadBabas,
      pendingTabIds,
      closingTabIds,
      openingSkills,
      status,
      heldCalls,
      settings,
      layeredSettings,
      resolvedDark,
      api,
      previewSettings,
      updateSettings,
      openSkillBaba,
      continueSkill,
      resetBaba,
      undoReset,
      closeBaba,
      deleteBaba,
      reloadBaba,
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

              {/* Cold-load placeholder only when directly navigating/refreshing onto an unready baba URL */}
              {parsedRoute.kind === "baba" && !readyBabaIds.has(parsedRoute.babaId) && (
                <div
                  aria-busy="true"
                  className="absolute inset-0 z-[15] flex items-center justify-center bg-background"
                >
                  <div className="baba-shimmer h-1.5 w-32 rounded-full bg-foreground/[0.06]" />
                </div>
              )}

              {/* Warm GPU-stacked cross-origin iframe panels for open tabs */}
              {warmBabaIds.map((pid) => {
                const baba = babas.find((p) => p.babaId === pid)
                const isTarget = visibleBabaId === pid
                const visible = isTarget && readyBabaIds.has(pid)

                if (!baba) {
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
                      title={`${baba.skill} (${baba.babaId})`}
                      data-baba-frame={pid}
                      src={baba.url}
                      style={{ colorScheme: resolvedDark ? "dark" : "light" }}
                      onLoad={() => {
                        if (readyBabaIdsRef.current.has(pid)) {
                          return
                        }
                        clearFallbackTimer(pid)
                        loadFallbackTimersRef.current.set(
                          pid,
                          setTimeout(() => markBabaReady(pid), 180),
                        )
                      }}
                      className="block h-full w-full flex-1 border-0 bg-background"
                    />
                  </section>
                )
              })}
            </div>

          <BabaBar
            homeActive={parsedRoute.kind === "home"}
            tabs={stripTabs}
            activeBabaId={activeBaba?.babaId ?? null}
            home={home}
            callsElsewhere={held.elsewhere ?? 0}
            onSelectHome={() => navigate("/")}
            onSelectTab={(babaId) => {
              if (parsedRoute.kind === "baba" && parsedRoute.babaId === babaId) {
                navigate("/")

                return
              }
              void prewarmAndFocus(babaId)
            }}
            onNewTab={(skillName) => void openSkillBaba(skillName)}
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
                  homeSlug={slug}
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
                Leaving {placeLabel(home)} unloads its babas, and a call waiting in one of them fails.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button size="sm" variant="ghost" onClick={() => setLeaving(null)}>
                Stay
              </Button>
              <Button size="sm" onClick={() => void leaveHome()}>
                Leave anyway
              </Button>
            </DialogFooter>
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
