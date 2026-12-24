// One browser tab, put together: what it knows, what it hears from the voss, and what its parts can ask for

import { useCallback, useEffect, useMemo, useRef } from "react"
import type { StudioBootstrap, StudioEvent } from "../../sdk/contracts/index.ts"
import { folderAt } from "../core/folders.ts"
import { type SkillEntry, skillEntriesOf } from "../core/skill-entry.ts"
import { folderOf, parseRoute } from "../core/studio-routes.ts"
import { tabTitle } from "../core/tab-title.ts"
import { useVossConnection } from "../voss/connection.ts"
import { listBabas, readSettings, readStatus } from "../voss/requests.ts"
import { useFolders } from "../voss/use-folders.ts"
import { useHeldCalls } from "../voss/use-held-calls.ts"
import { useAppearance } from "./appearance.ts"
import type { StudioContextValue } from "./context.ts"
import { useBabas } from "./use-babas.ts"
import { usePlace } from "./use-place.ts"
import { useSeenBabas } from "./use-seen-babas.ts"
import { useSettings } from "./use-settings.ts"
import { useStatus } from "./use-status.ts"
import { useToasts } from "./use-toasts.ts"

export function useTab(bootstrap: StudioBootstrap) {
  const { address, route, settingsScope, lostLink, navigate, relink } = usePlace(bootstrap.initial)
  const parsedRoute = useMemo(() => parseRoute(route), [route])
  const activeBabaId = parsedRoute.kind === "baba" ? parsedRoute.babaId : null
  const previousBabaId = useSeenBabas(activeBabaId)

  const { toasts, notify } = useToasts()
  const { calls: heldCalls, read: readCalls, hear: hearCalls } = useHeldCalls(bootstrap.initial.calls)
  const onEventRef = useRef<(event: StudioEvent) => void>(() => {})
  const refreshRef = useRef<() => Promise<void>>(async () => {})
  const refresh = useCallback(() => refreshRef.current(), [])
  const { api, lostConnection, recoverFromVossRestart } = useVossConnection(bootstrap, {
    onOpen: () => {
      readCalls(api)
      void refresh()
    },
    onEvent: (event) => onEventRef.current(event),
  })

  const { settings, settingsSnapshot, isEditing, receiveSettings, previewSettings, updateSettings } = useSettings({ bootstrap, api })
  const resolvedDark = useAppearance(settings)
  const { status, setStatus, ...vossActions } = useStatus({
    initial: bootstrap.initial.status ?? null,
    api,
    notify,
    recover: recoverFromVossRestart,
  })

  const { receive, wasReloaded, ...babaLife } = useBabas({ bootstrap, activeId: activeBabaId, api, notify, navigate, refresh })
  const { babas, newBaba, openBaba } = babaLife
  useEffect(() => relink(babas), [babas, relink, address])

  const here = folderOf(address) ?? babas.find((baba) => baba.babaId === activeBabaId)?.homeDir ?? folderOf(route)
  const { folders, worktrees, skills: skillsIn, look, lookEverywhere, refresh: refreshFolders, forget } = useFolders(api, bootstrap.initial, here)

  useEffect(() => {
    if (lostLink) {
      notify(`This voss has no baba named ${lostLink}`)
    }
  }, [lostLink, notify])

  refreshRef.current = async () => {
    try {
      const [listed, nextStatus, nextSettings] = await Promise.all([listBabas(api), readStatus(api), readSettings(api), refreshFolders()])
      receive(listed.babas)
      if (nextStatus) {
        setStatus(nextStatus)
      }
      if (nextSettings) {
        receiveSettings(nextSettings)
      }
    } catch {
      // A lost voss is said elsewhere, and its return reads everything again.
    }
  }

  const rescan = useCallback(() => {
    forget()

    return refresh()
  }, [forget, refresh])

  onEventRef.current = (event) => {
    if (event.type === "settings_changed") {
      if (!isEditing()) {
        void refresh()
      }
    } else if (hearCalls(event)) {
      // The event brought the whole list.
    } else if (event.type === "baba_reloaded" && event.payload) {
      wasReloaded((event.payload as { readonly babaId: string }).babaId)
      void refresh()
    } else if (event.type === "skills_changed") {
      void rescan()
    } else if (event.type !== "audit_event") {
      void refresh()
    }
  }

  useEffect(() => {
    document.title = tabTitle(parsedRoute, here ? folderAt(folders, here) : null, bootstrap.vossName, babas)
  }, [parsedRoute, babas, bootstrap.vossName, folders, here])

  const entriesIn = useMemo<ReadonlyMap<string, readonly SkillEntry[]>>(
    () =>
      new Map(
        [...skillsIn].map(([path, { skills, promptware }]) => [path, skillEntriesOf(skills, promptware, babas.filter((baba) => baba.homeDir === path))]),
      ),
    [babas, skillsIn],
  )

  const continueSkill = useCallback(
    (entry: SkillEntry) => {
      if (entry.babas[0]) {
        void openBaba(entry.babas[0])
      } else if (here) {
        void newBaba(entry.skill, here)
      }
    },
    [here, newBaba, openBaba],
  )

  const studio: StudioContextValue = {
    bootstrap,
    route,
    navigate,
    here,
    folders,
    worktrees,
    skills: (here && skillsIn.get(here)?.skills) || [],
    skillEntries: (here && entriesIn.get(here)) || [],
    entriesIn,
    look,
    lookEverywhere,
    ...babaLife,
    status,
    heldCalls,
    settings,
    settingsSnapshot,
    resolvedDark,
    api,
    previewSettings,
    updateSettings,
    continueSkill,
    ...vossActions,
    notify,
    rescan,
  }

  return { studio, parsedRoute, activeBabaId, settingsScope, previousBabaId, lostConnection, toasts }
}
