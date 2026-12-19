// One workspace skill as the Studio shell sees it: promptware, runtime facets, and its open and saved tabs

import type { ReactNode } from "react"
import type { ApiPageSummary } from "../sdk/contracts/index.ts"
import type { SkillSummary } from "./skills/salience/index.ts"

export interface SkillEntry {
  readonly skill: string
  readonly title: string
  readonly description: string
  readonly icon: ReactNode
  /** Mounts a UI or viewer page, so it can be opened as a tab. */
  readonly hasUi: boolean
  /** Has a runtime, so it records audit telemetry. */
  readonly hasBaba: boolean
  readonly hasSettings: boolean
  readonly promptware?: SkillSummary
  readonly openTabs: readonly ApiPageSummary[]
  readonly savedTabs: readonly ApiPageSummary[]
}
