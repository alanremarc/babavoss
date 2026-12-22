// One home in one browser tab: the frames of its babas, its pages, and the HUD over them

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { CircleAlertIcon } from "lucide-react"
import {
  Alert,
  AlertTitle,
  cn,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "babavoss/ui"
import type {
  ApiBabasResponse,
  ApiHeldCallsResponse,
  ApiHomesResponse,
  ApiHomeSummary,
  ApiRestartResponse,
  ApiServiceActionResponse,
  ApiSkillsResponse,
  ApiSkillSummary,
  ApiStatusResponse,
  ConfigLayer,
  LayeredSettingsSnapshot,
  StudioSettings,
  StudioSettingsPatch,
} from "../sdk/contracts/index.ts"
import { useAppearance } from "./appearance.ts"
import { AuditPage } from "./audit.tsx"
import { babaName } from "./babas.ts"
import { StudioContext, type StudioBootstrap, type StudioContextValue } from "./context.tsx"
import { homePath, placeLabel, placeOf } from "./homes.ts"
import { type HostEvent, useHostConnection } from "./host-connection.ts"
import { Hud } from "./hud/hud.tsx"
import { SettingsPage } from "./settings.tsx"
import { type SkillEntry, skillEntriesOf } from "./skill-entry.ts"
import { SkillSettingsPanel } from "./skill-settings.tsx"
import { SkillsMicroscope } from "./skills/microscope.tsx"
import type { SkillsView } from "./skills/salience/index.ts"
import { StudioPage, type PageScope } from "./studio-page.tsx"
import { parseRoute, settingsScopeOf } from "./studio-routes.ts"
import { useBabas } from "./use-babas.ts"

const lastBabaKey = (slug: string): string => `babastudio.lastBaba.v1.${slug}`

function loadLastBabaId(slug: string): string | null {
  try {
    return sessionStorage.getItem(lastBabaKey(slug))
  } catch {
    return null
  }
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
  // Settings open over the page they were asked from, which stays as it was. On a fresh load that page is home.
  const [route, setRoute] = useState<string>(() => (settingsScope ? "/" : address))
  if (!settingsScope && route !== address) {
    setRoute(address)
  }
  const [skills, setSkills] = useState<readonly ApiSkillSummary[]>(() => bootstrap.initial?.skills ?? [])
  const [promptware, setPromptware] = useState<SkillsView | null>(() => bootstrap.initial?.promptware ?? null)
  const [status, setStatus] = useState<ApiStatusResponse | null>(() => bootstrap.initial?.status ?? null)
  const [heldCalls, setHeldCalls] = useState(() => bootstrap.initial?.heldCalls ?? [])
  const [settings, setSettings] = useState<StudioSettings>(
    () => bootstrap.initial?.layeredSettings?.effective ?? bootstrap.settings,
  )
  const [layeredSettings, setLayeredSettings] = useState<LayeredSettingsSnapshot | null>(
    () => bootstrap.initial?.layeredSettings ?? null,
  )
  const lastActiveBabaIdRef = useRef<string | null>(loadLastBabaId(slug))
  const [toasts, setToasts] = useState<Array<{ id: number; text: string }>>([])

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
        void api<ApiHeldCallsResponse>("/__api/calls").then(
          (res) => res.calls && setHeldCalls(res.calls),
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
  }, [slug])

  useEffect(() => {
    const onPop = () => setAddress(placeOf(slug, location.pathname))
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
      notify("Switching to the voss that starts by itself…")
      void waitForHostAndReload()
    } else if (res.ok) {
      notify("The voss now starts by itself")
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
      notify("The voss no longer starts by itself")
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

    notify(res.message || "Restarting the voss…")
    void waitForHostAndReload()
  }, [api, notify, waitForHostAndReload])

  const parsedRoute = useMemo(() => parseRoute(route), [route])
  const activeBabaId = parsedRoute.kind === "baba" ? parsedRoute.babaId : null
  const refreshRef = useRef<() => Promise<void>>(async () => {})
  const refresh = useCallback(() => refreshRef.current(), [])
  const babaLife = useBabas({ bootstrap, slug, homeDir: home.path, activeId: activeBabaId, api, notify, navigate, refresh })
  const { babas, receive, openBaba, wasReloaded } = babaLife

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
        // This home was removed, so the same address now shows the voss.
        location.reload()

        return
      }
      setHome(homesRes.homes[0])
      if (Array.isArray(skillsRes?.skills)) {
        setSkills(skillsRes.skills)
      }
      if (pwRes && typeof pwRes === "object" && !("error" in pwRes) && Array.isArray(pwRes.skills)) {
        setPromptware(pwRes)
      }
      if (Array.isArray(babasRes?.babas)) {
        receive(babasRes.babas)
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
  }, [api, receive, slug])
  refreshRef.current = refreshCore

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

  onHostEventRef.current = (msg) => {
    if (msg.type === "settings_changed") {
      if (Date.now() >= localSettingsGuardUntilRef.current) {
        void refreshCore()
      }
    } else if (msg.type === "calls_changed" && msg.payload) {
      setHeldCalls((msg.payload as ApiHeldCallsResponse).calls ?? [])
    } else if (msg.type === "baba_reloaded" && msg.payload) {
      const info = msg.payload as { babaId: string }
      wasReloaded(info.babaId)
      void refreshCore()
    } else if (msg.type !== "audit_event") {
      void refreshCore()
    }
  }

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
      document.title = `${p ? babaName(p) : parsedRoute.babaId} · ${scopeName}`
    } else if (parsedRoute.kind === "skill-audit") {
      document.title = `${parsedRoute.skill} audit · ${scopeName}`
    } else if (parsedRoute.kind === "skill") {
      document.title = `${parsedRoute.skill} · ${scopeName}`
    } else if (parsedRoute.kind === "audit") {
      document.title = `Audit · ${scopeName}`
    } else if (parsedRoute.kind === "voss-audit") {
      document.title = `Audit · ${bootstrap.vossName}`
    } else {
      document.title = scopeName
    }
  }, [parsedRoute, babas, bootstrap.vossName, home])

  const skillEntries = useMemo(() => skillEntriesOf(skills, promptware?.skills ?? [], babas), [babas, skills, promptware])

  const { warmIds } = babaLife

  // The page in view; null while a baba is, or the sheet of the home alone.
  const pageScope = useMemo<PageScope | null>(() => {
    switch (parsedRoute.kind) {
      case "audit":
        return { kind: "home", view: "audit" }
      case "voss-audit":
        return { kind: "voss", view: "audit" }
      case "skill-audit":
        return { kind: "skill", skillSlug: parsedRoute.skill, view: "audit" }
      case "skill":
        return { kind: "skill", skillSlug: parsedRoute.skill, view: "promptware" }
      default:
        return null
    }
  }, [parsedRoute])

  // Remember the baba last in view, to go back to it from the home's sheet.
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
    (entry: SkillEntry) => void openBaba(entry.skill, entry.babas[0]?.babaId),
    [openBaba],
  )

  const settingsSkill = settingsScope?.skill ? skills.find((s) => s.name === settingsScope.skill) : undefined
  const settingsEntry = settingsScope?.skill ? skillEntries.find((e) => e.skill === settingsScope.skill) : undefined

  const ctxValue: StudioContextValue = {
    bootstrap,
    route,
    navigate,
    home,
    skills,
    promptware,
    skillEntries,
    ...babaLife,
    status,
    heldCalls,
    settings,
    layeredSettings,
    resolvedDark,
    api,
    previewSettings,
    updateSettings,
    continueSkill,
    refreshStatus,
    installHostService,
    removeHostService,
    restartHost,
    notify,
    refreshCore,
  }

  return (
    <StudioContext.Provider value={ctxValue}>
      <div className="flex h-dvh min-h-64 overflow-hidden bg-background text-body text-foreground">
        <main className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {activeBabaId && babaLife.loadingIds.has(activeBabaId) && (
            <div aria-hidden={false} data-slot="studio-loading-line" className="pointer-events-none absolute inset-x-0 top-0 z-40 h-0.5 overflow-hidden">
              <span className="baba-load-slide block h-full w-1/2 rounded-full bg-primary/70 motion-reduce:w-full" />
            </div>
          )}

          {lostConnection && (
            <div className="pointer-events-none absolute inset-x-0 top-0 z-50 flex justify-center p-2 *:pointer-events-auto">
              <Alert className="w-auto shadow-md">
                <CircleAlertIcon />
                <AlertTitle>Reconnecting</AlertTitle>
              </Alert>
            </div>
          )}

          <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
              {/* With no baba and no page in view, the sheet of the home stands alone */}
              {parsedRoute.kind === "home" && <section data-slot="home-alone" className="absolute inset-0 z-10 bg-well" />}

              {/* An audit and one skill's views are pages of their own; settings open over them */}
              {pageScope && (
                <section className="absolute inset-0 z-10 flex min-h-0 flex-col bg-background">
                  <StudioPage scope={pageScope}>
                    {pageScope.view === "audit" ? (
                      <AuditPage
                        key={pageScope.kind}
                        skill={pageScope.kind === "skill" ? pageScope.skillSlug : undefined}
                        voss={pageScope.kind === "voss"}
                      />
                    ) : (
                      <SkillsMicroscope />
                    )}
                  </StudioPage>
                </section>
              )}

              {/* Cold-load placeholder only when directly navigating/refreshing onto an unready baba URL */}
              {activeBabaId && !babaLife.readyIds.has(activeBabaId) && (
                <div
                  aria-busy="true"
                  className="absolute inset-0 z-[15] flex items-center justify-center bg-background"
                >
                  <div className="baba-shimmer h-1.5 w-32 rounded-full bg-foreground/[0.06]" />
                </div>
              )}

              {/* Warm GPU-stacked cross-origin iframe panels of the open babas */}
              {warmIds.map((pid) => {
                const baba = babas.find((p) => p.babaId === pid)
                const visible = activeBabaId === pid && babaLife.readyIds.has(pid)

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
                      title={babaName(baba)}
                      data-baba-frame={pid}
                      src={baba.url}
                      style={{ colorScheme: resolvedDark ? "dark" : "light" }}
                      onLoad={() => babaLife.frameLoaded(pid)}
                      className="block h-full w-full flex-1 border-0 bg-background"
                    />
                  </section>
                )
              })}
            </div>

          <Hud activeBabaId={activeBabaId} alone={parsedRoute.kind === "home"} lastBabaId={() => lastActiveBabaIdRef.current} />
        </main>

        {settingsScope && (
          <Dialog open onOpenChange={(open) => !open && navigate(route, { replace: true })}>
            <DialogContent
              data-slot="settings-dialog"
              aria-describedby={undefined}
              className="flex h-[min(42rem,calc(100dvh-4rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl"
            >
              <DialogHeader className="h-11 shrink-0 justify-center px-5">
                <DialogTitle>
                  {settingsScope.skill
                    ? (settingsEntry?.title ?? settingsScope.skill)
                    : settingsScope.voss
                      ? bootstrap.vossName
                      : placeLabel(home)}{" "}
                  settings
                </DialogTitle>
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
                <SettingsPage key={settingsScope.voss ? "voss" : "home"} layer={settingsScope.voss ? "user" : "local"} />
              )}
            </DialogContent>
          </Dialog>
        )}


        {toasts.length > 0 && (
          <div className="pointer-events-none fixed right-3.5 bottom-3 z-50 flex flex-col gap-1.5">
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
