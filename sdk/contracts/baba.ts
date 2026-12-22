// States of a baba, why they change, and the notices an agent gets about what a person did

/** Asleep on disk, awake on no screen, or awake and shown in at least one browser tab. The program runs in the host either way. */
export type BabaState = "CLOSED" | "HEADLESS" | "BROWSER"

export type BabaRuntimeKind = "closed" | "headless" | "browser"

export type BabaTransitionReason =
  | "open_headless"
  | "open_browser"
  | "tab_close"
  | "close"
  | "reload"
  | "idle_evict"
  | "stopped"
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
  readonly notice?: BabaNoticeKind
}

export interface BabaSnapshot {
  readonly babaId: string
  readonly skill: string
  readonly homeDir: string
  readonly state: BabaState
  readonly runtime: BabaRuntimeKind
  /** The VM that runs the baba, or null while it sleeps. */
  readonly runnerClientId: string | null
  /** The browser tabs that show it. */
  readonly screenClientIds: readonly string[]
  readonly gen: number
  readonly route: string
  readonly createdAt: string
  readonly updatedAt: string
}
