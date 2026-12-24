// What the voss puts into the page of Baba Studio: how to reach it, and everything the first screen needs

import type { HeldCall } from "./calls.ts"
import type { SkillsView } from "./promptware.ts"
import type { ApiBabaSummary, ApiFolder, ApiSkillSummary, ApiStatusResponse } from "./rpc.ts"
import type { SettingsSnapshot, StudioSettings } from "./settings.ts"

/** What the page starts with. */
export interface StudioInitialState {
  /** The folder the address is about: the one it names, or the one its baba points at. */
  readonly homeDir?: string
  readonly folders: readonly ApiFolder[]
  readonly worktrees: readonly ApiFolder[]
  /** Every baba of the voss, those asleep too. */
  readonly babas: readonly ApiBabaSummary[]
  /** The skills and the promptware of `homeDir`. */
  readonly skills: readonly ApiSkillSummary[]
  readonly promptware?: SkillsView
  /** Every call that waits. */
  readonly calls: readonly HeldCall[]
  readonly status?: ApiStatusResponse
  readonly settings?: SettingsSnapshot
}

export interface StudioBootstrap {
  readonly port: number
  readonly token: string
  readonly bootId?: string
  /** What the person calls this voss: the machine's name. */
  readonly vossName: string
  /** The voss as an address writes it: the first part of `voss/baba`. */
  readonly vossAddress?: string
  readonly version: string
  readonly settings: StudioSettings
  readonly initial: StudioInitialState
}
