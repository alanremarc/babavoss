// WebSocket RPC frames between Baba Studio Host and Baba VMs plus CLI/Studio control API envelopes

import type { AuditEvent, AuditSettingsPatch, DiagnosticReport, JournalEntry, LayeredAuditSettings } from "./audit.ts"
import type { CallCause, HeldCall } from "./calls.ts"
import type { ViewDiff, ViewReadResult } from "./diff.ts"
import type { HostErrorShape } from "./errors.ts"
import type { CapabilityDeclarations, CapabilityName, SkillBundleMode, SkillSourceKind } from "./manifest.ts"
import type { BabaNotice, BabaRuntimeKind } from "./baba.ts"
import type { BabaChange } from "./save.ts"
import type { ConfigLayer } from "./scope.ts"
import type { LayeredSkillSettingsSnapshot, SkillSettingsValues, StudioSettings } from "./settings.ts"
import type { ActResult, FsWatchEvent, BabaView } from "./program.ts"

export type ClientRole = "browser" | "headless"

export type RpcClientToDaemon =
  | {
      readonly type: "hello"
      readonly role: ClientRole
    }
  | {
      readonly type: "ready"
    }
  | {
      readonly type: "reply"
      readonly id: string
      readonly ok: true
      readonly result: unknown
    }
  | {
      readonly type: "reply"
      readonly id: string
      readonly ok: false
      readonly error: HostErrorShape
    }
  | {
      readonly type: "syscall"
      readonly id: string
      readonly method: CapabilityName
      readonly params: unknown
      readonly cause?: CallCause
    }
  | {
      readonly type: "person_act"
      readonly id: string
      readonly action: string
      readonly payload?: unknown
      readonly route?: string
    }
  | {
      readonly type: "person_view"
      readonly id: string
      readonly route: string
    }
  | {
      readonly type: "skill_settings_get"
      readonly id: string
    }
  | {
      readonly type: "skill_settings_patch"
      readonly id: string
      readonly layer?: ConfigLayer
      readonly values?: SkillSettingsValues
      readonly reset?: boolean
      readonly keys?: readonly string[]
    }

export type RpcDaemonToClient =
  | {
      readonly type: "lease_assigned"
      readonly role: "leader" | "follower"
      readonly clientId: string
      readonly gen: number
      readonly snapshot?: unknown
      readonly hasSnapshot: boolean
    }
  | {
      readonly type: "lease_demoted"
      readonly reason: string
    }
  | {
      // A browser tab now shows the baba.
      readonly type: "screen"
      readonly clientId: string
      readonly gen: number
    }
  | {
      readonly type: "reload"
      readonly bundleSha256: string
      readonly gen: number
    }
  | {
      readonly type: "appearance_push"
      readonly settings: StudioSettings
    }
  | {
      readonly type: "skill_settings_push"
      readonly skillSettings: LayeredSkillSettingsSnapshot
    }
  | {
      readonly type: "skill_settings_result"
      readonly id: string
      readonly ok: true
      readonly skillSettings: LayeredSkillSettingsSnapshot
    }
  | {
      readonly type: "skill_settings_result"
      readonly id: string
      readonly ok: false
      readonly error: HostErrorShape
    }
  | {
      readonly type: "vm_view"
      readonly id: string
      readonly route: string
      readonly cause?: CallCause
    }
  | {
      readonly type: "vm_act"
      readonly id: string
      readonly action: string
      readonly payload?: unknown
      readonly route?: string
      readonly cause?: CallCause
    }
  | {
      readonly type: "vm_dump"
      readonly id: string
    }
  | {
      readonly type: "vm_load"
      readonly id: string
      readonly snapshot: unknown
    }
  | {
      readonly type: "syscall_result"
      readonly id: string
      readonly ok: true
      readonly result: unknown
    }
  | {
      readonly type: "syscall_result"
      readonly id: string
      readonly ok: false
      readonly error: HostErrorShape
    }
  | {
      readonly type: "person_act_result"
      readonly id: string
      readonly gen: number
      readonly result: ActResult
      readonly view?: BabaView
    }
  | {
      readonly type: "person_view_result"
      readonly id: string
      readonly gen: number
      readonly view: BabaView
    }
  | {
      readonly type: "view_push"
      readonly gen: number
      readonly view: BabaView
    }
  | {
      readonly type: "fs_watch_event"
      readonly event: FsWatchEvent
    }
  | {
      // With an id: a tab's request failed. Without: the baba cannot run, and the tab's connection ends.
      readonly type: "error"
      readonly id?: string
      readonly error: HostErrorShape
    }

export interface ApiSkillSummary {
  readonly name: string
  readonly description: string
  readonly version: string
  readonly source?: SkillSourceKind
  readonly mode: SkillBundleMode
  readonly hasUi: boolean
  readonly hasSettings?: boolean
  readonly bundleSha256: string
  readonly capabilities: CapabilityDeclarations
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
  readonly defaultHomeSlug?: string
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
  readonly runtime: BabaRuntimeKind
  readonly open?: boolean
  readonly gen: number
  readonly route: string
  readonly url: string
  readonly studioUrl: string
  readonly updatedAt: string
  readonly hasSave: boolean
  /** The state cleared by the last reset is still kept. */
  readonly canUndo?: boolean
  /** Who the baba is, from its birth. `title` is what it is about now. */
  readonly name?: string
  /** Where the two images of its pill are served. */
  readonly avatar: string
  readonly blueprintAvatar: string
  readonly change?: BabaChange
  /** Why this baba stays on its old code: its blueprint's new code did not start or did not accept its state. */
  readonly updateFailed?: string
  /** Another host runs this baba now. */
  readonly runsElsewhere?: boolean
  /** Names the baba from the outside in: `voss/home/baba`. Absent while its home is not known to the voss. */
  readonly address?: string
}

/** `POST /__api/babas/<babaId>/rename`. An empty name brings back the one from birth. */
export interface ApiRenameBabaRequest {
  readonly name: string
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

export interface ApiOpenBabaRequest {
  readonly skill: string
  readonly babaId?: string
  readonly headless?: boolean
  readonly homeDir?: string
}

export interface ApiOpenBabaResponse {
  readonly babaId: string
  readonly skill: string
  readonly name?: string
  readonly runtime: BabaRuntimeKind
  readonly gen: number
  readonly url: string
  readonly studioUrl: string
  readonly resumed: boolean
}

export interface ApiCloseBabaRequest {
  readonly babaId: string
  readonly homeDir?: string
}

export interface ApiCloseBabaResponse {
  readonly ok: true
  readonly babaId: string
  readonly gen: number
  readonly saved: boolean
}

export interface ApiReloadBabaRequest {
  readonly babaId: string
  readonly homeDir?: string
}

export interface ApiReloadBabaResponse {
  readonly ok: true
  readonly babaId: string
  readonly skill: string
  readonly gen: number
  readonly bundleSha256: string
  /** Why the baba was reloaded on its old code. */
  readonly updateFailed?: string
}

export interface ApiResetBabaRequest {
  readonly homeDir?: string
  readonly home?: string
}

export interface ApiResetBabaResponse {
  readonly ok: true
  readonly babaId: string
  readonly skill: string
  readonly gen: number
  readonly canUndo: boolean
}

export interface ApiUndoResetRequest {
  readonly homeDir?: string
  readonly home?: string
}

export interface ApiUndoResetResponse {
  readonly ok: true
  readonly babaId: string
  readonly skill: string
  readonly gen: number
  /** The undo replaced newer work, which another undo brings back. */
  readonly canUndo: boolean
}

export interface ApiViewRequest {
  readonly babaId: string
  readonly route: string
  readonly full?: boolean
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
  readonly homeDir?: string
  readonly steps: readonly ApiBatchStep[]
}

export interface ApiBatchStepResult {
  readonly index: number
  readonly step: ApiBatchStep
  readonly ok: boolean
  readonly status: 200 | 202 | 409 | 422 | 500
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
  readonly scope?: "user" | "home" | "all"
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

export type HostRunMode = "ephemeral" | "service"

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

export interface HostHealth {
  readonly status: "healthy" | "degraded"
  readonly rssBytes: number
  readonly heapUsedBytes: number
  readonly heapTotalBytes: number
  readonly cpuPercent: number
  readonly openBabas: number
  readonly browserBabas: number
  readonly headlessBabas: number
  readonly sseClients: number
  readonly heldCalls: number
}

export interface ApiStatusResponse {
  readonly pid: number
  readonly port: number
  readonly version: string
  readonly dataDir: string
  readonly uptimeMs: number
  readonly headlessBackend: string
  readonly mode: HostRunMode
  readonly service: ServiceStatus
  readonly health: HostHealth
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
  readonly mode: HostRunMode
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

export interface FsDirectoryEntry {
  readonly name: string
  readonly path: string
  readonly displayPath: string
  readonly isGit: boolean
  readonly isWorktree: boolean
  readonly branch?: string
  readonly repoRoot?: string
  readonly skillCount: number
  readonly babaCount: number
  readonly updatedAt?: string
}

export interface ApiFsDiscoverResponse {
  readonly userHomeDir: string
  readonly nativePickerSupported: boolean
  readonly homes: readonly FsDirectoryEntry[]
}

export interface ApiFsBrowseResponse {
  readonly userHomeDir: string
  readonly dir: string
  readonly displayDir: string
  readonly parentDir: string | null
  readonly prefix: string
  readonly exists: boolean
  readonly current?: FsDirectoryEntry
  readonly entries: readonly FsDirectoryEntry[]
}

export interface ApiFsPickResponse {
  readonly ok: boolean
  readonly supported: boolean
  readonly cancelled?: boolean
  readonly path?: string
  readonly message?: string
}
