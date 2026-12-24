// WebSocket frames between the voss and the screens that show a baba, and the HTTP API of the CLI and Studio

import type { AuditEvent, AuditSettingsPatch, AuditSettingsSnapshot, DiagnosticReport, JournalEntry } from "./audit.ts"
import type { HeldCall } from "./calls.ts"
import type { ViewDiff, ViewReadResult } from "./diff.ts"
import type { HostErrorShape } from "./errors.ts"
import type { ActResult, BabaView, DeclaredPaths, ToolSourceKind } from "./firmware.ts"
import type { BabaNotice, BabaStatus } from "./baba.ts"
import type { BabaChange } from "./save.ts"
import type { StudioSettings, ToolSettingsSnapshot, ToolSettingsValues } from "./settings.ts"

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
  | { readonly type: "tool_settings_get"; readonly id: string }
  | {
      readonly type: "tool_settings_patch"
      readonly id: string
      readonly values?: ToolSettingsValues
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
  | { readonly type: "tool_settings_push"; readonly toolSettings: ToolSettingsSnapshot }
  | {
      readonly type: "tool_settings_result"
      readonly id: string
      readonly ok: true
      readonly toolSettings: ToolSettingsSnapshot
    }
  | { readonly type: "tool_settings_result"; readonly id: string; readonly ok: false; readonly error: HostErrorShape }
  | {
      // With an id: a request of the screen failed. Without: the baba cannot run, and the connection ends.
      readonly type: "error"
      readonly id?: string
      readonly error: HostErrorShape
    }

export interface ApiToolSummary {
  readonly name: string
  readonly description: string
  /** Git's hash of the firmware file. */
  readonly version: string
  /** What its author calls the version. */
  readonly versionLabel?: string
  /** The firmware file. */
  readonly path: string
  readonly source?: ToolSourceKind
  readonly hasUi: boolean
  readonly hasSettings?: boolean
  readonly paths: DeclaredPaths
  /** Why the file cannot be used. */
  readonly broken?: string
  /** Where the firmware's image is served. */
  readonly avatar: string
}

/** A folder as Studio lists it. */
export interface ApiFolder {
  readonly name: string
  readonly path: string
  readonly displayPath: string
  /** Babas still point at the folder, and it is gone. */
  readonly missing?: boolean
  readonly isWorktree?: boolean
  readonly branch?: string
  /** The main checkout, also for a worktree. Absent without git. */
  readonly repoRoot?: string
}

/** `GET /__api/folders?folder=<dir>`. */
export interface ApiFoldersResponse {
  /** Those that babas point at, the one with the newest change first, and the one asked for. */
  readonly folders: readonly ApiFolder[]
  /** The other checkouts of their repositories, which no baba points at. */
  readonly worktrees: readonly ApiFolder[]
}

export interface ApiToolsResponse {
  readonly tools: readonly ApiToolSummary[]
}

export interface ApiBabaSummary {
  readonly babaId: string
  readonly tool: string
  readonly title?: string
  /** The folder the baba points at. */
  readonly folder: string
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
  readonly firmwareAvatar: string
  readonly change?: BabaChange
  /** Why the baba cannot run now: its firmware is missing or broken, or it refused the state. */
  readonly waits?: string
  /** Another voss runs this baba now. */
  readonly runsElsewhere?: boolean
  /** Names the baba from the outside in: `voss/baba`. */
  readonly address: string
}

/** `POST /__api/babas/<babaId>/rename`. An empty name brings back the one from birth. */
export interface ApiRenameBabaRequest {
  readonly name: string
}

export interface ApiRenameBabaResponse {
  readonly ok: true
  readonly babaId: string
  readonly name?: string
}

/** `POST /__api/babas/<babaId>/avatar`. Without an SVG the baba gets a newly drawn avatar. */
export interface ApiAvatarBabaRequest {
  readonly svg?: string
}

export interface ApiAvatarBabaResponse {
  readonly ok: true
  readonly babaId: string
  readonly name?: string
  /** Why the firmware's own rule was not used. */
  readonly problem?: string
}

export interface ApiBabasResponse {
  readonly notices: readonly BabaNotice[]
  readonly babas: readonly ApiBabaSummary[]
}

/** `POST /__api/babas`: a new baba that points at `folder`, from a tool of that folder or from a firmware file. */
export interface ApiNewBabaRequest {
  readonly tool?: string
  /** An absolute path. */
  readonly file?: string
  readonly folder?: string
}

/** `POST /__api/babas/<babaId>/fork`: a new baba from the present state of this one, or from its snapshot of `gen`. */
export interface ApiForkBabaRequest {
  readonly gen?: number
}

/** How a baba stands and where to reach it: a new one, a fork, or one that was opened or given a file. */
export interface ApiOpenBabaResponse {
  readonly babaId: string
  readonly tool: string
  readonly name?: string
  readonly status: BabaStatus
  readonly gen: number
  readonly url: string
  readonly studioUrl: string
  /** Of the firmware it runs, or ran last. */
  readonly version?: string
  /** Why the baba cannot run now: its firmware is missing or broken, or it refused the state. */
  readonly waits?: string
}

/** `POST /__api/babas/<babaId>/give`. */
export interface ApiGiveRequest {
  /** An absolute path. */
  readonly file: string
}

/** `POST /__api/babas/<babaId>/close`. */
export interface ApiCloseBabaResponse {
  readonly ok: true
  readonly babaId: string
  readonly gen: number
  readonly saved: boolean
}

/** `POST /__api/babas/<babaId>/reload`. */
export interface ApiReloadBabaResponse {
  readonly ok: true
  readonly babaId: string
  readonly tool: string
  readonly gen: number
  readonly version: string
  /** Why the baba cannot run now: its firmware is missing or broken, or it refused the state. */
  readonly waits?: string
}

/** `POST /__api/babas/<babaId>/reset`. */
export interface ApiResetBabaResponse {
  readonly ok: true
  readonly babaId: string
  readonly tool: string
  readonly gen: number
  /** It has a snapshot to put back. */
  readonly canUndo: boolean
  /** Why the baba cannot run now: its firmware is missing or broken, or it refused the state. */
  readonly waits?: string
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
}

/** `GET /__api/babas/<babaId>/snapshots`, the newest snapshot first. */
export interface ApiSnapshotsResponse {
  readonly babaId: string
  readonly snapshots: readonly ApiSnapshot[]
}

/** `POST /__api/babas/<babaId>/undo`. Without a gen the newest snapshot is put back. */
export interface ApiUndoRequest {
  readonly gen?: number
}

export interface ApiUndoResponse {
  readonly ok: true
  readonly babaId: string
  readonly tool: string
  readonly gen: number
  /** The firmware the baba has now. */
  readonly version: string
  readonly snapshot: ApiSnapshot
  /** The state the undo replaced is kept, so another undo brings it back. */
  readonly canUndo: boolean
  /** Why the baba cannot run now: its firmware is missing or broken, or it refused the state. */
  readonly waits?: string
}

export interface ApiViewRequest {
  readonly babaId: string
  readonly route: string
  readonly full?: boolean
}

export interface ApiViewResponse {
  readonly babaId: string
  readonly tool: string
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
}

export interface ApiActOkResponse {
  readonly ok: true
  readonly status: 200
  readonly babaId: string
  readonly tool: string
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
  readonly tool: string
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
  readonly tool: string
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
  readonly tool: string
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
  readonly tool?: string
  /** The folder the record is narrowed to. */
  readonly folder?: string
  readonly events: readonly AuditEvent[]
  readonly journal: readonly JournalEntry[]
  readonly report: DiagnosticReport
  readonly settings?: AuditSettingsSnapshot
}

export interface ApiAuditSettingsPatchRequest extends AuditSettingsPatch {
  /** Drops everything the person set. */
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
  /** The voss as the address of a baba writes it. */
  readonly address: string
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
  | "tools_changed"
  | "settings_changed"
  | "audit_event"
  | "baba_reloaded"
  | "calls_changed"

export interface StudioEvent {
  readonly type: StudioEventKind
  readonly at: string
  readonly payload?: unknown
}

/** `GET /__api/place?path=<typed path>`: a folder, or a firmware file a baba can be made from. Anything else is a 404. */
export interface ApiPlaceResponse {
  readonly kind: "folder" | "firmware"
  readonly path: string
  readonly displayPath: string
  /** The folder's, or what the firmware calls itself. */
  readonly name: string
  /** When to make a baba from the firmware. */
  readonly description?: string
  readonly hasUi?: boolean
  readonly isWorktree?: boolean
  readonly branch?: string
  readonly repoRoot?: string
}
