// One home in one browser tab, put together: what the tab knows, what it hears from the voss, and what its parts can ask for

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { ApiHomeSummary, StudioBootstrap, StudioEvent } from "../../sdk/contracts/index.ts"
import { type SkillEntry, skillEntriesOf } from "../core/skill-entry.ts"
import { parseRoute } from "../core/studio-routes.ts"
import { tabTitle } from "../core/tab-title.ts"
import { useVossConnection } from "../voss/connection.ts"
import { readHome } from "../voss/requests.ts"
import { useHeldCalls } from "../voss/use-held-calls.ts"
import { useAppearance } from "./appearance.ts"
import type { StudioContextValue } from "./context.ts"
import { useBabas } from "./use-babas.ts"
import { usePlace } from "./use-place.ts"
import { useSeenBabas } from "./use-seen-babas.ts"
import { useSettings } from "./use-settings.ts"
import { useStatus } from "./use-status.ts"
import { useToasts } from "./use-toasts.ts"

export function useHomeTab(bootstrap: StudioBootstrap, initialHome: ApiHomeSummary) {
  // One browser tab shows one home. Moving to another one loads a new document, so the slug never changes here.
  const { slug } = initialHome
  const [home, setHome] = useState(initialHome)
  const [skills, setSkills] = useState(bootstrap.initial.skills)
  const [promptware, setPromptware] = useState(bootstrap.initial.promptware)

  const { route, settingsScope, lostLink, navigate, relink } = usePlace(slug, bootstrap.initial.babas)
  const parsedRoute = useMemo(() => parseRoute(route), [route])
  const activeBabaId = parsedRoute.kind === "baba" ? parsedRoute.babaId : null
  const previousBabaId = useSeenBabas(slug, activeBabaId)

  const { toasts, notify } = useToasts()
  const { calls: heldCalls, read: readCalls, hear: hearCalls } = useHeldCalls(bootstrap.initial.calls)
  const onEventRef = useRef<(event: StudioEvent) => void>(() => {})
  const { api, lostConnection, recoverFromVossRestart } = useVossConnection(
    bootstrap,
    { onOpen: () => readCalls(api), onEvent: (event) => onEventRef.current(event) },
    slug,
  )

  const { settings, layeredSettings, isEditing, receiveSettings, previewSettings, updateSettings } = useSettings({ bootstrap, slug, api })
  const resolvedDark = useAppearance(settings)
  const { status, setStatus, ...vossActions } = useStatus({
    initial: bootstrap.initial.status ?? null,
    api,
    notify,
    recover: recoverFromVossRestart,
  })

  const refreshRef = useRef<() => Promise<void>>(async () => {})
  const refresh = useCallback(() => refreshRef.current(), [])
  const { receive, wasReloaded, ...babaLife } = useBabas({
    bootstrap,
    slug,
    homeDir: home.path,
    activeId: activeBabaId,
    api,
    notify,
    navigate,
    refresh,
  })
  const { babas, openBaba } = babaLife
  useEffect(() => relink(babas), [babas, relink, route, settingsScope])

  useEffect(() => {
    if (lostLink) {
      notify(`This home has no baba named ${lostLink}`)
    }
  }, [lostLink, notify])

  const refreshHome = useCallback(async () => {
    try {
      const next = await readHome(api, slug)
      if (!next.home) {
        // This home was removed, so the same address now shows the voss.
        location.reload()

        return
      }
      setHome(next.home)
      if (next.skills) {
        setSkills(next.skills)
      }
      if (next.promptware) {
        setPromptware(next.promptware)
      }
      if (next.babas) {
        receive(next.babas)
      }
      if (next.status) {
        setStatus(next.status)
      }
      if (next.settings) {
        receiveSettings(next.settings)
      }
    } catch {
      // Ignore transient refresh errors
    }
  }, [api, receive, receiveSettings, setStatus, slug])
  refreshRef.current = refreshHome

  onEventRef.current = (event) => {
    if (event.type === "settings_changed") {
      if (!isEditing()) {
        void refreshHome()
      }
    } else if (hearCalls(event)) {
      // The event brought the whole list.
    } else if (event.type === "baba_reloaded" && event.payload) {
      wasReloaded((event.payload as { readonly babaId: string }).babaId)
      void refreshHome()
    } else if (event.type !== "audit_event") {
      void refreshHome()
    }
  }

  useEffect(() => {
    document.title = tabTitle(parsedRoute, home, bootstrap.vossName, babas)
  }, [parsedRoute, babas, bootstrap.vossName, home])

  const skillEntries = useMemo(() => skillEntriesOf(skills, promptware?.skills ?? [], babas), [babas, skills, promptware])

  const continueSkill = useCallback(
    (entry: SkillEntry) => void openBaba(entry.skill, entry.babas[0]?.babaId),
    [openBaba],
  )

  const studio: StudioContextValue = {
    bootstrap,
    route,
    navigate,
    home,
    skills,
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
    ...vossActions,
    notify,
    refreshHome,
  }

  return { studio, parsedRoute, activeBabaId, settingsScope, previousBabaId, lostConnection, toasts }
}
