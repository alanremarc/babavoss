// WebSocket RPC frames between Baba Studio Host and Task VMs plus CLI/Studio control API envelopes

import type { AuditEvent, AuditSettingsPatch, DiagnosticReport, JournalEntry, LayeredAuditSettings } from "./audit.ts"
import type { CallCause, HeldCall } from "./calls.ts"
import type { ViewDiff, ViewReadResult } from "./diff.ts"
import type { SurfaceErrorShape } from "./errors.ts"
import type { CapabilityDeclarations, CapabilityName, SkillBundleMode, SkillSourceKind } from "./manifest.ts"
import type { TaskNotice, TaskRuntimeKind } from "./task.ts"
import type { ConfigLayer } from "./scope.ts"
import type { LayeredSkillSettingsSnapshot, SkillSettingsValues, StudioSettings } from "./settings.ts"
import type { ActResult, FsWatchEvent, ViewSnapshot } from "./surface.ts"

export type ClientRole = "browser" | "headless"

export type RpcClientToDaemon =
  | {
      readonly type: "hello"
      readonly role: ClientRole
      readonly steal?: boolean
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
      readonly error: SurfaceErrorShape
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
      readonly handle: string
      readonly payload?: unknown
      readonly route?: string
    }
  | {
      readonly type: "person_view"
      readonly id: string
      readonly route: string
    }
  | {
      readonly type: "state_flush"
      readonly state: unknown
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
      readonly type: "lease_promoted"
      readonly gen: number
      readonly snapshot?: unknown
      readonly hasSnapshot: boolean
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
      readonly error: SurfaceErrorShape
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
      readonly handle: string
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
      readonly error: SurfaceErrorShape
    }
  | {
      readonly type: "person_act_result"
      readonly id: string
      readonly gen: number
      readonly result: ActResult
      readonly view?: ViewSnapshot
    }
  | {
      readonly type: "person_view_result"
      readonly id: string
      readonly gen: number
      readonly view: ViewSnapshot
    }
  | {
      readonly type: "view_push"
      readonly gen: number
      readonly view: ViewSnapshot
    }
  | {
      readonly type: "fs_watch_event"
      readonly event: FsWatchEvent
    }
  | {
      readonly type: "error"
      readonly error: SurfaceErrorShape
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
}

export interface ProjectRecord {
  readonly slug: string
  readonly name: string
  readonly path: string
  readonly addedAt: string
  readonly lastSeenAt: string
}

/** One skill with a UI that a workspace can open as a task. */
export interface ApiProjectProgram {
  readonly name: string
  readonly source: SkillSourceKind
  /** Hours in which a person worked in it or an agent acted in it, so a burst of clicks is one use. */
  readonly uses: number
}

export interface ApiProjectSummary extends ProjectRecord {
  readonly displayPath?: string
  readonly isGit?: boolean
  readonly isWorktree?: boolean
  readonly branch?: string
  readonly repoRoot?: string
  readonly exists: boolean
  readonly skillCount: number
  readonly programs: readonly ApiProjectProgram[]
  readonly openTasks: number
  readonly savedTasks: number
}

export interface ApiProjectsResponse {
  readonly projects: readonly ApiProjectSummary[]
  readonly defaultProjectSlug?: string
}

export interface ApiAddProjectRequest {
  readonly path: string
  readonly name?: string
}

export interface ApiSkillsResponse {
  readonly skills: readonly ApiSkillSummary[]
}

import type { TaskSnapshotMeta } from "./save.ts"

export interface ApiTaskSummary {
  readonly taskId: string
  readonly skill: string
  readonly title?: string
  readonly projectDir: string
  readonly runtime: TaskRuntimeKind
  readonly open?: boolean
  readonly gen: number
  readonly route: string
  readonly url: string
  readonly studioUrl: string
  readonly updatedAt: string
  readonly hasSave: boolean
  readonly snapshotCount?: number
}

export interface ApiTasksResponse {
  readonly notices: readonly TaskNotice[]
  readonly tasks: readonly ApiTaskSummary[]
}

export interface ApiOpenTaskRequest {
  readonly skill: string
  readonly taskId?: string
  readonly headless?: boolean
  readonly projectDir?: string
}

export interface ApiOpenTaskResponse {
  readonly taskId: string
  readonly skill: string
  readonly runtime: TaskRuntimeKind
  readonly gen: number
  readonly url: string
  readonly studioUrl: string
  readonly resumed: boolean
}

export interface ApiCloseTaskRequest {
  readonly taskId: string
  readonly projectDir?: string
}

export interface ApiCloseTaskResponse {
  readonly ok: true
  readonly taskId: string
  readonly gen: number
  readonly saved: boolean
}

export interface ApiReloadTaskRequest {
  readonly taskId: string
  readonly projectDir?: string
}

export interface ApiReloadTaskResponse {
  readonly ok: true
  readonly taskId: string
  readonly skill: string
  readonly gen: number
  readonly bundleSha256: string
}

export interface ApiListSnapshotsResponse {
  readonly taskId: string
  readonly skill: string
  readonly snapshots: readonly TaskSnapshotMeta[]
}

export interface ApiSaveSnapshotRequest {
  readonly label?: string
  readonly projectDir?: string
  readonly project?: string
}

export interface ApiSaveSnapshotResponse {
  readonly ok: true
  readonly taskId: string
  readonly skill: string
  readonly snapshot: TaskSnapshotMeta
}

export interface ApiRestoreSnapshotRequest {
  readonly projectDir?: string
  readonly project?: string
}

export interface ApiRestoreSnapshotResponse {
  readonly ok: true
  readonly taskId: string
  readonly skill: string
  readonly gen: number
  readonly restored: TaskSnapshotMeta
  readonly autoSnapshot?: TaskSnapshotMeta
}

export interface ApiResetTaskRequest {
  readonly projectDir?: string
  readonly project?: string
}

export interface ApiResetTaskResponse {
  readonly ok: true
  readonly taskId: string
  readonly skill: string
  readonly gen: number
  readonly autoSnapshot?: TaskSnapshotMeta
}

export interface ApiDeleteSnapshotResponse {
  readonly ok: true
  readonly taskId: string
  readonly snapshotId: string
  readonly removed: boolean
}

export interface ApiViewRequest {
  readonly taskId: string
  readonly route: string
  readonly full?: boolean
  readonly projectDir?: string
}

export interface ApiViewResponse {
  readonly taskId: string
  readonly skill: string
  readonly notices: readonly TaskNotice[]
  readonly result: ViewReadResult
  // This task's host calls that still need the person's answer.
  readonly waiting?: readonly HeldCall[]
}

export interface ApiActRequest {
  readonly taskId: string
  readonly handle: string
  readonly payload?: unknown
  readonly gen: number
  readonly route?: string
  readonly projectDir?: string
}

export interface ApiActOkResponse {
  readonly ok: true
  readonly status: 200
  readonly taskId: string
  readonly skill: string
  readonly gen: number
  readonly quiet: boolean
  readonly route?: string
  readonly summary?: string
  readonly notices: readonly TaskNotice[]
  readonly view?: ViewReadResult
}

export interface ApiActRefusalResponse {
  readonly ok: false
  readonly status: 422
  readonly taskId: string
  readonly skill: string
  readonly gen: number
  readonly reason: string
  readonly notices: readonly TaskNotice[]
  // Set on the refusal that completes a friction streak: the moment to ask the agent why.
  readonly journalInvite?: boolean
}

export interface ApiActConflictResponse {
  readonly ok: false
  readonly status: 409
  readonly taskId: string
  readonly skill: string
  readonly expectedGen: number
  readonly currentGen: number
  readonly diff?: ViewDiff
  readonly view?: ViewSnapshot
  readonly notices: readonly TaskNotice[]
  readonly journalInvite?: boolean
}

// The act has not finished. It continues once the person answers this host call.
export interface ApiActWaitingResponse {
  readonly ok: false
  readonly status: 202
  readonly taskId: string
  readonly skill: string
  readonly gen: number
  readonly waiting: HeldCall
  readonly notices: readonly TaskNotice[]
}

export type ApiActResponse =
  | ApiActOkResponse
  | ApiActWaitingResponse
  | ApiActRefusalResponse
  | ApiActConflictResponse

export type ApiBatchStep =
  | {
      readonly kind: "view"
      readonly taskId: string
      readonly route: string
      readonly full?: boolean
    }
  | {
      readonly kind: "act"
      readonly taskId: string
      readonly handle: string
      readonly payload?: unknown
      readonly route?: string
    }

export interface ApiBatchRequest {
  readonly startGen?: number
  readonly projectDir?: string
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
  readonly error?: SurfaceErrorShape
}

export interface ApiBatchResponse {
  readonly ok: boolean
  readonly notices: readonly TaskNotice[]
  readonly results: readonly ApiBatchStepResult[]
}

export interface ApiAuditResponse {
  readonly taskId?: string
  readonly skill?: string
  readonly scope?: "user" | "project" | "all"
  readonly projectSlug?: string
  readonly events: readonly AuditEvent[]
  readonly journal: readonly JournalEntry[]
  readonly report: DiagnosticReport
  readonly settings?: LayeredAuditSettings
}

export interface ApiAuditSettingsPatchRequest extends AuditSettingsPatch {
  readonly layer?: ConfigLayer
  readonly project?: string
  readonly projectDir?: string
  readonly reset?: boolean
}

export interface ApiDiagnoseResponse {
  readonly taskId?: string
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
  readonly openTasks: number
  readonly browserTasks: number
  readonly headlessTasks: number
  readonly sseClients: number
  readonly heldCalls: number
}

export interface ApiStatusResponse {
  readonly pid: number
  readonly port: number
  readonly version: string
  readonly home: string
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
  | "tasks_changed"
  | "snapshots_changed"
  | "projects_changed"
  | "skills_changed"
  | "settings_changed"
  | "audit_event"
  | "task_reloaded"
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
  readonly skillCount: number
  readonly babaCount: number
  readonly updatedAt?: string
}

export interface FsBreadcrumb {
  readonly label: string
  readonly path: string
}

export interface ApiFsDiscoverResponse {
  readonly homeDir: string
  readonly nativePickerSupported: boolean
  readonly projects: readonly FsDirectoryEntry[]
}

export interface ApiFsBrowseResponse {
  readonly homeDir: string
  readonly dir: string
  readonly displayDir: string
  readonly parentDir: string | null
  readonly prefix: string
  readonly exists: boolean
  readonly current?: FsDirectoryEntry
  readonly breadcrumbs: readonly FsBreadcrumb[]
  readonly entries: readonly FsDirectoryEntry[]
}

export interface ApiFsPickResponse {
  readonly ok: boolean
  readonly supported: boolean
  readonly cancelled?: boolean
  readonly path?: string
  readonly message?: string
}
