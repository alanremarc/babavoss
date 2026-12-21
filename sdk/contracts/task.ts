// Task-first runtime states, transitions, and human-first task notices

export type TaskState = "CLOSED" | "HEADLESS" | "BROWSER"

export type TaskRuntimeKind = "closed" | "headless" | "browser"

export type TaskTransitionReason =
  | "open_headless"
  | "open_browser"
  | "promote_browser"
  | "tab_steal"
  | "tab_close"
  | "close"
  | "reload"
  | "idle_evict"
  | "shutdown"

export type TaskNoticeKind = "opened_by_person" | "closed_by_person" | "reloaded" | "answered"

export interface TaskNotice {
  readonly kind: TaskNoticeKind
  readonly taskId: string
  readonly skill: string
  readonly at: string
  // Set on "answered": how the operation ended after the person answered the host call it waited on.
  readonly text?: string
}

export interface TaskTransitionEffect {
  readonly from: TaskState
  readonly to: TaskState
  readonly reason: TaskTransitionReason
  readonly drainHeadless?: boolean
  readonly stopHeadless?: boolean
  readonly demoteClientId?: string
  readonly promoteClientId?: string
  readonly notice?: TaskNoticeKind
}

export interface TaskSnapshot {
  readonly taskId: string
  readonly skill: string
  readonly projectDir: string
  readonly state: TaskState
  readonly runtime: TaskRuntimeKind
  readonly leaderClientId: string | null
  readonly followerClientIds: readonly string[]
  readonly gen: number
  readonly route: string
  readonly createdAt: string
  readonly updatedAt: string
}
