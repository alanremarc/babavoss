// Shared React context for multi-project BabaShell navigation, daemon API calls, live SSE state, and settings sync

import { createContext, useContext } from "react"
import type {
  ApiPageSummary,
  ApiProjectSummary,
  ApiServiceActionResponse,
  ApiSkillSummary,
  ApiStatusResponse,
  ConfigLayer,
  LayeredSettingsSnapshot,
  PendingPermissionAlert,
  ShellSettings,
  ShellSettingsPatch,
} from "../contracts/index.ts"

export interface ShellBootstrap {
  readonly port: number
  readonly token: string
  readonly bootId?: string
  readonly projectDir: string
  readonly projectName: string
  readonly version: string
  readonly settings: ShellSettings
}

export interface ShellContextValue {
  readonly bootstrap: ShellBootstrap
  readonly route: string
  readonly navigate: (to: string) => void
  readonly projects: readonly ApiProjectSummary[]
  readonly activeProject: ApiProjectSummary | null
  readonly selectProject: (slug: string | null) => void
  readonly skills: readonly ApiSkillSummary[]
  readonly pages: readonly ApiPageSummary[]
  readonly status: ApiStatusResponse | null
  readonly pendingPermissions: readonly PendingPermissionAlert[]
  readonly settings: ShellSettings
  readonly layeredSettings: LayeredSettingsSnapshot | null
  readonly resolvedDark: boolean
  readonly api: <T>(path: string, init?: RequestInit) => Promise<T>
  readonly previewSettings: (patch: ShellSettingsPatch, projectSlug?: string) => void
  readonly updateSettings: (
    patch: ShellSettingsPatch,
    opts?: { readonly layer?: ConfigLayer; readonly projectSlug?: string; readonly resetKeys?: readonly string[] },
  ) => Promise<void>
  readonly addProject: (path: string, name?: string) => Promise<ApiProjectSummary>
  readonly removeProject: (slug: string) => Promise<void>
  readonly openSkillPage: (skill: string, opts?: { pageId?: string; headless?: boolean; projectSlug?: string }) => Promise<void>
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

export const ShellContext = createContext<ShellContextValue | null>(null)

export function useShell(): ShellContextValue {
  const ctx = useContext(ShellContext)

  if (!ctx) {
    throw new Error("useShell must be used inside ShellContext.Provider")
  }

  return ctx
}
