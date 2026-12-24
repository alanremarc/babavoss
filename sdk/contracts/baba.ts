// The status of a baba, why it changes, and the notices an agent gets about what a person did

/** Only its folder exists; the voss runs it; the voss runs it and at least one browser tab shows it. */
export type BabaStatus = "asleep" | "awake" | "shown"

export type BabaTransitionReason =
  | "woke"
  | "shown"
  | "left"
  | "close"
  | "reload"
  | "unused"
  | "stopped"
  | "shutdown"
  | "reset"
  | "undo"
  | "fork"
  | "forked"

export type BabaNoticeKind = "opened_by_person" | "closed_by_person" | "reloaded" | "answered"

export interface BabaNotice {
  readonly kind: BabaNoticeKind
  readonly babaId: string
  readonly tool: string
  readonly at: string
  // Set on "answered": how the operation ended after the person answered the host call it waited on.
  readonly text?: string
}

export interface BabaTransitionEffect {
  readonly from: BabaStatus
  readonly to: BabaStatus
  readonly reason: BabaTransitionReason
  readonly notice?: BabaNoticeKind
}

/** A baba as the voss knows it at one moment. */
export interface BabaInfo {
  readonly babaId: string
  readonly tool: string
  readonly folder: string
  readonly status: BabaStatus
  /** The VM that runs the baba, or null while it sleeps. */
  readonly vmId: string | null
  /** The browser tabs that show it. */
  readonly screenIds: readonly string[]
  readonly gen: number
  readonly route: string
  readonly createdAt: string
  readonly updatedAt: string
}
