// Baba-first runtime states, transitions, and human-first baba notices

export type BabaState = "CLOSED" | "HEADLESS" | "BROWSER"

export type BabaRuntimeKind = "closed" | "headless" | "browser"

export type BabaTransitionReason =
  | "open_headless"
  | "open_browser"
  | "promote_browser"
  | "tab_steal"
  | "tab_close"
  | "close"
  | "reload"
  | "idle_evict"
  | "shutdown"
  | "reset"
  | "undo_reset"

export type BabaNoticeKind = "opened_by_person" | "closed_by_person" | "reloaded" | "answered"

export interface BabaNotice {
  readonly kind: BabaNoticeKind
  readonly babaId: string
  readonly skill: string
  readonly at: string
  // Set on "answered": how the operation ended after the person answered the host call it waited on.
  readonly text?: string
}

export interface BabaTransitionEffect {
  readonly from: BabaState
  readonly to: BabaState
  readonly reason: BabaTransitionReason
  readonly drainHeadless?: boolean
  readonly stopHeadless?: boolean
  readonly demoteClientId?: string
  readonly promoteClientId?: string
  readonly notice?: BabaNoticeKind
}

export interface BabaSnapshot {
  readonly babaId: string
  readonly skill: string
  readonly homeDir: string
  readonly state: BabaState
  readonly runtime: BabaRuntimeKind
  readonly leaderClientId: string | null
  readonly followerClientIds: readonly string[]
  readonly gen: number
  readonly route: string
  readonly createdAt: string
  readonly updatedAt: string
}
