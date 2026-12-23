// What the voss puts into the page of Baba Studio: how to reach it, and everything the first screen needs

import type { HeldCall } from "./calls.ts"
import type { SkillsView } from "./promptware.ts"
import type { ApiBabaSummary, ApiHomeSummary, ApiSkillSummary, ApiStatusResponse } from "./rpc.ts"
import type { LayeredSettingsSnapshot, StudioSettings } from "./settings.ts"

/** What the voss put in the page: the home `homeSlug`, or its own sheet when there is none. */
export interface StudioInitialState {
  readonly homeSlug?: string
  /** The address named a home that is not registered. */
  readonly unknownHome?: string
  readonly homes: readonly ApiHomeSummary[]
  readonly skills: readonly ApiSkillSummary[]
  readonly babas: readonly ApiBabaSummary[]
  /** Every call that waits, whichever home its baba lives in. */
  readonly calls: readonly HeldCall[]
  readonly status?: ApiStatusResponse
  readonly layeredSettings?: LayeredSettingsSnapshot
  readonly promptware?: SkillsView
}

export interface StudioBootstrap {
  readonly port: number
  readonly token: string
  readonly bootId?: string
  /** What the person calls this voss: the machine's name. */
  readonly vossName: string
  /** The voss as an address writes it: the first part of `voss/home/baba`. */
  readonly vossAddress?: string
  readonly version: string
  readonly settings: StudioSettings
  readonly initial: StudioInitialState
}
