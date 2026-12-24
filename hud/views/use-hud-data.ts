// What the HUD knows of the daemon: every list it shows, read again when the global event stream says so

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { ApiError } from "../adapters/http.ts"
import type { HudApiClient } from "../adapters/http.ts"
import { subscribeGlobalEvents } from "../adapters/sse.ts"
import type {
  HudBootstrap,
  SessionSummary,
  Settings,
  SettingsPatch,
  SkillSummary,
  StatusResponse,
  WorkdirsResponse,
} from "../contracts/index.ts"
import { createRefresher } from "../core/refresher.ts"

export type ConnectionProblem = "offline" | "unauthorized"

export interface HudData {
  /** Null until the first answer. */
  readonly sessions: readonly SessionSummary[] | null
  readonly workdirs: WorkdirsResponse
  /** Skills by workdir, as far as they were looked up. */
  readonly skillsIn: ReadonlyMap<string, readonly SkillSummary[]>
  readonly status: StatusResponse | null
  readonly settings: Settings
  /** Counts up with every appended audit event. */
  readonly auditVersion: number
  /** Counts up each time the event stream comes back after a loss. */
  readonly reconnects: number
  readonly problem: ConnectionProblem | null
  readonly refreshSessions: () => Promise<void>
  readonly refreshStatus: () => Promise<void>
  readonly lookUpSkills: (workdir: string | undefined) => void
  readonly patchSettings: (patch: SettingsPatch) => Promise<void>
}

/** The key in `skillsIn` of a workdir, or of none. */
export const skillsKey = (workdir: string | undefined): string => workdir ?? ""

export function useHudData(client: HudApiClient, bootstrap: HudBootstrap): HudData {
  const [sessions, setSessions] = useState<readonly SessionSummary[] | null>(null)
  const [workdirs, setWorkdirs] = useState<WorkdirsResponse>({ workdirs: [], worktrees: [] })
  const [skillsIn, setSkillsIn] = useState<ReadonlyMap<string, readonly SkillSummary[]>>(new Map())
  const [status, setStatus] = useState<StatusResponse | null>(null)
  const [settings, setSettings] = useState(bootstrap.settings)
  const [auditVersion, setAuditVersion] = useState(0)
  const [reconnects, setReconnects] = useState(0)
  const [problem, setProblem] = useState<ConnectionProblem | null>(null)
  const wantedSkills = useRef(new Set<string>())

  const refreshers = useMemo(
    () => ({
      sessions: createRefresher(async () => {
        try {
          setSessions((await client.sessions()).sessions)
          setProblem(null)
        } catch (error) {
          if (!(error instanceof ApiError)) setProblem("offline")
          else if (error.status === 401) setProblem("unauthorized")
        }
      }),
      workdirs: createRefresher(async () => setWorkdirs(await client.workdirs())),
      skills: createRefresher(async () => {
        const answers = await Promise.all(
          [...wantedSkills.current].map(async (key) => [key, (await client.skills(key || undefined)).skills] as const),
        )
        setSkillsIn(new Map(answers))
      }),
      status: createRefresher(async () => setStatus(await client.status())),
      settings: createRefresher(async () => setSettings(await client.settings())),
    }),
    [client],
  )

  useEffect(() => {
    const refreshAll = () => {
      for (const refresher of Object.values(refreshers)) void refresher.refresh()
    }
    refreshAll()

    return subscribeGlobalEvents(
      bootstrap.token,
      (event) => {
        switch (event.type) {
          case "sessions_changed":
            void refreshers.sessions.refresh()
            void refreshers.workdirs.refresh()
            break
          case "skills_changed":
            void refreshers.skills.refresh()
            break
          case "settings_changed":
            void refreshers.settings.refresh()
            break
          case "audit_appended":
            setAuditVersion((version) => version + 1)
        }
      },
      {
        onOpen: refreshAll,
        onReconnect: () => setReconnects((count) => count + 1),
        onLost: () => void refreshers.sessions.refresh(),
      },
    )
  }, [bootstrap.token, refreshers])

  const lookUpSkills = useCallback(
    (workdir: string | undefined) => {
      const key = skillsKey(workdir)
      if (wantedSkills.current.has(key)) return
      wantedSkills.current.add(key)
      void refreshers.skills.refresh()
    },
    [refreshers],
  )

  const patchSettings = useCallback(
    async (patch: SettingsPatch) => {
      setSettings((current) => ({ ...current, ...patch }))
      try {
        setSettings(await client.patchSettings(patch))
      } catch (error) {
        void refreshers.settings.refresh()
        throw error
      }
    },
    [client, refreshers],
  )

  return {
    sessions,
    workdirs,
    skillsIn,
    status,
    settings,
    auditVersion,
    reconnects,
    problem,
    refreshSessions: refreshers.sessions.refresh,
    refreshStatus: refreshers.status.refresh,
    lookUpSkills,
    patchSettings,
  }
}
