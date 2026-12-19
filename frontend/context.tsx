// Shared React context for multi-project Baba Studio navigation, daemon API calls, live SSE state, and settings sync

import { createContext, useContext } from "react"
import type {
  ApiPageSummary,
  ApiProjectSummary,
  ApiServiceActionResponse,
  ApiSkillSummary,
  ApiStatusResponse,
  ConfigLayer,
  LayeredSettingsSnapshot,
  PageSnapshotMeta,
  PendingPermissionAlert,
  StudioSettings,
  StudioSettingsPatch,
} from "../sdk/contracts/index.ts"
import type { SkillEntry } from "./skill-entry.ts"
import type { SkillsView } from "./skills/salience/index.ts"

export interface StudioInitialState {
  readonly projectSlug?: string
  readonly projects?: readonly ApiProjectSummary[]
  readonly skills?: readonly ApiSkillSummary[]
  readonly pages?: readonly ApiPageSummary[]
  readonly pendingPermissions?: readonly PendingPermissionAlert[]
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
  readonly route: string
  readonly navigate: (to: string) => void
  readonly projects: readonly ApiProjectSummary[]
  readonly activeProject: ApiProjectSummary | null
  readonly selectProject: (slug: string | null) => void
  readonly skills: readonly ApiSkillSummary[]
  readonly promptware: SkillsView | null
  /** One entry per skill of the workspace in view, with its open and saved tabs. */
  readonly skillEntries: readonly SkillEntry[]
  readonly pages: readonly ApiPageSummary[]
  readonly unreadPages: ReadonlySet<string>
  readonly pendingTabIds: ReadonlySet<string>
  readonly closingTabIds: ReadonlySet<string>
  readonly openingSkills: ReadonlySet<string>
  readonly snapshotsByPageId: Readonly<Record<string, readonly PageSnapshotMeta[]>>
  readonly status: ApiStatusResponse | null
  readonly pendingPermissions: readonly PendingPermissionAlert[]
  readonly settings: StudioSettings
  readonly layeredSettings: LayeredSettingsSnapshot | null
  readonly resolvedDark: boolean
  readonly api: <T>(path: string, init?: RequestInit) => Promise<T>
  readonly previewSettings: (patch: StudioSettingsPatch, projectSlug?: string) => void
  readonly updateSettings: (
    patch: StudioSettingsPatch,
    opts?: { readonly layer?: ConfigLayer; readonly projectSlug?: string; readonly resetKeys?: readonly string[] },
  ) => Promise<void>
  readonly addProject: (path: string, name?: string) => Promise<ApiProjectSummary>
  readonly removeProject: (slug: string) => Promise<void>
  readonly openSkillPage: (skill: string, opts?: { pageId?: string; headless?: boolean; projectSlug?: string }) => Promise<void>
  readonly loadSnapshots: (pageId: string) => Promise<readonly PageSnapshotMeta[]>
  readonly requestSaveSnapshot: (pageId: string) => void
  readonly saveSnapshot: (pageId: string, label?: string) => Promise<PageSnapshotMeta | null>
  readonly restoreSnapshot: (pageId: string, snapshotId: string) => Promise<void>
  readonly deleteSnapshot: (pageId: string, snapshotId: string) => Promise<void>
  readonly resetPage: (pageId: string) => Promise<void>
  readonly closePage: (pageId: string) => Promise<void>
  readonly deletePage: (pageId: string) => Promise<void>
  readonly reloadPage: (pageId: string) => Promise<void>
  readonly permitSkill: (skill: string, opts?: { readonly layer?: ConfigLayer; readonly projectSlug?: string }) => Promise<void>
  readonly revokeSkill: (
    skill: string,
    opts?: { readonly layer?: ConfigLayer; readonly projectSlug?: string; readonly resetLocal?: boolean },
  ) => Promise<void>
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
