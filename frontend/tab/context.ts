// What every part of a home's tab shares: the home, its babas and skills, the settings, and how to ask the voss

import { createContext, useContext } from "react"
import type {
  ApiHomeSummary,
  ApiServiceActionResponse,
  ApiSkillSummary,
  ApiStatusResponse,
  HeldCall,
  SettingsSnapshot,
  StudioBootstrap,
  StudioSettingKey,
  StudioSettings,
  StudioSettingsPatch,
} from "../../sdk/contracts/index.ts"
import type { SkillEntry } from "../core/skill-entry.ts"
import type { VossApi } from "../voss/connection.ts"
import type { Babas } from "./use-babas.ts"

/** Everything a part of the tab can read or ask for. The babas and what is done to them come from `useBabas`. */
export interface StudioContextValue extends Babas {
  readonly bootstrap: StudioBootstrap
  /** The place in view, without the home segment of the address. */
  readonly route: string
  readonly navigate: (to: string, opts?: { readonly replace?: boolean }) => void
  /** The one home this browser tab shows. */
  readonly home: ApiHomeSummary
  readonly skills: readonly ApiSkillSummary[]
  /** One entry per skill of the home, with its babas. */
  readonly skillEntries: readonly SkillEntry[]
  readonly status: ApiStatusResponse | null
  /** Host calls waiting for the person's answer, in every home. */
  readonly heldCalls: readonly HeldCall[]
  readonly settings: StudioSettings
  /** What the person set, and where it is kept. */
  readonly settingsSnapshot: SettingsSnapshot | null
  readonly resolvedDark: boolean
  readonly api: VossApi
  readonly previewSettings: (patch: StudioSettingsPatch) => void
  /** Drops the values of `resetKeys` first, or every value when the list is empty. */
  readonly updateSettings: (patch: StudioSettingsPatch, resetKeys?: readonly StudioSettingKey[]) => Promise<void>
  /** Goes on with the baba of this skill that changed last, or starts its first one. */
  readonly continueSkill: (entry: SkillEntry) => void
  readonly refreshStatus: () => Promise<ApiStatusResponse | null>
  readonly installVossService: () => Promise<ApiServiceActionResponse>
  readonly removeVossService: () => Promise<ApiServiceActionResponse>
  readonly restartVoss: () => Promise<void>
  readonly notify: (text: string) => void
  /** Reads the home again: its babas, its skills, the status and the settings. */
  readonly refreshHome: () => Promise<void>
}

export const StudioContext = createContext<StudioContextValue | null>(null)

export function useStudio(): StudioContextValue {
  const ctx = useContext(StudioContext)

  if (!ctx) {
    throw new Error("useStudio must be used inside StudioContext.Provider")
  }

  return ctx
}
