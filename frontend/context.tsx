// Shared React context of the shell: one home, its babas and skills, daemon API calls, and settings sync

import { createContext, useContext } from "react"
import type {
  ApiBabaSummary,
  ApiHomeSummary,
  ApiServiceActionResponse,
  ApiSkillSummary,
  ApiStatusResponse,
  ConfigLayer,
  HeldCall,
  LayeredSettingsSnapshot,
  StudioSettings,
  StudioSettingsPatch,
} from "../sdk/contracts/index.ts"
import type { SkillEntry } from "./skill-entry.ts"
import type { SkillsView } from "./skills/salience/index.ts"

/** What the host put in the page: the shell of `homeSlug`, or the picker when there is none. */
export interface StudioInitialState {
  readonly homeSlug?: string
  /** The address named a home that is not registered. */
  readonly unknownHome?: string
  readonly homes?: readonly ApiHomeSummary[]
  readonly skills?: readonly ApiSkillSummary[]
  readonly babas?: readonly ApiBabaSummary[]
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
  readonly homeDir: string
  readonly homeName: string
  readonly version: string
  readonly settings: StudioSettings
  readonly initial?: StudioInitialState
}

export interface StudioContextValue {
  readonly bootstrap: StudioBootstrap
  /** The place in view, without the home segment of the address. */
  readonly route: string
  readonly navigate: (to: string) => void
  /** The one home this browser tab hosts. */
  readonly home: ApiHomeSummary
  readonly skills: readonly ApiSkillSummary[]
  readonly promptware: SkillsView | null
  /** One entry per skill of the home, with its open and saved tabs. */
  readonly skillEntries: readonly SkillEntry[]
  readonly babas: readonly ApiBabaSummary[]
  readonly unreadBabas: ReadonlySet<string>
  readonly pendingTabIds: ReadonlySet<string>
  readonly closingTabIds: ReadonlySet<string>
  readonly openingSkills: ReadonlySet<string>
  readonly status: ApiStatusResponse | null
  /** Host calls waiting for the person's answer in this home. */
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
  readonly openSkillBaba: (skill: string, opts?: { babaId?: string; headless?: boolean }) => Promise<void>
  /** Goes on with the baba of this skill that changed last, or starts its first one. */
  readonly continueSkill: (entry: SkillEntry) => void
  readonly resetBaba: (babaId: string) => Promise<void>
  readonly undoReset: (babaId: string) => Promise<void>
  readonly closeBaba: (babaId: string) => Promise<void>
  readonly deleteBaba: (babaId: string) => Promise<void>
  readonly reloadBaba: (babaId: string) => Promise<void>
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
