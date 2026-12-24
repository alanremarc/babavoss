// What every part of a tab shares: where it is, the babas, the folders and their skills, the settings, and how to ask the voss

import { createContext, useContext } from "react"
import type {
  ApiFolder,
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
  /** The place in view. A baba's is its id, whatever the link shows. */
  readonly route: string
  readonly navigate: (to: string, opts?: { readonly replace?: boolean }) => void
  /** The path of the folder this tab is about: the one its page names, or its baba points at. Null on a page of the voss. */
  readonly here: string | null
  /** Those that babas point at, and `here`. */
  readonly folders: readonly ApiFolder[]
  /** The other checkouts of their repositories, which no baba points at. */
  readonly worktrees: readonly ApiFolder[]
  /** The skills of `here`. */
  readonly skills: readonly ApiSkillSummary[]
  /** One entry per skill of `here`, with its babas. */
  readonly skillEntries: readonly SkillEntry[]
  /** The entries of every folder whose skills were read, by its path. */
  readonly entriesIn: ReadonlyMap<string, readonly SkillEntry[]>
  /** Reads the skills of one folder. */
  readonly look: (path: string) => Promise<void>
  /** Reads the skills of every folder, for as long as it was last called with true. */
  readonly lookEverywhere: (every: boolean) => void
  readonly status: ApiStatusResponse | null
  /** Host calls waiting for the person's answer. */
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
  /** Reads the babas, the folders, their skills, the status and the settings again. */
  readonly rescan: () => Promise<void>
}

export const StudioContext = createContext<StudioContextValue | null>(null)

export function useStudio(): StudioContextValue {
  const ctx = useContext(StudioContext)

  if (!ctx) {
    throw new Error("useStudio must be used inside StudioContext.Provider")
  }

  return ctx
}
