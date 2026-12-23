// The facts of the route `/page` as the screen reads them, and how its controls act

import type { ProposalStatus, SectionFact } from "../blueprint.ts"
import type { ShellStatus } from "../shell.ts"

export type { ProposalStatus, SectionFact }

export interface ProposalFact {
  readonly id: number
  readonly status: ProposalStatus
  readonly text: string
  readonly why?: string
  readonly section?: string
}

export interface RemovedFact {
  readonly key: string
  readonly heading: string
  readonly was: string
}

export interface PageFacts {
  readonly goal: string
  readonly branch: string
  readonly base: string
  readonly problem?: string
  readonly design: string
  readonly preview: ShellStatus
  readonly sections: readonly SectionFact[]
  readonly removed: readonly RemovedFact[]
  readonly list: readonly ProposalFact[]
}

/** Sends one action, and gives the reason back when the baba refused it. */
export type Run = (action: string, payload?: Record<string, unknown>) => Promise<string | null>

export const DOT: Record<ProposalStatus, string> = {
  open: "bg-primary",
  settled: "bg-success",
  dropped: "bg-muted-foreground/45",
}
