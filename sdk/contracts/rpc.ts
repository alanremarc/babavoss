// WebSocket frames between the voss and the screens that show a baba, and the HTTP API of the CLI and Studio

import type { AuditEvent, AuditSettingsPatch, DiagnosticReport, JournalEntry, LayeredAuditSettings } from "./audit.ts"
import type { HeldCall } from "./calls.ts"
import type { ViewDiff, ViewReadResult } from "./diff.ts"
import type { HostErrorShape } from "./errors.ts"
import type { DeclaredPaths, SkillSourceKind } from "./firmware.ts"
import type { BabaNotice, BabaStatus } from "./baba.ts"
import type { BabaChange } from "./save.ts"
import type { ConfigLayer, LayeredSkillSettingsSnapshot, SkillSettingsValues, StudioSettings } from "./settings.ts"
import type { ActResult, BabaView } from "./program.ts"

export type ScreenToVoss =
  | {
      // It names no gen: a person acts on the newest view.
      readonly type: "act"
      readonly id: string
      readonly action: string
      readonly payload?: unknown
      readonly route?: string
    }
  | { readonly type: "view"; readonly id: string; readonly route: string }
  | { readonly type: "skill_settings_get"; readonly id: string }
  | {
      readonly type: "skill_settings_patch"
      readonly id: string
      readonly layer?: ConfigLayer
      readonly values?: SkillSettingsValues
      readonly reset?: boolean
      readonly keys?: readonly string[]
    }

export type VossToScreen =
  // The first frame: this browser tab now shows the baba.
  | { readonly type: "screen"; readonly gen: number }
  | {
      readonly type: "act_result"
      readonly id: string
      readonly gen: number
      readonly result: ActResult
      readonly view?: BabaView
    }
  | {
      readonly type: "view_result"
      readonly id: string
      readonly gen: number
      readonly view: BabaView
    }
  | { readonly type: "view_push"; readonly gen: number; readonly view: BabaView }
  | { readonly type: "reload" }
  | { readonly type: "appearance_push"; readonly settings: StudioSettings }
  | { readonly type: "skill_settings_push"; readonly skillSettings: LayeredSkillSettingsSnapshot }
  | {
      readonly type: "skill_settings_result"
      readonly id: string
      readonly ok: true
      readonly skillSettings: LayeredSkillSettingsSnapshot
    }
  | { readonly type: "skill_settings_result"; readonly id: string; readonly ok: false; readonly error: HostErrorShape }
  | {
      // With an id: a request of the screen failed. Without: the baba cannot run, and the connection ends.
      readonly type: "error"
      readonly id?: string
      readonly error: HostErrorShape
    }

export interface ApiSkillSummary {
  readonly name: string
  readonly description: string
  /** Git's hash of the firmware file. */
  readonly version: string
  /** What its author calls the version. */
  readonly versionLabel?: string
  /** The firmware file. */
  readonly path: string
  readonly source?: SkillSourceKind
  readonly hasUi: boolean
  readonly hasSettings?: boolean
  readonly paths: DeclaredPaths
  /** Why the file cannot be used. */
  readonly broken?: string
  /** Where the blueprint's image is served. */
  readonly avatar: string
}

export interface HomeRecord {
  readonly slug: string
  readonly name: string
  readonly path: string
  readonly addedAt: string
  readonly lastSeenAt: string
}

export interface ApiHomeSummary extends HomeRecord {
  readonly displayPath?: string
  readonly isGit?: boolean
  readonly isWorktree?: boolean
  readonly branch?: string
  readonly repoRoot?: string
  readonly exists: boolean
  /** Names the home from the outside in: `voss/home`, where a git worktree is `repository@branch`. */
  readonly address?: string
  readonly skillCount: number
  readonly openBabas: number
  readonly savedBabas: number
}

export interface ApiHomesResponse {
  readonly homes: readonly ApiHomeSummary[]
  /** The checkouts of the homes' repositories that no home was opened in yet. */
  readonly worktrees?: readonly ApiWorktree[]
}

/** A checkout of a repository that is no home yet. The main one is no worktree. */
export interface ApiWorktree {
  readonly name: string
  readonly path: string
  readonly displayPath: string
  readonly isWorktree?: boolean
  readonly branch?: string
  readonly repoRoot: string
}

export interface ApiAddHomeRequest {
  readonly path: string
  readonly name?: string
}

export interface ApiSkillsResponse {
  readonly skills: readonly ApiSkillSummary[]
}

export interface ApiBabaSummary {
  readonly babaId: string
  readonly skill: string
  readonly title?: string
  readonly homeDir: string
  readonly status: BabaStatus
  readonly open?: boolean
  readonly gen: number
  readonly route: string
  readonly url: string
  readonly studioUrl: string
  readonly updatedAt: string
  readonly saved: boolean
  /** It has a snapshot to put back. */
  readonly canUndo?: boolean
  /** Who the baba is, from its birth. `title` is what it is about now. */
  readonly name?: string
  /** Where the two images of its pill are served. */
  readonly avatar: string
  readonly blueprintAvatar: string
  readonly change?: BabaChange
  /** Why this baba stays on its old code: its blueprint's new code did not start, did not accept its state, or was left by an undo. */
  readonly updateFailed?: string
  /** Another voss runs this baba now. */
  readonly runsElsewhere?: boolean
  /** Names the baba from the outside in: `voss/home/baba`. Absent while its home is not known to the voss. */
  readonly address?: string
}

/** `POST /__api/babas/<babaId>/rename`. An empty name brings back the one from birth. */
export interface ApiRenameBabaRequest {
  readonly name: string
  readonly home?: string
  readonly homeDir?: string
}

export interface ApiRenameBabaResponse {
  readonly ok: true
  readonly babaId: string
  readonly name?: string
}

/** `POST /__api/babas/<babaId>/avatar`. Without an SVG the baba gets a newly drawn avatar. */
export interface ApiAvatarBabaRequest {
  readonly svg?: string
  readonly home?: string
  readonly homeDir?: string
}

export interface ApiAvatarBabaResponse {
  readonly ok: true
  readonly babaId: string
  readonly name?: string
  /** Why the blueprint's own rule was not used. */
  readonly problem?: string
}

export interface ApiBabasResponse {
  readonly notices: readonly BabaNotice[]
  readonly babas: readonly ApiBabaSummary[]
}

/**
 * `POST /__api/babas`. A request names its home with `home`, a slug, or with `homeDir`, a path. This holds for every
 * request below that has both.
 */
export interface ApiOpenBabaRequest {
  readonly skill: string
  readonly babaId?: string
  readonly home?: string
  readonly homeDir?: string
}

export interface ApiOpenBabaResponse {
  readonly babaId: string
  readonly skill: string
  readonly name?: string
  readonly status: BabaStatus
  readonly gen: number
  readonly url: string
  readonly studioUrl: string
  readonly resumed: boolean
}

/** `POST /__api/give`: a firmware file for the baba named by `to`, or for a new one in the home. */
export interface ApiGiveRequest {
  /** An absolute path. */
  readonly file: string
  readonly to?: string
  readonly home?: string
  readonly homeDir?: string
}

export interface ApiGiveResponse extends ApiOpenBabaResponse {
  readonly version: string
}

/** `POST /__api/babas/<babaId>/close`. */
export interface ApiCloseBabaRequest {
  readonly home?: string
  readonly homeDir?: string
}

export interface ApiCloseBabaResponse {
  readonly ok: true
  readonly babaId: string
  readonly gen: number
  readonly saved: boolean
}

/** `POST /__api/babas/<babaId>/reload`. */
export interface ApiReloadBabaRequest {
  readonly home?: string
  readonly homeDir?: string
}

export interface ApiReloadBabaResponse {
  readonly ok: true
  readonly babaId: string
  readonly skill: string
  readonly gen: number
  readonly version: string
  /** Why the baba was reloaded on its old code. */
  readonly updateFailed?: string
}

export interface ApiResetBabaRequest {
  readonly home?: string
  readonly homeDir?: string
}

export interface ApiResetBabaResponse {
  readonly ok: true
  readonly babaId: string
  readonly skill: string
  readonly gen: number
  /** It has a snapshot to put back. */
  readonly canUndo: boolean
}

/** What was about to replace the state when a snapshot was taken. `version` is the first write of a new version. */
export type SnapshotReason = "reset" | "undo" | "version"

/** One snapshot of a baba, without its state. */
export interface ApiSnapshot {
  readonly gen: number
  readonly takenAt: string
  readonly reason: SnapshotReason
  /** The firmware that wrote the state, or empty when the state names none. */
  readonly version: string
  /** That version can be found now. */
  readonly found: boolean
}

/** `GET /__api/babas/<babaId>/snapshots`, the newest snapshot first. */
export interface ApiSnapshotsResponse {
  readonly babaId: string
  readonly snapshots: readonly ApiSnapshot[]
}

/** `POST /__api/babas/<babaId>/undo`. Without a gen the newest snapshot is put back. */
export interface ApiUndoRequest {
  readonly gen?: number
  readonly home?: string
  readonly homeDir?: string
}

export interface ApiUndoResponse {
  readonly ok: true
  readonly babaId: string
  readonly skill: string
  readonly gen: number
  /** The firmware the baba has now. */
  readonly version: string
  readonly snapshot: ApiSnapshot
  /** The state the undo replaced is kept, so another undo brings it back. */
  readonly canUndo: boolean
  /** The baba went back to an older version, and does not follow its file by itself. */
  readonly updateFailed?: string
}

export interface ApiViewRequest {
  readonly babaId: string
  readonly route: string
  readonly full?: boolean
  readonly home?: string
  readonly homeDir?: string
}

export interface ApiViewResponse {
  readonly babaId: string
  readonly skill: string
  readonly notices: readonly BabaNotice[]
  readonly result: ViewReadResult
  // This baba's host calls that still need the person's answer.
  readonly waiting?: readonly HeldCall[]
}

export interface ApiActRequest {
  readonly babaId: string
  readonly action: string
  readonly payload?: unknown
  readonly gen: number
  readonly route?: string
  readonly home?: string
  readonly homeDir?: string
}

export interface ApiActOkResponse {
  readonly ok: true
  readonly status: 200
  readonly babaId: string
  readonly skill: string
  readonly gen: number
  readonly quiet: boolean
  readonly route?: string
  readonly summary?: string
  readonly notices: readonly BabaNotice[]
  readonly view?: ViewReadResult
}

export interface ApiActRefusalResponse {
  readonly ok: false
  readonly status: 422
  readonly babaId: string
  readonly skill: string
  readonly gen: number
  readonly reason: string
  readonly notices: readonly BabaNotice[]
  // Set on the refusal that completes a friction streak: the moment to ask the agent why.
  readonly journalInvite?: boolean
}

export interface ApiActConflictResponse {
  readonly ok: false
  readonly status: 409
  readonly babaId: string
  readonly skill: string
  readonly expectedGen: number
  readonly currentGen: number
  readonly diff?: ViewDiff
  readonly view?: BabaView
  readonly notices: readonly BabaNotice[]
  readonly journalInvite?: boolean
}

// The act has not finished. It continues once the person answers this host call.
export interface ApiActWaitingResponse {
  readonly ok: false
  readonly status: 202
  readonly babaId: string
  readonly skill: string
  readonly gen: number
  readonly waiting: HeldCall
  readonly notices: readonly BabaNotice[]
}

export type ApiActResponse =
  | ApiActOkResponse
  | ApiActWaitingResponse
  | ApiActRefusalResponse
  | ApiActConflictResponse

export type ApiBatchStep =
  | {
      readonly kind: "view"
      readonly babaId: string
      readonly route: string
      readonly full?: boolean
    }
  | {
      readonly kind: "act"
      readonly babaId: string
      readonly action: string
      readonly payload?: unknown
      readonly route?: string
    }

export interface ApiBatchRequest {
  readonly startGen?: number
  readonly home?: string
  readonly homeDir?: string
  readonly steps: readonly ApiBatchStep[]
}

export interface ApiBatchStepResult {
  readonly index: number
  readonly step: ApiBatchStep
  readonly ok: boolean
  readonly status: 200 | 202 | 409 | 422 | 423 | 500
  readonly gen?: number
  readonly view?: ViewReadResult
  readonly act?: ApiActResponse
  readonly error?: HostErrorShape
}

export interface ApiBatchResponse {
  readonly ok: boolean
  readonly notices: readonly BabaNotice[]
  readonly results: readonly ApiBatchStepResult[]
}

export interface ApiAuditResponse {
  readonly babaId?: string
  readonly skill?: string
  readonly scope?: "person" | "home" | "all"
  readonly homeSlug?: string
  readonly events: readonly AuditEvent[]
  readonly journal: readonly JournalEntry[]
  readonly report: DiagnosticReport
  readonly settings?: LayeredAuditSettings
}

export interface ApiAuditSettingsPatchRequest extends AuditSettingsPatch {
  readonly layer?: ConfigLayer
  readonly home?: string
  readonly homeDir?: string
  readonly reset?: boolean
}

export interface ApiDiagnoseResponse {
  readonly babaId?: string
  readonly report: DiagnosticReport
}

export type VossRunMode = "temporary" | "service"

export type ServiceManagerKind = "systemd" | "launchd" | "none"

export interface ServiceStatus {
  readonly supported: boolean
  readonly platform: "linux" | "darwin" | "unsupported"
  readonly manager: ServiceManagerKind
  readonly installed: boolean
  readonly active: boolean
  readonly unitFile?: string
  readonly installCommand: string
  readonly removeCommand: string
}

export interface VossHealth {
  readonly status: "healthy" | "degraded"
  readonly rssBytes: number
  readonly heapUsedBytes: number
  readonly heapTotalBytes: number
  readonly cpuPercent: number
  /** Every baba the voss runs, shown or not. */
  readonly awakeBabas: number
  readonly shownBabas: number
  readonly sseClients: number
  readonly heldCalls: number
}

export interface ApiStatusResponse {
  readonly pid: number
  readonly port: number
  readonly version: string
  readonly dataDir: string
  readonly uptimeMs: number
  readonly vm: string
  readonly mode: VossRunMode
  readonly service: ServiceStatus
  readonly health: VossHealth
}

export interface ApiServiceActionResponse {
  readonly ok: boolean
  readonly action: "install" | "remove"
  readonly unitFile?: string
  readonly handingOff?: boolean
  readonly service: ServiceStatus
  readonly message?: string
}

export interface ApiRestartResponse {
  readonly ok: true
  readonly mode: VossRunMode
  readonly message: string
}

export type StudioEventKind =
  | "babas_changed"
  | "homes_changed"
  | "skills_changed"
  | "settings_changed"
  | "audit_event"
  | "baba_reloaded"
  | "calls_changed"

export interface StudioEvent {
  readonly type: StudioEventKind
  readonly at: string
  readonly payload?: unknown
}

/** `GET /__api/place?path=<typed path>`: a folder that can be opened as a home, or a firmware file. Anything else is a 404. */
export interface ApiPlaceResponse {
  readonly kind: "folder" | "firmware"
  readonly path: string
  readonly displayPath: string
  /** The folder's, or what the firmware calls itself. */
  readonly name: string
  /** When to make a baba from the firmware. */
  readonly description?: string
  readonly hasUi?: boolean
  /** Names the home when the folder is one already. */
  readonly slug?: string
  readonly isWorktree?: boolean
  readonly branch?: string
  readonly repoRoot?: string
}
