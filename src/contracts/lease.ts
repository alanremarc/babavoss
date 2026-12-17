// Single Active Leader Lease states, transitions, and human-first session notices

export type LeaseState = "IDLE" | "HEADLESS_LEADER" | "BROWSER_LEADER" | "BROWSER_FOLLOWER"

export type LeaseOwnerKind = "idle" | "headless" | "browser"

export type LeaseReason =
  | "cli_wake"
  | "tab_open"
  | "tab_steal"
  | "tab_close"
  | "idle_evict"
  | "shutdown"

export type SessionNoticeKind = "opened_by_person" | "closed_by_person"

export interface SessionNotice {
  readonly kind: SessionNoticeKind
  readonly skill: string
  readonly session: string
  readonly at: string
}

export interface LeaseTransitionEffect {
  readonly from: LeaseState
  readonly to: LeaseState
  readonly reason: LeaseReason
  readonly drainHeadless?: boolean
  readonly stopHeadless?: boolean
  readonly demoteClientId?: string
  readonly promoteClientId?: string
  readonly notice?: SessionNoticeKind
}

export interface SkillLeaseSnapshot {
  readonly session: string
  readonly skill: string
  readonly state: LeaseState
  readonly owner: LeaseOwnerKind
  readonly leaderClientId: string | null
  readonly followerClientIds: readonly string[]
  readonly gen: number
}
