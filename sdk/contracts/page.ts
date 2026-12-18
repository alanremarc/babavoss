// Page-first runtime states, transitions, and human-first page notices

export type PageState = "CLOSED" | "HEADLESS" | "BROWSER"

export type PageRuntimeKind = "closed" | "headless" | "browser"

export type PageTransitionReason =
  | "open_headless"
  | "open_browser"
  | "promote_browser"
  | "tab_steal"
  | "tab_close"
  | "close"
  | "reload"
  | "idle_evict"
  | "shutdown"

export type PageNoticeKind = "opened_by_person" | "closed_by_person" | "reloaded"

export interface PageNotice {
  readonly kind: PageNoticeKind
  readonly pageId: string
  readonly skill: string
  readonly at: string
}

export interface PageTransitionEffect {
  readonly from: PageState
  readonly to: PageState
  readonly reason: PageTransitionReason
  readonly drainHeadless?: boolean
  readonly stopHeadless?: boolean
  readonly demoteClientId?: string
  readonly promoteClientId?: string
  readonly notice?: PageNoticeKind
}

export interface PageSnapshot {
  readonly pageId: string
  readonly skill: string
  readonly projectDir: string
  readonly state: PageState
  readonly runtime: PageRuntimeKind
  readonly leaderClientId: string | null
  readonly followerClientIds: readonly string[]
  readonly gen: number
  readonly route: string
  readonly createdAt: string
  readonly updatedAt: string
}
