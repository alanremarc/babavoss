// Names `babavoss/contracts` had before babas: tasks and `surfaces`, workspaces and projects, and `handles`

import type { AuditBabaEvent } from "./audit.ts"
import type {
  BabaNotice,
  BabaNoticeKind,
  BabaRuntimeKind,
  BabaSnapshot,
  BabaState,
  BabaTransitionEffect,
  BabaTransitionReason,
} from "./baba.ts"
import type { ActionDiff } from "./diff.ts"
import type { HostErrorShape } from "./errors.ts"
import type { BlueprintManifest } from "./manifest.ts"
import type {
  ActContext,
  ActionDescriptor,
  ActionParam,
  ActResult,
  BabaView,
  HostCapabilityClient,
  HostError,
  SkillSettingsBridge,
} from "./program.ts"
import type {
  ApiAddHomeRequest,
  ApiBabasResponse,
  ApiBabaSummary,
  ApiCloseBabaRequest,
  ApiCloseBabaResponse,
  ApiHomesResponse,
  ApiHomeSummary,
  ApiOpenBabaRequest,
  ApiOpenBabaResponse,
  ApiReloadBabaRequest,
  ApiReloadBabaResponse,
  ApiResetBabaRequest,
  ApiResetBabaResponse,
  ApiSuspendHomeRequest,
  ApiSuspendHomeResponse,
  HomeRecord,
} from "./rpc.ts"
import type { LayeredSkillSettingsSnapshot } from "./settings.ts"

/** A view a program wrote with `handles` in place of `actions`. */
interface HandlesView extends Omit<BabaView, "actions"> {
  readonly handles: readonly ActionDescriptor[]
  readonly actions?: undefined
}

/** @deprecated Use `BabaView`. This name also takes a view with `handles`. */
export type ViewSnapshot = BabaView | HandlesView

/** A view as the SDK gives it to older code: the same list under both names. */
export interface ShownView extends BabaView {
  /** @deprecated Use `actions`. */
  readonly handles: readonly ActionDescriptor[]
}

/** @deprecated Use `BabaProgram`. */
export interface SurfaceGlobal {
  view(route: string): ViewSnapshot | Promise<ViewSnapshot>
  act(handle: string, payload?: unknown, context?: ActContext): ActResult | Promise<ActResult>
  dump(): unknown | Promise<unknown>
  load(snapshot: unknown): void | Promise<void>
}

/** @deprecated Use `BabaProgram`. */
export type SurfaceRuntime = SurfaceGlobal

/** @deprecated Use `BabaBootstrapEnv`. */
export interface SurfaceBootstrapEnv {
  readonly __SURFACE_HEADLESS?: boolean
  readonly __SURFACE_VIEW?: "ui" | "settings"
  readonly __SURFACE_RPC_URL?: string
  readonly __SURFACE_LAUNCH_TOKEN?: string
  readonly __SURFACE_SKILL?: string
  readonly __SURFACE_TASK_ID?: string
  readonly __SURFACE_SESSION?: string
  readonly __SURFACE_SKILL_SETTINGS?: LayeredSkillSettingsSnapshot | null
  __surface?: SurfaceGlobal
  __surfaceHost?: HostCapabilityClient
  __surfaceSkillSettings?: SkillSettingsBridge
}

/** @deprecated Use `ActionParam`. */
export type HandleParamHint = ActionParam
/** @deprecated Use `ActionDescriptor`. */
export type HandleDescriptor = ActionDescriptor
/** @deprecated Use `ActionDiff`. */
export type HandleDiff = ActionDiff
/** @deprecated Use `HostErrorShape`. */
export type SurfaceErrorShape = HostErrorShape
/** @deprecated Use `HostError`. */
export type SurfaceHostError = HostError
/** @deprecated Use `BlueprintManifest`. */
export type SurfaceManifest = BlueprintManifest

/** @deprecated Use `BabaState`. */
export type TaskState = BabaState
/** @deprecated Use `BabaRuntimeKind`. */
export type TaskRuntimeKind = BabaRuntimeKind
/** @deprecated Use `BabaTransitionReason`. */
export type TaskTransitionReason = BabaTransitionReason
/** @deprecated Use `BabaTransitionEffect`. */
export type TaskTransitionEffect = BabaTransitionEffect
/** @deprecated Use `BabaNoticeKind`. */
export type TaskNoticeKind = BabaNoticeKind
/** @deprecated Use `BabaNotice`. */
export type TaskNotice = BabaNotice
/** @deprecated Use `BabaSnapshot`. */
export type TaskSnapshot = BabaSnapshot
/** @deprecated Use `AuditBabaEvent`. */
export type AuditTaskEvent = AuditBabaEvent

// The daemon's API speaks of babas and homes now, so these older names stand for its current shapes.

/** @deprecated Use `HomeRecord`. */
export type ProjectRecord = HomeRecord
/** @deprecated Use `ApiHomeSummary`. */
export type ApiProjectSummary = ApiHomeSummary
/** @deprecated Use `ApiHomesResponse`. */
export type ApiProjectsResponse = ApiHomesResponse
/** @deprecated Use `ApiAddHomeRequest`. */
export type ApiAddProjectRequest = ApiAddHomeRequest
/** @deprecated Use `ApiBabaSummary`. */
export type ApiTaskSummary = ApiBabaSummary
/** @deprecated Use `ApiBabasResponse`. */
export type ApiTasksResponse = ApiBabasResponse
/** @deprecated Use `ApiOpenBabaRequest`. */
export type ApiOpenTaskRequest = ApiOpenBabaRequest
/** @deprecated Use `ApiOpenBabaResponse`. */
export type ApiOpenTaskResponse = ApiOpenBabaResponse
/** @deprecated Use `ApiSuspendHomeRequest`. */
export type ApiSuspendWorkspaceRequest = ApiSuspendHomeRequest
/** @deprecated Use `ApiSuspendHomeResponse`. */
export type ApiSuspendWorkspaceResponse = ApiSuspendHomeResponse
/** @deprecated Use `ApiCloseBabaRequest`. */
export type ApiCloseTaskRequest = ApiCloseBabaRequest
/** @deprecated Use `ApiCloseBabaResponse`. */
export type ApiCloseTaskResponse = ApiCloseBabaResponse
/** @deprecated Use `ApiReloadBabaRequest`. */
export type ApiReloadTaskRequest = ApiReloadBabaRequest
/** @deprecated Use `ApiReloadBabaResponse`. */
export type ApiReloadTaskResponse = ApiReloadBabaResponse
/** @deprecated Use `ApiResetBabaRequest`. */
export type ApiResetTaskRequest = ApiResetBabaRequest
/** @deprecated Use `ApiResetBabaResponse`. */
export type ApiResetTaskResponse = ApiResetBabaResponse
