// Shared React context of one home's tab: the home, its babas and skills, the voss's API, and settings sync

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
import type { Babas } from "./use-babas.ts"

/** What the voss put in the page: the home `homeSlug`, or its own sheet when there is none. */
export interface StudioInitialState {
  readonly homeSlug?: string
  /** The address named a home that is not registered. */
  readonly unknownHome?: string
  readonly homes?: readonly ApiHomeSummary[]
  readonly skills?: readonly ApiSkillSummary[]
  readonly babas?: readonly ApiBabaSummary[]
  /** Every call that waits, whichever home its baba lives in. */
  readonly heldCalls?: readonly HeldCall[]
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
  /** What the person calls this voss: the machine's name. */
  readonly vossName: string
  /** The voss as an address writes it: the first part of `voss/home/baba`. */
  readonly vossAddress?: string
  readonly version: string
  readonly settings: StudioSettings
  readonly initial?: StudioInitialState
}

/** Everything a part of the tab can read or ask for. The babas and what is done to them come from `useBabas`. */
export interface StudioContextValue extends Babas {
  readonly bootstrap: StudioBootstrap
  /** The place in view, without the home segment of the address. */
  readonly route: string
  readonly navigate: (to: string) => void
  /** The one home this browser tab hosts. */
  readonly home: ApiHomeSummary
  readonly skills: readonly ApiSkillSummary[]
  readonly promptware: SkillsView | null
  /** One entry per skill of the home, with its babas. */
  readonly skillEntries: readonly SkillEntry[]
  readonly status: ApiStatusResponse | null
  /** Host calls waiting for the person's answer, in every home. */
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
  /** Goes on with the baba of this skill that changed last, or starts its first one. */
  readonly continueSkill: (entry: SkillEntry) => void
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
