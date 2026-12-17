// WebSocket RPC frames between Host Daemon and Skill VMs plus CLI control API envelopes

import type { DiagnosticReport } from "./audit.ts"
import type { ViewDiff, ViewReadResult } from "./diff.ts"
import type { SurfaceErrorShape } from "./errors.ts"
import type { LeaseOwnerKind, SessionNotice } from "./lease.ts"
import type { CapabilityDeclarations, CapabilityName, SkillBundleMode } from "./manifest.ts"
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
      readonly type: "vm_view"
      readonly id: string
      readonly route: string
    }
  | {
      readonly type: "vm_act"
      readonly id: string
      readonly handle: string
      readonly payload?: unknown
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
  readonly mode: SkillBundleMode
  readonly hasUi: boolean
  readonly bundleSha256: string
  readonly owner: LeaseOwnerKind
  readonly gen: number
  readonly url: string
  readonly capabilities: CapabilityDeclarations
}

export interface ApiListResponse {
  readonly session: string
  readonly notices: readonly SessionNotice[]
  readonly skills: readonly ApiSkillSummary[]
}

export interface ApiViewRequest {
  readonly session: string
  readonly skill: string
  readonly route: string
  readonly full?: boolean
  readonly projectDir?: string
}

export interface ApiViewResponse {
  readonly session: string
  readonly skill: string
  readonly notices: readonly SessionNotice[]
  readonly result: ViewReadResult
}

export interface ApiActRequest {
  readonly session: string
  readonly skill: string
  readonly handle: string
  readonly payload?: unknown
  readonly gen: number
  readonly route?: string
  readonly projectDir?: string
}

export interface ApiActOkResponse {
  readonly ok: true
  readonly status: 200
  readonly session: string
  readonly skill: string
  readonly gen: number
  readonly quiet: boolean
  readonly route?: string
  readonly summary?: string
  readonly notices: readonly SessionNotice[]
  readonly view?: ViewReadResult
}

export interface ApiActRefusalResponse {
  readonly ok: false
  readonly status: 422
  readonly session: string
  readonly skill: string
  readonly gen: number
  readonly reason: string
  readonly notices: readonly SessionNotice[]
}

export interface ApiActConflictResponse {
  readonly ok: false
  readonly status: 409
  readonly session: string
  readonly skill: string
  readonly expectedGen: number
  readonly currentGen: number
  readonly diff?: ViewDiff
  readonly view?: ViewSnapshot
  readonly notices: readonly SessionNotice[]
}

export type ApiActResponse =
  | ApiActOkResponse
  | ApiActRefusalResponse
  | ApiActConflictResponse

export type ApiBatchStep =
  | {
      readonly kind: "view"
      readonly skill: string
      readonly route: string
      readonly full?: boolean
    }
  | {
      readonly kind: "act"
      readonly skill: string
      readonly handle: string
      readonly payload?: unknown
      readonly route?: string
    }

export interface ApiBatchRequest {
  readonly session: string
  readonly startGen?: number
  readonly steps: readonly ApiBatchStep[]
  readonly projectDir?: string
}

export interface ApiBatchStepResult {
  readonly index: number
  readonly step: ApiBatchStep
  readonly ok: boolean
  readonly status: 200 | 409 | 422 | 500
  readonly gen?: number
  readonly view?: ViewReadResult
  readonly act?: ApiActResponse
  readonly error?: SurfaceErrorShape
}

export interface ApiBatchResponse {
  readonly session: string
  readonly ok: boolean
  readonly notices: readonly SessionNotice[]
  readonly results: readonly ApiBatchStepResult[]
}

export interface ApiPermitRequest {
  readonly skill: string
  readonly projectDir?: string
  readonly capabilities?: CapabilityDeclarations
}

export interface ApiPermitResponse {
  readonly skill: string
  readonly bundleSha256: string
  readonly mode: SkillBundleMode
  readonly capabilities: CapabilityDeclarations
  readonly grantedAt: string
}

export interface ApiDiagnoseResponse {
  readonly session: string
  readonly report: DiagnosticReport
}

export interface ApiStatusResponse {
  readonly pid: number
  readonly port: number
  readonly version: string
  readonly home: string
  readonly uptimeMs: number
  readonly headlessBackend: string
}
