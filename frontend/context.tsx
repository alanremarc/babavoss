// Shared React context of the shell: one workspace, its tasks and skills, daemon API calls, and settings sync

import { createContext, useContext } from "react"
import type {
  ApiTaskSummary,
  ApiProjectSummary,
  ApiServiceActionResponse,
  ApiSkillSummary,
  ApiStatusResponse,
  ConfigLayer,
  HeldCall,
  LayeredSettingsSnapshot,
  TaskSnapshotMeta,
  StudioSettings,
  StudioSettingsPatch,
} from "../sdk/contracts/index.ts"
import type { SkillEntry } from "./skill-entry.ts"
import type { SkillsView } from "./skills/salience/index.ts"

/** What the host put in the page: the shell of `projectSlug`, or the picker when there is none. */
export interface StudioInitialState {
  readonly projectSlug?: string
  /** The address named a workspace that is not registered. */
  readonly unknownWorkspace?: string
  readonly projects?: readonly ApiProjectSummary[]
  readonly skills?: readonly ApiSkillSummary[]
  readonly tasks?: readonly ApiTaskSummary[]
  readonly heldCalls?: readonly HeldCall[]
  readonly callsElsewhere?: number
  readonly status?: ApiStatusResponse | null
  readonly layeredSettings?: LayeredSettingsSnapshot | null
  readonly promptware?: SkillsView | null
}

export interface StudioBootstrap {
  readonly port: number
  readonly token: string
  readonly bootId?: string
  readonly projectDir: string
  readonly projectName: string
  readonly version: string
  readonly settings: StudioSettings
  readonly initial?: StudioInitialState
}

export interface StudioContextValue {
  readonly bootstrap: StudioBootstrap
  /** The place in view, without the workspace segment of the address. */
  readonly route: string
  readonly navigate: (to: string) => void
  /** The one workspace this browser tab hosts. */
  readonly workspace: ApiProjectSummary
  readonly skills: readonly ApiSkillSummary[]
  readonly promptware: SkillsView | null
  /** One entry per skill of the workspace, with its open and saved tabs. */
  readonly skillEntries: readonly SkillEntry[]
  readonly tasks: readonly ApiTaskSummary[]
  readonly unreadTasks: ReadonlySet<string>
  readonly pendingTabIds: ReadonlySet<string>
  readonly closingTabIds: ReadonlySet<string>
  readonly openingSkills: ReadonlySet<string>
  readonly snapshotsByTaskId: Readonly<Record<string, readonly TaskSnapshotMeta[]>>
  readonly status: ApiStatusResponse | null
  /** Host calls waiting for the person's answer in this workspace. */
  readonly heldCalls: readonly HeldCall[]
  readonly settings: StudioSettings
  readonly layeredSettings: LayeredSettingsSnapshot | null
  readonly resolvedDark: boolean
  readonly api: <T>(path: string, init?: RequestInit) => Promise<T>
  readonly previewSettings: (patch: StudioSettingsPatch) => void
  readonly updateSettings: (
    patch: StudioSettingsPatch,
    opts?: { readonly layer?: ConfigLayer; readonly resetKeys?: readonly string[] },
  ) => Promise<void>
  readonly openSkillTask: (skill: string, opts?: { taskId?: string; headless?: boolean }) => Promise<void>
  /** Goes on with the task of this skill that changed last, or starts its first one. */
  readonly continueSkill: (entry: SkillEntry) => void
  readonly loadSnapshots: (taskId: string) => Promise<readonly TaskSnapshotMeta[]>
  readonly requestSaveSnapshot: (taskId: string) => void
  readonly saveSnapshot: (taskId: string, label?: string) => Promise<TaskSnapshotMeta | null>
  readonly restoreSnapshot: (taskId: string, snapshotId: string) => Promise<void>
  readonly deleteSnapshot: (taskId: string, snapshotId: string) => Promise<void>
  readonly resetTask: (taskId: string) => Promise<void>
  readonly closeTask: (taskId: string) => Promise<void>
  readonly deleteTask: (taskId: string) => Promise<void>
  readonly reloadTask: (taskId: string) => Promise<void>
  readonly refreshStatus: () => Promise<ApiStatusResponse | null>
  readonly installHostService: () => Promise<ApiServiceActionResponse>
  readonly removeHostService: () => Promise<ApiServiceActionResponse>
  readonly restartHost: () => Promise<void>
  readonly notify: (text: string) => void
  readonly refreshCore: () => Promise<void>
}

export const StudioContext = createContext<StudioContextValue | null>(null)

export function useStudio(): StudioContextValue {
  const ctx = useContext(StudioContext)

  if (!ctx) {
    throw new Error("useStudio must be used inside StudioContext.Provider")
  }

  return ctx
}
